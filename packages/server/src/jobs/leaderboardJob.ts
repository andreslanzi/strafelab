/**
 * Leaderboard jobs.
 *
 *  - pollLeaderboardMatches()      every 2 min  — safety net behind the webhook:
 *      for each ACTIVE board, fetch its FACEIT queue's finished matches and ingest.
 *  - transitionLeaderboardStatuses() every 1 min — UPCOMING→ACTIVE when the start
 *      arrives; ACTIVE→FINALIZED when the end passes (after a final ingest sweep).
 *
 * Mirrors the hub-match polling used by tournament sync (routes/matches.ts
 * sync-hub-matches: getHubMatches(queueId,'past',...) → status==='FINISHED').
 */

import cron from 'node-cron'
import { prisma } from '../lib/prisma'
import { getSocketServer } from '../socket'
import { faceitService } from '../services/faceit.service'
import { ingestFinishedMatchForLeaderboard, type IngestLeaderboard } from '../services/leaderboardIngest.service'
import { rankEntries, type Tiebreaker } from '../services/leaderboardRanking.util'

const INGEST_SELECT = {
  id: true,
  queueId: true,
  startDate: true,
  endDate: true,
  pointsPerWin: true,
  pointsPerLoss: true,
  streakThreshold: true,
  streakBonus: true,
} as const

const PAGE = 100
const MAX_PAGES = 5 // up to 500 recent matches per queue per run

/** Fetch a board's FACEIT queue history and ingest any finished matches within its window. */
async function pollBoard(board: IngestLeaderboard): Promise<void> {
  const startMs = board.startDate.getTime()
  for (let page = 0; page < MAX_PAGES; page++) {
    let items: any[] = []
    try {
      items = await faceitService.getHubMatches(board.queueId, 'past', PAGE, page * PAGE)
    } catch (e: any) {
      console.error('[Leaderboard Poll] getHubMatches failed for queue', board.queueId, e?.message ?? e)
      break
    }
    if (items.length === 0) break

    let reachedOld = false
    for (const it of items) {
      if ((it.status ?? '').toString().toUpperCase() !== 'FINISHED') continue
      const finishedMs = it.finished_at ? Number(it.finished_at) * 1000 : 0
      // History is newest-first → once we pass the board's start we can stop.
      if (finishedMs && finishedMs < startMs) {
        reachedOld = true
        continue
      }
      const matchId: string = it.match_id ?? it.id ?? ''
      if (!matchId) continue
      try {
        await ingestFinishedMatchForLeaderboard(matchId, board, finishedMs ? new Date(finishedMs) : null)
      } catch (e: any) {
        console.error('[Leaderboard Poll] ingest failed for match', matchId, e?.message ?? e)
      }
    }
    if (items.length < PAGE || reachedOld) break
  }
}

export async function pollLeaderboardMatches(): Promise<void> {
  const boards = await prisma.leaderboard.findMany({ where: { status: 'ACTIVE' }, select: INGEST_SELECT })
  if (boards.length === 0) return
  for (const board of boards) {
    await pollBoard(board)
  }
}

/** Freeze a board: compute final ranks from current entries and mark FINALIZED. */
async function finalizeBoard(id: string): Promise<void> {
  const lb = await prisma.leaderboard.findUnique({ where: { id }, include: { entries: true } })
  if (!lb || lb.status !== 'ACTIVE') return

  const ranked = rankEntries(lb.entries as any, lb.tiebreakers as Tiebreaker[])
  await prisma.$transaction(async (tx) => {
    for (let i = 0; i < ranked.length; i++) {
      await tx.leaderboardEntry.update({ where: { id: ranked[i].id }, data: { finalRank: i + 1 } })
    }
    await tx.leaderboard.update({ where: { id }, data: { status: 'FINALIZED', finalizedAt: new Date() } })
  })

  getSocketServer().to(`leaderboard:${id}`).emit('leaderboard:finalized', { leaderboardId: id })
}

export async function transitionLeaderboardStatuses(): Promise<void> {
  const now = new Date()

  // UPCOMING → ACTIVE once the start arrives.
  await prisma.leaderboard.updateMany({
    where: { status: 'UPCOMING', startDate: { lte: now } },
    data: { status: 'ACTIVE' },
  })

  // ACTIVE → FINALIZED once the end passes.
  const ending = await prisma.leaderboard.findMany({
    where: { status: 'ACTIVE', endDate: { lte: now } },
    select: { id: true },
  })
  if (ending.length === 0) return

  // One last ingest sweep so trailing matches count, then freeze each ended board.
  try {
    await pollLeaderboardMatches()
  } catch (e: any) {
    console.error('[Leaderboard Freeze] final sweep error', e?.message ?? e)
  }
  for (const lb of ending) {
    try {
      await finalizeBoard(lb.id)
    } catch (e: any) {
      console.error('[Leaderboard Freeze] finalize error', lb.id, e?.message ?? e)
    }
  }
}

export function startLeaderboardJob(): void {
  cron.schedule('*/2 * * * *', () => {
    pollLeaderboardMatches().catch((e) => console.error('[Leaderboard Poll] error', e?.message ?? e))
  })
  cron.schedule('* * * * *', () => {
    transitionLeaderboardStatuses().catch((e) => console.error('[Leaderboard Freeze] error', e?.message ?? e))
  })
  console.log('[Leaderboard Job] Scheduled: poll */2min, status transitions every 1min')
}
