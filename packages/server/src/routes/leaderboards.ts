import { Router, Response } from 'express'
import { prisma } from '../lib/prisma'
import { AuthRequest, requireAuth, requireAdmin, optionalAuth } from '../middleware/auth'
import { FACEIT_QUEUES } from '../config/faceit.config'
import { TIEBREAKERS, rankEntries, type Tiebreaker } from '../services/leaderboardRanking.util'
import { getSocketServer } from '../socket'

export const leaderboardsRouter = Router()

const ENTRY_USER_SELECT = {
  id: true,
  steamId: true,
  steamUsername: true,
  steamAvatar: true,
  faceitNickname: true,
  faceitAvatar: true,
  faceitLevel: true,
  faceitElo: true,
} as const

// ── Helpers ────────────────────────────────────────────────────────────────────

function num(v: any, fallback = 0): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

/** Keep only valid tiebreaker values, preserve priority order, dedupe. */
function parseTiebreakers(input: any): Tiebreaker[] {
  if (!Array.isArray(input)) return []
  const valid = (input as any[]).filter((t): t is Tiebreaker => (TIEBREAKERS as readonly string[]).includes(t))
  return [...new Set(valid)]
}

/** Extract a FACEIT queue id (competition_id) from a pasted link or raw id. */
export function extractQueueId(input: string): string {
  const s = (input ?? '').trim()
  // FACEIT queue ids are 24-char hex (ObjectId-like). Hub/club ids are UUIDs.
  const objectId = s.match(/[0-9a-fA-F]{24}/)
  if (objectId) return objectId[0].toLowerCase()
  const uuid = s.match(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/)
  if (uuid) return uuid[0].toLowerCase()
  return s
}

function round(n: number, dp = 2): number {
  const f = 10 ** dp
  return Math.round(n * f) / f
}

function serializeEntry(e: any, rank: number) {
  const mp = e.matchesPlayed || 0
  return {
    userId: e.userId,
    rank,
    points: e.points,
    wins: e.wins,
    losses: e.losses,
    matchesPlayed: e.matchesPlayed,
    currentStreak: e.currentStreak,
    longestStreak: e.longestStreak,
    totalKills: e.totalKills,
    winRate: mp > 0 ? round((e.wins / mp) * 100, 1) : 0,
    avgKD: e.totalDeaths > 0 ? round(e.totalKills / e.totalDeaths, 2) : round(e.totalKills, 2),
    avgADR: mp > 0 ? round(e.sumAdr / mp, 1) : 0,
    avgHSPct: mp > 0 ? round(e.sumHsPct / mp, 1) : 0,
    user: e.user,
  }
}

function serializeLeaderboard(lb: any) {
  return {
    id: lb.id,
    title: lb.title,
    description: lb.description,
    bannerImageUrl: lb.bannerImageUrl,
    queueId: lb.queueId,
    pointsPerWin: lb.pointsPerWin,
    pointsPerLoss: lb.pointsPerLoss,
    streakThreshold: lb.streakThreshold,
    streakBonus: lb.streakBonus,
    tiebreakers: lb.tiebreakers,
    trophyImageUrl: lb.trophyImageUrl,
    startDate: lb.startDate,
    endDate: lb.endDate,
    status: lb.status,
    finalizedAt: lb.finalizedAt,
    closedAt: lb.closedAt,
    testMode: lb.testMode,
    createdAt: lb.createdAt,
  }
}

// ── GET /api/leaderboards — list ────────────────────────────────────────────────

