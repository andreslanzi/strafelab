import type { MatchmakingTier } from '@drxft/shared'

export function getTierFromLevel(faceitLevel: number): MatchmakingTier | null {
  if (faceitLevel >= 1 && faceitLevel <= 4) return 'LOW'
  if (faceitLevel >= 5 && faceitLevel <= 7) return 'MID'
  if (faceitLevel >= 8 && faceitLevel <= 10) return 'HIGH'
  return null
}
