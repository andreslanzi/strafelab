import { Router, Response } from 'express'
import { prisma } from '../lib/prisma'
import { requireAuth, requireAdmin, optionalAuth, AuthRequest } from '../middleware/auth'
import { getSocketServer } from '../socket'
import { generatePlayoffMatches } from '../services/bracket.service'

export const matchesRouter = Router()

// GET /api/matches (with tournamentId query)
matchesRouter.get('/', optionalAuth, async (req: AuthRequest, res: Response) => {
  const { tournamentId } = req.query
  if (!tournamentId) return res.status(400).json({ error: 'tournamentId required' })

  const matches = await prisma.match.findMany({
    where: { tournamentId: String(tournamentId) },
    include: {
      team1: true,
      team2: true,
      winner: true,
      mapResults: { orderBy: { mapNumber: 'asc' } },
      playerStats: { orderBy: { kills: 'desc' } },
    },
    orderBy: [{ phase: 'asc' }, { matchOrder: 'asc' }],
  })

  res.json(matches)
})

// PUT /api/matches/:id/result [ADMIN]
matchesRouter.put('/:id/result', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { mapResults } = req.body as {
    mapResults: { mapNumber: number; rounds1: number; rounds2: number }[]
  }

  if (!Array.isArray(mapResults) || mapResults.length === 0) {
    return res.status(400).json({ error: 'mapResults array required' })
  }

  const match = await prisma.match.findUnique({
    where: { id: req.params.id },
    include: { mapResults: true },
  })
  if (!match) return res.status(404).json({ error: 'Match not found' })

  // Calculate winner from map results
  const required = { BO1: 1, BO3: 2, BO5: 3 }[match.format]
  const mapsT1 = mapResults.filter(r => r.rounds1 > r.rounds2).length
  const mapsT2 = mapResults.filter(r => r.rounds2 > r.rounds1).length
  const winnerId =
    mapsT1 >= required ? match.team1Id :
    mapsT2 >= required ? match.team2Id :
    null

  // Delete old map results and re-insert
  await prisma.mapResult.deleteMany({ where: { matchId: match.id } })

  await prisma.$transaction([
    prisma.mapResult.createMany({
      data: mapResults.map(r => ({
        matchId: match.id,
        mapNumber: r.mapNumber,
        rounds1: r.rounds1,
        rounds2: r.rounds2,
      })),
    }),
    prisma.match.update({
      where: { id: match.id },
      data: {
        status: winnerId ? 'COMPLETED' : 'ONGOING',
        winnerId,
        completedAt: winnerId ? new Date() : null,
      },
    }),
  ])

  // If this was a semi-final and both semis are done, create final
  if (winnerId && match.phase === 'SEMI_FINAL') {
    await tryCreateFinal(match.tournamentId)
  }

  // If this was group stage, check if all group matches done → create playoffs
  if (winnerId && match.phase === 'GROUP') {
    await tryGeneratePlayoffs(match.tournamentId)
  }

  const updated = await prisma.match.findUnique({
    where: { id: match.id },
    include: {
      team1: true,
      team2: true,
      winner: true,
      mapResults: { orderBy: { mapNumber: 'asc' } },
    },
  })

  const io = getSocketServer()
  io.to(`tournament:${match.tournamentId}`).emit('match:result_updated', {
    matchId: match.id,
    winnerId: winnerId ?? '',
  })

  res.json(updated)
})

