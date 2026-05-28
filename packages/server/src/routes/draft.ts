import { Router, Response } from 'express'
import { prisma } from '../lib/prisma'
import { requireAuth, requireAdmin, optionalAuth, AuthRequest } from '../middleware/auth'
import { getDraftState, makePick } from '../services/draft.service'
import { getSocketServer } from '../socket'
import { generateBracket, ZoneConfig } from '../services/bracket.service'
import { assertCanManage } from './tournaments'
import { notifyDraftStarted, notifyBracketGenerated, type TournamentForNotify } from '../services/discord.service'

export const draftRouter = Router()

// GET /api/tournaments/:id/draft
draftRouter.get('/:id/draft', optionalAuth, async (req: AuthRequest, res: Response) => {
  const state = await getDraftState(req.params.id)
  if (!state) return res.status(404).json({ error: 'Tournament not found' })
  res.json(state)
})

// POST /api/tournaments/:id/draft/start [ADMIN or CREATOR]
draftRouter.post('/:id/draft/start', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return
  const tournament = await prisma.tournament.findUnique({ where: { id: req.params.id } })
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })

  const { numTeams } = req.body
  if (!numTeams || numTeams < 2) {
    return res.status(400).json({ error: 'numTeams must be at least 2' })
  }

  // Create teams
  const existing = await prisma.draftTeam.count({ where: { tournamentId: req.params.id } })
  if (existing > 0) return res.status(409).json({ error: 'Teams already created' })

  // Get a confirmed player to use as placeholder captain (will be reassigned)
  const confirmed = await prisma.tournamentRegistration.findFirst({
    where: { tournamentId: req.params.id, status: 'CONFIRMED' },
    select: { userId: true },
  })
  if (!confirmed) return res.status(400).json({ error: 'No confirmed players' })

  // Teams will be created without captains initially — admin assigns captains separately
  // We need at least one valid userId for the captainId FK, so we'll update after assignment
  // Better: create teams in SETUP mode and assign captains before starting

  await prisma.tournament.update({
    where: { id: req.params.id },
    data: { status: 'DRAFT', draftStartedAt: null }, // draft starts after all captains assigned
  })

  // Create N empty team slots (admin will assign captains)
  // We'll use a two-phase approach: first create teams with temp captain, then assign real ones
  // For cleanliness, require numTeams captains to be provided in the start call
  const { captainIds } = req.body as { numTeams: number; captainIds: string[] }

  if (!captainIds || captainIds.length !== numTeams) {
    return res.status(400).json({ error: `Must provide exactly ${numTeams} captainIds` })
  }

  // Validate all captains are confirmed registrants (and checked-in if the tournament requires it)
  const checkInRequired = !!tournament.checkInOpenAt
  const validRegistrations = await prisma.tournamentRegistration.findMany({
    where: {
      tournamentId: req.params.id,
      userId: { in: captainIds },
      status: 'CONFIRMED',
      ...(checkInRequired ? { checkedIn: true } : {}),
    },
  })

  if (validRegistrations.length !== numTeams) {
    return res.status(400).json({
      error: checkInRequired
        ? 'All captains must be confirmed registrants who completed check-in'
        : 'All captains must be confirmed registrants',
    })
  }

  // Fetch captain usernames to set team names
  const captainUsers = await prisma.user.findMany({
    where: { id: { in: captainIds } },
    select: { id: true, steamUsername: true },
  })
  const captainName = (id: string) =>
    captainUsers.find(u => u.id === id)?.steamUsername ?? `Team ${captainIds.indexOf(id) + 1}`

  const teams = await prisma.$transaction(
    captainIds.map((captainId, i) =>
      prisma.draftTeam.create({
        data: {
          tournamentId: req.params.id,
          teamNumber: i + 1,
          name: `Team ${captainName(captainId)}`,
          captainId,
        },
      })
    )
  )

  await prisma.tournament.update({
    where: { id: req.params.id },
    data: { status: 'DRAFT', draftStartedAt: new Date() },
  })

  const state = await getDraftState(req.params.id)
  const io = getSocketServer()
  if (state) io.to(`tournament:${req.params.id}`).emit('draft:state', state)
  io.to(`tournament:${req.params.id}`).emit('tournament:status_change', {
    tournamentId: req.params.id,
    status: 'DRAFT',
  })

  // Discord: notify draft started
  {
    const t: TournamentForNotify = { id: tournament.id, name: tournament.name, format: tournament.format, type: tournament.type, maxPlayers: tournament.maxPlayers, entryFee: tournament.entryFee, prizePool: tournament.prizePool, discordWebhookUrl: tournament.discordWebhookUrl }
    void notifyDraftStarted(t)
  }

  res.json(state)
})

