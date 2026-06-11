import { Router, Response } from 'express'
import { prisma } from '../lib/prisma'
import { requireAuth, requireAdmin, optionalAuth, AuthRequest } from '../middleware/auth'
import { sendAlert } from '../lib/alert'
import { parseSponsors } from '../lib/sponsors'
import { faceitService } from '../services/faceit.service'
import { getChampionship } from '../services/faceit-championship.service'
import { getSwissTeamStats, generateEliminationFromPool } from '../services/bracket.service'
import { confirmTeam } from '../services/draft.service'
import { getSocketServer } from '../socket'
import {
  notifyTournamentOpen,
  notifyTournamentAnnounced,
  notifyAlmostFull,
  notifyNewRegistration,
  notifyTournamentComplete,
  announceNewTournament,
  createDiscordEvent,
  type TournamentForNotify,
  type TournamentFullForNotify,
} from '../services/discord.service'

export const tournamentsRouter = Router()


/**
 * Authorization helper: allows global admin OR the tournament's creator.
 * Returns true if the request is authorized; otherwise sends a 403/404 and returns false.
 */
export async function assertCanManage(req: AuthRequest, res: Response, tournamentId: string): Promise<boolean> {
  if (req.isAdmin) return true
  const t = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { creatorId: true } })
  if (!t) { res.status(404).json({ error: 'Tournament not found' }); return false }
  if (t.creatorId !== req.userId) { res.status(403).json({ error: 'Forbidden' }); return false }
  return true
}

/**
 * Authorization helper for match result editing.
 * Allows: global admin, tournament creator, OR tournament moderator.
 * Moderators can edit results and run syncs but NOT manage tournament settings/registrations.
 */
export async function assertCanManageMatches(req: AuthRequest, res: Response, tournamentId: string): Promise<boolean> {
  if (req.isAdmin) return true
  const t = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    select: { creatorId: true, moderatorIds: true },
  })
  if (!t) { res.status(404).json({ error: 'Tournament not found' }); return false }
  if (t.creatorId === req.userId || t.moderatorIds.includes(req.userId!)) return true
  res.status(403).json({ error: 'Forbidden' }); return false
}

/**
 * For public/optionalAuth endpoints: if the tournament is in test mode,
 * deny access to anyone who isn't the admin, creator, or a moderator.
 * Returns true if access is allowed; sends 404 and returns false otherwise.
 * Pass `tournament` directly if you already fetched it, otherwise pass the id string.
 */
export async function assertTestModeVisible(
  req: AuthRequest,
  res: Response,
  tournamentId: string,
): Promise<boolean> {
  const t = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    select: { testMode: true, creatorId: true, moderatorIds: true },
  })
  if (!t) { res.status(404).json({ error: 'Tournament not found' }); return false }
  if (!t.testMode) return true            // not test mode — always public
  if (req.isAdmin) return true
  const allowed = req.userId && (
    t.creatorId === req.userId ||
    t.moderatorIds.includes(req.userId)
  )
  if (!allowed) { res.status(404).json({ error: 'Tournament not found' }); return false }
  return true
}

const PLAYER_SELECT = {
  id: true,
  steamId: true,
  steamUsername: true,
  steamAvatar: true,
  faceitLevel: true,
  faceitElo: true,
  faceitRanking: true,
  faceitNickname: true,
  faceitAvatar: true,
  primaryRole: true,
  secondaryRole: true,
  kd: true,
  kr: true,
  avgKills: true,
  hsPercent: true,
  adr: true,
}

// GET /api/tournaments
tournamentsRouter.get('/', optionalAuth, async (req: AuthRequest, res: Response) => {
  const { tab } = req.query
  const isPast = tab === 'past'

  // Non-admin users never see test-mode tournaments in the list,
  // UNLESS they are a moderator (or creator) of that specific tournament.
  const testModeFilter = req.isAdmin
    ? {}
    : req.userId
      ? { OR: [{ testMode: false }, { testMode: true, moderatorIds: { has: req.userId } }, { testMode: true, creatorId: req.userId }] }
      : { testMode: false }

  const tournaments = await prisma.tournament.findMany({
    where: isPast
      ? { status: 'COMPLETED', ...testModeFilter }
      : { status: { not: 'COMPLETED' }, ...testModeFilter },
    orderBy: isPast
      ? { scheduledStartAt: 'desc' }                           // pasados: más reciente primero
      : [{ scheduledStartAt: 'asc' }, { createdAt: 'asc' }],  // próximos: fecha más cercana primero (nulls last por defecto en Prisma)
  })

  // Batch-fetch medals (champions only) + final matches (for runner-up) for completed tournaments
  const tournamentIds = tournaments.map(t => t.id)
  const completedIds  = tournaments.filter(t => t.status === 'COMPLETED').map(t => t.id)
  const TEAM_USER_SELECT = { id: true, steamId: true, steamUsername: true, steamAvatar: true }

  const [medals, finalMatches] = await Promise.all([
    tournamentIds.length
      ? prisma.medal.findMany({
          where: { tournamentId: { in: tournamentIds } },
          include: { user: { select: TEAM_USER_SELECT } },
        })
      : Promise.resolve([]),
    completedIds.length
      ? prisma.match.findMany({
          where: { tournamentId: { in: completedIds }, phase: { in: ['FINAL', 'GRAND_FINAL'] }, status: 'COMPLETED' },
          select: {
            tournamentId: true, team1Id: true, team2Id: true, winnerId: true,
            team1: { select: { captainId: true, captain: { select: TEAM_USER_SELECT }, members: { select: { user: { select: TEAM_USER_SELECT } } } } },
            team2: { select: { captainId: true, captain: { select: TEAM_USER_SELECT }, members: { select: { user: { select: TEAM_USER_SELECT } } } } },
          },
        })
      : Promise.resolve([]),
  ])

  type RuUser = { id: string; steamId: string; steamUsername: string; steamAvatar: string | null }
  // Map tournamentId → runner-up team users (DRAFT: all members; PREMADE/SOLO: captain only)
  const ruUsersMap = new Map<string, RuUser[]>()
  for (const fm of finalMatches) {
    if (!fm.winnerId) continue
    const ruTeam = fm.winnerId === fm.team1Id ? fm.team2 : fm.team1
    if (!ruTeam) continue
    const t = tournaments.find(t => t.id === fm.tournamentId)
    const users: RuUser[] = t?.format === 'DRAFT'
      ? [ruTeam.captain, ...ruTeam.members.map(m => m.user)].filter(Boolean) as RuUser[]
      : [ruTeam.captain].filter(Boolean) as RuUser[]
    ruUsersMap.set(fm.tournamentId, users)
  }

  // Batch-fetch team info from registrations for PREMADE tournaments
  const premadeIds   = tournaments.filter(t => t.format === 'PREMADE' && t.status === 'COMPLETED').map(t => t.id)
  const medalUserIds = medals.map(m => m.user.id)
  const ruUserIds    = [...ruUsersMap.values()].flatMap(us => us.map((u: any) => u.id))
  const allUserIds   = [...new Set([...medalUserIds, ...ruUserIds])]
  const teamRegs = premadeIds.length && allUserIds.length
    ? await prisma.tournamentRegistration.findMany({
        where: { tournamentId: { in: premadeIds }, userId: { in: allUserIds } },
        select: { tournamentId: true, userId: true, faceitTeamName: true, faceitTeamAvatar: true },
      })
    : []
  // key: `${tournamentId}:${userId}`
  const teamRegMap = new Map(teamRegs.map(r => [`${r.tournamentId}:${r.userId}`, r]))

  // Batch-fetch the current user's registrations so we can flag isRegistered on each card
  const myRegs = req.userId && tournamentIds.length
    ? await prisma.tournamentRegistration.findMany({
        where: { userId: req.userId, tournamentId: { in: tournamentIds }, status: 'CONFIRMED' },
        select: { tournamentId: true },
      })
    : []
  const myTournamentIds = new Set(myRegs.map(r => r.tournamentId))

  // Batch-fetch counts + first 4 participant avatars per tournament (single query, no N+1)
  const [allConfirmedCounts, allWaitlistedCounts, allParticipantRegs] = await Promise.all([
    prisma.tournamentRegistration.groupBy({
      by: ['tournamentId'],
      where: { tournamentId: { in: tournamentIds }, status: 'CONFIRMED' },
      _count: true,
    }),
    prisma.tournamentRegistration.groupBy({
      by: ['tournamentId'],
      where: { tournamentId: { in: tournamentIds }, status: 'WAITLISTED' },
      _count: true,
    }),
    tournamentIds.length
      ? prisma.tournamentRegistration.findMany({
          where: { tournamentId: { in: tournamentIds }, status: 'CONFIRMED' },
          select: {
            tournamentId: true,
            registeredAt: true,
            faceitTeamAvatar: true,
            faceitTeamName: true,
            user: { select: { steamAvatar: true, steamUsername: true } },
          },
          orderBy: { registeredAt: 'asc' },
        })
      : Promise.resolve([]),
  ])

  const confirmedCountMap = new Map(allConfirmedCounts.map(r => [r.tournamentId, r._count]))
  const waitlistedCountMap = new Map(allWaitlistedCounts.map(r => [r.tournamentId, r._count]))

  // Keep only first 10 participants per tournament for avatar display
  const participantsMap = new Map<string, { steamAvatar: string | null; steamUsername: string; faceitTeamAvatar: string | null; faceitTeamName: string | null }[]>()
  for (const reg of allParticipantRegs) {
    const arr = participantsMap.get(reg.tournamentId) ?? []
    if (arr.length < 10) {
      arr.push({ ...reg.user, faceitTeamAvatar: reg.faceitTeamAvatar, faceitTeamName: reg.faceitTeamName })
      participantsMap.set(reg.tournamentId, arr)
    }
  }

  const withCounts = tournaments.map((t) => {
    const confirmedCount  = confirmedCountMap.get(t.id)  ?? 0
    const waitlistedCount = waitlistedCountMap.get(t.id) ?? 0
    const tMedals = medals.filter(m => m.tournamentId === t.id)
    const enrichUser = (u: { id: string; steamId: string; steamUsername: string; steamAvatar: string | null }) => {
      const reg = teamRegMap.get(`${t.id}:${u.id}`)
      return { ...u, faceitTeamName: reg?.faceitTeamName ?? null, faceitTeamAvatar: reg?.faceitTeamAvatar ?? null }
    }
    const winners  = tMedals.filter(m => m.placement === 1).map(m => enrichUser(m.user))
    const runnerUp = (ruUsersMap.get(t.id) ?? []).map(enrichUser)
    const participants = participantsMap.get(t.id) ?? []
    return { ...t, confirmedCount, waitlistedCount, winners, runnerUp, isRegistered: myTournamentIds.has(t.id), participants }
  })

  res.json(withCounts)
})

// GET /api/tournaments/mine — returns tournaments where the logged-in user has a CONFIRMED
// registration and the tournament is in DRAFT or ONGOING status.
// Used by the global banner to alert players when their tournament starts.
tournamentsRouter.get('/mine', requireAuth, async (req: AuthRequest, res: Response) => {
  const regs = await prisma.tournamentRegistration.findMany({
    where: {
      userId: req.userId!,
      status: 'CONFIRMED',
      tournament: { status: { in: ['DRAFT', 'ONGOING'] } },
    },
    include: {
      tournament: { select: { id: true, name: true, status: true, format: true, type: true } },
    },
    orderBy: { registeredAt: 'asc' },
  })
  res.json(regs.map(r => r.tournament))
})

// GET /api/tournaments/users/search?q=  — search users by username (for moderator picker, accessible to admins/organizers)
tournamentsRouter.get('/users/search', requireAuth, async (req: AuthRequest, res: Response) => {
  const dbUser = await prisma.user.findUnique({ where: { id: req.userId! }, select: { canOrganize: true } })
  if (!req.isAdmin && !dbUser?.canOrganize) return res.status(403).json({ error: 'Forbidden' })
  const q = String(req.query.q ?? '').trim()
  if (q.length < 2) return res.json([])
  const users = await prisma.user.findMany({
    where: {
      OR: [
        { steamUsername: { contains: q, mode: 'insensitive' } },
        { faceitNickname: { contains: q, mode: 'insensitive' } },
      ],
    },
    select: { id: true, steamUsername: true, steamAvatar: true, faceitNickname: true, faceitLevel: true },
    take: 8,
    orderBy: { steamUsername: 'asc' },
  })
  res.json(users)
})

// GET /api/tournaments/:id
tournamentsRouter.get('/:id', optionalAuth, async (req: AuthRequest, res: Response) => {
  const tournament = await prisma.tournament.findUnique({
    where: { id: req.params.id },
  })
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })
  if (tournament.testMode && !req.isAdmin) {
    const isAllowed = req.userId && (
      tournament.creatorId === req.userId ||
      (tournament.moderatorIds as string[]).includes(req.userId)
    )
    if (!isAllowed) return res.status(404).json({ error: 'Tournament not found' })
  }

  const [confirmedCount, waitlistedCount, checkedInCount] = await Promise.all([
    prisma.tournamentRegistration.count({ where: { tournamentId: tournament.id, status: 'CONFIRMED' } }),
    prisma.tournamentRegistration.count({ where: { tournamentId: tournament.id, status: 'WAITLISTED' } }),
    prisma.tournamentRegistration.count({ where: { tournamentId: tournament.id, checkedIn: true } }),
  ])

  // Check if current user is registered
  let myRegistration = null as Awaited<ReturnType<typeof prisma.tournamentRegistration.findUnique>>
  if (req.userId) {
    myRegistration = await prisma.tournamentRegistration.findUnique({
      where: { userId_tournamentId: { userId: req.userId, tournamentId: tournament.id } },
    })
  }

  const registrations = await prisma.tournamentRegistration.findMany({
    where: { tournamentId: tournament.id },
    include: { user: { select: PLAYER_SELECT } },
    orderBy: [{ status: 'asc' }, { registeredAt: 'asc' }],
  })

  // Include winner/runner-up data for completed tournaments
  let winners: { steamId: string; steamUsername: string; steamAvatar: string | null; faceitLevel: number | null }[] = []
  let runnerUp: { steamId: string; steamUsername: string; steamAvatar: string | null; faceitLevel: number | null }[] = []
  // Actual prizes paid — read from CoinTransactions because prizePool is zeroed after distribution
  let actualPrizeWinner = 0
  let actualPrizeRunnerUp = 0
  let actualPrizeCreator = 0

  if (tournament.status === 'COMPLETED') {
    const USER_SEL = { steamId: true, steamUsername: true, steamAvatar: true, faceitLevel: true }
    const [medals, finalMatch] = await Promise.all([
      prisma.medal.findMany({
        where: { tournamentId: tournament.id },
        include: { user: { select: USER_SEL } },
      }),
      prisma.match.findFirst({
        where: { tournamentId: tournament.id, phase: { in: ['FINAL', 'GRAND_FINAL'] }, status: 'COMPLETED' },
        select: {
          team1Id: true, team2Id: true, winnerId: true,
          team1: { select: { captain: { select: USER_SEL }, members: { select: { user: { select: USER_SEL } } } } },
          team2: { select: { captain: { select: USER_SEL }, members: { select: { user: { select: USER_SEL } } } } },
        },
      }),
    ])
    winners = medals.filter(m => m.placement === 1).map(m => m.user)

    // Derive runner-up from the final match (loser team) instead of medals
    if (finalMatch?.winnerId) {
      const ruTeam = finalMatch.winnerId === finalMatch.team1Id ? finalMatch.team2 : finalMatch.team1
      if (ruTeam) {
        runnerUp = tournament.format === 'DRAFT'
          ? [ruTeam.captain, ...ruTeam.members.map(m => m.user)].filter(Boolean) as typeof runnerUp
          : [ruTeam.captain].filter(Boolean) as typeof runnerUp
      }
    }

    // Read actual amounts from the coin transactions created at close time
    const [championTx, runnerUpTx, creatorTx] = await Promise.all([
      prisma.coinTransaction.findFirst({
        where: { tournamentId: tournament.id, type: 'TOURNAMENT_PRIZE_CHAMPION' },
        select: { amount: true },
      }),
      prisma.coinTransaction.findFirst({
        where: { tournamentId: tournament.id, type: 'TOURNAMENT_PRIZE_RUNNER_UP' },
        select: { amount: true },
      }),
      prisma.coinTransaction.findFirst({
        where: { tournamentId: tournament.id, type: 'TOURNAMENT_PRIZE_CREATOR' },
        select: { amount: true },
      }),
    ])
    actualPrizeWinner   = championTx?.amount  ?? 0
    actualPrizeRunnerUp = runnerUpTx?.amount  ?? 0
    actualPrizeCreator  = creatorTx?.amount   ?? 0
  }

  res.json({ ...tournament, confirmedCount, waitlistedCount, checkedInCount, myRegistration, registrations, winners, runnerUp, actualPrizeWinner, actualPrizeRunnerUp, actualPrizeCreator })
})

