import type { SponsorDTO } from './sponsor'

export type LeaderboardStatus = 'UPCOMING' | 'ACTIVE' | 'FINALIZED' | 'CLOSED'
export type LeaderboardTiebreaker =
  | 'WINRATE'
  | 'MATCHES_PLAYED'
  | 'KILLS'
  | 'KD'
  | 'ADR'
  | 'HS_PERCENT'
export type LeaderboardPrizeStatus = 'NONE' | 'PENDING' | 'DELIVERED'
export type MedalSource = 'TOURNAMENT' | 'LEADERBOARD'

export interface LeaderboardPrizeDTO {
  id: string
  positionStart: number
  positionEnd: number
  coins: number
  productName: string | null
  productDesc: string | null
  productImageUrl: string | null
  status: LeaderboardPrizeStatus
  sortOrder: number
}

export interface LeaderboardEntryDTO {
  userId: string
  rank: number
  points: number
  wins: number
  losses: number
  matchesPlayed: number
  currentStreak: number
  longestStreak: number
  totalKills: number
  // Computed averages over matchesPlayed (0 when no matches)
  winRate: number   // 0..100 (percent)
  avgKD: number
  avgADR: number
  avgHSPct: number   // 0..100 (percent)
  user: {
    id: string
    steamId: string
    steamUsername: string
    steamAvatar: string | null
    faceitNickname: string | null
    faceitAvatar: string | null
    faceitLevel: number | null
    faceitElo: number | null
  }
}

export interface LeaderboardDTO {
  id: string
  title: string
  description: string | null
  bannerImageUrl: string | null
  queueId: string
  pointsPerWin: number
  pointsPerLoss: number
  streakThreshold: number | null
  streakBonus: number
  tiebreakers: LeaderboardTiebreaker[]
  trophyImageUrl: string | null
  startDate: string
  endDate: string
  status: LeaderboardStatus
  finalizedAt: string | null
  closedAt: string | null
  testMode: boolean
  createdAt: string
  sponsors?: SponsorDTO[]
  participantCount?: number
  prizes?: LeaderboardPrizeDTO[]
  entries?: LeaderboardEntryDTO[]
  topEntries?: LeaderboardEntryDTO[]
}

export interface LeagueMatchPlayerDTO {
  nickname: string
  avatar: string | null
}

export interface LeagueMatchTeamDTO {
  name: string
  avatar: string | null
  players: LeagueMatchPlayerDTO[]
}

export interface LeagueMatchMapDTO {
  mapName: string | null
  rounds1: number
  rounds2: number
}

export interface LeagueMatchDTO {
  faceitMatchId: string
  finishedAt: string | null
  teams: LeagueMatchTeamDTO[]
  maps: LeagueMatchMapDTO[]
  winner: number // 0 or 1
}

export interface LeagueMatchesResponse {
  matches: LeagueMatchDTO[]
  page: number
  perPage: number
  total: number
  totalPages: number
}

export interface CreateLeaderboardPrizeInput {
  positionStart: number
  positionEnd: number
  coins: number
  productName?: string | null
  productDesc?: string | null
  productImageUrl?: string | null
}

export interface CreateLeaderboardInput {
  title: string
  description?: string | null
  bannerImageUrl?: string | null
  queueId: string
  pointsPerWin: number
  pointsPerLoss: number
  streakThreshold?: number | null
  streakBonus: number
  tiebreakers: LeaderboardTiebreaker[]
  trophyImageUrl?: string | null
  startDate: string
  endDate: string
  testMode?: boolean
  sponsors?: SponsorDTO[]
  prizes: CreateLeaderboardPrizeInput[]
}
