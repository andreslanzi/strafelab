/**
 * Leaderboard match ingestion.
 *
 * When a match finishes in a FACEIT queue tracked by an ACTIVE leaderboard, we
 * import its per-player stats, award points (win/loss + streak bonus) to every
 * registered platform player, and keep an auditable point-event ledger.
 *
 * Driven by two callers:
 *   - the FACEIT webhook  (resolveFromFaceitWebhookForLeaderboard) — primary
 *   - the leaderboard poll (jobs/leaderboardJob.ts)               — fallback
 *
 * Idempotency: a (leaderboardId, faceitMatchId) pair is processed at most once,
 * guarded by a unique row inserted first inside the transaction.
 */

import axios from 'axios'
import { prisma } from '../lib/prisma'
import { getSocketServer } from '../socket'
import {
  aggregatePlayerStatsFromRounds,
  buildAvatarMapFromDetails,
  extractRosterPlayerIds,
  resolveFaceitToUserId,
} from './faceitStats.util'

const FACEIT_API = 'https://open.faceit.com/data/v4'
function faceitHeaders() {
  return { Authorization: `Bearer ${process.env.FACEIT_API_KEY}` }
}

/** Minimal leaderboard shape needed to score a match. */
export interface IngestLeaderboard {
  id: string
  queueId: string
  startDate: Date
  endDate: Date
  pointsPerWin: number
  pointsPerLoss: number
  streakThreshold: number | null
  streakBonus: number
}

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

/**
 * Ingest one finished FACEIT match into a leaderboard.
 * @param finishedAt epoch-derived Date when known (poll passes it; webhook passes null).
 * @returns true if point events were produced.
 */
function prettifyMap(raw: string): string | null {
  if (!raw) return null
  return raw.replace(/^de_/, '').replace(/^(.)/, (c) => c.toUpperCase())
}

/** Build a compact, display-ready summary of a finished FACEIT match for the league history. */
function buildMatchSummary(details: any, rounds: any[], winnerFactionId: string) {
  const teamsObj = details?.teams ?? {}
  const keys = Object.keys(teamsObj)
  const k1 = keys[0] ?? 'faction1'
  const k2 = keys[1] ?? 'faction2'
  const f1 = teamsObj[k1] ?? {}
  const f2 = teamsObj[k2] ?? {}
  const f1Id = f1.faction_id ?? k1
  const f2Id = f2.faction_id ?? k2

  const players = (f: any) =>
    (f.roster ?? f.players ?? [])
      .slice(0, 5)
      .map((p: any) => ({ nickname: p.nickname ?? '', avatar: p.avatar ?? null }))

  const maps = (rounds ?? []).map((round: any) => {
    const t1 = (round.teams ?? []).find((t: any) => t.team_id === f1Id)
    const t2 = (round.teams ?? []).find((t: any) => t.team_id === f2Id)
    return {
      mapName: prettifyMap(round.round_stats?.['Map'] ?? ''),
      rounds1: Number(t1?.team_stats?.['Final Score'] ?? 0),
      rounds2: Number(t2?.team_stats?.['Final Score'] ?? 0),
    }
  })

  const w1 = maps.filter((m) => m.rounds1 > m.rounds2).length
  const w2 = maps.filter((m) => m.rounds2 > m.rounds1).length
  const winner =
    winnerFactionId === k1 || winnerFactionId === f1Id ? 0 : winnerFactionId === k2 || winnerFactionId === f2Id ? 1 : w1 >= w2 ? 0 : 1

  return {
    teams: [
      { name: f1.name ?? 'Equipo 1', avatar: f1.avatar ?? null, players: players(f1) },
      { name: f2.name ?? 'Equipo 2', avatar: f2.avatar ?? null, players: players(f2) },
    ],
    maps,
    winner,
  }
}