// Check-in closes 1 min before scheduledStartAt.
// The open time adds that buffer so the window the user configured is preserved.
// e.g. "30 min before" → opens 31 min before start, closes 1 min before start = 30 min window.
// The window is split in half: first half = CONFIRMED only, second half = CONFIRMED + WAITLISTED.
const CHECKIN_CLOSE_BUFFER_MIN = 1

function computeCheckInOpenAt(scheduledStartAt: string | null | undefined, checkInMinutesBefore: number | null | undefined): Date | null {
  if (!scheduledStartAt || !checkInMinutesBefore) return null
  const start = new Date(scheduledStartAt)
  return new Date(start.getTime() - (checkInMinutesBefore + CHECKIN_CLOSE_BUFFER_MIN) * 60 * 1000)
}

function computeCheckInCloseAt(scheduledStartAt: Date | string | null | undefined): Date | null {
  if (!scheduledStartAt) return null
  return new Date(new Date(scheduledStartAt).getTime() - CHECKIN_CLOSE_BUFFER_MIN * 60 * 1000)
}

// POST /api/tournaments — create [ADMIN or ORGANIZER]
tournamentsRouter.post('/', requireAuth, async (req: AuthRequest, res: Response) => {
  // Global admin can always create; organizers need the canOrganize flag
  const dbUser = await prisma.user.findUnique({ where: { id: req.userId! }, select: { canOrganize: true, coins: true } })
  if (!req.isAdmin && !dbUser?.canOrganize) return res.status(403).json({ error: 'Forbidden' })

  const {
    name, format, type, minPlayers, maxPlayers, coinsWinner, coinsRunnerUp,
    entryFee, creatorPct, championPct, runnerUpPct,
    formatGroupStage, formatElimination, formatSemiFinal, formatFinal,
    registrationDeadline, swissWinsToAdvance, swissLossesToEliminate,
    swissFormatRegular, swissFormatDeciding, trophyImageUrl,
    scheduledStartAt, checkInMinutesBefore, elimStyle,
    bannerImageUrl, description, rules,
  } = req.body

  const isSolo = format === 'SOLO'
  const isSwiss = type === 'SWISS'
  const isPaid = Number(entryFee) > 0
  const useFixedPrizes = Boolean(req.body.useFixedPrizes)

  if (!name || !type || !minPlayers) {
    return res.status(400).json({ error: 'Missing required fields' })
  }
  if (!isPaid && !useFixedPrizes && (!coinsWinner && coinsWinner !== 0 || !coinsRunnerUp && coinsRunnerUp !== 0)) {
    return res.status(400).json({ error: 'Missing required fields' })
  }

  // Paid tournament validations
  if (isPaid) {
    const fee = Number(entryFee)
    if (fee < 1000) return res.status(400).json({ error: 'Entry fee must be at least 1,000 coins' })
    if (!useFixedPrizes) {
      // Dynamic prize pool: percentages must sum to 90
      const cPct = Number(creatorPct ?? 0)
      const chPct = Number(championPct ?? 0)
      const ruPct = Number(runnerUpPct ?? 0)
      if (cPct + chPct + ruPct !== 90) return res.status(400).json({ error: 'Los porcentajes deben sumar 90 (la plataforma retiene el 10% restante).' })
      if (cPct < 0 || chPct < 0 || ruPct < 0) return res.status(400).json({ error: 'Percentages cannot be negative' })
    }
  }

  // Resolve coin prizes:
  // - paid + dynamic pool (%): no fixed coin prizes
  // - paid + fixed prizes OR free: use coinsWinner/coinsRunnerUp as provided
  const resolvedCoinsWinner = (isPaid && !useFixedPrizes) ? 0 : Number(coinsWinner ?? 0)
  const resolvedCoinsRunnerUp = (isPaid && !useFixedPrizes) ? 0 : Number(coinsRunnerUp ?? 0)

  // Escrow from organizer balance only for non-admin free tournaments with coin prizes
  const escrowAmount = !isPaid && !req.isAdmin ? resolvedCoinsWinner + resolvedCoinsRunnerUp : 0

  if (escrowAmount > 0) {
    if ((dbUser?.coins ?? 0) < escrowAmount) {
      return res.status(400).json({ error: `Saldo insuficiente. Necesitás ${escrowAmount.toLocaleString()} coins para cubrir el prize pool.` })
    }
  }

  const checkInOpenAt = computeCheckInOpenAt(scheduledStartAt, checkInMinutesBefore)
  const resolvedType = isSolo ? 'DIRECT_ELIMINATION' : type

  // Create tournament (+ escrow in a transaction if needed)
  const tournament = await prisma.$transaction(async (tx) => {
    const t = await tx.tournament.create({
      data: {
        name,
        bannerImageUrl: bannerImageUrl?.trim() || null,
        description: description?.trim() || null,
        rules: rules?.trim() || null,
        trophyImageUrl: trophyImageUrl?.trim() || null,
        format: format || 'DRAFT',
        type: resolvedType,
        minPlayers,
        maxPlayers: maxPlayers ? Number(maxPlayers) : null,
        coinsWinner: resolvedCoinsWinner,
        coinsRunnerUp: resolvedCoinsRunnerUp,
        entryFee: isPaid ? Number(entryFee) : 0,
        prizePool: escrowAmount,
        creatorPct: isPaid ? Number(creatorPct ?? 0) : 0,
        championPct: isPaid ? Number(championPct ?? 0) : 0,
        runnerUpPct: isPaid ? Number(runnerUpPct ?? 0) : 0,
        formatGroupStage: formatGroupStage || null,
        formatElimination: formatElimination || null,
        formatSemiFinal: formatSemiFinal || 'BO1',
        formatFinal: formatFinal || 'BO1',
        swissWinsToAdvance: swissWinsToAdvance ?? 3,
        swissLossesToEliminate: swissLossesToEliminate ?? 3,
        swissFormatRegular: swissFormatRegular || 'BO1',
        swissFormatDeciding: swissFormatDeciding || 'BO3',
        elimStyle: 'SINGLE',
        registrationDeadline: registrationDeadline ? new Date(registrationDeadline) : null,
        scheduledStartAt: scheduledStartAt ? new Date(scheduledStartAt) : null,
        checkInMinutesBefore: checkInMinutesBefore ? Number(checkInMinutesBefore) : null,
        checkInOpenAt,
        discordWebhookUrl: (req.body.discordWebhookUrl as string)?.trim() || null,
        faceitHubUrl: (req.body.faceitHubUrl as string)?.trim() || null,
        hubQueueIds: Array.isArray(req.body.hubQueueIds) ? req.body.hubQueueIds.filter(Boolean) : [],
        moderatorIds: Array.isArray(req.body.moderatorIds) ? req.body.moderatorIds.filter(Boolean) : [],
        discordUrl: (req.body.discordUrl as string)?.trim() || null,
        minFaceitLevel: req.body.minFaceitLevel != null ? Number(req.body.minFaceitLevel) || null : null,
        maxFaceitLevel: req.body.maxFaceitLevel != null ? Number(req.body.maxFaceitLevel) || null : null,
        isOfficial: req.isAdmin ? Boolean(req.body.isOfficial) : false,
        testMode: req.isAdmin ? Boolean(req.body.testMode) : false,
        useFixedPrizes,
        status: 'UPCOMING',
        creatorId: req.userId!,
      },
    })

    if (escrowAmount > 0) {
      const updatedUser = await tx.user.update({
        where: { id: req.userId! },
        data: { coins: { decrement: escrowAmount } },
        select: { coins: true },
      })
      await tx.coinTransaction.create({
        data: {
          userId: req.userId!,
          type: 'TOURNAMENT_ESCROW_HOLD',
          amount: -escrowAmount,   // negative = deduction from wallet
          balance: updatedUser.coins,
          description: `Prize pool en escrow — ${name}`,
          tournamentId: t.id,
        },
      })
    }

    return t
  })

  // Discord: full announcement + scheduled event on creation
  {
    const t: TournamentFullForNotify & { scheduledStartAt: Date | null } = {
      id: tournament.id, name: tournament.name, format: tournament.format, type: tournament.type,
      maxPlayers: tournament.maxPlayers, entryFee: tournament.entryFee, prizePool: tournament.prizePool,
      discordWebhookUrl: tournament.discordWebhookUrl,
      testMode: tournament.testMode,
      minPlayers: tournament.minPlayers, coinsWinner: tournament.coinsWinner, coinsRunnerUp: tournament.coinsRunnerUp,
      description: tournament.description, rules: tournament.rules,
      bannerImageUrl: tournament.bannerImageUrl, trophyImageUrl: tournament.trophyImageUrl,
      formatGroupStage: tournament.formatGroupStage, formatElimination: tournament.formatElimination,
      formatSemiFinal: tournament.formatSemiFinal, formatFinal: tournament.formatFinal,
      registrationDeadline: tournament.registrationDeadline,
      scheduledStartAt: tournament.scheduledStartAt,
    }
    void notifyTournamentAnnounced(t)
    void createDiscordEvent(t)
  }

  res.status(201).json(tournament)
})

// PUT /api/tournaments/:id — update [ADMIN or CREATOR]
tournamentsRouter.put('/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return
  const tournament = await prisma.tournament.findUnique({ where: { id: req.params.id } })
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })

  const { scheduledStartAt, checkInMinutesBefore, minFaceitLevel: rawMinLevel, maxFaceitLevel: rawMaxLevel, sponsors: rawSponsors, ...rest } = req.body

  // Recompute checkInOpenAt if either anchor field changes
  const newScheduledStartAt = scheduledStartAt !== undefined ? scheduledStartAt : tournament.scheduledStartAt?.toISOString()
  const newCheckInMinutes = checkInMinutesBefore !== undefined ? checkInMinutesBefore : tournament.checkInMinutesBefore
  const checkInOpenAt = computeCheckInOpenAt(newScheduledStartAt, newCheckInMinutes)

  // Strip isOfficial/testMode from rest if not admin — organizers can't set these
  const { isOfficial: rawIsOfficial, testMode: rawTestMode, ...restSafe } = rest as any
  const officialUpdate = req.isAdmin && rawIsOfficial !== undefined ? { isOfficial: Boolean(rawIsOfficial) } : {}
  const testModeUpdate = req.isAdmin && rawTestMode !== undefined ? { testMode: Boolean(rawTestMode) } : {}

  const updated = await prisma.tournament.update({
    where: { id: req.params.id },
    data: {
      ...restSafe,
      ...officialUpdate,
      ...testModeUpdate,
      ...(scheduledStartAt !== undefined && { scheduledStartAt: scheduledStartAt ? new Date(scheduledStartAt) : null }),
      ...(checkInMinutesBefore !== undefined && { checkInMinutesBefore: checkInMinutesBefore ? Number(checkInMinutesBefore) : null }),
      ...(rawMinLevel !== undefined && { minFaceitLevel: rawMinLevel != null ? Number(rawMinLevel) || null : null }),
      ...(rawMaxLevel !== undefined && { maxFaceitLevel: rawMaxLevel != null ? Number(rawMaxLevel) || null : null }),
      ...(rawSponsors !== undefined && { sponsors: parseSponsors(rawSponsors) }),
      checkInOpenAt,
    },
  })

  // Discord: announce when registration opens
  if (rest.status === 'REGISTRATION_OPEN' && tournament.status !== 'REGISTRATION_OPEN') {
    const t: TournamentForNotify = { id: updated.id, name: updated.name, format: updated.format, type: updated.type, maxPlayers: updated.maxPlayers, entryFee: updated.entryFee, prizePool: updated.prizePool, discordWebhookUrl: updated.discordWebhookUrl, testMode: updated.testMode }
    void notifyTournamentOpen(t)
    void announceNewTournament(t)
  }

  res.json(updated)
})

// POST /api/tournaments/:id/clone — duplicate tournament + copy registrations [ADMIN or CREATOR]
// Creates a test-mode copy with entryFee=0, status=UPCOMING, and all CONFIRMED
// registrations pre-loaded as CONFIRMED without charging coins.
tournamentsRouter.post('/:id/clone', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return

  const src = await prisma.tournament.findUnique({
    where: { id: req.params.id },
    include: {
      registrations: {
        where: { status: 'CONFIRMED' },
        select: {
          userId: true,
          faceitTeamId: true,
          faceitTeamName: true,
          faceitTeamAvatar: true,
          seed: true,
        },
      },
    },
  })
  if (!src) return res.status(404).json({ error: 'Tournament not found' })

  // Strip runtime/financial fields — carry over configuration only
  const clone = await prisma.tournament.create({
    data: {
      creatorId:              src.creatorId,
      name:                   `${src.name} (Copia)`,
      description:            src.description,
      rules:                  src.rules,
      bannerImageUrl:         src.bannerImageUrl,
      trophyImageUrl:         src.trophyImageUrl,
      format:                 src.format,
      type:                   src.type,
      status:                 'UPCOMING',
      testMode:               true,   // always hidden until manually opened
      isOfficial:             false,
      maxPlayers:             src.maxPlayers,
      minPlayers:             src.minPlayers,
      entryFee:               0,      // never charge coins for a backup
      prizePool:              0,
      coinsWinner:            0,
      coinsRunnerUp:          0,
      useFixedPrizes:         false,
      creatorPct:             src.creatorPct,
      championPct:            src.championPct,
      runnerUpPct:            src.runnerUpPct,
      minFaceitLevel:         src.minFaceitLevel,
      maxFaceitLevel:         src.maxFaceitLevel,
      scheduledStartAt:       src.scheduledStartAt,
      checkInMinutesBefore:   src.checkInMinutesBefore,
      checkInOpenAt:          src.checkInOpenAt,
      discordWebhookUrl:      null,   // don't spam discord channels
      faceitHubUrl:           src.faceitHubUrl,
      discordUrl:             src.discordUrl,
      hubQueueIds:            src.hubQueueIds,
      moderatorIds:           src.moderatorIds,
      formatGroupStage:       src.formatGroupStage,
      formatElimination:      src.formatElimination,
      formatSemiFinal:        src.formatSemiFinal,
      formatFinal:            src.formatFinal,
    },
  })

  // Copy all confirmed registrations without touching coins
  if (src.registrations.length > 0) {
    await prisma.tournamentRegistration.createMany({
      data: src.registrations.map(r => ({
        tournamentId:     clone.id,
        userId:           r.userId,
        status:           'CONFIRMED' as const,
        checkedIn:        false,
        faceitTeamId:     r.faceitTeamId,
        faceitTeamName:   r.faceitTeamName,
        faceitTeamAvatar: r.faceitTeamAvatar,
        seed:             r.seed,
      })),
      skipDuplicates: true,
    })
  }

  res.json({ id: clone.id, name: clone.name, registrationsCopied: src.registrations.length })
})

