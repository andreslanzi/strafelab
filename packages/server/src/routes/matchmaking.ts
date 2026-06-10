import { Router, Response } from 'express'
import crypto from 'crypto'
import axios from 'axios'
import { prisma } from '../lib/prisma'
import { requireAuth, AuthRequest } from '../middleware/auth'
import { sendAlert } from '../lib/alert'
import { getSocketServer } from '../socket'
import {
  acceptMatch,
  declineMatch,
  abandonMatch,
  resolveFromFaceitWebhook,
  getTier,
  getModeLabel,
  handleAcceptTimeout,
} from '../services/matchmaking.service'
import {
  getOpenLobbies,
  createLobby,
  joinLobby,
  leaveLobby,
  cancelLobby,
  getUserActiveLobby,
  addPremadeTeamMembers,
  seedFakeLobbies,
  lobbyKeepalive,
} from '../services/lobby.service'
import { pollMatchmakingResults } from '../jobs/matchmakingPoll'
import { ACCEPT_TIMEOUT_MS } from '@drxft/shared'
import type { QueueMode } from '@drxft/shared'
import { notifyLobbyCreated, type LobbyForNotify } from '../services/discord.service'
import { resolveFromFaceitWebhookForTournament } from '../services/tournamentFaceitWebhook.service'
import { resolveFromFaceitWebhookForLeaderboard } from '../services/leaderboardIngest.service'

export const matchmakingRouter = Router()

// ── In-memory queue reports (resets on server restart, that's fine) ───────────
type QueueReport = {
  id: string
  queue: string
  comment: string | null
  reporter: string
  reporterSteamId: string
  createdAt: string
}
const queueReports: QueueReport[] = []

// POST /api/matchmaking/lobbies/me/keepalive — reset lastSeenAt to prevent inactivity kick
matchmakingRouter.post('/lobbies/me/keepalive', requireAuth, async (req: AuthRequest, res: Response) => {
  await lobbyKeepalive(req.userId!)
  res.json({ ok: true })
})

// GET /api/matchmaking/status — check if user has an active match (waiting or in-progress)
matchmakingRouter.get('/status', requireAuth, async (req: AuthRequest, res: Response) => {
  const activeParticipant = await prisma.matchmakingParticipant.findFirst({
    where: { userId: req.userId!, match: { status: { in: ['WAITING_ACCEPT', 'IN_DRAFT', 'IN_PROGRESS'] } } },
    include: {
      match: {
        include: {
          participants: {
            include: {
              user: { select: { id: true, steamId: true, steamUsername: true, steamAvatar: true, faceitNickname: true, faceitLevel: true, faceitElo: true, primaryRole: true } },
            },
          },
        },
      },
    },
  })
  res.json({ activeMatch: activeParticipant?.match ?? null })
})

// ── Lobby routes ──────────────────────────────────────────────────────────────

// GET /api/matchmaking/lobbies — list all open lobbies
matchmakingRouter.get('/lobbies', requireAuth, async (_req, res: Response) => {
  const lobbies = await getOpenLobbies()
  res.json(lobbies)
})

// GET /api/matchmaking/lobbies/me — get the user's current active lobby
matchmakingRouter.get('/lobbies/me', requireAuth, async (req: AuthRequest, res: Response) => {
  const lobby = await getUserActiveLobby(req.userId!)
  res.json(lobby ?? null)
})

// POST /api/matchmaking/lobbies — create a new lobby
matchmakingRouter.post('/lobbies', requireAuth, async (req: AuthRequest, res: Response) => {
  const { mode, entryFee, minLevel, maxLevel, faceitTeamId, faceitTeamName, faceitTeamAvatar, format, scheduledAt } = req.body as {
    mode?: QueueMode
    entryFee?: number
    minLevel?: number | null
    maxLevel?: number | null
    faceitTeamId?: string | null
    faceitTeamName?: string | null
    faceitTeamAvatar?: string | null
    format?: 'BO1' | 'BO3' | 'BO5' | null
    scheduledAt?: string | null  // ISO string — only for PREMADE_5V5
  }

  if (!mode || !['SOLO_1V1', 'SOLO_5V5', 'PREMADE_5V5', 'DRAFT_5V5'].includes(mode))
    return res.status(400).json({ error: 'Modo inválido' })
  if (mode === 'PREMADE_5V5' && !faceitTeamId?.trim())
    return res.status(400).json({ error: 'Debés seleccionar un equipo de FACEIT para el modo Premade' })
  const MAX_ENTRY_FEE = 200000
  if (entryFee !== undefined && (entryFee < 0 || entryFee > MAX_ENTRY_FEE))
    return res.status(400).json({ error: `La entrada máxima para este modo es ${MAX_ENTRY_FEE.toLocaleString()} coins` })

  // Parse and validate scheduledAt (only accepted for PREMADE_5V5)
  let scheduledDate: Date | null = null
  if (scheduledAt && mode === 'PREMADE_5V5') {
    scheduledDate = new Date(scheduledAt)
    if (isNaN(scheduledDate.getTime())) return res.status(400).json({ error: 'Fecha inválida' })
    if (scheduledDate <= new Date()) return res.status(400).json({ error: 'El horario debe ser en el futuro' })
  }

  const result = await createLobby({
    creatorId: req.userId!,
    mode,
    entryFee: entryFee ?? 1000,
    minLevel: minLevel ?? null,
    maxLevel: maxLevel ?? null,
    faceitTeamId: faceitTeamId ?? null,
    faceitTeamName: faceitTeamName ?? null,
    faceitTeamAvatar: faceitTeamAvatar ?? null,
    format: format ?? null,
    scheduledAt: scheduledDate,
  })

  if (!result.ok) return res.status(400).json({ error: result.error })

  const lobby = result.lobby!

  // Discord: notify lobby created (only custom lobbies, not quickplay)
  if (!lobby.isQuickPlay) {
    const creator = await prisma.user.findUnique({
      where: { id: req.userId! },
      select: { steamUsername: true },
    })
    const l: LobbyForNotify = {
      id:               lobby.id,
      title:            lobby.title,
      mode:             lobby.mode,
      entryFee:         lobby.entryFee,
      minLevel:         lobby.minLevel,
      maxLevel:         lobby.maxLevel,
      maxPlayers:       lobby.maxPlayers,
      format:           lobby.format,
      faceitTeamName:   lobby.faceitTeamName,
      faceitTeamAvatar: lobby.faceitTeamAvatar,
      creatorUsername:  creator?.steamUsername ?? 'Jugador',
      scheduledAt:      scheduledDate,
    }
    void notifyLobbyCreated(l)
  }

  res.status(201).json(lobby)
})