// POST /api/tournaments/:id/draft/pick (captain or admin)
draftRouter.post('/:id/draft/pick', requireAuth, async (req: AuthRequest, res: Response) => {
  const { targetUserId } = req.body
  if (!targetUserId) return res.status(400).json({ error: 'targetUserId required' })

  // Find which team the current user is captain of
  const team = await prisma.draftTeam.findFirst({
    where: { tournamentId: req.params.id, captainId: req.userId },
  })

  const result = await makePick(
    req.params.id,
    team?.id ?? '',
    targetUserId,
    req.isAdmin ?? false
  )

  if (!result.ok) return res.status(400).json({ error: result.error })

  const state = await getDraftState(req.params.id)
  const io = getSocketServer()
  const room = `tournament:${req.params.id}`

  // Broadcast full state — avoids each client firing an HTTP refetch
  if (state) {
    io.to(room).emit('draft:state', state)
    if (state.status === 'COMPLETE') {
      io.to(room).emit('draft:complete', state.teams)
    }
  }

  res.json(state)
})

// DELETE /api/tournaments/:id/draft/undo-pick [ADMIN only]
// Removes the single last pick (highest pickOrder across all teams) and broadcasts fresh state.
draftRouter.delete('/:id/draft/undo-pick', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return

  const tournamentId = req.params.id

  // Find the most recently placed pick across all teams in this tournament
  const lastPick = await prisma.teamMember.findFirst({
    where: { team: { tournamentId } },
    orderBy: { pickOrder: 'desc' },
    select: { id: true, pickOrder: true, userId: true, team: { select: { teamNumber: true } } },
  })

  if (!lastPick) {
    return res.status(400).json({ error: 'No hay picks para deshacer.' })
  }

  await prisma.teamMember.delete({ where: { id: lastPick.id } })

  const state = await getDraftState(tournamentId)
  const io = getSocketServer()
  const room = `tournament:${tournamentId}`
  if (state) io.to(room).emit('draft:state', state)

  res.json({ ok: true, undone: { pickOrder: lastPick.pickOrder, teamNumber: lastPick.team.teamNumber }, state })
})