// POST /api/tournaments/:id/start — generate bracket for SOLO tournaments [ADMIN or CREATOR]
tournamentsRouter.post('/:id/start', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return
  const tournament = await prisma.tournament.findUnique({ where: { id: req.params.id } })
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })
  if (tournament.format !== 'SOLO') return res.status(400).json({ error: 'Only SOLO tournaments use this endpoint' })
  if (tournament.status !== 'REGISTRATION_OPEN') return res.status(400).json({ error: 'Tournament must be in REGISTRATION_OPEN status' })

  const hasCheckIn = !!tournament.checkInMinutesBefore

  const registrations = await prisma.tournamentRegistration.findMany({
    where: {
      tournamentId: tournament.id,
      status: 'CONFIRMED',
      // If check-in is configured, only include players who completed it
      ...(hasCheckIn ? { checkedIn: true } : {}),
    },
    include: { user: { select: { id: true, faceitElo: true, faceitNickname: true, steamUsername: true } } },
    orderBy: { registeredAt: 'asc' },
  })

  if (registrations.length < 2) {
    const reason = hasCheckIn
      ? 'Need at least 2 players who completed check-in'
      : 'Need at least 2 confirmed players to generate a bracket'
    return res.status(400).json({ error: reason })
  }

  // Seed by faceitElo DESC (highest ELO = seed 1); ties broken by registration order
  registrations.sort((a, b) => (b.user.faceitElo ?? 0) - (a.user.faceitElo ?? 0))

  // Create one DraftTeam per player (captain only, no members)
  const teams = await prisma.$transaction(
    registrations.map((reg, i) =>
      prisma.draftTeam.create({
        data: {
          tournamentId: tournament.id,
          teamNumber: i + 1,
          captainId: reg.userId,
          name: reg.user.faceitNickname ?? reg.user.steamUsername,
        },
      })
    )
  )

  // Generate elimination bracket — byes are created automatically for non-power-of-2 counts
  await generateEliminationFromPool(tournament, teams, 0)

  await prisma.tournament.update({
    where: { id: tournament.id },
    data: { status: 'ONGOING', startedAt: new Date() },
  })

  // Refund all WAITLISTED players — they paid at registration but didn't get a confirmed spot
  if (tournament.entryFee > 0) {
    const waitlisted = await prisma.tournamentRegistration.findMany({
      where: { tournamentId: tournament.id, status: 'WAITLISTED' },
      select: { id: true, userId: true },
    })
    if (waitlisted.length > 0) {
      await prisma.$transaction(async (tx) => {
        for (const reg of waitlisted) {
          const updatedUser = await tx.user.update({
            where: { id: reg.userId },
            data: { coins: { increment: tournament.entryFee } },
            select: { coins: true },
          })
          await tx.coinTransaction.create({
            data: {
              userId: reg.userId,
              type: 'TOURNAMENT_ENTRY_REFUND',
              amount: tournament.entryFee,
              balance: updatedUser.coins,
              description: `Reembolso lista de espera — ${tournament.name}`,
              tournamentId: tournament.id,
            },
          })
        }
      })
    }
  }

  const io = getSocketServer()
  io.to(`tournament:${tournament.id}`).emit('tournament:started', { tournamentId: tournament.id })

  res.json({ ok: true, teamsCreated: teams.length })
})

// POST /api/tournaments/:id/register
tournamentsRouter.post('/:id/register', requireAuth, async (req: AuthRequest, res: Response) => {
  const tournament = await prisma.tournament.findUnique({ where: { id: req.params.id } })
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })

  if (tournament.status !== 'UPCOMING' && tournament.status !== 'REGISTRATION_OPEN') {
    return res.status(400).json({ error: 'Registration is closed for this tournament' })
  }

  const registrant = await prisma.user.findUnique({
    where: { id: req.userId! },
    select: { faceitId: true, faceitHubMember: true, faceitMatchesPlayed: true, faceitLevel: true, faceitStats: true },
  })
  if (!registrant?.faceitId)
    return res.status(403).json({ error: 'No se encontró tu cuenta de FACEIT. Visitá tu perfil y hacé click en "Sincronizar FACEIT" para intentar de nuevo.' })
  if (!registrant?.faceitHubMember)
    return res.status(403).json({ error: 'Primero uníte al HUB oficial de FACEIT para poder inscribirte.' })
  const registrantMatches = registrant.faceitMatchesPlayed
    ?? (registrant.faceitStats ? parseInt(String((registrant.faceitStats as Record<string, unknown>)['Matches'] ?? '0')) || 0 : 0)
  if (registrantMatches < 250)
    return res.status(403).json({ error: `Necesitás al menos 250 partidas en FACEIT para inscribirte. Tenés ${registrantMatches}.` })
  if (tournament.minFaceitLevel && (registrant.faceitLevel ?? 0) < tournament.minFaceitLevel)
    return res.status(403).json({ error: `Este torneo requiere nivel FACEIT ${tournament.minFaceitLevel} o superior. Tu nivel actual es ${registrant.faceitLevel ?? 0}.` })
  if (tournament.maxFaceitLevel && (registrant.faceitLevel ?? 0) > tournament.maxFaceitLevel)
    return res.status(403).json({ error: `Este torneo es solo para jugadores hasta nivel FACEIT ${tournament.maxFaceitLevel}. Tu nivel actual es ${registrant.faceitLevel ?? 0}.` })

  const existing = await prisma.tournamentRegistration.findUnique({
    where: { userId_tournamentId: { userId: req.userId!, tournamentId: req.params.id } },
  })
  if (existing) return res.status(409).json({ error: 'Already registered' })

  // Para torneos premade, requerir selección de equipo FACEIT
  const { faceitTeamId, faceitTeamName, faceitTeamAvatar } = req.body
  if (tournament.format === 'PREMADE' && (!faceitTeamId || !faceitTeamName)) {
    return res.status(400).json({ error: 'Debes seleccionar un equipo de FACEIT para inscribirte' })
  }

  // Calcular ELO promedio del equipo (no bloqueante, puede quedar null si falla)
  let faceitTeamAvgElo: number | null = null
  if (tournament.format === 'PREMADE' && faceitTeamId) {
    const captain = await prisma.user.findUnique({
      where: { id: req.userId! },
      select: { faceitId: true },
    })
    if (captain?.faceitId) {
      faceitTeamAvgElo = await faceitService.getTeamAvgElo(captain.faceitId, faceitTeamId)
    }
  }

  const isPaid = tournament.entryFee > 0

  // Pre-flight balance check (fast path — avoids entering the transaction unnecessarily)
  if (isPaid) {
    const player = await prisma.user.findUnique({ where: { id: req.userId! }, select: { coins: true } })
    if ((player?.coins ?? 0) < tournament.entryFee) {
      return res.status(400).json({ error: `Saldo insuficiente. Necesitás ${tournament.entryFee.toLocaleString()} coins para inscribirte.` })
    }
  }

  // Use a tagged error to bubble client-visible messages out of the transaction
  class ClientError extends Error { constructor(public clientMessage: string) { super(clientMessage) } }

  let registration: Awaited<ReturnType<typeof prisma.tournamentRegistration.findUniqueOrThrow>>
  try {
    registration = await prisma.$transaction(async (tx) => {
      // Re-check confirmed count INSIDE the transaction to prevent race conditions
      // where two concurrent requests both read the same count before either writes.
      const confirmedCount = await tx.tournamentRegistration.count({
        where: { tournamentId: req.params.id, status: 'CONFIRMED' },
      })
      const isFull = tournament.maxPlayers !== null && confirmedCount >= tournament.maxPlayers

      const regStatus = isFull ? 'WAITLISTED' : 'CONFIRMED'

      if (isPaid) {
        // Charge coins for both CONFIRMED and WAITLISTED.
        // WAITLISTED coins are held and will be refunded if they don't get a confirmed spot.
        // Prize pool only grows when the player is CONFIRMED (not on waitlist).
        const updatedPlayer = await tx.user.update({
          where: { id: req.userId! },
          data: { coins: { decrement: tournament.entryFee } },
          select: { coins: true },
        })
        await tx.coinTransaction.create({
          data: {
            userId: req.userId!,
            type: 'TOURNAMENT_ENTRY_FEE',
            amount: -tournament.entryFee,
            balance: updatedPlayer.coins,
            description: isFull
              ? `Fee de entrada (lista de espera) — ${tournament.name}`
              : `Fee de entrada — ${tournament.name}`,
            tournamentId: tournament.id,
          },
        })
        if (!isFull) {
          // Only add to prize pool when confirmed spot is granted immediately.
          await tx.tournament.update({
            where: { id: tournament.id },
            data: { prizePool: { increment: tournament.entryFee } },
          })
        }
      }

      return tx.tournamentRegistration.create({
        data: {
          userId: req.userId!,
          tournamentId: req.params.id,
          status: regStatus,
          faceitTeamId: faceitTeamId ?? null,
          faceitTeamName: faceitTeamName ?? null,
          faceitTeamAvatar: faceitTeamAvatar ?? null,
          faceitTeamAvgElo,
        },
        include: { user: { select: PLAYER_SELECT } },
      })
    })
  } catch (err) {
    if (err instanceof ClientError) return res.status(400).json({ error: err.clientMessage })
    throw err
  }

  // Discord notifications on new registration (confirmed or waitlisted)
  const isWaitlistedReg = registration.status === 'WAITLISTED'
  if ((registration.status === 'CONFIRMED' || isWaitlistedReg) && tournament.discordWebhookUrl) {
    const [confirmedCount, waitlistedCount] = await Promise.all([
      prisma.tournamentRegistration.count({ where: { tournamentId: req.params.id, status: 'CONFIRMED' } }),
      prisma.tournamentRegistration.count({ where: { tournamentId: req.params.id, status: 'WAITLISTED' } }),
    ])
    const t: TournamentForNotify = { id: tournament.id, name: tournament.name, format: tournament.format, type: tournament.type, maxPlayers: tournament.maxPlayers, entryFee: tournament.entryFee, prizePool: tournament.prizePool, discordWebhookUrl: tournament.discordWebhookUrl, testMode: tournament.testMode }
    if (!registration.discordNotified) {
      await prisma.tournamentRegistration.update({
        where: { id: registration.id },
        data: { discordNotified: true },
      })
      const registrant = await prisma.user.findUnique({ where: { id: req.userId! }, select: { steamUsername: true, faceitNickname: true } })
      const playerName = registrant?.faceitNickname || registrant?.steamUsername || 'Un jugador'
      void notifyNewRegistration(t, playerName, confirmedCount, isWaitlistedReg, waitlistedCount)
    }

    // Notify almost full only the first time the 80 % threshold is crossed
    if (!isWaitlistedReg && tournament.maxPlayers !== null) {
      const prevCount = confirmedCount - 1
      const crossedThreshold = prevCount / tournament.maxPlayers < 0.8 && confirmedCount / tournament.maxPlayers >= 0.8
      if (crossedThreshold) void notifyAlmostFull(t, confirmedCount)
    }
  } else if (registration.status === 'CONFIRMED' && tournament.maxPlayers !== null) {
    // No tournament webhook — still check almost full for platform fallback
    const confirmedCount = await prisma.tournamentRegistration.count({
      where: { tournamentId: req.params.id, status: 'CONFIRMED' },
    })
    const prevCount = confirmedCount - 1
    const crossedThreshold = prevCount / tournament.maxPlayers < 0.8 && confirmedCount / tournament.maxPlayers >= 0.8
    if (crossedThreshold) {
      const t: TournamentForNotify = { id: tournament.id, name: tournament.name, format: tournament.format, type: tournament.type, maxPlayers: tournament.maxPlayers, entryFee: tournament.entryFee, prizePool: tournament.prizePool, discordWebhookUrl: tournament.discordWebhookUrl, testMode: tournament.testMode }
      void notifyAlmostFull(t, confirmedCount)
    }
  }

  // Auto-remove "Buscando Team" interest if user registers with a team
  await prisma.tournamentInterest.deleteMany({
    where: { tournamentId: req.params.id, userId: req.userId! },
  }).catch(() => { /* ignore */ })

  res.status(201).json(registration)
})

// DELETE /api/tournaments/:id/register
tournamentsRouter.delete('/:id/register', requireAuth, async (req: AuthRequest, res: Response) => {
  const tournament = await prisma.tournament.findUnique({ where: { id: req.params.id } })
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })

  const registration = await prisma.tournamentRegistration.findUnique({
    where: { userId_tournamentId: { userId: req.userId!, tournamentId: req.params.id } },
  })
  if (!registration) return res.status(404).json({ error: 'Not registered' })

  // Once a player has checked in they cannot unregister — their spot is locked
  if (registration.checkedIn) {
    return res.status(400).json({ error: 'Ya realizaste el check-in. No es posible desinscribirse una vez confirmada la asistencia.' })
  }

  // All paid players can only cancel while REGISTRATION_OPEN (everyone paid at registration)
  if (tournament.entryFee > 0 && tournament.status !== 'REGISTRATION_OPEN') {
    return res.status(400).json({ error: 'No es posible desinscribirse de un torneo de pago que ya no está en inscripción abierta.' })
  }

  await prisma.$transaction(async (tx) => {
    // No refund if admin covered the entry fee
    if (tournament.entryFee > 0 && !registration.coveredByAdmin) {
      const updatedPlayer = await tx.user.update({
        where: { id: req.userId! },
        data: { coins: { increment: tournament.entryFee } },
        select: { coins: true },
      })
      await tx.coinTransaction.create({
        data: {
          userId: req.userId!,
          type: 'TOURNAMENT_ENTRY_REFUND',
          amount: tournament.entryFee,
          balance: updatedPlayer.coins,
          description: `Reembolso fee de entrada — ${tournament.name}`,
          tournamentId: tournament.id,
        },
      })
      // Only decrement prizePool for CONFIRMED players — WAITLISTED never contributed to it
      if (registration.status === 'CONFIRMED') {
        await tx.tournament.update({
          where: { id: tournament.id },
          data: { prizePool: { decrement: tournament.entryFee } },
        })
      }
    } else if (tournament.entryFee > 0 && registration.coveredByAdmin && registration.status === 'CONFIRMED') {
      // Admin covered — still decrement prizePool (no coin refund to user)
      await tx.tournament.update({
        where: { id: tournament.id },
        data: { prizePool: { decrement: tournament.entryFee } },
      })
    }

    await tx.tournamentRegistration.delete({ where: { id: registration.id } })

    // Promote first waitlisted to confirmed
    if (registration.status === 'CONFIRMED') {
      const firstWaitlisted = await tx.tournamentRegistration.findFirst({
        where: { tournamentId: req.params.id, status: 'WAITLISTED' },
        orderBy: { registeredAt: 'asc' },
      })
      if (firstWaitlisted) {
        await tx.tournamentRegistration.update({
          where: { id: firstWaitlisted.id },
          data: { status: 'CONFIRMED' },
        })
        // The promoted player already paid at registration — add their fee to prizePool now
        if (tournament.entryFee > 0) {
          await tx.tournament.update({
            where: { id: tournament.id },
            data: { prizePool: { increment: tournament.entryFee } },
          })
        }
      }
    }
  })

  res.json({ ok: true })
})

// DELETE /api/tournaments/:id/registrations/:registrationId [ADMIN or CREATOR]
tournamentsRouter.delete('/:id/registrations/:registrationId', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return
  const tournament = await prisma.tournament.findUnique({ where: { id: req.params.id } })
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })

  const registration = await prisma.tournamentRegistration.findUnique({
    where: { id: req.params.registrationId },
  })
  if (!registration || registration.tournamentId !== req.params.id) {
    return res.status(404).json({ error: 'Registration not found' })
  }

  await prisma.$transaction(async (tx) => {
    // No refund to user if admin covered the entry fee
    if (tournament.entryFee > 0 && !registration.coveredByAdmin) {
      const updatedPlayer = await tx.user.update({
        where: { id: registration.userId },
        data: { coins: { increment: tournament.entryFee } },
        select: { coins: true },
      })
      await tx.coinTransaction.create({
        data: {
          userId: registration.userId,
          type: 'TOURNAMENT_ENTRY_REFUND',
          amount: tournament.entryFee,
          balance: updatedPlayer.coins,
          description: `Reembolso fee (baja por organizador) — ${tournament.name}`,
          tournamentId: tournament.id,
        },
      })
    }
    // Always decrement prizePool for CONFIRMED removals
    if (tournament.entryFee > 0 && registration.status === 'CONFIRMED') {
      await tx.tournament.update({
        where: { id: tournament.id },
        data: { prizePool: { decrement: tournament.entryFee } },
      })
    }

    await tx.tournamentRegistration.delete({ where: { id: registration.id } })

    // Promote first waitlisted to confirmed
    if (registration.status === 'CONFIRMED') {
      const firstWaitlisted = await tx.tournamentRegistration.findFirst({
        where: { tournamentId: req.params.id, status: 'WAITLISTED' },
        orderBy: { registeredAt: 'asc' },
      })
      if (firstWaitlisted) {
        await tx.tournamentRegistration.update({
          where: { id: firstWaitlisted.id },
          data: { status: 'CONFIRMED' },
        })
        // The promoted player already paid at registration — add their fee to prizePool now
        if (tournament.entryFee > 0) {
          await tx.tournament.update({
            where: { id: tournament.id },
            data: { prizePool: { increment: tournament.entryFee } },
          })
        }
      }
    }
  })

  res.json({ ok: true })
})