// POST /api/matchmaking/lobbies/:id/join — join a lobby
// body (optional, for PREMADE): { faceitTeamId, faceitTeamName, faceitTeamAvatar }
matchmakingRouter.post('/lobbies/:id/join', requireAuth, async (req: AuthRequest, res: Response) => {
  const { faceitTeamId, faceitTeamName, faceitTeamAvatar } = req.body as {
    faceitTeamId?: string | null
    faceitTeamName?: string | null
    faceitTeamAvatar?: string | null
  }
  const result = await joinLobby(req.userId!, req.params.id, { faceitTeamId, faceitTeamName, faceitTeamAvatar })
  if (!result.ok) return res.status(400).json({ error: result.error })
  const lobby = await getUserActiveLobby(req.userId!)
  res.json({ ok: true, lobby })
})

// DELETE /api/matchmaking/lobbies/:id/leave — leave a lobby
matchmakingRouter.delete('/lobbies/:id/leave', requireAuth, async (req: AuthRequest, res: Response) => {
  const result = await leaveLobby(req.userId!, req.params.id)
  if (!result.ok) return res.status(400).json({ error: result.error })
  res.json({ ok: true })
})

// DELETE /api/matchmaking/lobbies/:id — cancel a lobby (creator or admin)
matchmakingRouter.delete('/lobbies/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const result = await cancelLobby(req.userId!, req.params.id, req.isAdmin ?? false)
  if (!result.ok) return res.status(400).json({ error: result.error })
  res.json({ ok: true })
})

// POST /api/matchmaking/lobbies/:id/add-team — add PREMADE team members via FACEIT player IDs
// body: { faceitPlayerIds: string[] }
matchmakingRouter.post('/lobbies/:id/add-team', requireAuth, async (req: AuthRequest, res: Response) => {
  const { faceitPlayerIds } = req.body as { faceitPlayerIds?: string[] }
  if (!Array.isArray(faceitPlayerIds) || faceitPlayerIds.length === 0)
    return res.status(400).json({ error: 'faceitPlayerIds es requerido' })

  const added = await addPremadeTeamMembers(req.params.id, faceitPlayerIds)
  res.json({ ok: true, added })
})

// ── Match routes ──────────────────────────────────────────────────────────────

// GET /api/matchmaking/matches/:id/draft-state — restore draft state after page refresh
matchmakingRouter.get('/matches/:id/draft-state', requireAuth, async (req: AuthRequest, res: Response) => {
  const { getMatchmakingDraftState } = await import('../services/matchmaking-draft.service')
  const state = getMatchmakingDraftState(req.params.id)
  if (!state) return res.status(404).json({ error: 'Draft no encontrado (el servidor puede haber reiniciado)' })
  // Verify the requesting user is a participant
  const participant = await prisma.matchmakingParticipant.findFirst({
    where: { matchId: req.params.id, userId: req.userId! },
  })
  if (!participant) return res.status(403).json({ error: 'No sos participante de este draft' })
  res.json({ matchId: req.params.id, state })
})

// POST /api/matchmaking/matches/:id/accept
matchmakingRouter.post('/matches/:id/accept', requireAuth, async (req: AuthRequest, res: Response) => {
  const result = await acceptMatch(req.userId!, req.params.id)
  if (!result.ok) return res.status(400).json({ error: result.error })
  res.json({ ok: true })
})

// POST /api/matchmaking/matches/:id/decline
matchmakingRouter.post('/matches/:id/decline', requireAuth, async (req: AuthRequest, res: Response) => {
  await declineMatch(req.userId!, req.params.id)
  res.json({ ok: true })
})

// POST /api/matchmaking/matches/:id/abandon
matchmakingRouter.post('/matches/:id/abandon', requireAuth, async (req: AuthRequest, res: Response) => {
  const result = await abandonMatch(req.userId!, req.params.id, req.isAdmin ?? false)
  if (!result.ok) return res.status(400).json({ error: result.error })
  res.json({ ok: true })
})