// POST /api/tournaments/:id/draft/setup-and-generate [ADMIN or CREATOR]
// DRAFT:   Body: { zones?: ZoneConfig[], teams: string[][] }  — teams[i] = player IDs (first = captain)
// PREMADE: Body: { zones?: ZoneConfig[] }                     — teams auto-built from registrations
draftRouter.post('/:id/draft/setup-and-generate', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return
  const { zones, teams } = req.body as { zones?: ZoneConfig[]; teams?: string[][] }

  let tournament = await prisma.tournament.findUnique({ where: { id: req.params.id } })
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })

  let isPremade = tournament.format === 'PREMADE'

  // Premade registrations always include faceitTeamId; draft signups do not.
  // If format was mis-stored but all confirmed (+ checked-in if required) players have FACEIT teams, treat as premade.
  const _checkInRequiredForDetect = !!tournament.checkInOpenAt
  if (!isPremade && (!teams || teams.length === 0)) {
    const confirmed = await prisma.tournamentRegistration.findMany({
      where: {
        tournamentId: tournament.id,
        status: 'CONFIRMED',
        ...(_checkInRequiredForDetect ? { checkedIn: true } : {}),
      },
      select: { faceitTeamId: true },
    })
    if (
      confirmed.length >= 2 &&
      confirmed.every(r => r.faceitTeamId != null && r.faceitTeamId !== '')
    ) {
      isPremade = true
    }
  }

  // ── Validate teams for DRAFT mode ─────────────────────────────────────────
  if (!isPremade) {
    if (!Array.isArray(teams) || teams.length < 2) {
      return res.status(400).json({ error: 'teams[][] required (min 2 teams)' })
    }
  }

  // ── Validate zone configs for GROUP_STAGE ─────────────────────────────────
  let zoneConfigs: ZoneConfig[] | undefined
  if (tournament.type === 'GROUP_STAGE') {
    if (!Array.isArray(zones) || zones.length === 0) {
      return res.status(400).json({ error: 'zones[] required for GROUP_STAGE' })
    }
    for (const z of zones) {
      if (!z.teams || z.teams < 2) return res.status(400).json({ error: 'Each zone needs at least 2 teams' })
      if (!z.advancing || z.advancing < 1 || z.advancing >= z.teams) {
        return res.status(400).json({ error: 'advancing must be >= 1 and < zone teams count' })
      }
    }
    zoneConfigs = zones
  }

  // ── Check no existing teams ────────────────────────────────────────────────
  const existing = await prisma.draftTeam.count({ where: { tournamentId: req.params.id } })
  if (existing > 0) return res.status(409).json({ error: 'Teams already created for this tournament' })

  try {
    if (isPremade) {
      // ── PREMADE: auto-build teams from confirmed (+ checked-in if required) registrations ─
      const checkInRequired = !!tournament.checkInOpenAt
      const regs = await prisma.tournamentRegistration.findMany({
        where: {
          tournamentId: req.params.id,
          status: 'CONFIRMED',
          ...(checkInRequired ? { checkedIn: true } : {}),
        },
        include: { user: { select: { id: true, steamUsername: true } } },
        orderBy: { registeredAt: 'asc' },
        // seed is used for GROUP_STAGE snake seeding
      })

      if (regs.length < 2) {
        return res.status(400).json({
          error: checkInRequired
            ? 'Se necesitan al menos 2 equipos que hayan completado el check-in'
            : 'Se necesitan al menos 2 equipos inscritos',
        })
      }

      if (tournament.type === 'GROUP_STAGE' && zoneConfigs) {
        const totalConfigured = zoneConfigs.reduce((s, z) => s + z.teams, 0)
        if (totalConfigured !== regs.length) {
          return res.status(400).json({
            error: `La configuración de zonas espera ${totalConfigured} equipos pero hay ${regs.length} inscritos`,
          })
        }
      }

      // Create one DraftTeam per registration — captain only (no TeamMember entries)
      await prisma.$transaction(
        regs.map((reg, i) =>
          prisma.draftTeam.create({
            data: {
              tournamentId: req.params.id,
              teamNumber: i + 1,
              name: reg.faceitTeamName ?? `Team ${reg.user.steamUsername}`,
              captainId: reg.user.id,
              seed: reg.seed ?? null,
            },
          })
        )
      )
    } else {
      // ── DRAFT: validate players + create teams from client-provided arrays ─
      const checkInRequired = !!tournament.checkInOpenAt
      const allPlayerIds = (teams as string[][]).flat()
      const validRegs = await prisma.tournamentRegistration.findMany({
        where: {
          tournamentId: req.params.id,
          userId: { in: allPlayerIds },
          status: 'CONFIRMED',
          ...(checkInRequired ? { checkedIn: true } : {}),
        },
        select: { userId: true },
      })
      if (validRegs.length !== allPlayerIds.length) {
        return res.status(400).json({
          error: checkInRequired
            ? 'All players must be confirmed registrants who completed check-in'
            : 'All players must be confirmed registrants',
        })
      }

      if (tournament.type === 'GROUP_STAGE' && zoneConfigs) {
        const totalConfigured = zoneConfigs.reduce((s, z) => s + z.teams, 0)
        if (totalConfigured !== (teams as string[][]).length) {
          return res.status(400).json({
            error: `Zone config expects ${totalConfigured} teams but got ${(teams as string[][]).length}`,
          })
        }
      }

      const captainIds = (teams as string[][]).map(t => t[0])
      const captains = await prisma.user.findMany({
        where: { id: { in: captainIds } },
        select: { id: true, steamUsername: true },
      })
      const captainNames = new Map(captains.map(c => [c.id, c.steamUsername]))

      await prisma.$transaction(
        (teams as string[][]).map((playerIds, i) =>
          prisma.draftTeam.create({
            data: {
              tournamentId: req.params.id,
              teamNumber: i + 1,
              name: `Team ${captainNames.get(playerIds[0]) ?? i + 1}`,
              captainId: playerIds[0],
              members: {
                create: playerIds.slice(1).map((userId, j) => ({ userId, pickOrder: j + 1 })),
              },
            },
          })
        )
      )
    }

    // ── Set DRAFT → generate bracket → set ONGOING ────────────────────────
    tournament = await prisma.tournament.update({
      where: { id: req.params.id },
      data: { status: 'DRAFT', numZones: zones?.length ?? null, draftStartedAt: new Date() },
    })

    await generateBracket(tournament, zoneConfigs)

    await prisma.tournament.update({
      where: { id: req.params.id },
      data: { status: 'ONGOING', startedAt: new Date() },
    })

    // Refund all WAITLISTED players — they paid at registration but didn't get a confirmed spot
    if (tournament!.entryFee > 0) {
      const waitlisted = await prisma.tournamentRegistration.findMany({
        where: { tournamentId: req.params.id, status: 'WAITLISTED' },
        select: { id: true, userId: true },
      })
      if (waitlisted.length > 0) {
        const { entryFee, name } = tournament!
        await prisma.$transaction(async (tx) => {
          for (const reg of waitlisted) {
            const updatedUser = await tx.user.update({
              where: { id: reg.userId },
              data: { coins: { increment: entryFee } },
              select: { coins: true },
            })
            await tx.coinTransaction.create({
              data: {
                userId: reg.userId,
                type: 'TOURNAMENT_ENTRY_REFUND',
                amount: entryFee,
                balance: updatedUser.coins,
                description: `Reembolso lista de espera — ${name}`,
                tournamentId: req.params.id,
              },
            })
          }
        })
      }
    }

    const io = getSocketServer()
    io.to(`tournament:${req.params.id}`).emit('tournament:status_change', {
      tournamentId: req.params.id,
      status: 'ONGOING',
    })

    // Discord: bracket generated → tournament underway
    {
      const t: TournamentForNotify = { id: tournament.id, name: tournament.name, format: tournament.format, type: tournament.type, maxPlayers: tournament.maxPlayers, entryFee: tournament.entryFee, prizePool: tournament.prizePool, discordWebhookUrl: tournament.discordWebhookUrl }
      void notifyBracketGenerated(t)
    }

    const matches = await prisma.match.findMany({
      where: { tournamentId: req.params.id },
      include: { team1: true, team2: true, mapResults: true },
      orderBy: [{ phase: 'asc' }, { matchOrder: 'asc' }],
    })

    res.json({ ok: true, matches })
  } catch (err: any) {
    console.error('[setup-and-generate] error:', err)
    res.status(500).json({ error: err.message ?? 'Internal server error' })
  }
})