// PATCH /api/tournaments/:id/registrations/seeds [ADMIN]
// Bulk-set seeds for PREMADE GROUP_STAGE registrations.
// Body: { seeds: { registrationId: string, seed: number | null }[] }
tournamentsRouter.patch('/:id/registrations/seeds', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.isAdmin) return res.status(403).json({ error: 'Solo admins pueden asignar seeds' })

  const tournament = await prisma.tournament.findUnique({
    where: { id: req.params.id },
    select: { format: true, type: true },
  })
  if (!tournament) return res.status(404).json({ error: 'Torneo no encontrado' })
  if (tournament.format !== 'PREMADE') return res.status(400).json({ error: 'El seeding solo aplica a torneos PREMADE' })
  if (tournament.type !== 'GROUP_STAGE') return res.status(400).json({ error: 'El seeding solo aplica a torneos de fase de grupos' })

  const { seeds } = req.body as { seeds: { registrationId: string; seed: number | null }[] }
  if (!Array.isArray(seeds)) return res.status(400).json({ error: 'Se requiere un array de seeds' })

  // Validate: no duplicate seed numbers (ignoring nulls)
  const nonNullSeeds = seeds.filter(s => s.seed != null).map(s => s.seed as number)
  if (new Set(nonNullSeeds).size !== nonNullSeeds.length) {
    return res.status(400).json({ error: 'No puede haber dos equipos con el mismo número de seed' })
  }

  await prisma.$transaction(
    seeds.map(({ registrationId, seed }) =>
      prisma.tournamentRegistration.update({
        where: { id: registrationId },
        data: { seed: seed ?? null },
      })
    )
  )

  res.json({ ok: true })
})

// PATCH /api/tournaments/:id/registrations/:registrationId/change-team [ADMIN or CREATOR]
// Swaps the FACEIT team on an existing PREMADE registration. No coin movement.
tournamentsRouter.patch('/:id/registrations/:registrationId/change-team', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return

  const { faceitTeamId, faceitTeamName, faceitTeamAvatar } = req.body as {
    faceitTeamId: string; faceitTeamName: string; faceitTeamAvatar?: string | null
  }
  if (!faceitTeamId || !faceitTeamName) return res.status(400).json({ error: 'faceitTeamId and faceitTeamName required' })

  const [tournament, registration] = await Promise.all([
    prisma.tournament.findUnique({ where: { id: req.params.id }, select: { id: true, status: true, format: true } }),
    prisma.tournamentRegistration.findUnique({ where: { id: req.params.registrationId }, select: { id: true, tournamentId: true, userId: true } }),
  ])
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })
  if (!registration || registration.tournamentId !== req.params.id) return res.status(404).json({ error: 'Registration not found' })
  if (tournament.format !== 'PREMADE') return res.status(400).json({ error: 'Solo disponible para torneos PREMADE' })
  if (tournament.status === 'ONGOING' || tournament.status === 'COMPLETED') {
    return res.status(400).json({ error: 'No se puede cambiar el equipo una vez iniciado el torneo' })
  }

  // Recalculate avg ELO for the new team
  const captain = await prisma.user.findUnique({ where: { id: registration.userId }, select: { faceitId: true } })
  let faceitTeamAvgElo: number | null = null
  if (captain?.faceitId) {
    faceitTeamAvgElo = await faceitService.getTeamAvgElo(captain.faceitId, faceitTeamId).catch(() => null)
  }

  const updated = await prisma.tournamentRegistration.update({
    where: { id: req.params.registrationId },
    data: { faceitTeamId, faceitTeamName, faceitTeamAvatar: faceitTeamAvatar ?? null, faceitTeamAvgElo },
  })

  res.json({ ok: true, registration: updated })
})

// PATCH /api/tournaments/:id/registrations/:registrationId/promote [ADMIN or CREATOR]
// Promotes a WAITLISTED player to CONFIRMED. Charges entry fee if paid tournament.
tournamentsRouter.patch('/:id/registrations/:registrationId/promote', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return
  const tournament = await prisma.tournament.findUnique({ where: { id: req.params.id } })
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })

  const registration = await prisma.tournamentRegistration.findUnique({
    where: { id: req.params.registrationId },
  })
  if (!registration || registration.tournamentId !== req.params.id) {
    return res.status(404).json({ error: 'Registration not found' })
  }
  // Allow promoting WAITLISTED → CONFIRMED, or manually checking in a CONFIRMED player who missed check-in
  if (registration.status === 'CONFIRMED' && registration.checkedIn) {
    return res.status(400).json({ error: 'El jugador ya tiene check-in' })
  }
  if (registration.status !== 'WAITLISTED' && registration.status !== 'CONFIRMED') {
    return res.status(400).json({ error: 'Estado inválido para esta operación' })
  }

  await prisma.$transaction(async (tx) => {
    await tx.tournamentRegistration.update({
      where: { id: registration.id },
      data: { status: 'CONFIRMED', checkedIn: true, checkedInAt: new Date() },
    })
    // If this was a WAITLISTED player in a paid tournament, their coins were already
    // deducted at registration but prizePool was not incremented. Do it now.
    if (registration.status === 'WAITLISTED' && tournament.entryFee > 0) {
      await tx.tournament.update({
        where: { id: tournament.id },
        data: { prizePool: { increment: tournament.entryFee } },
      })
    }
  })

  res.json({ ok: true })
})

// PATCH /api/tournaments/:id/registrations/:registrationId/uncheckin [ADMIN or CREATOR]
// Removes check-in from a CONFIRMED player — moves them back to the right column in the roster step.
// Does NOT delete the registration or refund coins.
tournamentsRouter.patch('/:id/registrations/:registrationId/uncheckin', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return

  const registration = await prisma.tournamentRegistration.findUnique({
    where: { id: req.params.registrationId },
  })
  if (!registration || registration.tournamentId !== req.params.id) {
    return res.status(404).json({ error: 'Registration not found' })
  }
  if (registration.status !== 'CONFIRMED') {
    return res.status(400).json({ error: 'El jugador no está confirmado' })
  }

  await prisma.tournamentRegistration.update({
    where: { id: registration.id },
    data: { checkedIn: false, checkedInAt: null },
  })

  res.json({ ok: true })
})

// PATCH /api/tournaments/:id/registrations/:registrationId/to-waitlist [ADMIN or CREATOR]
// Used in the roster step when check-in is NOT required: demotes a CONFIRMED player to WAITLISTED
// so they appear in the right column without affecting coins or deleting the registration.
tournamentsRouter.patch('/:id/registrations/:registrationId/to-waitlist', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return

  const registration = await prisma.tournamentRegistration.findUnique({
    where: { id: req.params.registrationId },
  })
  if (!registration || registration.tournamentId !== req.params.id) {
    return res.status(404).json({ error: 'Registration not found' })
  }
  if (registration.status !== 'CONFIRMED') {
    return res.status(400).json({ error: 'El jugador no está confirmado' })
  }

  await prisma.tournamentRegistration.update({
    where: { id: registration.id },
    data: { status: 'WAITLISTED' },
  })

  res.json({ ok: true })
})

// GET /api/tournaments/:id/registrations [ADMIN or CREATOR]
tournamentsRouter.get('/:id/registrations', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return
  const registrations = await prisma.tournamentRegistration.findMany({
    where: { tournamentId: req.params.id },
    include: { user: { select: { ...PLAYER_SELECT, faceitNickname: true, kd: true, winRate: true } } },
    orderBy: [{ status: 'asc' }, { registeredAt: 'asc' }],
  })

  res.json(registrations)
})

// GET /api/tournaments/:id/standings
tournamentsRouter.get('/:id/standings', optionalAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertTestModeVisible(req, res, req.params.id)) return
  const tournamentId = req.params.id

  // For PREMADE tournaments, load faceitTeamId per captain so the tooltip
  // can fetch real team members from FACEIT (captain is the only registered user)
  const tournamentFmt = (await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { format: true } }))?.format
  const faceitTeamIdByCapt = new Map<string, string>()
  if (tournamentFmt === 'PREMADE') {
    const regs = await prisma.tournamentRegistration.findMany({
      where: { tournamentId },
      select: { userId: true, faceitTeamId: true },
    })
    for (const r of regs) {
      if (r.faceitTeamId) faceitTeamIdByCapt.set(r.userId, r.faceitTeamId)
    }
  }

  const zones = await prisma.zone.findMany({
    where: { tournamentId },
    include: {
      teams: {
        include: {
          captain: { select: { steamUsername: true, faceitNickname: true, steamAvatar: true, faceitLevel: true } },
          members: { include: { user: { select: { steamUsername: true, faceitNickname: true, steamAvatar: true, faceitLevel: true } } } },
        },
      },
      matches: {
        where: { status: 'COMPLETED' },
        include: { mapResults: true },
      },
    },
  })

  const standings = zones.map(zone => {
    const teamStandings = zone.teams.map(team => {
      let played = 0, won = 0, lost = 0, roundsFor = 0, roundsAgainst = 0

      for (const match of zone.matches) {
        const isTeam1 = match.team1Id === team.id
        const isTeam2 = match.team2Id === team.id
        if (!isTeam1 && !isTeam2) continue

        played++
        if (match.winnerId === team.id) won++
        else lost++

        for (const map of match.mapResults) {
          roundsFor += isTeam1 ? map.rounds1 : map.rounds2
          roundsAgainst += isTeam1 ? map.rounds2 : map.rounds1
        }
      }

      // Build player list: captain first, then members in pick order
      const captainObj = {
        name:        team.captain.faceitNickname ?? team.captain.steamUsername,
        avatar:      team.captain.steamAvatar ?? null,
        faceitLevel: team.captain.faceitLevel ?? null,
        isCaptain:   true,
      }
      const memberObjs = team.members
        .sort((a, b) => a.pickOrder - b.pickOrder)
        .map(m => ({
          name:        m.user.faceitNickname ?? m.user.steamUsername,
          avatar:      m.user.steamAvatar ?? null,
          faceitLevel: m.user.faceitLevel ?? null,
          isCaptain:   false,
        }))

      return {
        teamId: team.id,
        teamNumber: team.teamNumber,
        name: team.name ?? null,
        played,
        won,
        lost,
        points: won * 3,
        roundsFor,
        roundsAgainst,
        roundDiff: roundsFor - roundsAgainst,
        members: [captainObj, ...memberObjs],
        faceitTeamId: faceitTeamIdByCapt.get(team.captainId) ?? null,
      }
    })

    const allUnplayed = teamStandings.every(t => t.played === 0)
    if (allUnplayed) {
      // Before any match is played, use teamId (CUID) as tiebreaker so the
      // display order is deterministic across reloads but doesn't reveal seeding.
      teamStandings.sort((a, b) => a.teamId.localeCompare(b.teamId))
    } else {
      teamStandings.sort((a, b) =>
        b.points - a.points || b.roundDiff - a.roundDiff || b.roundsFor - a.roundsFor
      )
    }

    return { zone: zone.zoneNumber, teamsAdvancing: zone.teamsAdvancing ?? 1, standings: teamStandings }
  })

  res.json(standings)
})

// GET /api/tournaments/:id/admin/search-users?q=... [ADMIN or CREATOR]
tournamentsRouter.get('/:id/admin/search-users', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return
  const q = String(req.query.q ?? '').trim()
  if (q.length < 2) return res.json([])

  const users = await prisma.user.findMany({
    where: { steamUsername: { contains: q, mode: 'insensitive' } },
    select: { id: true, steamId: true, steamUsername: true, steamAvatar: true, faceitNickname: true, coins: true },
    take: 8,
    orderBy: { steamUsername: 'asc' },
  })

  // Mark which users are already registered
  const registrations = await prisma.tournamentRegistration.findMany({
    where: { tournamentId: req.params.id, userId: { in: users.map(u => u.id) } },
    select: { userId: true, status: true },
  })
  const regMap = new Map(registrations.map(r => [r.userId, r.status]))

  res.json(users.map(u => ({ ...u, registrationStatus: regMap.get(u.id) ?? null })))
})

// POST /api/tournaments/:id/admin/register [ADMIN or CREATOR]
tournamentsRouter.post('/:id/admin/register', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return
  const { userId, coveredByAdmin = false } = req.body as { userId: string; coveredByAdmin?: boolean }
  if (!userId) return res.status(400).json({ error: 'userId required' })

  const [tournament, targetUser, adminUser] = await Promise.all([
    prisma.tournament.findUnique({ where: { id: req.params.id } }),
    prisma.user.findUnique({ where: { id: userId }, select: { id: true, steamUsername: true, coins: true } }),
    coveredByAdmin
      ? prisma.user.findUnique({ where: { id: req.userId! }, select: { id: true, coins: true } })
      : Promise.resolve(null),
  ])
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })
  if (!targetUser) return res.status(404).json({ error: 'User not found' })

  const isPaid = tournament.entryFee > 0

  // Balance checks
  if (isPaid && !coveredByAdmin && (targetUser.coins ?? 0) < tournament.entryFee) {
    return res.status(400).json({ error: `Saldo insuficiente. ${targetUser.steamUsername} tiene ${(targetUser.coins ?? 0).toLocaleString()} coins.` })
  }
  if (isPaid && coveredByAdmin && (!adminUser || (adminUser.coins ?? 0) < tournament.entryFee)) {
    return res.status(400).json({ error: `Saldo insuficiente como admin. Tenés ${((adminUser?.coins) ?? 0).toLocaleString()} coins.` })
  }

  const existing = await prisma.tournamentRegistration.findFirst({
    where: { tournamentId: req.params.id, userId },
  })
  if (existing) {
    if (existing.status === 'CONFIRMED') {
      return res.status(409).json({ error: `${targetUser.steamUsername} ya está inscripto (CONFIRMED)` })
    }
    const updated = await prisma.tournamentRegistration.update({
      where: { id: existing.id },
      data: { status: 'CONFIRMED' },
    })
    return res.json({ ok: true, registration: updated })
  }

  const registration = await prisma.$transaction(async (tx) => {
    if (isPaid) {
      const payerId = coveredByAdmin ? req.userId! : userId
      const updatedPayer = await tx.user.update({
        where: { id: payerId },
        data: { coins: { decrement: tournament.entryFee } },
        select: { coins: true },
      })
      await tx.coinTransaction.create({
        data: {
          userId: payerId,
          type: 'TOURNAMENT_ENTRY_FEE',
          amount: -tournament.entryFee,
          balance: updatedPayer.coins,
          description: coveredByAdmin
            ? `Fee de entrada cubierto por admin — ${tournament.name} (para ${targetUser.steamUsername})`
            : `Fee de entrada (admin) — ${tournament.name}`,
          tournamentId: tournament.id,
        },
      })
      await tx.tournament.update({
        where: { id: tournament.id },
        data: { prizePool: { increment: tournament.entryFee } },
      })
    }

    return tx.tournamentRegistration.create({
      data: {
        tournamentId: req.params.id,
        userId,
        status: 'CONFIRMED',
        coveredByAdmin: isPaid && coveredByAdmin,
      },
    })
  })

  res.json({ ok: true, registration })
})