// GET /api/matchmaking/matches/history
matchmakingRouter.get('/matches/history', requireAuth, async (req: AuthRequest, res: Response) => {
  const matches = await prisma.matchmakingMatch.findMany({
    where: {
      participants: { some: { userId: req.userId! } },
      status: { in: ['COMPLETED', 'CANCELLED'] },
    },
    include: {
      participants: {
        include: {
          user: { select: { id: true, steamId: true, steamUsername: true, steamAvatar: true, faceitLevel: true, faceitElo: true, primaryRole: true } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
    take: 20,
  })
  res.json(matches)
})

// GET /api/matchmaking/matches/:id/summary — detailed post-match summary with FACEIT data
matchmakingRouter.get('/matches/:id/summary', requireAuth, async (req: AuthRequest, res: Response) => {
  const match = await prisma.matchmakingMatch.findUnique({
    where: { id: req.params.id },
    include: {
      participants: {
        include: {
          user: { select: { id: true, steamId: true, steamUsername: true, steamAvatar: true, faceitLevel: true, faceitElo: true, faceitNickname: true, primaryRole: true } },
        },
      },
    },
  })
  if (!match) return res.status(404).json({ error: 'Partida no encontrada' })

  // Verify requester is a participant
  const isParticipant = match.participants.some(p => p.userId === req.userId)
  if (!isParticipant) return res.status(403).json({ error: 'No sos participante de esta partida' })

  // Fetch FACEIT match details if we have the ID
  let faceitData: { mapName?: string; score?: string; matchUrl: string } | null = null
  if (match.faceitMatchId) {
    try {
      const { data: details } = await axios.get(`https://open.faceit.com/data/v4/matches/${match.faceitMatchId}`, {
        headers: { Authorization: `Bearer ${process.env.FACEIT_API_KEY}` },
        timeout: 8000,
      })
      // Extract map — voting.map.pick is the array of maps chosen; for BO1 it's one entry
      const mapPick: string[] = details?.voting?.map?.pick ?? []
      const rawMap: string = mapPick[0] ?? ''
      // Prettify map name: "de_mirage" → "Mirage"
      const mapName = rawMap.replace(/^de_/, '').replace(/^(.)/, (c: string) => c.toUpperCase()) || undefined

      // Score: results.score.faction1 vs faction2
      const score = details?.results?.score
      const factionKeys = details?.teams ? Object.keys(details.teams) : []
      const scoreStr = factionKeys.length === 2
        ? `${score?.[factionKeys[0]] ?? '?'} - ${score?.[factionKeys[1]] ?? '?'}`
        : undefined

      faceitData = {
        mapName,
        score: scoreStr,
        matchUrl: `https://www.faceit.com/en/cs2/room/${match.faceitMatchId}`,
      }
    } catch (err: any) {
      console.error(`[Summary] Failed to fetch FACEIT details for ${match.faceitMatchId}:`, err?.response?.status)
      // Return without FACEIT data — still show local result
      faceitData = { matchUrl: `https://www.faceit.com/en/cs2/room/${match.faceitMatchId}` }
    }
  }

  res.json({ ...match, faceit: faceitData })
})

// POST /api/matchmaking/matches/:id/request-finish — player reports their result (WIN or LOSS)
// Reports are persisted in DB so they survive server restarts / deploys.
// body: { result: 'WIN' | 'LOSS' }
matchmakingRouter.post('/matches/:id/request-finish', requireAuth, async (req: AuthRequest, res: Response) => {
  const matchId = req.params.id
  const userId = req.userId!
  const { result } = req.body as { result?: 'WIN' | 'LOSS' }

  if (result !== 'WIN' && result !== 'LOSS')
    return res.status(400).json({ error: 'result debe ser WIN o LOSS' })

  const match = await prisma.matchmakingMatch.findUnique({
    where: { id: matchId },
    include: { participants: true },
  })
  if (!match || match.status !== 'IN_PROGRESS') return res.status(404).json({ error: 'Partida no encontrada' })

  const participant = match.participants.find(p => p.userId === userId)
  if (!participant) return res.status(403).json({ error: 'No sos participante' })

  const myTeam = participant.team as 1 | 2

  // Check if this team already has a report (any participant on the team)
  const existingTeamReport = match.participants.find(p => p.team === myTeam && p.resultReport)
  if (existingTeamReport) {
    return res.json({ ok: true, resolved: false, alreadyReported: true })
  }

  // Persist the report in DB — survives restarts/deploys
  await prisma.matchmakingParticipant.update({
    where: { id: participant.id },
    data: { resultReport: result },
  })

  // Count how many teams have reported (one report per team counts)
  const allReports = await prisma.matchmakingParticipant.findMany({
    where: { matchId, resultReport: { not: null } },
    select: { team: true, resultReport: true },
  })

  // Deduplicate by team — take first report per team
  const byTeam = new Map<number, string>()
  for (const r of allReports) {
    if (!byTeam.has(r.team)) byTeam.set(r.team, r.resultReport!)
  }

  const totalTeams = 2
  const reportCount = byTeam.size

  console.log(`[Result Report] Match ${matchId}: team ${myTeam} reports ${result} (${reportCount}/${totalTeams} teams reported)`)

  const io = getSocketServer() as any
  for (const p of match.participants) {
    io.to(`matchmaking:${p.userId}`).emit('matchmaking:result_reported', {
      matchId,
      reportCount,
      totalTeams,
    })
  }

  // Both teams have reported — check consistency
  if (byTeam.size >= totalTeams) {
    const team1Report = byTeam.get(1)
    const team2Report = byTeam.get(2)

    let winnerTeam: 1 | 2 | null = null
    if (team1Report === 'WIN' && team2Report === 'LOSS') winnerTeam = 1
    else if (team1Report === 'LOSS' && team2Report === 'WIN') winnerTeam = 2

    if (winnerTeam) {
      // Consistent reports → resolve immediately
      console.log(`[Result Report] Consistent! Team ${winnerTeam} wins — resolving match ${matchId}`)

      const winners = match.participants.filter(p => p.team === winnerTeam)
      const perWinner = Math.floor(match.prizePool / winners.length)
      const modeLabel = getModeLabel(match.mode as QueueMode)

      let didResolve = false
      await prisma.$transaction(async (tx) => {
        const updated = await tx.matchmakingMatch.updateMany({
          where: { id: matchId, status: 'IN_PROGRESS' },
          data: { status: 'COMPLETED', winnerTeam, completedAt: new Date() },
        })
        if (updated.count === 0) return // already resolved concurrently

        didResolve = true
        for (const w of winners) {
          const updatedUser = await tx.user.update({
            where: { id: w.userId },
            data: { coins: { increment: perWinner } },
          })
          await tx.coinTransaction.create({
            data: {
              userId: w.userId,
              type: 'MATCH_WIN',
              amount: perWinner,
              balance: updatedUser.coins,
              description: `Victoria partida ${modeLabel}`,
              matchId,
            },
          })
        }
      })

      if (!didResolve) {
        return res.json({ ok: true, resolved: false, alreadyResolved: true })
      }

      for (const p of match.participants) {
        io.to(`matchmaking:${p.userId}`).emit('matchmaking:match_completed', {
          matchId,
          winnerTeam,
          coinsWon: p.team === winnerTeam ? perWinner : 0,
          faceitMatchId: match.faceitMatchId ?? null,
        })
      }

      return res.json({ ok: true, resolved: true, winnerTeam })
    } else {
      // Dispute: both say WIN or both say LOSS → notify admin
      console.log(`[Result Report] DISPUTE in match ${matchId} — team1=${team1Report} team2=${team2Report}`)
      for (const p of match.participants) {
        io.to(`matchmaking:${p.userId}`).emit('matchmaking:dispute', { matchId })
      }
      return res.json({ ok: true, resolved: false, dispute: true })
    }
  }

  res.json({ ok: true, resolved: false, reportCount, totalTeams })
})

// POST /api/matchmaking/webhook/faceit — FACEIT Hub webhook
matchmakingRouter.post('/webhook/faceit', async (req, res: Response) => {
  console.log('[FACEIT Webhook Route] Received request. Headers:', JSON.stringify(req.headers))
  console.log('[FACEIT Webhook Route] Body:', JSON.stringify(req.body))

  // Validate secret header sent by FACEIT webhook subscription
  const secret = process.env.FACEIT_HUB_WEBHOOK_SECRET
  if (secret) {
    const headerValue = (req.headers['secret-header'] ?? req.headers['authorization'] ?? '') as string
    console.log('[FACEIT Webhook Route] Secret check — expected:', secret, 'got:', headerValue)
    if (headerValue !== secret) {
      console.log('[FACEIT Webhook Route] Rejected — invalid secret')
      sendAlert('warn', 'Webhook FACEIT rechazado', 'Llegó un webhook con firma inválida. Puede ser un intento de spoofing o un secreto mal configurado.', [
        { name: 'Event', value: String(req.body?.event ?? 'unknown'), inline: true },
        { name: 'IP', value: String(req.ip ?? 'unknown'), inline: true },
        { name: 'Header recibido', value: headerValue ? `\`${headerValue.slice(0, 40)}...\`` : '*(vacío)*', inline: false },
      ])
      return res.status(401).json({ error: 'Invalid signature' })
    }
  } else {
    console.log('[FACEIT Webhook Route] No secret configured — skipping validation')
  }

  try {
    // Hub membership — mark user as joined
    if (req.body?.event === 'hub_user_joined') {
      const faceitId = req.body?.payload?.id ?? req.body?.payload?.player_id
      if (faceitId) {
        await prisma.user.updateMany({ where: { faceitId }, data: { faceitHubMember: true } })
        console.log('[FACEIT Webhook] hub_user_joined — faceitId:', faceitId)
      }
      return res.json({ ok: true, resolved: true })
    }

    // Try matchmaking lobbies first; if not found, try tournament matches
    let resolved = await resolveFromFaceitWebhook(req.body)
    console.log('[FACEIT Webhook Route] Matchmaking resolved:', resolved)

    if (!resolved) {
      resolved = await resolveFromFaceitWebhookForTournament(req.body)
      console.log('[FACEIT Webhook Route] Tournament resolved:', resolved)
    }

    if (!resolved) {
      resolved = await resolveFromFaceitWebhookForLeaderboard(req.body)
      console.log('[FACEIT Webhook Route] Leaderboard resolved:', resolved)
    }

    res.json({ ok: true, resolved })
  } catch (err) {
    console.error('FACEIT webhook error:', err)
    res.status(500).json({ error: 'Internal error' })
  }
})

// POST /api/matchmaking/admin/seed-lobbies — create fake lobbies for visual testing
// body: { count?: number }  (default 5)
matchmakingRouter.post('/admin/seed-lobbies', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.isAdmin) return res.status(403).json({ error: 'Forbidden' })
  const count = Number(req.body?.count) || 5
  const created = await seedFakeLobbies(count)
  res.json({ ok: true, created })
})

// DELETE /api/matchmaking/admin/clear-lobbies — remove all non-quick-play OPEN lobbies (testing)
matchmakingRouter.delete('/admin/clear-lobbies', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.isAdmin) return res.status(403).json({ error: 'Forbidden' })
  const deleted = await prisma.lobby.updateMany({
    where: { status: 'OPEN', isQuickPlay: false },
    data: { status: 'CANCELLED' },
  })
  res.json({ ok: true, cancelled: deleted.count })
})