// POST /api/tournaments/:id/draft/generate-bracket [ADMIN or CREATOR]
draftRouter.post('/:id/draft/generate-bracket', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return
  let tournament = await prisma.tournament.findUnique({ where: { id: req.params.id } })
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })

  let zoneConfigs: ZoneConfig[] | undefined

  if (tournament.type === 'GROUP_STAGE') {
    const { zones } = req.body as { zones?: ZoneConfig[] }

    if (Array.isArray(zones) && zones.length >= 1) {
      // Client sent explicit zones — validate structure, then reconcile with actual team count.
      for (const z of zones) {
        if (!z.teams || z.teams < 2) return res.status(400).json({ error: 'Cada zona necesita al menos 2 equipos' })
        if (!z.advancing || z.advancing < 1) return res.status(400).json({ error: 'Cada zona necesita al menos 1 clasificado' })
        if (z.advancing >= z.teams) return res.status(400).json({ error: 'Los equipos que clasifican deben ser menos que los equipos de la zona' })
      }

      // If the zone totals don't match the actual team count, redistribute evenly
      // keeping the number of zones the client specified.
      const actualTeamCount = await prisma.draftTeam.count({ where: { tournamentId: tournament.id } })
      const sentTotal = zones.reduce((s, z) => s + z.teams, 0)
      if (sentTotal !== actualTeamCount) {
        const numZones = zones.length
        const base = Math.floor(actualTeamCount / numZones)
        const remainder = actualTeamCount % numZones
        zoneConfigs = Array.from({ length: numZones }, (_, i) => {
          const teams = base + (i < remainder ? 1 : 0)
          const advancing = zones[i]?.advancing ?? Math.max(1, Math.floor(teams / 2))
          return { teams, advancing: Math.min(advancing, teams - 1) }
        })
      } else {
        zoneConfigs = zones
      }
    } else if (tournament.numZones && tournament.numZones >= 1) {
      // Client didn't send zones (e.g. page was refreshed after setup).
      // Auto-derive equal zones from the persisted numZones + actual team count.
      const teamCount = await prisma.draftTeam.count({ where: { tournamentId: tournament.id } })
      if (teamCount < 2) return res.status(400).json({ error: 'No hay equipos suficientes para generar el bracket' })
      const numZones = tournament.numZones
      const base = Math.floor(teamCount / numZones)
      const remainder = teamCount % numZones
      zoneConfigs = Array.from({ length: numZones }, (_, i) => {
        const teams = base + (i < remainder ? 1 : 0)   // distribute remainder to first zones
        const advancing = Math.max(1, Math.floor(teams / 2))
        return { teams, advancing }
      })
    } else {
      return res.status(400).json({ error: 'zones[] requerido para torneos de fase de grupos' })
    }

    // persist numZones for reference
    tournament = await prisma.tournament.update({
      where: { id: req.params.id },
      data: { numZones: zoneConfigs.length },
    })
  }

  try {
    await generateBracket(tournament, zoneConfigs)
    await prisma.tournament.update({
      where: { id: req.params.id },
      data: { status: 'ONGOING', startedAt: new Date() },
    })

    const io = getSocketServer()
    io.to(`tournament:${req.params.id}`).emit('tournament:status_change', {
      tournamentId: req.params.id,
      status: 'ONGOING',
    })

    // Discord: bracket generated → tournament underway
    {
      const t: TournamentForNotify = { id: tournament.id, name: tournament.name, format: tournament.format, type: tournament.type, maxPlayers: tournament.maxPlayers, entryFee: tournament.entryFee, prizePool: tournament.prizePool, discordWebhookUrl: tournament.discordWebhookUrl }
      void notifyBracketGenerated(t)
    }

    const matches = await prisma.match.findMany({
      where: { tournamentId: req.params.id },
      include: {
        team1: true,
        team2: true,
        mapResults: true,
      },
      orderBy: [{ phase: 'asc' }, { matchOrder: 'asc' }],
    })

    res.json(matches)
  } catch (err: any) {
    res.status(500).json({ error: err.message })
  }
})