// POST /api/tournaments/:id/admin/register-team [ADMIN or CREATOR]
// Registers a captain + their selected FACEIT team for a PREMADE tournament.
// Charges the captain's coins if the tournament has an entry fee.
tournamentsRouter.post('/:id/admin/register-team', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return

  const { userId, faceitTeamId, faceitTeamName, faceitTeamAvatar, coveredByAdmin = false } = req.body as {
    userId: string
    faceitTeamId: string
    faceitTeamName: string
    faceitTeamAvatar?: string
    coveredByAdmin?: boolean
  }

  if (!userId)          return res.status(400).json({ error: 'userId required' })
  if (!faceitTeamId)    return res.status(400).json({ error: 'faceitTeamId required' })
  if (!faceitTeamName)  return res.status(400).json({ error: 'faceitTeamName required' })

  const [tournament, user, adminUser] = await Promise.all([
    prisma.tournament.findUnique({ where: { id: req.params.id } }),
    prisma.user.findUnique({ where: { id: userId }, select: { id: true, steamUsername: true, faceitId: true, coins: true } }),
    coveredByAdmin
      ? prisma.user.findUnique({ where: { id: req.userId! }, select: { id: true, coins: true } })
      : Promise.resolve(null),
  ])
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })
  if (!user)       return res.status(404).json({ error: 'User not found' })
  if (tournament.format !== 'PREMADE') return res.status(400).json({ error: 'Este endpoint es solo para torneos PREMADE' })

  const isPaid = tournament.entryFee > 0

  // Balance checks
  if (isPaid && !coveredByAdmin && (user.coins ?? 0) < tournament.entryFee) {
    return res.status(400).json({
      error: `Saldo insuficiente. ${user.steamUsername} necesita ${tournament.entryFee.toLocaleString()} coins (tiene ${(user.coins ?? 0).toLocaleString()}).`,
    })
  }
  if (isPaid && coveredByAdmin && (!adminUser || (adminUser.coins ?? 0) < tournament.entryFee)) {
    return res.status(400).json({ error: `Saldo insuficiente como admin. Tenés ${((adminUser?.coins) ?? 0).toLocaleString()} coins.` })
  }

  // Check if already registered
  const existing = await prisma.tournamentRegistration.findFirst({
    where: { tournamentId: req.params.id, userId },
  })

  // Calculate avg ELO (non-blocking)
  let faceitTeamAvgElo: number | null = null
  if (user.faceitId) {
    faceitTeamAvgElo = await faceitService.getTeamAvgElo(user.faceitId, faceitTeamId).catch(() => null)
  }

  class ClientError extends Error { constructor(public clientMessage: string) { super(clientMessage) } }

  try {
    const registration = await prisma.$transaction(async (tx) => {
      if (existing) {
        // If already registered: update team info, ensure CONFIRMED, no charge again
        return tx.tournamentRegistration.update({
          where: { id: existing.id },
          data: {
            status: 'CONFIRMED',
            faceitTeamId,
            faceitTeamName,
            faceitTeamAvatar: faceitTeamAvatar ?? null,
            faceitTeamAvgElo,
          },
        })
      }

      const confirmedCount = await tx.tournamentRegistration.count({
        where: { tournamentId: req.params.id, status: 'CONFIRMED' },
      })
      const isFull = tournament.maxPlayers !== null && confirmedCount >= tournament.maxPlayers
      const regStatus = isFull ? 'WAITLISTED' : 'CONFIRMED'

      if (isPaid) {
        const payerId = coveredByAdmin ? req.userId! : userId
        const updatedPayer = await tx.user.update({
          where: { id: payerId },
          data: { coins: { decrement: tournament.entryFee } },
          select: { coins: true },
        })
        await tx.coinTransaction.create({
          data: {
            userId: payerId,
            type: 'TOURNAMENT_ENTRY_FEE',
            amount: -tournament.entryFee,
            balance: updatedPayer.coins,
            description: coveredByAdmin
              ? `Fee de entrada cubierto por admin — ${tournament.name} (equipo ${faceitTeamName})`
              : `Fee de entrada (admin) — ${tournament.name}`,
            tournamentId: tournament.id,
          },
        })
        await tx.tournament.update({
          where: { id: tournament.id },
          data: { prizePool: { increment: tournament.entryFee } },
        })
      }

      return tx.tournamentRegistration.create({
        data: {
          tournamentId: req.params.id,
          userId,
          status: regStatus,
          faceitTeamId,
          faceitTeamName,
          faceitTeamAvatar: faceitTeamAvatar ?? null,
          faceitTeamAvgElo,
          coveredByAdmin: isPaid && coveredByAdmin,
        },
      })
    })

    res.json({ ok: true, registration })

    // Discord notification — only for new registrations (not updates)
    if (!existing && tournament.discordWebhookUrl) {
      const isWaitlisted = registration.status === 'WAITLISTED'
      if (!registration.discordNotified) {
        const [confirmedCount, waitlistedCount] = await Promise.all([
          prisma.tournamentRegistration.count({ where: { tournamentId: req.params.id, status: 'CONFIRMED' } }),
          prisma.tournamentRegistration.count({ where: { tournamentId: req.params.id, status: 'WAITLISTED' } }),
        ])
        await prisma.tournamentRegistration.update({
          where: { id: registration.id },
          data: { discordNotified: true },
        })
        const t: TournamentForNotify = {
          id: tournament.id, name: tournament.name, format: tournament.format,
          type: tournament.type, maxPlayers: tournament.maxPlayers,
          entryFee: tournament.entryFee, prizePool: tournament.prizePool,
          discordWebhookUrl: tournament.discordWebhookUrl,
          testMode: tournament.testMode,
        }
        void notifyNewRegistration(t, faceitTeamName, confirmedCount, isWaitlisted, waitlistedCount)
      }
    }
  } catch (err) {
    if (err instanceof ClientError) return res.status(400).json({ error: err.clientMessage })
    throw err
  }
})

// POST /api/tournaments/:id/close [ADMIN or CREATOR]
tournamentsRouter.post('/:id/close', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return
  const tournament = await prisma.tournament.findUnique({ where: { id: req.params.id } })
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })

  const finalMatch = await prisma.match.findFirst({
    where: { tournamentId: req.params.id, phase: { in: ['FINAL', 'GRAND_FINAL'] }, status: 'COMPLETED' },
    include: {
      team1: { include: { members: true, captain: true } },
      team2: { include: { members: true, captain: true } },
      winner: { include: { members: true, captain: true } },
    },
  })

  if (!finalMatch?.winner) {
    return res.status(400).json({ error: 'Final match has no winner yet' })
  }

  const winner = finalMatch.winner
  const runnerUp = winner.id === finalMatch.team1Id ? finalMatch.team2 : finalMatch.team1

  if (!runnerUp) {
    return res.status(400).json({ error: 'No se pudo determinar el subcampeón' })
  }

  // ── Determine prize recipients by format ──────────────────────────────────
  // DRAFT: divide among captain + all 5 members (remainder → platform)
  // PREMADE: only the captain (the person who registered the team)
  // SOLO: only the captain (single player)
  let winnerUserIds: string[]
  let runnerUpUserIds: string[]

  if (tournament.format === 'DRAFT') {
    winnerUserIds = [winner.captainId, ...winner.members.map(m => m.userId)]
    runnerUpUserIds = [runnerUp.captainId, ...runnerUp.members.map(m => m.userId)]
  } else {
    winnerUserIds = [winner.captainId]
    runnerUpUserIds = [runnerUp.captainId]
  }

  // ── Calculate prize amounts ────────────────────────────────────────────────
  const isPaid = tournament.entryFee > 0
  const isRealMoney = (tournament as any).useFixedPrizes === true
  let championTotal: number = 0
  let runnerUpTotal: number = 0
  let creatorTotal = 0
  let platformCut = 0

  if (isRealMoney) {
    // Real-money tournament: no coins distributed to anyone.
    // Any accumulated prize pool (from entry fees) goes to platform wallet.
    platformCut = isPaid ? tournament.prizePool : 0
  } else if (isPaid) {
    const pool = tournament.prizePool
    // Platform always keeps 10% off the top; the organizer's percentages
    // (which sum to 100) describe how the remaining 90% is split.
    const distributable = Math.floor(pool * 0.9)
    championTotal = Math.floor(distributable * tournament.championPct / 100)
    runnerUpTotal = Math.floor(distributable * tournament.runnerUpPct / 100)
    creatorTotal = tournament.creatorId ? Math.floor(distributable * tournament.creatorPct / 100) : 0
    platformCut = pool - championTotal - runnerUpTotal - creatorTotal
  } else {
    championTotal = tournament.coinsWinner
    runnerUpTotal = tournament.coinsRunnerUp
  }

  // Per-player amounts (DRAFT divides equally; remainder goes to platform)
  const isDraft = tournament.format === 'DRAFT'
  const perWinner = isDraft ? Math.floor(championTotal / winnerUserIds.length) : championTotal
  const perRunnerUp = isDraft ? Math.floor(runnerUpTotal / runnerUpUserIds.length) : runnerUpTotal
  if (isDraft) {
    platformCut += (championTotal - perWinner * winnerUserIds.length) + (runnerUpTotal - perRunnerUp * runnerUpUserIds.length)
  }

  try {
  await prisma.$transaction(async (tx) => {
    // ── Pay champions ────────────────────────────────────────────────────────
    for (const uid of winnerUserIds) {
      if (perWinner > 0) {
        const u = await tx.user.update({
          where: { id: uid },
          data: { coins: { increment: perWinner } },
          select: { coins: true },
        })
        await tx.coinTransaction.create({
          data: {
            userId: uid,
            type: 'TOURNAMENT_PRIZE_CHAMPION',
            amount: perWinner,
            balance: u.coins,
            description: `Premio campeón — ${tournament.name}`,
            tournamentId: tournament.id,
          },
        })
      }
    }

    // ── Pay runner-up ────────────────────────────────────────────────────────
    for (const uid of runnerUpUserIds) {
      if (perRunnerUp > 0) {
        const u = await tx.user.update({
          where: { id: uid },
          data: { coins: { increment: perRunnerUp } },
          select: { coins: true },
        })
        await tx.coinTransaction.create({
          data: {
            userId: uid,
            type: 'TOURNAMENT_PRIZE_RUNNER_UP',
            amount: perRunnerUp,
            balance: u.coins,
            description: `Premio subcampeón — ${tournament.name}`,
            tournamentId: tournament.id,
          },
        })
      }
    }

    // ── Pay organizer creator cut (paid tournaments only) ────────────────────
    if (creatorTotal > 0 && tournament.creatorId) {
      const u = await tx.user.update({
        where: { id: tournament.creatorId },
        data: { coins: { increment: creatorTotal } },
        select: { coins: true },
      })
      await tx.coinTransaction.create({
        data: {
          userId: tournament.creatorId,
          type: 'TOURNAMENT_PRIZE_CREATOR',
          amount: creatorTotal,
          balance: u.coins,
          description: `Comisión organizador — ${tournament.name}`,
          tournamentId: tournament.id,
        },
      })
    }

    // ── Platform cut → PlatformWallet ────────────────────────────────────────
    if (platformCut > 0) {
      await tx.platformWallet.upsert({
        where: { id: 'main' },
        create: { id: 'main', balance: platformCut },
        update: { balance: { increment: platformCut } },
      })
    }

    // ── Medals (champions only) ───────────────────────────────────────────────
    // For PREMADE: winnerUserIds only contains the captain (coins go to captain).
    // But trophies should go to all team members who actually played.
    // Fetch all registered users who played for the winning team via PlayerMatchStat.
    let medalUserIds = winnerUserIds
    if (tournament.format === 'PREMADE') {
      const winnerStatUsers = await tx.playerMatchStat.findMany({
        where: { match: { tournamentId: tournament.id }, teamId: winner.id, userId: { not: null } },
        select: { userId: true },
        distinct: ['userId'],
      })
      const fromStats = winnerStatUsers.map(s => s.userId!).filter(Boolean)
      // Merge: always include captain, plus anyone who played (registered on platform)
      medalUserIds = [...new Set([...winnerUserIds, ...fromStats])]
    }
    // Delete any pre-existing medals for this tournament before issuing new ones
    // (prevents duplicates since Medal has no unique constraint on userId+tournamentId)
    await tx.medal.deleteMany({ where: { tournamentId: tournament.id, placement: 1 } })
    await tx.medal.createMany({
      data: medalUserIds.map(userId => ({
        userId,
        tournamentId: tournament.id,
        tournamentName: tournament.name,
        trophyImageUrl: tournament.trophyImageUrl ?? null,
        placement: 1,
      })),
    })

    // ── Close tournament ─────────────────────────────────────────────────────
    await tx.tournament.update({
      where: { id: tournament.id },
      data: { status: 'COMPLETED', completedAt: new Date(), prizePool: 0 },
    })
  })
  } catch (err) {
    console.error('[close tournament] prize distribution failed:', err)
    sendAlert('error', 'Error al distribuir premios', `La transacción de cierre del torneo **"${tournament.name}"** falló. Los coins **no fueron distribuidos**.`, [
      { name: 'Torneo ID', value: tournament.id, inline: true },
      { name: 'Premio campeón', value: `${championTotal.toLocaleString()} coins`, inline: true },
      { name: 'Error', value: String(err).slice(0, 300) },
    ])
    return res.status(500).json({ error: 'Error al distribuir premios. Revisá las alertas de Discord.' })
  }

  const io = getSocketServer()
  io.to(`tournament:${tournament.id}`).emit('tournament:closed', {
    tournamentId: tournament.id,
    winnerPlayerIds: winnerUserIds,
    runnerUpPlayerIds: runnerUpUserIds,
    prizePerWinner: perWinner,
    prizePerRunnerUp: perRunnerUp,
  })

  // Discord: announce champion + prizes
  {
    const winnerNames = await prisma.user.findMany({ where: { id: { in: winnerUserIds } }, select: { steamUsername: true } }).then(us => us.map(u => u.steamUsername))
    const runnerUpNames = await prisma.user.findMany({ where: { id: { in: runnerUpUserIds } }, select: { steamUsername: true } }).then(us => us.map(u => u.steamUsername))
    const t: TournamentForNotify = { id: tournament.id, name: tournament.name, format: tournament.format, type: tournament.type, maxPlayers: tournament.maxPlayers, entryFee: tournament.entryFee, prizePool: tournament.prizePool, discordWebhookUrl: tournament.discordWebhookUrl, testMode: tournament.testMode }
    void notifyTournamentComplete(t, winnerNames, runnerUpNames, perWinner * winnerUserIds.length + perRunnerUp * runnerUpUserIds.length)
  }

  res.json({ ok: true })
})

// POST /api/tournaments/:id/repair-medals [ADMIN only]
// Retroactively issues trophies to all PREMADE team members who played but didn't receive a medal.
// Safe to call multiple times — uses skipDuplicates.
tournamentsRouter.post('/:id/repair-medals', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.isAdmin) return res.status(403).json({ error: 'Admin only' })

  const tournament = await prisma.tournament.findUnique({
    where: { id: req.params.id },
    select: { id: true, name: true, format: true, status: true, trophyImageUrl: true },
  })
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })
  if (tournament.status !== 'COMPLETED') return res.status(400).json({ error: 'Tournament is not completed' })

  const finalMatch = await prisma.match.findFirst({
    where: { tournamentId: tournament.id, phase: { in: ['FINAL', 'GRAND_FINAL'] }, status: 'COMPLETED' },
    include: { winner: { select: { id: true, captainId: true } } },
  })
  if (!finalMatch?.winner) return res.status(400).json({ error: 'No completed final match found' })

  // All registered users who played for the winning team in any match of this tournament
  const winnerStatUsers = await prisma.playerMatchStat.findMany({
    where: { match: { tournamentId: tournament.id }, teamId: finalMatch.winner.id, userId: { not: null } },
    select: { userId: true },
    distinct: ['userId'],
  })
  const userIds = [...new Set([finalMatch.winner.captainId, ...winnerStatUsers.map(s => s.userId!)])]

  // Delete existing placement-1 medals for this tournament, then recreate cleanly
  await prisma.medal.deleteMany({ where: { tournamentId: tournament.id, placement: 1 } })
  const { count } = await prisma.medal.createMany({
    data: userIds.map(userId => ({
      userId,
      tournamentId: tournament.id,
      tournamentName: tournament.name,
      trophyImageUrl: tournament.trophyImageUrl ?? null,
      placement: 1,
    })),
  })

  res.json({ ok: true, issued: count, total: userIds.length })
})

// DELETE /api/tournaments/:id [ADMIN or CREATOR]
tournamentsRouter.delete('/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return
  const tournament = await prisma.tournament.findUnique({ where: { id: req.params.id } })
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })

  await prisma.$transaction(async (tx) => {
    // ── Refund entry fees to all registered players ──────────────────────────
    if (tournament.entryFee > 0) {
      const registrations = await tx.tournamentRegistration.findMany({
        where: { tournamentId: tournament.id },
        select: { userId: true },
      })
      for (const reg of registrations) {
        const u = await tx.user.update({
          where: { id: reg.userId },
          data: { coins: { increment: tournament.entryFee } },
          select: { coins: true },
        })
        await tx.coinTransaction.create({
          data: {
            userId: reg.userId,
            type: 'TOURNAMENT_ENTRY_REFUND',
            amount: tournament.entryFee,
            balance: u.coins,
            description: `Reembolso — torneo cancelado: ${tournament.name}`,
            tournamentId: tournament.id,
          },
        })
      }
    }

    // ── Return escrow to organizer (free tournament by non-admin) ────────────
    if (tournament.entryFee === 0 && tournament.prizePool > 0 && tournament.creatorId) {
      const u = await tx.user.update({
        where: { id: tournament.creatorId },
        data: { coins: { increment: tournament.prizePool } },
        select: { coins: true },
      })
      await tx.coinTransaction.create({
        data: {
          userId: tournament.creatorId,
          type: 'TOURNAMENT_ESCROW_RELEASE',
          amount: tournament.prizePool,
          balance: u.coins,
          description: `Escrow devuelto — torneo cancelado: ${tournament.name}`,
          tournamentId: tournament.id,
        },
      })
    }

    // ── Delete all related data in FK-safe order ─────────────────────────────
    await tx.coinTransaction.deleteMany({ where: { tournamentId: tournament.id } })
    await tx.playerMatchStat.deleteMany({ where: { match: { tournamentId: tournament.id } } })
    await tx.mapResult.deleteMany({ where: { match: { tournamentId: tournament.id } } })
    await tx.match.deleteMany({ where: { tournamentId: tournament.id } })
    await tx.teamMember.deleteMany({ where: { team: { tournamentId: tournament.id } } })
    await tx.draftTeam.deleteMany({ where: { tournamentId: tournament.id } })
    await tx.zone.deleteMany({ where: { tournamentId: tournament.id } })
    await tx.tournamentRegistration.deleteMany({ where: { tournamentId: tournament.id } })
    await tx.medal.deleteMany({ where: { tournamentId: tournament.id } })
    await tx.tournament.delete({ where: { id: tournament.id } })
  }, { timeout: 30000 })

  res.json({ ok: true })
})