// POST /api/matchmaking/admin/resolve — manually resolve a stuck match
matchmakingRouter.post('/admin/resolve', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.isAdmin) return res.status(403).json({ error: 'Forbidden' })

  const { matchId, winnerTeam } = req.body as { matchId: string; winnerTeam: 1 | 2 }
  if (!matchId || ![1, 2].includes(winnerTeam))
    return res.status(400).json({ error: 'matchId y winnerTeam (1|2) son requeridos' })

  const match = await prisma.matchmakingMatch.findUnique({
    where: { id: matchId },
    include: { participants: true },
  })
  if (!match) return res.status(404).json({ error: 'Match no encontrado' })
  if (match.status !== 'IN_PROGRESS' && match.status !== 'WAITING_ACCEPT')
    return res.status(400).json({ error: `Match en estado ${match.status}, no se puede resolver` })

  const winners = match.participants.filter(p => p.team === winnerTeam)
  const perWinner = Math.floor(match.prizePool / winners.length)

  const modeLabel = { SOLO_1V1: '1v1', SOLO_5V5: '5v5 Solo', PREMADE_5V5: '5v5 Premade', DRAFT_5V5: '5v5 Draft' }[match.mode as string] ?? '5v5'
  await prisma.$transaction(async (tx) => {
    await tx.matchmakingMatch.update({
      where: { id: matchId },
      data: { status: 'COMPLETED', winnerTeam, completedAt: new Date() },
    })
    for (const w of winners) {
      const updated = await tx.user.update({ where: { id: w.userId }, data: { coins: { increment: perWinner } } })
      await tx.coinTransaction.create({
        data: {
          userId: w.userId,
          type: 'MATCH_WIN',
          amount: perWinner,
          balance: updated.coins,
          description: `Victoria partida ${modeLabel}`,
          matchId,
        },
      })
    }
  })

  const io = getSocketServer()
  for (const p of match.participants) {
    io.to(`matchmaking:${p.userId}`).emit('matchmaking:match_completed', {
      matchId,
      winnerTeam,
      coinsWon: p.team === winnerTeam ? perWinner : 0,
      faceitMatchId: match.faceitMatchId ?? null,
    })
  }

  res.json({ ok: true, perWinner, winners: winners.map(w => w.userId) })
})

