export type PlayerRole = 'IGL' | 'LURKER' | 'ENTRY' | 'SUPPORT' | 'AWPER'

export const PLAYER_ROLES: PlayerRole[] = ['IGL', 'LURKER', 'ENTRY', 'SUPPORT', 'AWPER']

export const ROLE_LABELS: Record<PlayerRole, string> = {
  IGL: 'IGL',
  LURKER: 'Lurker',
  ENTRY: 'Entry',
  SUPPORT: 'Support',
  AWPER: 'Awper',
}

export const ROLE_COLORS: Record<PlayerRole, string> = {
  IGL: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
  LURKER: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/30',
  ENTRY: 'bg-red-500/20 text-red-300 border-red-500/30',
  SUPPORT: 'bg-green-500/20 text-green-300 border-green-500/30',
  AWPER: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
}

export interface UserProfile {
  id: string
  steamId: string
  steamUsername: string
  steamAvatar: string | null
  steamCreatedAt: string | null
  faceitId: string | null
  faceitNickname: string | null
  faceitLevel: number | null
  faceitElo: number | null
  faceitRanking: number | null
  kd: number | null
  winRate: number | null
  hsPercent: number | null
  adr: number | null
  faceitMatchesPlayed: number | null
  faceitStats: Record<string, string | number> | null
  coins: number
  canOrganize: boolean
  primaryRole: PlayerRole | null
  secondaryRole: PlayerRole | null
  tradeUrl: string | null
  matchmakingBannedUntil: string | null
  faceitHubMember: boolean
  createdAt: string
  medals: Medal[]
  // Billing / contact fields (optional — only present for the authenticated user)
  email?: string | null
  firstName?: string | null
  lastName?: string | null
  address?: string | null
  city?: string | null
  country?: string | null
  postalCode?: string | null
}

export interface Medal {
  id: string
  tournamentId: string
  tournamentName: string
  trophyImageUrl: string | null
  placement: 1 | 2
  awardedAt: string
}
