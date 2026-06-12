import { Router, Response } from 'express'
import { prisma } from '../lib/prisma'
import { AuthRequest, requireAuth, requireAdmin, optionalAuth } from '../middleware/auth'
import { FACEIT_QUEUES } from '../config/faceit.config'
import { TIEBREAKERS, rankEntries, type Tiebreaker } from '../services/leaderboardRanking.util'
import { parseSponsors } from '../lib/sponsors'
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

/** Validate a queue id. Returns an error message, or null if OK. excludeId skips self on edits. */
async function validateQueueId(queueId: string, excludeId?: string): Promise<string | null> {
  if (!queueId) return 'Falta el Queue ID'
  if (Object.values(FACEIT_QUEUES).includes(queueId))
    return 'Ese Queue ID es una queue de matchmaking; usá una queue dedicada'
  const clash = await prisma.leaderboard.findFirst({
    where: {
      queueId,
      status: { in: ['UPCOMING', 'ACTIVE', 'FINALIZED'] },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true },
  })
  if (clash) return 'Ya existe una liga activa con ese Queue ID'
  return null
}

/** Parse + validate prize rows. Returns the normalized rows, plus an error message on overlap. */
function parsePrizes(raw: any): { prizes: any[]; error?: string } {
  const list = Array.isArray(raw) ? raw : []
  const prizes = list.map((p, i) => {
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
  const sorted = [...prizes].sort((a, b) => a.positionStart - b.positionStart)
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].positionStart <= sorted[i - 1].positionEnd) return { prizes, error: 'Los rangos de premios se solapan' }
  }
  return { prizes }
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
    sponsors: (lb.sponsors as any) ?? [],
  }
}

// ── GET /api/leaderboards — list ────────────────────────────────────────────────

