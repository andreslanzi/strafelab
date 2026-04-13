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

// POST /api/matchmaking/webhook/faceit — FACEIT Hub webhook
matchmakingRouter.post('/webhook/faceit', async (req, res: Response) => {
  // Validate HMAC signature if secret is configured
  const secret = process.env.FACEIT_HUB_WEBHOOK_SECRET
  if (secret) {
    const signature = req.headers['faceit-signature'] as string
    const expected = crypto
      .createHmac('sha256', secret)
      .update(JSON.stringify(req.body))
      .digest('hex')
    if (signature !== expected) {
      return res.status(401).json({ error: 'Invalid signature' })
    }
  }

  try {
    const resolved = await resolveFromFaceitWebhook(req.body)
    res.json({ ok: true, resolved })
  } catch (err) {
    console.error('FACEIT webhook error:', err)
    res.status(500).json({ error: 'Internal error' })
  }
})