// POST /api/matches/:id/faceit-result [ADMIN]
matchesRouter.post('/:id/faceit-result', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { faceitMatchUrl } = req.body as { faceitMatchUrl: string }

  // Extract FACEIT match ID from URL like:
  // https://www.faceit.com/en/cs2/room/1-abc123-def456/scoreboard
  const urlMatch = faceitMatchUrl?.match(/room\/(1-[a-zA-Z0-9-]+)/)
  if (!urlMatch) {
    return res.status(400).json({ error: 'URL de FACEIT inválida. Debe contener /room/1-...' })
  }
  const faceitMatchId = urlMatch[1]

  const match = await prisma.match.findUnique({
    where: { id: req.params.id },
    include: {
      team1: { include: { captain: true, members: { include: { user: true } } } },
      team2: { include: { captain: true, members: { include: { user: true } } } },
    },
  })
  if (!match) return res.status(404).json({ error: 'Match not found' })

  // Fetch FACEIT match data and stats in parallel
  const headers = { Authorization: `Bearer ${process.env.FACEIT_API_KEY}` }
  const [faceitMatchRes, faceitStatsRes] = await Promise.all([
    fetch(`https://open.faceit.com/data/v4/matches/${faceitMatchId}`, { headers }),
    fetch(`https://open.faceit.com/data/v4/matches/${faceitMatchId}/stats`, { headers }),
  ])

  if (!faceitMatchRes.ok) {
    return res.status(400).json({ error: `FACEIT API error: ${faceitMatchRes.status} — match no encontrado` })
  }

  const faceitMatch = await faceitMatchRes.json()
  const faceitStats = faceitStatsRes.ok ? await faceitStatsRes.json() : { rounds: [] }

  // Map faction1/faction2 → team1/team2 using bidirectional scoring
  // scoreA = "team1 is faction1": matches from team1∩faction1 + team2∩faction2
  // scoreB = "team1 is faction2": matches from team1∩faction2 + team2∩faction1
  // If both scores are 0 (no faceitIds synced) → return error instead of guessing
  const team1FaceitIds = new Set(
    [match.team1.captain.faceitId, ...match.team1.members.map(m => m.user.faceitId)].filter(Boolean)
  )
  const team2FaceitIds = new Set(
    [match.team2.captain.faceitId, ...match.team2.members.map(m => m.user.faceitId)].filter(Boolean)
  )
  const faction1Ids = new Set<string>((faceitMatch.teams?.faction1?.roster ?? []).map((p: any) => p.player_id))
  const faction2Ids = new Set<string>((faceitMatch.teams?.faction2?.roster ?? []).map((p: any) => p.player_id))

  const scoreA =
    [...team1FaceitIds].filter(id => faction1Ids.has(id as string)).length +
    [...team2FaceitIds].filter(id => faction2Ids.has(id as string)).length
  const scoreB =
    [...team1FaceitIds].filter(id => faction2Ids.has(id as string)).length +
    [...team2FaceitIds].filter(id => faction1Ids.has(id as string)).length

  if (scoreA === 0 && scoreB === 0) {
    return res.status(400).json({
      error: 'No se pudo determinar qué equipo corresponde a qué faction de FACEIT. Verificá que los jugadores tengan FACEIT vinculado en sus perfiles.',
    })
  }

  const team1IsFaction1 = scoreA >= scoreB
  const team1Faction = team1IsFaction1 ? 'faction1' : 'faction2'
  const team2Faction = team1IsFaction1 ? 'faction2' : 'faction1'

  const team1FactionId: string = faceitMatch.teams?.[team1Faction]?.faction_id ?? ''
  const team2FactionId: string = faceitMatch.teams?.[team2Faction]?.faction_id ?? ''

  // Extract per-map scores from stats rounds
  const rounds: any[] = faceitStats.rounds ?? []
  const mapResults = rounds.map((round: any, i: number) => {
    const t1Team = (round.teams ?? []).find((t: any) => t.team_id === team1FactionId)
    const t2Team = (round.teams ?? []).find((t: any) => t.team_id === team2FactionId)
    return {
      mapNumber: i + 1,
      rounds1: Number(t1Team?.team_stats?.['Final Score'] ?? 0),
      rounds2: Number(t2Team?.team_stats?.['Final Score'] ?? 0),
    }
  })

  // Calculate winner
  const required = { BO1: 1, BO3: 2, BO5: 3 }[match.format]
  const mapsT1 = mapResults.filter(r => r.rounds1 > r.rounds2).length
  const mapsT2 = mapResults.filter(r => r.rounds2 > r.rounds1).length
  const winnerId =
    mapsT1 >= required ? match.team1Id :
    mapsT2 >= required ? match.team2Id :
    null

  // Aggregate per-player stats across all maps
  const playerStatMap = new Map<string, {
    faceitId: string; nickname: string; teamId: string
    kills: number; deaths: number; assists: number; headshots: number
    _maps: number; _hsSum: number; _adrSum: number
  }>()

  for (const round of rounds) {
    for (const team of (round.teams ?? [])) {
      const isTeam1 = team.team_id === team1FactionId
      const teamId = isTeam1 ? match.team1Id : match.team2Id
      for (const player of (team.players ?? [])) {
        const ps = player.player_stats ?? {}
        const existing = playerStatMap.get(player.player_id)
        if (existing) {
          existing.kills     += Number(ps['Kills'] ?? 0)
          existing.deaths    += Number(ps['Deaths'] ?? 0)
          existing.assists   += Number(ps['Assists'] ?? 0)
          existing.headshots += Number(ps['Headshots'] ?? 0)
          existing._maps++
          existing._hsSum  += Number(ps['Headshots %'] ?? 0)
          existing._adrSum += Number(ps['ADR'] ?? ps['Average Damage per Round'] ?? 0)
        } else {
          playerStatMap.set(player.player_id, {
            faceitId:  player.player_id,
            nickname:  player.nickname,
            teamId,
            kills:     Number(ps['Kills'] ?? 0),
            deaths:    Number(ps['Deaths'] ?? 0),
            assists:   Number(ps['Assists'] ?? 0),
            headshots: Number(ps['Headshots'] ?? 0),
            _maps:     1,
            _hsSum:    Number(ps['Headshots %'] ?? 0),
            _adrSum:   Number(ps['ADR'] ?? ps['Average Damage per Round'] ?? 0),
          })
        }
      }
    }
  }

  // Resolve faceitId → userId
  const allFaceitIds = [...playerStatMap.keys()]
  const dbUsers = allFaceitIds.length
    ? await prisma.user.findMany({
        where: { faceitId: { in: allFaceitIds } },
        select: { id: true, faceitId: true },
      })
    : []
  const faceitToUserId = new Map(dbUsers.map(u => [u.faceitId!, u.id]))

  const playerStatsData = [...playerStatMap.values()].map(p => ({
    matchId:   match.id,
    faceitId:  p.faceitId,
    nickname:  p.nickname,
    teamId:    p.teamId,
    userId:    faceitToUserId.get(p.faceitId) ?? null,
    kills:     p.kills,
    deaths:    p.deaths,
    assists:   p.assists,
    headshots: p.headshots,
    hsPercent: p._maps > 0 ? p._hsSum / p._maps : 0,
    kd:        p.deaths > 0 ? p.kills / p.deaths : p.kills,
    adr:       p._maps > 0 ? p._adrSum / p._maps : 0,
  }))

  // Save everything in a transaction
  await prisma.$transaction([
    prisma.mapResult.deleteMany({ where: { matchId: match.id } }),
    prisma.playerMatchStat.deleteMany({ where: { matchId: match.id } }),
    prisma.mapResult.createMany({
      data: mapResults.map(r => ({ matchId: match.id, ...r })),
    }),
    ...(playerStatsData.length ? [prisma.playerMatchStat.createMany({ data: playerStatsData })] : []),
    prisma.match.update({
      where: { id: match.id },
      data: {
        faceitMatchId,
        status: winnerId ? 'COMPLETED' : 'ONGOING',
        winnerId,
        completedAt: winnerId ? new Date() : null,
      },
    }),
  ])

  // Downstream triggers (same as PUT /result)
  if (winnerId && match.phase === 'SEMI_FINAL') await tryCreateFinal(match.tournamentId)
  if (winnerId && match.phase === 'GROUP')      await tryGeneratePlayoffs(match.tournamentId)

  const io = getSocketServer()
  io.to(`tournament:${match.tournamentId}`).emit('match:result_updated', {
    matchId: match.id,
    winnerId: winnerId ?? '',
  })

  const updated = await prisma.match.findUnique({
    where: { id: match.id },
    include: {
      team1: true,
      team2: true,
      winner: true,
      mapResults: { orderBy: { mapNumber: 'asc' } },
      playerStats: { orderBy: { kills: 'desc' } },
    },
  })
  res.json(updated)
})