leaderboardsRouter.get('/', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const boards = await prisma.leaderboard.findMany({
      where: req.isAdmin ? {} : { testMode: false },
      orderBy: [{ status: 'asc' }, { endDate: 'desc' }],
      include: { _count: { select: { entries: true } } },
    })
    res.json(
      boards.map((b) => ({
        ...serializeLeaderboard(b),
        participantCount: b._count.entries,
      })),
    )
  } catch (err) {
    console.error('[Leaderboards] list error', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── GET /api/leaderboards/:id — detail with ranked entries + prizes ─────────────

leaderboardsRouter.get('/:id', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const lb = await prisma.leaderboard.findUnique({
      where: { id: req.params.id },
      include: {
        prizes: { orderBy: { sortOrder: 'asc' } },
        entries: { include: { user: { select: ENTRY_USER_SELECT } } },
      },
    })
    if (!lb) return res.status(404).json({ error: 'Leaderboard not found' })
    if (lb.testMode && !req.isAdmin) return res.status(404).json({ error: 'Leaderboard not found' })

    const ranked = rankEntries(lb.entries, lb.tiebreakers as Tiebreaker[])
    const entries = ranked.map((e, i) => serializeEntry(e, i + 1))

    res.json({
      ...serializeLeaderboard(lb),
      participantCount: lb.entries.length,
      prizes: lb.prizes,
      entries,
    })
  } catch (err) {
    console.error('[Leaderboards] detail error', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── POST /api/leaderboards — create (admin) ─────────────────────────────────────

leaderboardsRouter.post('/', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const b = req.body ?? {}
    const title = (b.title ?? '').trim()
    const queueId = extractQueueId(b.queueId ?? '')
    const startDate = new Date(b.startDate)
    const endDate = new Date(b.endDate)

    // ── Validation ──
    if (!title) return res.status(400).json({ error: 'Falta el título' })
    if (!queueId) return res.status(400).json({ error: 'Falta el Queue ID' })
    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime()))
      return res.status(400).json({ error: 'Fechas inválidas' })
    if (endDate <= startDate)
      return res.status(400).json({ error: 'La fecha de fin debe ser posterior a la de inicio' })

    if (Object.values(FACEIT_QUEUES).includes(queueId))
      return res.status(400).json({ error: 'Ese Queue ID es una queue de matchmaking; usá una queue dedicada' })

    const clash = await prisma.leaderboard.findFirst({
      where: { queueId, status: { in: ['UPCOMING', 'ACTIVE', 'FINALIZED'] } },
      select: { id: true },
    })
    if (clash) return res.status(400).json({ error: 'Ya existe una leaderboard activa con ese Queue ID' })

    const tiebreakers = parseTiebreakers(b.tiebreakers)

    // Prizes: validate ranges, reject overlaps.
    const rawPrizes: any[] = Array.isArray(b.prizes) ? b.prizes : []
    const prizes = rawPrizes.map((p, i) => {
      const positionStart = Math.max(1, Math.floor(num(p.positionStart, 1)))
      const positionEnd = Math.max(positionStart, Math.floor(num(p.positionEnd, positionStart)))
      return {
        positionStart,
        positionEnd,
        coins: Math.max(0, Math.floor(num(p.coins, 0))),
        productName: (p.productName ?? '').trim() || null,
        productDesc: (p.productDesc ?? '').trim() || null,
        productImageUrl: (p.productImageUrl ?? '').trim() || null,
        sortOrder: i,
      }
    })
    const sorted = [...prizes].sort((a, b2) => a.positionStart - b2.positionStart)
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].positionStart <= sorted[i - 1].positionEnd)
        return res.status(400).json({ error: 'Los rangos de premios se solapan' })
    }

    const now = new Date()
    const status = now < startDate ? 'UPCOMING' : 'ACTIVE'

    const created = await prisma.leaderboard.create({
      data: {
        title,
        description: (b.description ?? '').trim() || null,
        bannerImageUrl: (b.bannerImageUrl ?? '').trim() || null,
        queueId,
        pointsPerWin: Math.max(0, Math.floor(num(b.pointsPerWin, 0))),
        pointsPerLoss: Math.max(0, Math.floor(num(b.pointsPerLoss, 0))),
        streakThreshold:
          b.streakThreshold === null || b.streakThreshold === '' || b.streakThreshold === undefined
            ? null
            : Math.max(1, Math.floor(num(b.streakThreshold, 0))) || null,
        streakBonus: Math.max(0, Math.floor(num(b.streakBonus, 0))),
        tiebreakers,
        trophyImageUrl: (b.trophyImageUrl ?? '').trim() || null,
        startDate,
        endDate,
        status,
        testMode: !!b.testMode,
        prizes: { create: prizes },
      },
      include: { prizes: { orderBy: { sortOrder: 'asc' } } },
    })

    res.json({ ...serializeLeaderboard(created), prizes: created.prizes })
  } catch (err) {
    console.error('[Leaderboards] create error', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── PATCH /api/leaderboards/:id — update (admin) ────────────────────────────────

leaderboardsRouter.patch('/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const lb = await prisma.leaderboard.findUnique({ where: { id: req.params.id } })
    if (!lb) return res.status(404).json({ error: 'Leaderboard not found' })
    if (lb.status === 'CLOSED') return res.status(400).json({ error: 'La leaderboard ya está cerrada' })

    const b = req.body ?? {}
    const data: any = {}

    // Presentation fields — always editable.
    if (b.title !== undefined) data.title = (b.title ?? '').trim() || lb.title
    if (b.description !== undefined) data.description = (b.description ?? '').trim() || null
    if (b.bannerImageUrl !== undefined) data.bannerImageUrl = (b.bannerImageUrl ?? '').trim() || null
    if (b.trophyImageUrl !== undefined) data.trophyImageUrl = (b.trophyImageUrl ?? '').trim() || null
    if (b.testMode !== undefined) data.testMode = !!b.testMode

    // Scoring fields — locked once the board is ACTIVE (preserves earned points).
    const scoringLocked = lb.status === 'ACTIVE' || lb.status === 'FINALIZED'
    if (!scoringLocked) {
      if (b.pointsPerWin !== undefined) data.pointsPerWin = Math.max(0, Math.floor(num(b.pointsPerWin, lb.pointsPerWin)))
      if (b.pointsPerLoss !== undefined) data.pointsPerLoss = Math.max(0, Math.floor(num(b.pointsPerLoss, lb.pointsPerLoss)))
      if (b.streakBonus !== undefined) data.streakBonus = Math.max(0, Math.floor(num(b.streakBonus, lb.streakBonus)))
      if (b.streakThreshold !== undefined)
        data.streakThreshold =
          b.streakThreshold === null || b.streakThreshold === '' ? null : Math.max(1, Math.floor(num(b.streakThreshold, 0))) || null
      if (Array.isArray(b.tiebreakers)) data.tiebreakers = parseTiebreakers(b.tiebreakers)
      if (b.endDate !== undefined) {
        const endDate = new Date(b.endDate)
        if (!isNaN(endDate.getTime()) && endDate > lb.startDate) data.endDate = endDate
      }
    }

    const updated = await prisma.leaderboard.update({ where: { id: lb.id }, data })
    res.json(serializeLeaderboard(updated))
  } catch (err) {
    console.error('[Leaderboards] update error', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── DELETE /api/leaderboards/:id — delete (admin) ───────────────────────────────

leaderboardsRouter.delete('/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const lb = await prisma.leaderboard.findUnique({ where: { id: req.params.id }, select: { id: true, status: true } })
    if (!lb) return res.status(404).json({ error: 'Leaderboard not found' })
    if (lb.status === 'CLOSED')
      return res.status(400).json({ error: 'No se puede borrar una leaderboard cerrada (ya repartió premios)' })

    // Cascade deletes prizes/entries/events/processed-matches; medals keep (SetNull).
    await prisma.leaderboard.delete({ where: { id: lb.id } })
    res.json({ ok: true })
  } catch (err) {
    console.error('[Leaderboards] delete error', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── POST /api/leaderboards/:id/confirm — award prizes (admin) ───────────────────
// FINALIZED → CLOSED: credit coins, issue the winner trophy, mark physical prizes PENDING.

leaderboardsRouter.post('/:id/confirm', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const lb = await prisma.leaderboard.findUnique({
      where: { id: req.params.id },
      include: {
        prizes: { orderBy: { sortOrder: 'asc' } },
        entries: { include: { user: { select: ENTRY_USER_SELECT } } },
      },
    })
    if (!lb) return res.status(404).json({ error: 'Leaderboard not found' })
    if (lb.status !== 'FINALIZED')
      return res.status(400).json({ error: 'La leaderboard debe estar finalizada (ranking congelado) para confirmar premios' })

    const ranked = rankEntries(lb.entries, lb.tiebreakers as Tiebreaker[]).map((e, i) => ({
      ...e,
      rank: i + 1,
    }))

    await prisma.$transaction(async (tx) => {
      // Persist final ranks.
      for (const e of ranked) {
        await tx.leaderboardEntry.update({ where: { id: e.id }, data: { finalRank: e.rank } })
      }

      // Award each prize row to the entries within its position range.
      for (const prize of lb.prizes) {
        const winners = ranked.slice(prize.positionStart - 1, prize.positionEnd)
        let hasProduct = false
        for (const w of winners) {
          if (prize.coins > 0) {
            const u = await tx.user.update({
              where: { id: w.userId },
              data: { coins: { increment: prize.coins } },
            })
            await tx.coinTransaction.create({
              data: {
                userId: w.userId,
                type: 'LEADERBOARD_PRIZE',
                amount: prize.coins,
                balance: u.coins,
                description: `Premio liga "${lb.title}" — puesto ${w.rank}`,
                leaderboardId: lb.id,
              },
            })
          }
          if (prize.productName) hasProduct = true
        }
        if (hasProduct && winners.length > 0) {
          await tx.leaderboardPrize.update({ where: { id: prize.id }, data: { status: 'PENDING' } })
        }
      }

      // Winner trophy → profile trophy case (placement 1 only).
      if (ranked.length > 0) {
        await tx.medal.deleteMany({ where: { leaderboardId: lb.id, placement: 1 } })
        await tx.medal.create({
          data: {
            userId: ranked[0].userId,
            source: 'LEADERBOARD',
            leaderboardId: lb.id,
            tournamentName: lb.title,
            trophyImageUrl: lb.trophyImageUrl,
            placement: 1,
          },
        })
      }

      await tx.leaderboard.update({ where: { id: lb.id }, data: { status: 'CLOSED', closedAt: new Date() } })
    })

    getSocketServer().to(`leaderboard:${lb.id}`).emit('leaderboard:closed', { leaderboardId: lb.id })
    res.json({ ok: true })
  } catch (err) {
    console.error('[Leaderboards] confirm error', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})