export async function ingestFinishedMatchForLeaderboard(
  faceitMatchId: string,
  lb: IngestLeaderboard,
  finishedAt: Date | null = null,
): Promise<boolean> {
  if (!faceitMatchId) return false

  // Window guard (cheap, when we already know finished_at)
  if (finishedAt && (finishedAt < lb.startDate || finishedAt > lb.endDate)) return false

  // Fast path: skip already-processed matches without hitting the FACEIT API.
  const already = await prisma.leaderboardProcessedMatch.findUnique({
    where: { leaderboardId_faceitMatchId: { leaderboardId: lb.id, faceitMatchId } },
    select: { id: true },
  })
  if (already) return false

  // Fetch FACEIT match details + stats.
  const [detailsRes, statsRes] = await Promise.all([
    axios.get(`${FACEIT_API}/matches/${faceitMatchId}`, { headers: faceitHeaders(), timeout: 10000 }).catch(() => null),
    axios.get(`${FACEIT_API}/matches/${faceitMatchId}/stats`, { headers: faceitHeaders(), timeout: 10000 }).catch(() => null),
  ])
  const details = detailsRes?.data
  const rounds: any[] = statsRes?.data?.rounds ?? []
  if (!details || rounds.length === 0) {
    console.log('[Leaderboard Ingest] Missing details/stats for match', faceitMatchId)
    return false
  }

  // Window guard via details when finished_at wasn't supplied.
  if (!finishedAt && details.finished_at) {
    const ts = new Date(Number(details.finished_at) * 1000)
    if (ts < lb.startDate || ts > lb.endDate) return false
  }

  // Winner faction → winning roster (faceit ids). Primary signal.
  const winnerFactionId: string = details.results?.winner ?? ''
  let winnerSet = new Set<string>()
  if (winnerFactionId && details.teams?.[winnerFactionId]) {
    winnerSet = new Set(extractRosterPlayerIds(details.teams[winnerFactionId]))
  }

  // Per-player stats keyed by faceitId.
  const avatarMap = buildAvatarMapFromDetails(details)
  const statsByFaceit = aggregatePlayerStatsFromRounds(rounds, avatarMap)

  // Fallback winner check (when the roster wasn't available): match the FACEIT
  // round team_id against results.winner.
  const wonByFaction = (faceitId: string): boolean => {
    const s = statsByFaceit.get(faceitId)
    return !!s && !!winnerFactionId && s.factionId === winnerFactionId
  }
  const didWin = (faceitId: string): boolean =>
    winnerSet.size > 0 ? winnerSet.has(faceitId) : wonByFaction(faceitId)

  // Resolve which match players are registered platform users.
  const allFaceitIds = [...statsByFaceit.keys()]
  const faceitToUserId = await resolveFaceitToUserId(allFaceitIds)
  if (faceitToUserId.size === 0) {
    // No platform players: still mark processed so the poll stops re-fetching it.
    await prisma.leaderboardProcessedMatch
      .create({ data: { leaderboardId: lb.id, faceitMatchId } })
      .catch(() => {})
    return false
  }

  const finishedTs = finishedAt ?? (details.finished_at ? new Date(Number(details.finished_at) * 1000) : new Date())
  const summary = buildMatchSummary(details, rounds, winnerFactionId)

  let didProcess = false
  try {
    await prisma.$transaction(async (tx) => {
      // Idempotency guard FIRST — unique (leaderboardId, faceitMatchId).
      const processed = await tx.leaderboardProcessedMatch.create({
        data: { leaderboardId: lb.id, faceitMatchId, finishedAt: finishedTs, summary: summary as any },
      })

      for (const [faceitId, userId] of faceitToUserId) {
        const stat = statsByFaceit.get(faceitId)
        if (!stat) continue
        const won = didWin(faceitId)

        const entry = await tx.leaderboardEntry.findUnique({
          where: { leaderboardId_userId: { leaderboardId: lb.id, userId } },
          select: { currentStreak: true, longestStreak: true },
        })
        const prevStreak = entry?.currentStreak ?? 0
        const newStreak = won ? prevStreak + 1 : 0
        const base = won ? lb.pointsPerWin : -lb.pointsPerLoss
        const bonus =
          won && lb.streakThreshold != null && lb.streakThreshold > 0 && newStreak >= lb.streakThreshold
            ? lb.streakBonus
            : 0
        const delta = base + bonus
        const longest = Math.max(entry?.longestStreak ?? 0, newStreak)

        await tx.leaderboardEntry.upsert({
          where: { leaderboardId_userId: { leaderboardId: lb.id, userId } },
          create: {
            leaderboardId: lb.id,
            userId,
            points: delta,
            wins: won ? 1 : 0,
            losses: won ? 0 : 1,
            matchesPlayed: 1,
            currentStreak: newStreak,
            longestStreak: longest,
            totalKills: stat.kills,
            totalDeaths: stat.deaths,
            totalAssists: stat.assists,
            totalHeadshots: stat.headshots,
            sumKd: stat.kd,
            sumAdr: stat.adr,
            sumHsPct: stat.hsPercent,
          },
          update: {
            points: { increment: delta },
            wins: { increment: won ? 1 : 0 },
            losses: { increment: won ? 0 : 1 },
            matchesPlayed: { increment: 1 },
            currentStreak: newStreak,
            longestStreak: longest,
            totalKills: { increment: stat.kills },
            totalDeaths: { increment: stat.deaths },
            totalAssists: { increment: stat.assists },
            totalHeadshots: { increment: stat.headshots },
            sumKd: { increment: stat.kd },
            sumAdr: { increment: stat.adr },
            sumHsPct: { increment: stat.hsPercent },
          },
        })

        await tx.leaderboardPointEvent.create({
          data: {
            leaderboardId: lb.id,
            userId,
            processedMatchId: processed.id,
            faceitMatchId,
            won,
            basePoints: base,
            streakBonus: bonus,
            pointsDelta: delta,
            streakAfter: newStreak,
          },
        })
      }
      didProcess = true
    })
  } catch (e: any) {
    if (e?.code === 'P2002') {
      // Concurrent webhook+poll race — the other one already processed it.
      console.log('[Leaderboard Ingest] Already processed (race):', lb.id, faceitMatchId)
      return false
    }
    console.error('[Leaderboard Ingest] Failed for match', faceitMatchId, e?.message ?? e)
    return false
  }

  if (didProcess) {
    getSocketServer().to(`leaderboard:${lb.id}`).emit('leaderboard:updated', {
      leaderboardId: lb.id,
      faceitMatchId,
    })
  }
  return didProcess
}