async function tryCreateFinal(tournamentId: string) {
  const semis = await prisma.match.findMany({
    where: { tournamentId, phase: 'SEMI_FINAL' },
  })

  if (semis.length !== 2) return
  if (semis.some(s => s.status !== 'COMPLETED' || !s.winnerId)) return

  // Check final doesn't already exist
  const existingFinal = await prisma.match.findFirst({
    where: { tournamentId, phase: 'FINAL' },
  })
  if (existingFinal) return

  const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId } })
  if (!tournament) return

  await prisma.match.create({
    data: {
      tournamentId,
      phase: 'FINAL',
      team1Id: semis[0].winnerId!,
      team2Id: semis[1].winnerId!,
      format: tournament.formatFinal,
      matchOrder: 9999,
    },
  })
}

async function tryGeneratePlayoffs(tournamentId: string) {
  const groupMatches = await prisma.match.findMany({
    where: { tournamentId, phase: 'GROUP' },
  })

  const allDone = groupMatches.every(m => m.status === 'COMPLETED')
  if (!allDone) return

  const playoffExists = await prisma.match.findFirst({
    where: { tournamentId, phase: { in: ['SEMI_FINAL', 'FINAL'] } },
  })
  if (playoffExists) return

  await generatePlayoffMatches(tournamentId)
}