// POST /api/matchmaking/admin/cancel-match — cancel any active match, refund all coins, no penalties
matchmakingRouter.post('/admin/cancel-match', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.isAdmin) return res.status(403).json({ error: 'Forbidden' })

  const { matchId } = req.body as { matchId: string }
  if (!matchId) return res.status(400).json({ error: 'matchId requerido' })

  const match = await prisma.matchmakingMatch.findUnique({
    where: { id: matchId },
    include: { participants: true },
  })
  if (!match) return res.status(404).json({ error: 'Match no encontrado' })

  const cancelable: string[] = ['WAITING_ACCEPT', 'IN_DRAFT', 'IN_PROGRESS']
  if (!cancelable.includes(match.status))
    return res.status(400).json({ error: `Match en estado ${match.status}, no se puede cancelar` })

  await prisma.$transaction(async (tx) => {
    await tx.matchmakingMatch.update({
      where: { id: matchId },
      data: { status: 'CANCELLED', completedAt: new Date() },
    })
    // Refund entry fee to everyone who had coins deducted
    for (const p of match.participants.filter(p => p.coinsDeducted)) {
      const updated = await tx.user.update({
        where: { id: p.userId },
        data: { coins: { increment: match.entryFee } },
      })
      await tx.coinTransaction.create({
        data: {
          userId: p.userId,
          type: 'MATCH_REFUND',
          amount: match.entryFee,
          balance: updated.coins,
          description: 'Reembolso — partida cancelada por admin',
          matchId,
        },
      })
    }
  })

  const io = getSocketServer()
  for (const p of match.participants) {
    io.to(`matchmaking:${p.userId}`).emit('matchmaking:match_cancelled', { reason: 'player_abandoned', requeued: false })
  }

  res.json({ ok: true, refunded: match.participants.filter(p => p.coinsDeducted).length })
})

// POST /api/matchmaking/admin/seed-bot-stats — assign random fake FACEIT stats to bot users (no faceitId)
matchmakingRouter.post('/admin/seed-bot-stats', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.isAdmin) return res.status(403).json({ error: 'Forbidden' })

  // ELO ranges per FACEIT level (approximate real thresholds)
  const ELO_RANGE: Record<number, [number, number]> = {
    1:  [100,  500],
    2:  [500,  750],
    3:  [750,  900],
    4:  [900,  1050],
    5:  [1050, 1200],
    6:  [1200, 1400],
    7:  [1400, 1600],
    8:  [1600, 1900],
    9:  [1900, 2300],
    10: [2300, 3500],
  }

  const randInt = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min

  // Only update users that have no FACEIT account linked (the bots)
  const bots = await prisma.user.findMany({
    where: { faceitId: null },
    select: { id: true, steamUsername: true },
  })

  let updated = 0
  for (const bot of bots) {
    const level = randInt(1, 10)
    const [eloMin, eloMax] = ELO_RANGE[level]
    const elo = randInt(eloMin, eloMax)
    // Stats scale loosely with level — higher level = better stats
    const levelPct = (level - 1) / 9 // 0..1
    const kd       = parseFloat((0.6 + levelPct * 1.0 + (Math.random() - 0.5) * 0.3).toFixed(2))    // 0.60–1.70
    const winRate  = parseFloat((40 + levelPct * 25 + (Math.random() - 0.5) * 8).toFixed(1))          // 40–65 %
    const hsPercent= parseFloat((30 + Math.random() * 30).toFixed(1))                                 // 30–60 %
    const adr      = parseFloat((55 + levelPct * 35 + (Math.random() - 0.5) * 10).toFixed(1))         // 55–90
    const faceitMatchesPlayed = randInt(20 + level * 10, 100 + level * 30)                             // more played = higher level
    // Use steamUsername as faceitNickname (already looks like a nickname)
    await prisma.user.update({
      where: { id: bot.id },
      data: {
        faceitLevel: level,
        faceitElo: elo,
        faceitNickname: bot.steamUsername,
        kd,
        winRate,
        hsPercent,
        adr,
        faceitMatchesPlayed,
      },
    })
    updated++
  }

  res.json({ ok: true, updated })
})

