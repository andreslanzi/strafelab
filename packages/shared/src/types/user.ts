export interface UserProfile {
  id: string
  steamId: string
  steamUsername: string
  steamAvatar: string | null
  faceitId: string | null
  faceitNickname: string | null
  faceitLevel: number | null
  faceitElo: number | null
  faceitRanking: number | null
  kd: number | null
  winRate: number | null
  hsPercent: number | null
  adr: number | null
  faceitStats: Record<string, string | number> | null
  coins: number
  createdAt: string
  medals: Medal[]
}

export interface Medal {
  id: string
  tournamentId: string
  tournamentName: string
  placement: 1 | 2
  awardedAt: string
}