// GET /api/tournaments/:id/swiss-standings
tournamentsRouter.get('/:id/swiss-standings', optionalAuth, async (req: AuthRequest, res: Response) => {
  const tournament = await prisma.tournament.findUnique({ where: { id: req.params.id } })
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })
  if (tournament.type !== 'SWISS') return res.status(400).json({ error: 'Not a Swiss tournament' })

  // Build teamId → { faceitTeamId, faceitTeamAvatar } from TournamentRegistration
  // DraftTeam.captainId links back to TournamentRegistration.userId
  const [draftTeams, registrations] = await Promise.all([
    prisma.draftTeam.findMany({
      where: { tournamentId: req.params.id },
      select: { id: true, captainId: true },
    }),
    prisma.tournamentRegistration.findMany({
      where: { tournamentId: req.params.id },
      select: { userId: true, faceitTeamId: true, faceitTeamAvatar: true },
    }),
  ])
  const regByUser = new Map(registrations.map(r => [r.userId, r]))
  const teamMeta: Record<string, { faceitTeamId: string | null; faceitTeamAvatar: string | null }> = {}
  for (const dt of draftTeams) {
    const reg = regByUser.get(dt.captainId)
    teamMeta[dt.id] = {
      faceitTeamId:     reg?.faceitTeamId     ?? null,
      faceitTeamAvatar: reg?.faceitTeamAvatar ?? null,
    }
  }

  const teamStats = await getSwissTeamStats(req.params.id)

  // Enrich teamStats with faceit data
  const enrichedStats = teamStats.map(t => ({
    ...t,
    faceitTeamId:     teamMeta[t.teamId]?.faceitTeamId     ?? null,
    faceitTeamAvatar: teamMeta[t.teamId]?.faceitTeamAvatar ?? null,
  }))

  // Build buckets (only include valid W:L combinations)
  const bucketMap = new Map<string, typeof enrichedStats>()
  for (const team of enrichedStats) {
    const key = `${team.wins}:${team.losses}`
    if (!bucketMap.has(key)) bucketMap.set(key, [])
    bucketMap.get(key)!.push(team)
  }

  const buckets = [...bucketMap.entries()].map(([key, teams]) => {
    const [wins, losses] = key.split(':').map(Number)
    return { wins, losses, teams }
  }).sort((a, b) => (b.wins - a.wins) || (a.losses - b.losses))

  const matches = await prisma.match.findMany({
    where: { tournamentId: req.params.id, phase: 'SWISS' },
    include: {
      team1: true,
      team2: true,
      winner: true,
      mapResults: { orderBy: { mapNumber: 'asc' } },
    },
    orderBy: [{ swissRound: 'asc' }, { matchOrder: 'asc' }],
  })

  res.json({
    currentRound: tournament.swissCurrentRound,
    winsToAdvance: tournament.swissWinsToAdvance,
    lossesToEliminate: tournament.swissLossesToEliminate,
    buckets,
    matches,
    teamMeta,
  })
})

// GET /api/tournaments/:id/player-stats
tournamentsRouter.get('/:id/player-stats', optionalAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertTestModeVisible(req, res, req.params.id)) return
  const stats = await prisma.playerMatchStat.findMany({
    where: { match: { tournamentId: req.params.id } },
    include: {
      user: { select: { steamId: true, steamUsername: true, steamAvatar: true, faceitLevel: true } },
    },
  })

  const byPlayer = new Map<string, {
    faceitId: string; nickname: string; faceitAvatar: string | null
    user: { steamUsername: string; steamAvatar: string | null; faceitLevel: number | null } | null
    kills: number; deaths: number; assists: number; headshots: number
    _hsSum: number; _adrSum: number; matchesPlayed: number
  }>()

  for (const s of stats) {
    const existing = byPlayer.get(s.faceitId)
    if (existing) {
      existing.kills        += s.kills
      existing.deaths       += s.deaths
      existing.assists      += s.assists
      existing.headshots    += s.headshots
      existing._hsSum       += s.hsPercent
      existing._adrSum      += s.adr
      existing.matchesPlayed++
      // Keep avatar if not yet set (first match that has it wins)
      if (!existing.faceitAvatar && s.faceitAvatar) existing.faceitAvatar = s.faceitAvatar
    } else {
      byPlayer.set(s.faceitId, {
        faceitId: s.faceitId,
        nickname: s.nickname,
        faceitAvatar: s.faceitAvatar ?? null,
        user: s.user,
        kills: s.kills, deaths: s.deaths, assists: s.assists, headshots: s.headshots,
        _hsSum: s.hsPercent, _adrSum: s.adr,
        matchesPlayed: 1,
      })
    }
  }

  const result = [...byPlayer.values()].map(p => ({
    faceitId:      p.faceitId,
    nickname:      p.nickname,
    faceitAvatar:  p.faceitAvatar,
    user:          p.user,
    kills:         p.kills,
    deaths:        p.deaths,
    assists:       p.assists,
    headshots:     p.headshots,
    kd:            p.deaths > 0 ? +(p.kills / p.deaths).toFixed(2) : p.kills,
    avgAdr:        +(p._adrSum / p.matchesPlayed).toFixed(1),
    avgHs:         +(p._hsSum / p.matchesPlayed).toFixed(1),
    matchesPlayed: p.matchesPlayed,
  })).sort((a, b) => b.kills - a.kills)

  res.json(result)
})

// GET /api/tournaments/:id/team-stats
tournamentsRouter.get('/:id/team-stats', optionalAuth, async (req: AuthRequest, res: Response) => {
  const tournamentId = req.params.id

  // Build teamId → faceitTeamAvatar via DraftTeam.captainId → TournamentRegistration
  const [draftTeams, registrations] = await Promise.all([
    prisma.draftTeam.findMany({
      where: { tournamentId },
      select: { id: true, teamNumber: true, name: true, captainId: true },
    }),
    prisma.tournamentRegistration.findMany({
      where: { tournamentId },
      select: { userId: true, faceitTeamAvatar: true },
    }),
  ])

  const regByUser = new Map(registrations.map(r => [r.userId, r]))
  const teamAvatar = new Map(
    draftTeams.map(t => [t.id, regByUser.get(t.captainId)?.faceitTeamAvatar ?? null])
  )

  // All completed matches with map results + player stats
  const matches = await prisma.match.findMany({
    where: { tournamentId, status: 'COMPLETED' },
    include: { mapResults: true },
  })

  const playerStats = await prisma.playerMatchStat.findMany({
    where: { match: { tournamentId } },
    select: { teamId: true, kills: true, deaths: true, adr: true },
  })

  type TeamAcc = {
    teamId: string; teamNumber: number; name: string | null
    matchesPlayed: number; wins: number; losses: number
    roundsWon: number; roundsLost: number
    kills: number; deaths: number; _adrSum: number; _adrCount: number
  }

  const acc = new Map<string, TeamAcc>()
  const ensure = (t: { id: string; teamNumber: number; name: string | null }) => {
    if (!acc.has(t.id))
      acc.set(t.id, { teamId: t.id, teamNumber: t.teamNumber, name: t.name,
        matchesPlayed: 0, wins: 0, losses: 0, roundsWon: 0, roundsLost: 0,
        kills: 0, deaths: 0, _adrSum: 0, _adrCount: 0 })
    return acc.get(t.id)!
  }

  // W/L and rounds from match results
  for (const m of matches) {
    if (!m.team1Id || !m.team2Id) continue
    const t1 = await prisma.draftTeam.findUnique({ where: { id: m.team1Id }, select: { id: true, teamNumber: true, name: true } })
    const t2 = await prisma.draftTeam.findUnique({ where: { id: m.team2Id }, select: { id: true, teamNumber: true, name: true } })
    if (!t1 || !t2) continue

    const a1 = ensure(t1)
    const a2 = ensure(t2)
    a1.matchesPlayed++; a2.matchesPlayed++

    if (m.winnerId === t1.id) { a1.wins++; a2.losses++ }
    else                      { a2.wins++; a1.losses++ }

    for (const mr of m.mapResults) {
      a1.roundsWon  += mr.rounds1; a1.roundsLost += mr.rounds2
      a2.roundsWon  += mr.rounds2; a2.roundsLost += mr.rounds1
    }
  }

  // K/D/ADR from player stats aggregated to team level
  for (const ps of playerStats) {
    const a = acc.get(ps.teamId)
    if (!a) continue
    a.kills     += ps.kills
    a.deaths    += ps.deaths
    a._adrSum   += ps.adr
    a._adrCount++
  }

  const result = [...acc.values()]
    .map(a => ({
      teamId:          a.teamId,
      teamNumber:      a.teamNumber,
      name:            a.name,
      faceitTeamAvatar: teamAvatar.get(a.teamId) ?? null,
      matchesPlayed:   a.matchesPlayed,
      wins:            a.wins,
      losses:          a.losses,
      roundsWon:       a.roundsWon,
      roundsLost:      a.roundsLost,
      roundDiff:       a.roundsWon - a.roundsLost,
      kills:           a.kills,
      deaths:          a.deaths,
      kd:              a.deaths > 0 ? +(a.kills / a.deaths).toFixed(2) : a.kills,
      avgAdr:          a._adrCount > 0 ? +(a._adrSum / a._adrCount).toFixed(1) : 0,
    }))
    .sort((a, b) => b.wins - a.wins || b.roundDiff - a.roundDiff)

  res.json(result)
})

// GET /api/tournaments/:id/teams — public, returns all teams with members and placement
tournamentsRouter.get('/:id/teams', optionalAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertTestModeVisible(req, res, req.params.id)) return
  const tournamentId = req.params.id

  const [tournament, medals] = await Promise.all([
    prisma.tournament.findUnique({
      where: { id: tournamentId },
      select: { id: true, format: true, status: true },
    }),
    prisma.medal.findMany({
      where: { tournamentId },
      select: { userId: true, placement: true },
    }),
  ])
  if (!tournament) return res.status(404).json({ error: 'Not found' })

  const winnerIds   = new Set(medals.filter(m => m.placement === 1).map(m => m.userId))
  const runnerUpIds = new Set(medals.filter(m => m.placement === 2).map(m => m.userId))

  const USER_SELECT = {
    id: true, steamId: true, steamUsername: true, steamAvatar: true,
    faceitLevel: true, faceitNickname: true,
  }

  // ── PREMADE: group registrations by faceitTeamId ──────────────────────────
  if (tournament.format === 'PREMADE') {
    const regs = await prisma.tournamentRegistration.findMany({
      where: { tournamentId, status: { in: ['CONFIRMED', 'WAITLISTED'] } },
      include: { user: { select: USER_SELECT } },
      orderBy: { registeredAt: 'asc' },
    })

    // Build placement map from actual match results (captainId → placement number)
    // This is more accurate than medals, which may be incomplete for runner-up / lower placements.
    const captainPlacementMap = new Map<string, number>()
    if (tournament.status === 'COMPLETED') {
      const bracketMatches = await prisma.match.findMany({
        where: { tournamentId, status: 'COMPLETED',
                 phase: { in: ['FINAL', 'GRAND_FINAL', 'SEMI_FINAL', 'ELIMINATION', 'UPPER', 'LOWER'] } },
        include: {
          team1: { select: { id: true, captainId: true } },
          team2: { select: { id: true, captainId: true } },
        },
        orderBy: { matchOrder: 'asc' },
      })

      // Phase priority: higher = eliminated later = better placement
      const phasePriority: Record<string, number> = {
        ELIMINATION: 1, UPPER: 1, LOWER: 2, SEMI_FINAL: 3, FINAL: 4, GRAND_FINAL: 4,
      }

      // Group losers by phase priority to assign placement ranges
      type LoserEntry = { captainId: string; phasePri: number }
      const losersByPri = new Map<number, LoserEntry[]>()
      let winnerCaptainId: string | null = null
      let runnerUpCaptainId: string | null = null

      for (const m of bracketMatches) {
        if (!m.winnerId || !m.team1 || !m.team2) continue
        const winner = m.team1.id === m.winnerId ? m.team1 : m.team2
        const loser  = m.team1.id === m.winnerId ? m.team2 : m.team1

        const isFinal = m.phase === 'FINAL' || m.phase === 'GRAND_FINAL'
        if (isFinal) {
          winnerCaptainId   = winner.captainId
          runnerUpCaptainId = loser.captainId
          continue
        }
        const pri = phasePriority[m.phase] ?? 0
        if (!losersByPri.has(pri)) losersByPri.set(pri, [])
        losersByPri.get(pri)!.push({ captainId: loser.captainId, phasePri: pri })
      }

      // Assign 1st and 2nd
      if (winnerCaptainId)   captainPlacementMap.set(winnerCaptainId,   1)
      if (runnerUpCaptainId) captainPlacementMap.set(runnerUpCaptainId, 2)

      // Assign 3rd+ in order of phase priority (highest pri = best placement)
      let nextP = 3
      for (const [, losers] of [...losersByPri.entries()].sort((a, b) => b[0] - a[0])) {
        const unique = [...new Map(losers.map(l => [l.captainId, l])).values()]
        for (const l of unique) {
          if (!captainPlacementMap.has(l.captainId)) captainPlacementMap.set(l.captainId, nextP++)
        }
      }
    }

    const teamsMap = new Map<string, { faceitTeamId: string | null; name: string | null; avatar: string | null; captainUserId: string | null; members: typeof regs[0]['user'][] }>()
    for (const r of regs) {
      const key = (r as any).faceitTeamId ?? `solo_${r.userId}`
      if (!teamsMap.has(key)) teamsMap.set(key, { faceitTeamId: (r as any).faceitTeamId ?? null, name: (r as any).faceitTeamName ?? null, avatar: (r as any).faceitTeamAvatar ?? null, captainUserId: r.userId, members: [] })
      teamsMap.get(key)!.members.push(r.user)
    }

    const teams = [...teamsMap.entries()].map(([, t], idx) => {
      const placement = t.captainUserId ? (captainPlacementMap.get(t.captainUserId) ?? null) : null
      return {
        id: `premade_${idx}`, teamNumber: idx + 1, name: t.name, avatar: t.avatar,
        placement,
        members: t.members.map((m, i) => ({ ...m, pickOrder: i, isCaptain: i === 0 })),
        faceitTeamId: t.faceitTeamId,
        wins: 0, losses: 0,
      }
    })
    teams.sort((a, b) => (a.placement ?? 999) - (b.placement ?? 999))
    return res.json(teams)
  }

  // ── DRAFT / SOLO: use DraftTeam ───────────────────────────────────────────
  const [draftTeams, matches, regAvatars] = await Promise.all([
    prisma.draftTeam.findMany({
      where: { tournamentId },
      include: {
        captain: { select: USER_SELECT },
        members: {
          orderBy: { pickOrder: 'asc' },
          include: { user: { select: USER_SELECT } },
        },
      },
      orderBy: { teamNumber: 'asc' },
    }),
    prisma.match.findMany({
      where: { tournamentId, status: 'COMPLETED' },
      select: { team1Id: true, team2Id: true, winnerId: true, phase: true, matchOrder: true },
    }),
    prisma.tournamentRegistration.findMany({
      where: { tournamentId },
      select: { userId: true, faceitTeamAvatar: true },
    }),
  ])

  if (draftTeams.length === 0) return res.json([])

  const regByUser = new Map(regAvatars.map(r => [r.userId, r.faceitTeamAvatar ?? null]))
  const winsMap   = new Map<string, number>()
  const lossMap   = new Map<string, number>()
  for (const m of matches) {
    if (!m.winnerId) continue
    const loserId = m.team1Id === m.winnerId ? m.team2Id : m.team1Id
    winsMap.set(m.winnerId, (winsMap.get(m.winnerId) ?? 0) + 1)
    if (loserId) lossMap.set(loserId, (lossMap.get(loserId) ?? 0) + 1)
  }

  // Bug fix: medals only store placement=1 (champions). Derive runner-up from the
  // GRAND_FINAL or FINAL match loser — same approach as the tournament detail endpoint.
  const finalMatch = matches.find(m => m.phase === 'GRAND_FINAL') ?? matches.find(m => m.phase === 'FINAL')
  const runnerUpTeamId = finalMatch?.winnerId
    ? (finalMatch.team1Id === finalMatch.winnerId ? finalMatch.team2Id : finalMatch.team1Id)
    : null

  const result = draftTeams.map(team => {
    const mIds = [team.captainId, ...team.members.map(m => m.user.id)]
    const isW  = mIds.some(id => winnerIds.has(id))
    const isRU = team.id === runnerUpTeamId
    return {
      id:             team.id,
      teamNumber:     team.teamNumber,
      name:           team.name,
      avatar:         regByUser.get(team.captainId) ?? null,
      placement:      isW ? 1 : isRU ? 2 : null as number | null,
      placementRange: isW ? '1' : isRU ? '2' : null as string | null,
      members: (() => {
        // Captain may not be a TeamMember record — always ensure they appear first
        const captainInMembers = team.members.some(m => m.user.id === team.captainId)
        const base = team.members.map(m => ({ ...m.user, pickOrder: m.pickOrder + 1, isCaptain: m.user.id === team.captainId }))
        if (captainInMembers) return base
        return [{ ...team.captain, pickOrder: 0, isCaptain: true }, ...base]
      })(),
      wins:   winsMap.get(team.id) ?? 0,
      losses: lossMap.get(team.id) ?? 0,
    }
  })

  result.sort((a, b) => {
    if (a.placement !== null && b.placement !== null) return a.placement - b.placement
    if (a.placement !== null) return -1
    if (b.placement !== null) return 1
    return b.wins - a.wins || a.losses - b.losses
  })

  if (tournament.status === 'COMPLETED') {
    // Phase priority — higher = eliminated later = better placement.
    // DE phases (UPPER/LOWER/GRAND_FINAL) are included; GRAND_FINAL loser is already
    // handled as runner-up above so it won't appear here.
    const phaseRank: Record<string, number> = {
      GRAND_FINAL: 7, FINAL: 6, UPPER: 5, SEMI_FINAL: 4, LOWER: 3, ELIMINATION: 3, SWISS: 2, GROUP: 1,
    }

    // For each team, track the match (phase + matchOrder) where they were eliminated last.
    // Using matchOrder as tiebreaker means teams eliminated in later DE rounds rank higher
    // even when they share the same phase name (e.g. all "LOWER" rounds).
    const elimInfo = new Map<string, { phase: string; matchOrder: number }>()
    for (const m of matches) {
      if (!m.winnerId) continue
      const loserId = m.team1Id === m.winnerId ? m.team2Id : m.team1Id
      if (!loserId) continue
      const cur = elimInfo.get(loserId)
      const curScore  = cur  ? (phaseRank[cur.phase]  ?? 0) * 100000 + cur.matchOrder  : -1
      const thisScore = (phaseRank[m.phase] ?? 0) * 100000 + (m.matchOrder ?? 0)
      if (thisScore > curScore) elimInfo.set(loserId, { phase: m.phase, matchOrder: m.matchOrder ?? 0 })
    }

    // Group unplaced teams by their composite elimination key (phase + matchOrder).
    // Teams that lost in the same match slot share the same placement range.
    const byKey = new Map<string, (typeof result[number])[]>()
    for (const t of result) {
      if (t.placement !== null) continue
      const info = elimInfo.get(t.id)
      const key  = info ? `${(phaseRank[info.phase] ?? 0) * 100000 + info.matchOrder}` : '0'
      if (!byKey.has(key)) byKey.set(key, [])
      byKey.get(key)!.push(t)
    }

    // Assign placement ranges, best-score keys first (eliminated latest = best rank)
    const sortedKeys = [...byKey.keys()].sort((a, b) => Number(b) - Number(a))
    let nextP = 3
    for (const key of sortedKeys) {
      const teams = byKey.get(key)!
      const label = teams.length > 1
        ? `${nextP}-${nextP + teams.length - 1}`
        : String(nextP)
      for (const t of teams) {
        t.placement      = nextP
        t.placementRange = label
      }
      nextP += teams.length
    }

    // Fallback: teams with no completed matches at all
    for (const t of result) {
      if (t.placement === null) {
        t.placement      = nextP
        t.placementRange = String(nextP)
        nextP++
      }
    }
  }

  res.json(result)
})