// GET /api/matchmaking/admin/debug — show active matches + user faceit IDs
matchmakingRouter.get('/admin/debug', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.isAdmin) return res.status(403).json({ error: 'Forbidden' })

  const [matches, users] = await Promise.all([
    prisma.matchmakingMatch.findMany({
      where: { status: { in: ['IN_PROGRESS', 'WAITING_ACCEPT'] } },
      include: {
        participants: {
          include: { user: { select: { id: true, steamUsername: true, faceitId: true, faceitNickname: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.user.findMany({
      select: { id: true, steamUsername: true, faceitId: true, faceitNickname: true },
      orderBy: { createdAt: 'asc' },
    }),
  ])

  res.json({ activeMatches: matches, usersWithFaceitId: users })
})

// POST /api/matchmaking/admin/poll — manually trigger FACEIT poll right now
matchmakingRouter.post('/admin/poll', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.isAdmin) return res.status(403).json({ error: 'Forbidden' })
  try {
    await pollMatchmakingResults()
    res.json({ ok: true, message: 'Poll completed — check server logs' })
  } catch (err: any) {
    res.status(500).json({ error: err?.message })
  }
})

// POST /api/matchmaking/admin/force-match — skip queue, instantly create a match between given users
// Useful for testing the full flow without needing real queued players.
// body: { mode, userIds: string[], autoAccept?: boolean, vsBot?: boolean }
//   mode       — SOLO_1V1 (2 users) | SOLO_5V5 | PREMADE_5V5 (10 users each)
//   userIds    — list of real user IDs to include (must match mode count)
//   autoAccept — if true, skip the accept phase and jump straight to IN_PROGRESS (coins deducted immediately)
//   vsBot      — SOLO_1V1 only: provide just 1 userId and auto-fill opponent from any other user in DB
matchmakingRouter.post('/admin/force-match', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.isAdmin) return res.status(403).json({ error: 'Forbidden' })

  const { mode, userIds: rawUserIds, autoAccept = false, vsBot = false } = req.body as {
    mode: QueueMode
    userIds: string[]
    autoAccept?: boolean
    vsBot?: boolean
  }

  const VALID_MODES: QueueMode[] = ['SOLO_1V1', 'SOLO_5V5', 'PREMADE_5V5', 'DRAFT_5V5']
  if (!VALID_MODES.includes(mode))
    return res.status(400).json({ error: 'Modo inválido' })

  // vsBot: provide 1–(expectedCount-1) real userIds, auto-fill the rest with other users from DB
  const expectedCount = mode === 'SOLO_1V1' ? 2 : 10
  let userIds = rawUserIds
  if (vsBot) {
    if (!rawUserIds || rawUserIds.length < 1 || rawUserIds.length >= expectedCount)
      return res.status(400).json({ error: `vsBot requiere entre 1 y ${expectedCount - 1} usuario(s) real(es)` })
    const botsNeeded = expectedCount - rawUserIds.length
    const bots = await prisma.user.findMany({
      where: { id: { notIn: rawUserIds } },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: botsNeeded,
    })
    if (bots.length < botsNeeded)
      return res.status(400).json({ error: `No hay suficientes usuarios en la DB para completar el partido (se necesitan ${botsNeeded} bots, hay ${bots.length})` })
    userIds = [...rawUserIds, ...bots.map(b => b.id)]
  }

  if (!Array.isArray(userIds) || userIds.length !== expectedCount)
    return res.status(400).json({ error: `${mode} requiere exactamente ${expectedCount} jugadores` })

  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: {
      id: true, steamUsername: true, steamAvatar: true,
      faceitId: true, faceitNickname: true, faceitLevel: true, faceitElo: true,
      kd: true, winRate: true, hsPercent: true, adr: true, faceitMatchesPlayed: true,
      primaryRole: true, coins: true,
    },
  })

  if (users.length !== expectedCount)
    return res.status(400).json({ error: `Solo se encontraron ${users.length}/${expectedCount} usuarios` })

  // Simple ELO balance across two teams
  const sorted = [...users].sort((a, b) => (b.faceitElo ?? 0) - (a.faceitElo ?? 0))
  const team1: typeof users = []
  const team2: typeof users = []
  let sum1 = 0, sum2 = 0
  for (const u of sorted) {
    if (sum1 <= sum2) { team1.push(u); sum1 += u.faceitElo ?? 0 }
    else { team2.push(u); sum2 += u.faceitElo ?? 0 }
  }

  const avgLevel = Math.round(users.reduce((s, u) => s + (u.faceitLevel ?? 5), 0) / users.length)
  const tier = getTier(avgLevel) ?? 'MID'
  const entryFee = 1000
  const prizePool = expectedCount * entryFee // 0% commission for test matches

  // ── DRAFT_5V5: always go through the draft phase, never jump to IN_PROGRESS ──
  if (mode === 'DRAFT_5V5') {
    const { createMatchmakingDraft } = await import('../services/matchmaking-draft.service')
    const io = getSocketServer() as any

    // Captains = top 2 ELO. Pool = rest. All start at team=0.
    const captain1User = sorted[0]
    const captain2User = sorted[1]
    const poolUsers    = sorted.slice(2)

    const match = await prisma.matchmakingMatch.create({
      data: {
        mode,
        tier,
        entryFee,
        prizePool,
        status: 'IN_DRAFT',
        participants: {
          create: [
            { userId: captain1User.id, team: 1, accepted: true, acceptedAt: new Date() },
            { userId: captain2User.id, team: 2, accepted: true, acceptedAt: new Date() },
            ...poolUsers.map(u => ({ userId: u.id, team: 0, accepted: true, acceptedAt: new Date() })),
          ],
        },
      },
    })

    const toInfo = (u: typeof users[0]) => ({
      userId: u.id,
      steamUsername: u.steamUsername,
      steamAvatar: u.steamAvatar,
      faceitLevel: u.faceitLevel,
      faceitElo: u.faceitElo,
      faceitNickname: u.faceitNickname,
      kd: u.kd,
      winRate: u.winRate,
      hsPercent: u.hsPercent,
      adr: u.adr,
      faceitMatchesPlayed: u.faceitMatchesPlayed,
    })

    const draftState = createMatchmakingDraft(
      match.id,
      toInfo(captain1User),
      toInfo(captain2User),
      poolUsers.map(toInfo),
    )

    for (const u of users) {
      io.to(`matchmaking:${u.id}`).emit('matchmaking:draft:start', { matchId: match.id, state: draftState })
    }

    return res.json({
      ok: true,
      matchId: match.id,
      mode,
      tier,
      autoAccept: false, // draft always requires human picks
      captain1: captain1User.steamUsername,
      captain2: captain2User.steamUsername,
      team1: [captain1User.steamUsername],
      team2: [captain2User.steamUsername],
    })
  }

  // ── Non-draft modes ──────────────────────────────────────────────────────────

  const matchStatus = autoAccept ? 'IN_PROGRESS' : 'WAITING_ACCEPT'

  const match = await prisma.matchmakingMatch.create({
    data: {
      mode,
      tier,
      entryFee,
      prizePool,
      status: matchStatus,
      participants: {
        create: [
          ...team1.map(u => ({
            userId: u.id, team: 1,
            ...(autoAccept ? { accepted: true, acceptedAt: new Date(), coinsDeducted: true } : {}),
          })),
          ...team2.map(u => ({
            userId: u.id, team: 2,
            ...(autoAccept ? { accepted: true, acceptedAt: new Date(), coinsDeducted: true } : {}),
          })),
        ],
      },
    },
    include: {
      participants: {
        include: {
          user: {
            select: {
              id: true, steamUsername: true, steamAvatar: true,
              faceitNickname: true, faceitLevel: true, faceitElo: true, primaryRole: true,
            },
          },
        },
      },
    },
  })

  // Deduct coins if autoAccept
  if (autoAccept) {
    await prisma.$transaction(async (tx) => {
      for (const p of match.participants) {
        const updated = await tx.user.update({
          where: { id: p.userId },
          data: { coins: { decrement: entryFee } },
        })
        await tx.coinTransaction.create({
          data: {
            userId: p.userId,
            type: 'MATCH_ENTRY',
            amount: -entryFee,
            balance: updated.coins,
            description: `[TEST] Entrada a partida ${getModeLabel(mode)}`,
            matchId: match.id,
          },
        })
      }
    })
  }

  // Emit socket events
  const io = getSocketServer() as any
  const t1Participants = match.participants.filter(p => p.team === 1)
  const t2Participants = match.participants.filter(p => p.team === 2)

  const mapP = (p: typeof match.participants[number]) => ({
    userId: p.userId, team: p.team as 1 | 2, accepted: p.accepted,
    user: {
      steamUsername: p.user.steamUsername, steamAvatar: p.user.steamAvatar,
      faceitLevel: p.user.faceitLevel, faceitElo: p.user.faceitElo,
      faceitNickname: p.user.faceitNickname, primaryRole: p.user.primaryRole,
    },
  })

  if (!autoAccept) {
    const eventPayload = {
      matchId: match.id,
      team1: t1Participants.map(mapP),
      team2: t2Participants.map(mapP),
      acceptDeadlineMs: ACCEPT_TIMEOUT_MS,
      prizePool: match.prizePool,
      entryFee: match.entryFee,
    }
    for (const p of match.participants) {
      io.to(`matchmaking:${p.userId}`).emit('matchmaking:match_found', eventPayload)
    }
    setTimeout(() => handleAcceptTimeout(match.id), ACCEPT_TIMEOUT_MS + 2000)
  } else {
    for (const p of match.participants) {
      io.to(`matchmaking:${p.userId}`).emit('matchmaking:match_start', {
        matchId: match.id,
        faceitHubUrl: null,
      })
    }
  }

  res.json({
    ok: true,
    matchId: match.id,
    mode,
    tier,
    autoAccept,
    team1: team1.map(u => u.steamUsername),
    team2: team2.map(u => u.steamUsername),
  })
})