// POST /api/tournaments/:id/draft/reset-group-stage [ADMIN or CREATOR]
// Emergency endpoint: wipes all matches + zones for a GROUP_STAGE tournament
// and regenerates the group bracket with the supplied zone configs.
// Useful when teams ended up in the wrong zones after bracket generation.
draftRouter.post('/:id/draft/reset-group-stage', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return
  let tournament = await prisma.tournament.findUnique({ where: { id: req.params.id } })
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })
  if (tournament.type !== 'GROUP_STAGE') {
    return res.status(400).json({ error: 'Solo disponible para torneos de fase de grupos' })
  }

  const { zones } = req.body as { zones?: ZoneConfig[] }
  if (!Array.isArray(zones) || zones.length === 0) {
    return res.status(400).json({ error: 'zones[] requerido' })
  }

  // Reconcile zone counts with actual teams in DB
  const actualTeamCount = await prisma.draftTeam.count({ where: { tournamentId: req.params.id } })
  if (actualTeamCount < 2) {
    return res.status(400).json({ error: 'No hay suficientes equipos para generar el bracket' })
  }

  const sentTotal = zones.reduce((s, z) => s + z.teams, 0)
  let zoneConfigs: ZoneConfig[]

  if (sentTotal !== actualTeamCount) {
    // Auto-redistribute keeping the number of zones requested
    const numZones = zones.length
    const base = Math.floor(actualTeamCount / numZones)
    const remainder = actualTeamCount % numZones
    zoneConfigs = Array.from({ length: numZones }, (_, i) => {
      const teams = base + (i < remainder ? 1 : 0)
      const advancing = zones[i]?.advancing ?? Math.max(1, Math.floor(teams / 2))
      return { teams, advancing: Math.min(advancing, teams - 1) }
    })
  } else {
    for (const z of zones) {
      if (!z.teams || z.teams < 2) return res.status(400).json({ error: 'Cada zona necesita al menos 2 equipos' })
      if (!z.advancing || z.advancing < 1 || z.advancing >= z.teams) {
        return res.status(400).json({ error: 'Los clasificados deben ser >= 1 y < equipos en la zona' })
      }
    }
    zoneConfigs = zones
  }

  try {
    // Collect all match IDs to delete their stats
    const allMatchIds = (await prisma.match.findMany({
      where: { tournamentId: req.params.id },
      select: { id: true },
    })).map(m => m.id)

    // Wipe everything: stats → map results → matches → zones → clear team zone assignments
    await prisma.$transaction([
      prisma.playerMatchStat.deleteMany({ where: { matchId: { in: allMatchIds } } }),
      prisma.mapResult.deleteMany({ where: { matchId: { in: allMatchIds } } }),
      prisma.match.deleteMany({ where: { tournamentId: req.params.id } }),
      prisma.zone.deleteMany({ where: { tournamentId: req.params.id } }),
      prisma.draftTeam.updateMany({ where: { tournamentId: req.params.id }, data: { zoneId: null } }),
    ])

    // Persist new zone count and regenerate
    tournament = await prisma.tournament.update({
      where: { id: req.params.id },
      data: { numZones: zoneConfigs.length },
    })

    await generateBracket(tournament, zoneConfigs)

    const matches = await prisma.match.findMany({
      where: { tournamentId: req.params.id },
      include: { team1: true, team2: true, mapResults: true },
      orderBy: [{ phase: 'asc' }, { matchOrder: 'asc' }],
    })

    const io = getSocketServer()
    io.to(`tournament:${req.params.id}`).emit('tournament:status_change', {
      tournamentId: req.params.id,
      status: tournament.status,
    })

    res.json({ ok: true, zoneConfigs, matches })
  } catch (err: any) {
    console.error('[reset-group-stage] error:', err)
    res.status(500).json({ error: err.message ?? 'Internal server error' })
  }
})
