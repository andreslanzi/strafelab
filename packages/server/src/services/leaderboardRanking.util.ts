/**
 * Leaderboard ranking — shared by the API detail route and the freeze cron job.
 * Orders entries by points desc, then by each configured tiebreaker in priority
 * order, with a deterministic stable fallback.
 */

export const TIEBREAKERS = ['WINRATE', 'MATCHES_PLAYED', 'KILLS', 'KD', 'ADR', 'HS_PERCENT'] as const
export type Tiebreaker = (typeof TIEBREAKERS)[number]

export interface RankableEntry {
  points: number
  wins: number
  losses: number
  matchesPlayed: number
  totalKills: number
  totalDeaths: number
  sumKd: number
  sumAdr: number
  sumHsPct: number
  updatedAt: Date
  id: string
}

export function tiebreakerMetric(e: RankableEntry, tb: Tiebreaker): number {
  const mp = e.matchesPlayed || 0
  switch (tb) {
    case 'WINRATE':
      return mp > 0 ? e.wins / mp : 0
    case 'MATCHES_PLAYED':
      return mp
    case 'KILLS':
      return e.totalKills
    case 'KD':
      return e.totalDeaths > 0 ? e.totalKills / e.totalDeaths : e.totalKills
    case 'ADR':
      return mp > 0 ? e.sumAdr / mp : 0
    case 'HS_PERCENT':
      return mp > 0 ? e.sumHsPct / mp : 0
    default:
      return 0
  }
}

export function rankEntries<T extends RankableEntry>(entries: T[], tiebreakers: Tiebreaker[]): T[] {
  return [...entries].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points
    for (const tb of tiebreakers) {
      const av = tiebreakerMetric(a, tb)
      const bv = tiebreakerMetric(b, tb)
      if (bv !== av) return bv - av
    }
    // Deterministic fallback: earlier-updated first, then id.
    const at = a.updatedAt?.getTime?.() ?? 0
    const bt = b.updatedAt?.getTime?.() ?? 0
    if (at !== bt) return at - bt
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}