leaderboardsRouter.get('/', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const boards = await prisma.leaderboard.findMany({
      where: req.isAdmin ? {} : { testMode: false },
      orderBy: [{ status: 'asc' }, { endDate: 'desc' }],
      include: {
        _count: { select: { entries: true } },
        prizes: { orderBy: { sortOrder: 'asc' } },
        // Fetch the strongest entries by points; tiebreakers are applied below.
        entries: {
          orderBy: { points: 'desc' },
          take: 10,
          include: { user: { select: ENTRY_USER_SELECT } },
        },
      },
    })
    res.json(
      boards.map((b) => {
        const top = rankEntries(b.entries, b.tiebreakers as Tiebreaker[])
          .slice(0, 5)
          .map((e, i) => serializeEntry(e, i + 1))
        return {
          ...serializeLeaderboard(b),
          participantCount: b._count.entries,
          prizes: b.prizes,
          topEntries: top,
        }
      }),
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

// ── GET /api/leaderboards/:id/matches?page=N — paginated match history (5/page) ──

leaderboardsRouter.get('/:id/matches', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const lb = await prisma.leaderboard.findUnique({ where: { id: req.params.id }, select: { id: true, testMode: true } })
    if (!lb) return res.status(404).json({ error: 'Leaderboard not found' })
    if (lb.testMode && !req.isAdmin) return res.status(404).json({ error: 'Leaderboard not found' })

    const PER = 5
    const page = Math.max(1, Math.floor(Number(req.query.page) || 1))
    const where = { leaderboardId: lb.id, finishedAt: { not: null } }
    const total = await prisma.leaderboardProcessedMatch.count({ where })
    const rows = await prisma.leaderboardProcessedMatch.findMany({
      where,
      orderBy: { finishedAt: 'desc' },
      skip: (page - 1) * PER,
      take: PER,
      select: { faceitMatchId: true, finishedAt: true, summary: true },
    })
    res.json({
      matches: rows.map((r) => ({
        faceitMatchId: r.faceitMatchId,
        finishedAt: r.finishedAt,
        ...((r.summary as any) ?? {}),
      })),
      page,
      perPage: PER,
      total,
      totalPages: Math.max(1, Math.ceil(total / PER)),
    })
  } catch (err) {
    console.error('[Leaderboards] matches error', err)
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

    const queueErr = await validateQueueId(queueId)
    if (queueErr) return res.status(400).json({ error: queueErr })

    const tiebreakers = parseTiebreakers(b.tiebreakers)

    const { prizes, error: prizeErr } = parsePrizes(b.prizes)
    if (prizeErr) return res.status(400).json({ error: prizeErr })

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
        sponsors: parseSponsors(b.sponsors) as any,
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
    if (lb.status === 'CLOSED') return res.status(400).json({ error: 'La liga ya está cerrada; no se puede editar.' })

    const b = req.body ?? {}
    const data: any = {}

    // Presentation
    if (b.title !== undefined) {
      const t = (b.title ?? '').trim()
      if (!t) return res.status(400).json({ error: 'El título no puede quedar vacío' })
      data.title = t
    }
    if (b.description !== undefined) data.description = (b.description ?? '').trim() || null
    if (b.bannerImageUrl !== undefined) data.bannerImageUrl = (b.bannerImageUrl ?? '').trim() || null
    if (b.trophyImageUrl !== undefined) data.trophyImageUrl = (b.trophyImageUrl ?? '').trim() || null
    if (b.testMode !== undefined) data.testMode = !!b.testMode
    if (b.sponsors !== undefined) data.sponsors = parseSponsors(b.sponsors)

    // Scoring — changes apply to FUTURE matches; already-earned points are not recomputed.
    if (b.pointsPerWin !== undefined) data.pointsPerWin = Math.max(0, Math.floor(num(b.pointsPerWin, lb.pointsPerWin)))
    if (b.pointsPerLoss !== undefined) data.pointsPerLoss = Math.max(0, Math.floor(num(b.pointsPerLoss, lb.pointsPerLoss)))
    if (b.streakBonus !== undefined) data.streakBonus = Math.max(0, Math.floor(num(b.streakBonus, lb.streakBonus)))
    if (b.streakThreshold !== undefined)
      data.streakThreshold =
        b.streakThreshold === null || b.streakThreshold === '' ? null : Math.max(1, Math.floor(num(b.streakThreshold, 0))) || null
    if (Array.isArray(b.tiebreakers)) data.tiebreakers = parseTiebreakers(b.tiebreakers)

    // Queue id (validated; only when actually changing)
    if (b.queueId !== undefined) {
      const queueId = extractQueueId(b.queueId)
      if (queueId !== lb.queueId) {
        const queueErr = await validateQueueId(queueId, lb.id)
        if (queueErr) return res.status(400).json({ error: queueErr })
        data.queueId = queueId
      }
    }

    // Dates (validate the resulting window)
    const newStart = b.startDate !== undefined ? new Date(b.startDate) : lb.startDate
    const newEnd = b.endDate !== undefined ? new Date(b.endDate) : lb.endDate
    if (b.startDate !== undefined && isNaN(newStart.getTime())) return res.status(400).json({ error: 'Fecha de inicio inválida' })
    if (b.endDate !== undefined && isNaN(newEnd.getTime())) return res.status(400).json({ error: 'Fecha de fin inválida' })
    if (newEnd <= newStart) return res.status(400).json({ error: 'La fecha de fin debe ser posterior a la de inicio' })
    if (b.startDate !== undefined) data.startDate = newStart
    if (b.endDate !== undefined) data.endDate = newEnd

    // Prizes — full replace when provided (safe: prizes aren't awarded until CLOSED, which is blocked above)
    let newPrizes: any[] | null = null
    if (b.prizes !== undefined) {
      const { prizes, error: prizeErr } = parsePrizes(b.prizes)
      if (prizeErr) return res.status(400).json({ error: prizeErr })
      newPrizes = prizes
    }

    const result = await prisma.$transaction(async (tx) => {
      if (newPrizes) {
        await tx.leaderboardPrize.deleteMany({ where: { leaderboardId: lb.id } })
        if (newPrizes.length)
          await tx.leaderboardPrize.createMany({ data: newPrizes.map((p) => ({ ...p, leaderboardId: lb.id })) })
      }
      if (Object.keys(data).length) await tx.leaderboard.update({ where: { id: lb.id }, data })
      return tx.leaderboard.findUnique({
        where: { id: lb.id },
        include: { prizes: { orderBy: { sortOrder: 'asc' } } },
      })
    })

    res.json({ ...serializeLeaderboard(result), prizes: result!.prizes })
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