/**
 * FACEIT webhook entry point for leaderboards (primary path). Called from the
 * shared webhook route after matchmaking + tournament resolvers decline.
 */
export async function resolveFromFaceitWebhookForLeaderboard(payload: any): Promise<boolean> {
  if (payload?.event !== 'match_status_finished') return false
  const faceitMatchId: string = payload.payload?.id
  if (!faceitMatchId) return false

  // Quick exit if there are no active leaderboards at all.
  const active = await prisma.leaderboard.findMany({
    where: { status: 'ACTIVE' },
    select: INGEST_SELECT,
  })
  if (active.length === 0) return false

  // Resolve the match's competition_id (= queue id). Prefer the payload; fall
  // back to fetching match details only when needed.
  let competitionId: string = payload.payload?.competition_id ?? payload.payload?.entity?.id ?? ''
  if (!competitionId) {
    const det = await axios
      .get(`${FACEIT_API}/matches/${faceitMatchId}`, { headers: faceitHeaders(), timeout: 10000 })
      .catch(() => null)
    competitionId = det?.data?.competition_id ?? ''
  }
  if (!competitionId) return false

  const lb = active.find((b) => b.queueId === competitionId)
  if (!lb) return false

  return ingestFinishedMatchForLeaderboard(faceitMatchId, lb, null)
}
