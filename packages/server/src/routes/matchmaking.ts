import { Router, Response } from 'express'
import crypto from 'crypto'
import { prisma } from '../lib/prisma'
import { requireAuth, AuthRequest } from '../middleware/auth'
import { getSocketServer } from '../socket'
import {
  validateEntry,
  tryMatch,
  acceptMatch,
  declineMatch,
  abandonMatch,
  getQueueStatus,
  resolveFromFaceitWebhook,
} from '../services/matchmaking.service'
import { pollMatchmakingResults } from '../jobs/matchmakingPoll'
import type { QueueMode } from '@drxft/shared'

export const matchmakingRouter = Router()

const VALID_MODES: QueueMode[] = ['SOLO_1V1', 'SOLO_5V5', 'PREMADE_5V5']

// POST /api/matchmaking/queue/join
matchmakingRouter.post('/queue/join', requireAuth, async (req: AuthRequest, res: Response) => {
  const { mode, faceitTeamId } = req.body as { mode: QueueMode; faceitTeamId?: string }

  if (!VALID_MODES.includes(mode))
    return res.status(400).json({ error: 'Modo de cola inválido' })

  if (mode === 'PREMADE_5V5' && !faceitTeamId?.trim())
    return res.status(400).json({ error: 'Debés especificar el ID de tu equipo de FACEIT para el modo premade' })

  const validation = await validateEntry(req.userId!, mode)
  if (!validation.ok) return res.status(400).json({ error: validation.reason })

  const { tier } = validation

  await prisma.queueEntry.upsert({
    where: { userId: req.userId! },
    update: { mode, tier, joinedAt: new Date(), faceitTeamId: faceitTeamId ?? null },
    create: { userId: req.userId!, mode, tier, faceitTeamId: faceitTeamId ?? null },
  })

  // Notify user they're in queue
  const io = getSocketServer()
  const status = await getQueueStatus(req.userId!)
  io.to(`matchmaking:${req.userId}`).emit('matchmaking:queue_update', {
    position: (status as any).position ?? 1,
    totalInQueue: (status as any).total ?? 1,
  })

  // Try to form a match
  await tryMatch(mode, tier)

  res.json({ ok: true, tier })
})

// DELETE /api/matchmaking/queue/leave
matchmakingRouter.delete('/queue/leave', requireAuth, async (req: AuthRequest, res: Response) => {
  await prisma.queueEntry.deleteMany({ where: { userId: req.userId! } })
  res.json({ ok: true })
})

// GET /api/matchmaking/queue/status
matchmakingRouter.get('/queue/status', requireAuth, async (req: AuthRequest, res: Response) => {
  const status = await getQueueStatus(req.userId!)
  res.json(status)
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
  const result = await abandonMatch(req.userId!, req.params.id)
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
          user: { select: { id: true, steamUsername: true, steamAvatar: true, faceitLevel: true, faceitElo: true, primaryRole: true } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
    take: 20,
  })
  res.json(matches)
})

// In-memory tracking of finish requests per match: matchId → Set<userId>
const finishRequests = new Map<string, Set<string>>()

// POST /api/matchmaking/matches/:id/request-finish — player signals match is done
matchmakingRouter.post('/matches/:id/request-finish', requireAuth, async (req: AuthRequest, res: Response) => {
  const matchId = req.params.id
  const userId = req.userId!

  const match = await prisma.matchmakingMatch.findUnique({
    where: { id: matchId },
    include: { participants: true },
  })
  if (!match || match.status !== 'IN_PROGRESS') return res.status(404).json({ error: 'Partida no encontrada' })

  const isParticipant = match.participants.some(p => p.userId === userId)
  if (!isParticipant) return res.status(403).json({ error: 'No sos participante' })

  if (!finishRequests.has(matchId)) finishRequests.set(matchId, new Set())
  finishRequests.get(matchId)!.add(userId)

  const requestCount = finishRequests.get(matchId)!.size
  const totalPlayers = match.participants.length

  console.log(`[Finish Request] Match ${matchId}: ${requestCount}/${totalPlayers} players requested`)

  const io = getSocketServer() as any
  // Notify all participants about the count
  for (const p of match.participants) {
    io.to(`matchmaking:${p.userId}`).emit('matchmaking:finish_requested', {
      matchId,
      requestCount,
      totalPlayers,
    })
  }

  // If all players requested, trigger the poll immediately
  if (requestCount >= totalPlayers) {
    finishRequests.delete(matchId)
    console.log(`[Finish Request] All players confirmed — triggering immediate poll for match ${matchId}`)
    pollMatchmakingResults().catch(console.error)
    return res.json({ ok: true, triggered: true })
  }

  res.json({ ok: true, triggered: false, requestCount, totalPlayers })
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
      return res.status(401).json({ error: 'Invalid signature' })
    }
  } else {
    console.log('[FACEIT Webhook Route] No secret configured — skipping validation')
  }

  try {
    const resolved = await resolveFromFaceitWebhook(req.body)
    console.log('[FACEIT Webhook Route] Resolved:', resolved)
    res.json({ ok: true, resolved })
  } catch (err) {
    console.error('FACEIT webhook error:', err)
    res.status(500).json({ error: 'Internal error' })
  }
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

  const modeLabel = { SOLO_1V1: '1v1', SOLO_5V5: '5v5 Solo', PREMADE_5V5: '5v5 Premade' }[match.mode as string] ?? '5v5'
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
    })
  }

  res.json({ ok: true, perWinner, winners: winners.map(w => w.userId) })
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
      where: { faceitId: { not: null } },
      select: { id: true, steamUsername: true, faceitId: true, faceitNickname: true },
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
      match: { select: { faceitMatchId: true } },
    },
  })
  res.json(transactions)
})