// GET /api/tournaments/:id/ceremony — public, returns all data needed for the closing ceremony modal
tournamentsRouter.get('/:id/ceremony', optionalAuth, async (req: AuthRequest, res: Response) => {
  const tournamentId = req.params.id

  const tournament = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    select: { id: true, name: true, trophyImageUrl: true, status: true, coinsWinner: true, coinsRunnerUp: true, format: true },
  })
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })
  if (tournament.status !== 'COMPLETED') return res.status(400).json({ error: 'Tournament not completed yet' })

  // Find final match to get winner and runner-up teams (handles both SE and DE tournaments)
  const finalMatch = await prisma.match.findFirst({
    where: { tournamentId, phase: { in: ['FINAL', 'GRAND_FINAL'] }, status: 'COMPLETED' },
    include: {
      winner: true,
      team1: true,
      team2: true,
    },
  })
  if (!finalMatch?.winner) return res.status(400).json({ error: 'Final match has no winner' })

  const winnerTeam  = finalMatch.winner
  const runnerUpTeam = winnerTeam.id === finalMatch.team1Id ? finalMatch.team2 : finalMatch.team1

  if (!runnerUpTeam) {
    return res.status(400).json({ error: 'No se pudo determinar el equipo subcampeón' })
  }

  // ── Aggregate per-player stats for winner and runner-up teams ────────────────
  const isPremadeFormat = tournament.format === 'PREMADE'

  // For DRAFT: fetch DraftTeam.members (userId) to handle potentially stale teamIds from group phase.
  // For PREMADE: DraftTeam.members is always empty (only captainId is stored), so we fall back to
  //   filtering by the teamId stored on each stat row, which IS consistent for PREMADE tournaments
  //   (a PREMADE team's DraftTeam.id never changes between phases).
  const [winnerTeamFull, runnerUpTeamFull] = isPremadeFormat
    ? [null, null]
    : await Promise.all([
        prisma.draftTeam.findUnique({ where: { id: winnerTeam.id },   include: { members: { select: { userId: true } } } }),
        prisma.draftTeam.findUnique({ where: { id: runnerUpTeam.id }, include: { members: { select: { userId: true } } } }),
      ])

  const playerStatRows = await prisma.playerMatchStat.findMany({
    where: { match: { tournamentId } },
    include: { user: { select: { steamId: true, steamAvatar: true, faceitLevel: true } } },
  })

  // DRAFT: filter by DraftTeam.members userId set
  const winnerMemberIds   = new Set([winnerTeam.captainId,   ...( winnerTeamFull?.members.map(m => m.userId) ?? [])])
  const runnerUpMemberIds = new Set([runnerUpTeam.captainId, ...(runnerUpTeamFull?.members.map(m => m.userId) ?? [])])
  // PREMADE: build faceitId → teamId map from the stat rows (consistent across all phases)
  const faceitIdTeamMap = new Map<string, string>()
  if (isPremadeFormat) {
    for (const s of playerStatRows) {
      if (!faceitIdTeamMap.has(s.faceitId) && s.teamId) faceitIdTeamMap.set(s.faceitId, s.teamId)
    }
  }

  type PlayerAcc = {
    faceitId: string; nickname: string; faceitAvatar: string | null; steamAvatar: string | null
    faceitLevel: number | null; userId: string | null; steamId: string | null
    kills: number; deaths: number; assists: number; headshots: number
    _hsSum: number; _adrSum: number; matchesPlayed: number
  }
  const byPlayer = new Map<string, PlayerAcc>()
  for (const s of playerStatRows) {
    const sAny = s as any
    const ex = byPlayer.get(s.faceitId)
    if (ex) {
      ex.kills += s.kills; ex.deaths += s.deaths; ex.assists += s.assists; ex.headshots += s.headshots
      ex._hsSum += s.hsPercent; ex._adrSum += s.adr; ex.matchesPlayed++
      if (!ex.faceitAvatar && sAny.faceitAvatar) ex.faceitAvatar = sAny.faceitAvatar
      if (!ex.faceitLevel && s.user?.faceitLevel) ex.faceitLevel = s.user.faceitLevel
      if (!ex.userId && s.userId) ex.userId = s.userId
      if (!ex.steamId && s.user?.steamId) ex.steamId = s.user.steamId
    } else {
      byPlayer.set(s.faceitId, {
        faceitId: s.faceitId, nickname: s.nickname,
        faceitAvatar: sAny.faceitAvatar ?? null,
        steamAvatar: s.user?.steamAvatar ?? null,
        faceitLevel: s.user?.faceitLevel ?? null,
        userId: s.userId ?? null,
        steamId: s.user?.steamId ?? null,
        kills: s.kills, deaths: s.deaths, assists: s.assists, headshots: s.headshots,
        _hsSum: s.hsPercent, _adrSum: s.adr, matchesPlayed: 1,
      })
    }
  }
  const mapPlayer = (p: PlayerAcc) => ({
    faceitId:     p.faceitId,
    steamId:      p.steamId,
    nickname:     p.nickname,
    avatar:       p.steamAvatar ?? p.faceitAvatar ?? null,
    faceitLevel:  p.faceitLevel,
    kills:        p.kills,
    deaths:       p.deaths,
    assists:      p.assists,
    kd:           p.deaths > 0 ? +(p.kills / p.deaths).toFixed(2) : p.kills,
    avgAdr:       +(p._adrSum / p.matchesPlayed).toFixed(1),
    avgHs:        +(p._hsSum / p.matchesPlayed).toFixed(1),
    matchesPlayed: p.matchesPlayed,
  })
  // Assign players to their team
  const winnerPlayers = [...byPlayer.values()].filter(p =>
    isPremadeFormat
      ? faceitIdTeamMap.get(p.faceitId) === winnerTeam.id
      : p.userId && winnerMemberIds.has(p.userId)
  ).map(mapPlayer)
  const runnerUpPlayers = [...byPlayer.values()].filter(p =>
    isPremadeFormat
      ? faceitIdTeamMap.get(p.faceitId) === runnerUpTeam.id
      : p.userId && runnerUpMemberIds.has(p.userId)
  ).map(mapPlayer)

  // ── Champion path — all matches won by the winner, in phase order ────────────
  const phaseOrder = ['GROUP', 'ROUND_OF_16', 'QUARTER_FINAL', 'SEMI_FINAL', 'FINAL']
  const wonMatches = await prisma.match.findMany({
    where: { tournamentId, winnerId: winnerTeam.id, status: 'COMPLETED' },
    include: {
      team1: { select: { name: true, teamNumber: true } },
      team2: { select: { name: true, teamNumber: true } },
      mapResults: true,
    },
  })
  const phaseLabel: Record<string, string> = {
    GROUP: 'Fase de Grupos', ROUND_OF_16: 'Octavos', QUARTER_FINAL: 'Cuartos',
    SEMI_FINAL: 'Semifinal', FINAL: 'Final',
  }
  const championPath = wonMatches
    .sort((a, b) => phaseOrder.indexOf(a.phase) - phaseOrder.indexOf(b.phase))
    .map(m => {
      const opponentTeam = m.team1Id === winnerTeam.id ? m.team2 : m.team1
      const opponentName = opponentTeam ? (opponentTeam.name ?? `Equipo ${opponentTeam.teamNumber}`) : 'TBD'
      // Map score: winner maps won vs opponent maps won
      const winnerIsT1 = m.team1Id === winnerTeam.id
      // Per-map round scores from winner's perspective: "16-10", "16-10 · 8-16 · 16-12"
      const perMapScores = m.mapResults
        .sort((a, b) => a.mapNumber - b.mapNumber)
        .map(r => {
          const wRounds = winnerIsT1 ? r.rounds1 : r.rounds2
          const oRounds = winnerIsT1 ? r.rounds2 : r.rounds1
          return `${wRounds}-${oRounds}`
        })
      return {
        phase: phaseLabel[m.phase] ?? m.phase,
        opponent: opponentName,
        score: perMapScores.length > 0 ? perMapScores.join(' · ') : null,
        faceitMatchId: m.faceitMatchId ?? null,
      }
    })

  // ── Prize amounts from coin transactions ────────────────────────────────────
  const championTx = await prisma.coinTransaction.findFirst({
    where: { tournamentId, type: 'TOURNAMENT_PRIZE_CHAMPION' },
    select: { amount: true },
  })
  const runnerUpTx = await prisma.coinTransaction.findFirst({
    where: { tournamentId, type: 'TOURNAMENT_PRIZE_RUNNER_UP' },
    select: { amount: true },
  })

  // ── All-teams placement ranking ─────────────────────────────────────────────
  // Build placement entries for every team: 1st, 2nd, 3rd–4th, 5th–8th, 9th–16th…
  // Each entry has { placement, label, captainId } so the frontend can look up by captainId.
  const eliminatedMatches = await prisma.match.findMany({
    where: { tournamentId, status: 'COMPLETED', phase: { in: ['SEMI_FINAL', 'ELIMINATION', 'UPPER', 'LOWER'] } },
    include: { team1: { select: { id: true, captainId: true, name: true, teamNumber: true } },
               team2: { select: { id: true, captainId: true, name: true, teamNumber: true } } },
  })

  // Group losers by phase → determines placement range
  const phaseToPlacement: Record<string, { placement: number; label: string }> = {
    SEMI_FINAL:  { placement: 3, label: '3°–4°' },
    ELIMINATION: { placement: 5, label: '5°–8°' },
    LOWER:       { placement: 5, label: '5°–8°' },
    UPPER:       { placement: 5, label: '5°–8°' },
  }

  type PlacementEntry = { captainId: string; teamId: string; name: string; placement: number; label: string }
  const placementMap = new Map<string, PlacementEntry>()

  // Seed 1st and 2nd
  placementMap.set(winnerTeam.captainId,   { captainId: winnerTeam.captainId,   teamId: winnerTeam.id,   name: winnerTeam.name   ?? `Equipo ${winnerTeam.teamNumber}`,   placement: 1, label: '1°' })
  placementMap.set(runnerUpTeam.captainId, { captainId: runnerUpTeam.captainId, teamId: runnerUpTeam.id, name: runnerUpTeam.name ?? `Equipo ${runnerUpTeam.teamNumber}`, placement: 2, label: '2°' })

  // Seed losers by phase
  for (const m of eliminatedMatches) {
    const loserTeam = m.team1Id === m.winnerId ? m.team2 : m.team1
    if (!loserTeam || placementMap.has(loserTeam.captainId)) continue
    const p = phaseToPlacement[m.phase]
    if (p) placementMap.set(loserTeam.captainId, { captainId: loserTeam.captainId, teamId: loserTeam.id, name: loserTeam.name ?? `Equipo ${loserTeam.teamNumber}`, ...p })
  }

  const placements = [...placementMap.values()].sort((a, b) => a.placement - b.placement)

  // Team avatars (from PREMADE registration data)
  const [reg1, reg2] = await Promise.all([
    prisma.tournamentRegistration.findFirst({
      where: { tournamentId, userId: winnerTeam.captainId },
      select: { faceitTeamAvatar: true },
    }),
    prisma.tournamentRegistration.findFirst({
      where: { tournamentId, userId: runnerUpTeam.captainId },
      select: { faceitTeamAvatar: true },
    }),
  ])

  res.json({
    tournamentName:     tournament.name,
    trophyImageUrl:     tournament.trophyImageUrl ?? null,
    winner: {
      teamId:     winnerTeam.id,
      name:       winnerTeam.name ?? `Equipo ${winnerTeam.teamNumber}`,
      avatar:     reg1?.faceitTeamAvatar ?? null,
      prize:      (championTx?.amount ?? tournament.coinsWinner) * (tournament.format === 'DRAFT' ? (winnerPlayers.length || 1) : 1),
      prizePerPlayer: championTx?.amount ?? tournament.coinsWinner,
      players:    winnerPlayers,
    },
    runnerUp: {
      teamId:     runnerUpTeam.id,
      name:       runnerUpTeam.name ?? `Equipo ${runnerUpTeam.teamNumber}`,
      avatar:     reg2?.faceitTeamAvatar ?? null,
      prize:      (runnerUpTx?.amount ?? tournament.coinsRunnerUp) * (tournament.format === 'DRAFT' ? (runnerUpPlayers.length || 1) : 1),
      prizePerPlayer: runnerUpTx?.amount ?? tournament.coinsRunnerUp,
      players:    runnerUpPlayers,
    },
    championPath,
    placements,
  })
})