// POST /api/matchmaking/report-queue — any logged-in user reports a blocked queue
matchmakingRouter.post('/report-queue', requireAuth, async (req: AuthRequest, res: Response) => {
  const { queue, comment } = req.body as { queue: string; comment?: string | null }
  if (!queue?.trim()) return res.status(400).json({ error: 'queue requerido' })

  const user = await prisma.user.findUnique({
    where: { id: req.userId },
    select: { steamUsername: true, steamId: true },
  })
  if (!user) return res.status(404).json({ error: 'User not found' })

  // Rate-limit: max 1 report per user per 5 minutes
  const recent = queueReports.filter(
    r => r.reporterSteamId === user.steamId &&
      Date.now() - new Date(r.createdAt).getTime() < 5 * 60 * 1000
  )
  if (recent.length > 0) {
    return res.status(429).json({ error: 'Ya enviaste un reporte en los últimos 5 minutos.' })
  }

  const report: QueueReport = {
    id: crypto.randomUUID(),
    queue: queue.trim(),
    comment: comment?.trim() || null,
    reporter: user.steamUsername,
    reporterSteamId: user.steamId,
    createdAt: new Date().toISOString(),
  }
  queueReports.unshift(report)
  // Keep only last 50
  if (queueReports.length > 50) queueReports.splice(50)

  // Notify admin via dedicated support Discord webhook
  const webhookUrl = process.env.DISCORD_SUPPORT_WEBHOOK_URL ?? process.env.DISCORD_PLATFORM_WEBHOOK_URL
  if (webhookUrl) {
    const appUrl = process.env.APP_URL ?? 'https://strafe-lab.com'
    axios.post(webhookUrl, {
      embeds: [{
        title: '🚨 Queue bloqueada reportada',
        color: 0xFF3B3B,
        fields: [
          { name: 'Queue', value: report.queue, inline: true },
          { name: 'Reportado por', value: report.reporter, inline: true },
          ...(report.comment ? [{ name: 'Comentario', value: report.comment, inline: false }] : []),
        ],
        footer: { text: `Ir al panel admin → ${appUrl}/matchmaking` },
        timestamp: report.createdAt,
      }],
    }).catch(() => { /* fire and forget */ })
  }

  res.json({ ok: true })
})