// POST /api/tournaments/:id/teams/:teamId/verify-faceit [AUTH]
// Verifies that a FACEIT team contains exactly the same 5 players as the draft team.
// On success, also confirms the team so the status is broadcast via socket.
tournamentsRouter.post('/:id/teams/:teamId/verify-faceit', requireAuth, async (req: AuthRequest, res: Response) => {
  const { id: tournamentId, teamId } = req.params
  const { faceitTeamUrl } = req.body as { faceitTeamUrl?: string }

  if (!faceitTeamUrl?.trim()) {
    return res.status(400).json({ ok: false, error: 'Ingresá el link del equipo de FACEIT.' })
  }

  // Extract team UUID from URL — accepts both full URL and bare UUID
  const match = faceitTeamUrl.trim().match(
    /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i
  )
  if (!match) {
    return res.status(400).json({ ok: false, error: 'No se pudo extraer el ID del equipo del link. Verificá que el link sea correcto (ej: https://www.faceit.com/en/teams/abc123...).' })
  }
  const faceitTeamId = match[1]

  // Load the draft team with all members + their faceitNickname
  const draftTeam = await prisma.draftTeam.findFirst({
    where: { id: teamId, tournamentId },
    include: {
      captain: { select: { id: true, steamUsername: true, faceitNickname: true, faceitId: true } },
      members: {
        include: {
          user: { select: { id: true, steamUsername: true, faceitNickname: true, faceitId: true } },
        },
      },
    },
  })

  if (!draftTeam) {
    return res.status(404).json({ ok: false, error: 'Equipo no encontrado.' })
  }

  // Authorization: must be captain or admin
  if (!req.isAdmin && draftTeam.captainId !== req.userId) {
    return res.status(403).json({ ok: false, error: 'Solo el capitán puede verificar el equipo.' })
  }

  // All draft players (captain + members) — we verify by faceitId (permanent UUID),
  // falling back to display name for error messages.
  const draftPlayers = [
    {
      steamUsername: draftTeam.captain.steamUsername,
      faceitNickname: draftTeam.captain.faceitNickname,
      faceitId: draftTeam.captain.faceitId,
    },
    ...draftTeam.members.map(m => ({
      steamUsername: m.user.steamUsername,
      faceitNickname: m.user.faceitNickname,
      faceitId: m.user.faceitId,
    })),
  ]

  // Fetch FACEIT team
  let faceitTeam: Awaited<ReturnType<typeof faceitService.getTeamById>>
  try {
    faceitTeam = await faceitService.getTeamById(faceitTeamId)
  } catch {
    return res.status(502).json({ ok: false, error: 'No se pudo conectar con la API de FACEIT. Intentá de nuevo.' })
  }

  if (!faceitTeam) {
    return res.status(404).json({ ok: false, error: 'No se encontró el equipo en FACEIT. Verificá el link.' })
  }

  // Log the raw member objects so we can see the exact field names the API uses
  console.log('[verify-faceit] raw members sample:', JSON.stringify(faceitTeam.members[0] ?? null))

  // FACEIT API may use 'user_id' or 'guid' — extract whatever UUID-like field is present
  const extractMemberId = (m: Record<string, unknown>): string | null =>
    (m.user_id ?? m.guid ?? m.player_id ?? null) as string | null

  const faceitMemberIds = new Set(
    faceitTeam.members.map(m => extractMemberId(m as Record<string, unknown>)).filter(Boolean)
  )

  const missingPlayers: string[] = []   // have faceitId but not in team
  const noFaceitPlayers: string[] = []  // no faceitId stored at all

  for (const player of draftPlayers) {
    if (!player.faceitId) {
      noFaceitPlayers.push(player.steamUsername)
      continue
    }
    if (!faceitMemberIds.has(player.faceitId)) {
      missingPlayers.push(player.faceitNickname ?? player.steamUsername)
    }
  }

  // Debug info — always returned so we can diagnose mismatches during testing
  const debugInfo = {
    faceitTeamMemberIds: Array.from(faceitMemberIds),
    faceitMembersRaw: faceitTeam.members,
    ourPlayers: draftPlayers.map(p => ({
      display: p.faceitNickname ?? p.steamUsername,
      faceitId: p.faceitId,
      inTeam: p.faceitId ? faceitMemberIds.has(p.faceitId) : false,
    })),
  }

  if (noFaceitPlayers.length > 0) {
    return res.json({
      ok: false,
      faceitTeamName: faceitTeam.name,
      error: `Los siguientes jugadores no tienen cuenta de FACEIT vinculada en la app: ${noFaceitPlayers.join(', ')}`,
      noFaceitPlayers,
      debug: debugInfo,
    })
  }

  if (missingPlayers.length > 0) {
    return res.json({
      ok: false,
      faceitTeamName: faceitTeam.name,
      error: `Faltan jugadores en el equipo de FACEIT`,
      missingPlayers,
      debug: debugInfo,
    })
  }

  // All players verified — persist the FACEIT team name on the DraftTeam record
  // so it shows up in zones, standings, and bracket display.
  await prisma.draftTeam.update({
    where: { id: teamId },
    data:  { name: faceitTeam.name },
  })

  // Confirm the team and broadcast via socket
  const confirmedTeams = confirmTeam(tournamentId, teamId)
  try {
    const io = getSocketServer()
    io.to(`tournament:${tournamentId}`).emit('draft:team_confirmed', { teamId, confirmedTeams, teamName: faceitTeam.name })
  } catch {
    // Socket may not be initialized in test environments
  }

  res.json({
    ok: true,
    faceitTeamName: faceitTeam.name,
    confirmedTeams,
  })
})

// ── Check-in ──────────────────────────────────────────────────────────────────

// POST /api/tournaments/:id/bulk-checkin [ADMIN or CREATOR] — testing helper: mark all confirmed registrations as checked-in
tournamentsRouter.post('/:id/bulk-checkin', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return
  const tournament = await prisma.tournament.findUnique({ where: { id: req.params.id } })
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })

  const result = await prisma.tournamentRegistration.updateMany({
    where: { tournamentId: req.params.id, status: { in: ['CONFIRMED', 'WAITLISTED'] }, checkedIn: false },
    data: { checkedIn: true, checkedInAt: new Date() },
  })

  res.json({ ok: true, updated: result.count })
})

// POST /api/tournaments/:id/registrations/:registrationId/force-checkin [ADMIN or CREATOR]
tournamentsRouter.post('/:id/registrations/:registrationId/force-checkin', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return

  const registration = await prisma.tournamentRegistration.findUnique({
    where: { id: req.params.registrationId },
  })
  if (!registration || registration.tournamentId !== req.params.id) {
    return res.status(404).json({ error: 'Registration not found' })
  }
  if (registration.checkedIn) {
    return res.status(200).json({ ok: true, alreadyCheckedIn: true })
  }

  await prisma.tournamentRegistration.update({
    where: { id: registration.id },
    data: { checkedIn: true, checkedInAt: new Date() },
  })

  res.json({ ok: true })
})

// POST /api/tournaments/:id/checkin — player confirms attendance
tournamentsRouter.post('/:id/checkin', requireAuth, async (req: AuthRequest, res: Response) => {
  const tournament = await prisma.tournament.findUnique({ where: { id: req.params.id } })
  if (!tournament) return res.status(404).json({ error: 'Torneo no encontrado' })

  if (!tournament.checkInOpenAt || !tournament.scheduledStartAt) {
    return res.status(400).json({ error: 'Este torneo no tiene fase de check-in' })
  }

  const now = new Date()
  const checkInCloseAt = computeCheckInCloseAt(tournament.scheduledStartAt)
  if (now < tournament.checkInOpenAt) {
    return res.status(400).json({ error: 'El check-in aún no está abierto' })
  }
  if (checkInCloseAt && now >= checkInCloseAt) {
    return res.status(400).json({ error: 'El check-in ya cerró' })
  }

  // ── Midpoint: first half = CONFIRMED only; second half = WAITLISTED allowed ──
  const checkInMidAt = new Date(
    tournament.checkInOpenAt.getTime() +
    (checkInCloseAt!.getTime() - tournament.checkInOpenAt.getTime()) / 2
  )

  const registration = await prisma.tournamentRegistration.findUnique({
    where: { userId_tournamentId: { userId: req.userId!, tournamentId: req.params.id } },
  })
  if (!registration) return res.status(404).json({ error: 'No estás inscripto en este torneo' })
  if (registration.status !== 'CONFIRMED' && registration.status !== 'WAITLISTED') {
    return res.status(400).json({ error: 'No podés hacer check-in con tu estado actual' })
  }
  if (registration.checkedIn) return res.status(200).json({ ok: true, alreadyCheckedIn: true, promoted: false })

  // Block waitlisted players during the first half of the check-in window
  if (registration.status === 'WAITLISTED' && now < checkInMidAt) {
    return res.status(400).json({
      error: 'Tu ventana de check-in aún no abrió. Los de lista de espera pueden hacer check-in a partir de la segunda mitad del tiempo.',
      waitlistCheckInOpenAt: checkInMidAt.toISOString(),
    })
  }

  // Check if tournament is already full (N check-ins reached)
  if (tournament.maxPlayers !== null) {
    const totalCheckedIn = await prisma.tournamentRegistration.count({
      where: { tournamentId: req.params.id, checkedIn: true },
    })
    if (totalCheckedIn >= tournament.maxPlayers) {
      return res.status(400).json({ error: 'El torneo ya está lleno', full: true })
    }
  }

  // Check-in is open to ALL registered players (CONFIRMED + WAITLISTED).
  // If WAITLISTED and a confirmed spot is available, promote instantly.
  let promoted = false
  await prisma.$transaction(async (tx) => {
    await tx.tournamentRegistration.update({
      where: { id: registration.id },
      data: { checkedIn: true, checkedInAt: now },
    })

    if (registration.status === 'WAITLISTED' && tournament.maxPlayers !== null) {
      // Count how many CONFIRMED players have already checked in
      const checkedInConfirmed = await tx.tournamentRegistration.count({
        where: { tournamentId: tournament.id, status: 'CONFIRMED', checkedIn: true },
      })
      if (checkedInConfirmed < tournament.maxPlayers) {
        // Spot available — promote immediately (no coin charge: everyone paid at registration)
        await tx.tournamentRegistration.update({
          where: { id: registration.id },
          data: { status: 'CONFIRMED' },
        })
        promoted = true
      }
    }
  })

  res.json({ ok: true, promoted })
})

// GET /api/tournaments/:id/checkin-status — admin or creator: see who checked in
tournamentsRouter.get('/:id/checkin-status', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return
  const tournament = await prisma.tournament.findUnique({ where: { id: req.params.id } })
  if (!tournament) return res.status(404).json({ error: 'Torneo no encontrado' })

  const registrations = await prisma.tournamentRegistration.findMany({
    where: { tournamentId: req.params.id, status: { in: ['CONFIRMED', 'WAITLISTED'] } },
    include: { user: { select: { id: true, steamId: true, steamUsername: true, steamAvatar: true, faceitNickname: true } } },
    orderBy: [{ checkedIn: 'desc' }, { registeredAt: 'asc' }],
  })

  const checkedIn = registrations.filter(r => r.checkedIn)
  const pending = registrations.filter(r => !r.checkedIn)

  res.json({
    tournamentId: tournament.id,
    checkInOpenAt: tournament.checkInOpenAt,
    scheduledStartAt: tournament.scheduledStartAt,
    total: registrations.length,
    checkedInCount: checkedIn.length,
    pendingCount: pending.length,
    checkedIn,
    pending,
  })
})

// ── FACEIT Championship link ───────────────────────────────────────────────────
//
// PATCH /api/tournaments/:id/championship [ADMIN or CREATOR]
//
// Links or unlinks a FACEIT Championship to a tournament.
// Once linked, the tournament poll job will auto-import results from the
// championship's matches using the FACEIT Data API v4 (no scraping, no cookies).
//
// Body: { faceitChampionshipId: string | null }
//   - Pass a UUID string to link a championship.
//   - Pass null or "" to unlink.
//
// The endpoint validates the championship exists on FACEIT before saving.
// Returns: { ok, faceitChampionshipId, championship: { name, status, game } | null }

tournamentsRouter.patch('/:id/championship', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return

  const tournament = await prisma.tournament.findUnique({ where: { id: req.params.id } })
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })

  const rawId = (req.body.faceitChampionshipId ?? '').toString().trim()
  const championshipId = rawId || null

  // If providing a new ID, verify it exists on FACEIT before storing
  let championshipInfo: Awaited<ReturnType<typeof getChampionship>> = null
  if (championshipId) {
    try {
      championshipInfo = await getChampionship(championshipId)
    } catch {
      return res.status(502).json({ error: 'No se pudo conectar con FACEIT. Intentá de nuevo.' })
    }
    if (!championshipInfo) {
      return res.status(400).json({ error: 'Championship no encontrado en FACEIT. Verificá el ID.' })
    }
  }

  await prisma.tournament.update({
    where: { id: req.params.id },
    data:  { faceitChampionshipId: championshipId },
  })

  console.log(`[Championship] Tournament ${req.params.id} linked to championship ${championshipId ?? '(unlinked)'}`)

  res.json({
    ok: true,
    faceitChampionshipId: championshipId,
    championship: championshipInfo
      ? { name: championshipInfo.name, status: championshipInfo.status, game: championshipInfo.game }
      : null,
  })
})

// ─── TOURNAMENT INTEREST ("Buscando Team") ────────────────────────────────────

// GET /api/tournaments/:id/interest — list players looking for a team (public)
tournamentsRouter.get('/:id/interest', optionalAuth, async (req: AuthRequest, res: Response) => {
  const interests = await prisma.tournamentInterest.findMany({
    where: { tournamentId: req.params.id },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      createdAt: true,
      userId: true,
      user: {
        select: {
          id: true,
          steamId: true,
          steamUsername: true,
          steamAvatar: true,
          faceitNickname: true,
          faceitLevel: true,
          faceitElo: true,
          faceitAvatar: true,
          primaryRole: true,
          secondaryRole: true,
          kd: true,
          winRate: true,
          hsPercent: true,
        },
      },
    },
  })
  res.json(interests)
})

// POST /api/tournaments/:id/interest — express interest (auth, PREMADE only)
tournamentsRouter.post('/:id/interest', requireAuth, async (req: AuthRequest, res: Response) => {
  const tournament = await prisma.tournament.findUnique({
    where: { id: req.params.id },
    select: { id: true, format: true, status: true },
  })
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })
  if (tournament.format !== 'PREMADE') return res.status(400).json({ error: 'Only available for PREMADE tournaments' })
  if (!['UPCOMING', 'REGISTRATION_OPEN'].includes(tournament.status)) {
    return res.status(400).json({ error: 'Tournament is not open for registration' })
  }

  // Check if user is already registered as part of a team
  const existing = await prisma.teamMember.findFirst({
    where: {
      userId: req.userId!,
      team: { tournamentId: req.params.id },
    },
  })
  if (existing) return res.status(400).json({ error: 'You are already registered with a team' })

  try {
    const interest = await prisma.tournamentInterest.create({
      data: { tournamentId: req.params.id, userId: req.userId! },
      select: { id: true, createdAt: true, userId: true },
    })
    res.status(201).json(interest)
  } catch {
    // Unique constraint violation — already interested
    res.status(409).json({ error: 'Already registered as interested' })
  }
})

// DELETE /api/tournaments/:id/interest — remove interest (auth)
tournamentsRouter.delete('/:id/interest', requireAuth, async (req: AuthRequest, res: Response) => {
  await prisma.tournamentInterest.deleteMany({
    where: { tournamentId: req.params.id, userId: req.userId! },
  })
  res.json({ ok: true })
})

// ─────────────────────────────────────────────────────────────────────────────

// GET /api/tournaments/:id/championship [ADMIN or CREATOR]
// Returns live status of the linked FACEIT championship (from FACEIT API).
tournamentsRouter.get('/:id/championship', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!await assertCanManage(req, res, req.params.id)) return

  const tournament = await prisma.tournament.findUnique({
    where:  { id: req.params.id },
    select: { faceitChampionshipId: true },
  })
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })
  if (!tournament.faceitChampionshipId) return res.json({ linked: false })

  try {
    const info = await getChampionship(tournament.faceitChampionshipId)
    if (!info) return res.json({ linked: true, error: 'Championship no encontrado en FACEIT (puede haber sido eliminado)' })
    res.json({ linked: true, championship: info })
  } catch {
    res.status(502).json({ error: 'No se pudo conectar con FACEIT' })
  }
})