// GET /api/matchmaking/admin/queue-reports — list recent reports
matchmakingRouter.get('/admin/queue-reports', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.isAdmin) return res.status(403).json({ error: 'Forbidden' })
  res.json(queueReports)
})

// DELETE /api/matchmaking/admin/queue-reports/:id — dismiss a report
matchmakingRouter.delete('/admin/queue-reports/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.isAdmin) return res.status(403).json({ error: 'Forbidden' })
  const idx = queueReports.findIndex(r => r.id === req.params.id)
  if (idx !== -1) queueReports.splice(idx, 1)
  res.json({ ok: true })
})

// Shared headers for FACEIT internal API calls
function faceitInternalHeaders(cookieString: string) {
  return {
    'Cookie': cookieString,
    'Content-Type': 'application/json',
    'origin': 'https://www.faceit.com',
    'referer': 'https://www.faceit.com/',
    'faceit-referer': 'web-next',
  }
}

// PUT /api/matchmaking/admin/faceit-queue/:queueId — proxy open/close a FACEIT club queue
// FACEIT's internal API authenticates via cookies (__Host-AuthSession etc.), not a Bearer token.
// The admin extracts the cookie string from DevTools and sends it here; we forward it to FACEIT.
// body: { open: boolean, cookieString: string }
matchmakingRouter.put('/admin/faceit-queue/:queueId', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.isAdmin) return res.status(403).json({ error: 'Forbidden' })

  const { queueId } = req.params
  const { open, cookieString } = req.body as { open: boolean; cookieString: string }

  if (typeof open !== 'boolean') return res.status(400).json({ error: 'open must be boolean' })
  if (!cookieString?.trim()) return res.status(400).json({ error: 'cookieString requerido' })

  try {
    const response = await axios.put(
      `https://www.faceit.com/api/queue/v1/queue/${queueId}`,
      { open },
      { headers: faceitInternalHeaders(cookieString.trim()) }
    )
    res.json(response.data)
  } catch (err: any) {
    const status = err?.response?.status ?? 502
    const message = err?.response?.data?.message ?? err?.message ?? 'FACEIT request failed'
    res.status(status).json({ error: message, faceitStatus: status })
  }
})

// GET /api/matchmaking/admin/faceit-queue/:queueId — get current open/closed state
matchmakingRouter.get('/admin/faceit-queue/:queueId', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.isAdmin) return res.status(403).json({ error: 'Forbidden' })

  const { queueId } = req.params
  const cookieString = req.headers['x-faceit-cookie'] as string | undefined

  if (!cookieString?.trim()) return res.status(400).json({ error: 'x-faceit-cookie header requerido' })

  try {
    const response = await axios.get(
      `https://www.faceit.com/api/queue/v1/queue/${queueId}`,
      { headers: faceitInternalHeaders(cookieString.trim()) }
    )
    res.json(response.data)
  } catch (err: any) {
    const status = err?.response?.status ?? 502
    res.status(status).json({ error: err?.response?.data?.message ?? err?.message })
  }
})

// GET /api/matchmaking/coins/history — coin transaction history for current user
matchmakingRouter.get('/coins/history', requireAuth, async (req: AuthRequest, res: Response) => {
  const transactions = await prisma.coinTransaction.findMany({
    where: { userId: req.userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
    select: {
      id: true,
      type: true,
      amount: true,
      balance: true,
      description: true,
      matchId: true,
      createdAt: true,
      match: { select: { faceitMatchId: true, mode: true } },
    },
  })
  res.json(transactions)
})
