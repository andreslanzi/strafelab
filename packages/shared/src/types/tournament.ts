import type { SponsorDTO } from './sponsor'

export type TournamentFormat = 'DRAFT' | 'PREMADE' | 'SOLO'
export type TournamentType = 'GROUP_STAGE' | 'DIRECT_ELIMINATION' | 'SWISS' | 'DOUBLE_ELIMINATION'
export type TournamentStatus = 'UPCOMING' | 'REGISTRATION_OPEN' | 'DRAFT' | 'ONGOING' | 'COMPLETED'
export type RegistrationStatus = 'CONFIRMED' | 'WAITLISTED'
export type MatchFormat = 'BO1' | 'BO3' | 'BO5'

export interface TournamentPlayer {
  steamId: string
  steamUsername: string
  steamAvatar: string | null
}

export interface Tournament {
  id: string
  name: string
  format: TournamentFormat
  type: TournamentType
  minPlayers: number
  maxPlayers: number | null
  coinsWinner: number
  coinsRunnerUp: number
  entryFee: number
  prizePool: number
  creatorPct: number
  championPct: number
  runnerUpPct: number
  numZones: number | null
  teamsAdvancingPerZone: number | null
  registrationDeadline: string | null
  formatGroupStage: MatchFormat | null
  formatElimination: MatchFormat | null
  formatSemiFinal: MatchFormat
  formatFinal: MatchFormat
  swissWinsToAdvance: number
  swissLossesToEliminate: number
  swissCurrentRound: number
  swissFormatRegular: MatchFormat
  swissFormatDeciding: MatchFormat
  elimStyle: string              // always "SINGLE"
  minFaceitLevel: number | null
  maxFaceitLevel: number | null
  status: TournamentStatus
  creatorId: string | null
  discordWebhookUrl: string | null
  draftStartedAt: string | null
  startedAt: string | null
  completedAt: string | null
  createdAt: string
  trophyImageUrl: string | null
  bannerImageUrl: string | null
  sponsors?: SponsorDTO[]
  isOfficial: boolean
  useFixedPrizes: boolean
  scheduledStartAt: string | null
  checkInOpenAt: string | null
  confirmedCount: number
  waitlistedCount: number
  winners?: TournamentPlayer[]
  runnerUp?: TournamentPlayer[]
}

export interface TournamentRegistration {
  id: string
  userId: string
  tournamentId: string
  status: RegistrationStatus
  registeredAt: string
  checkedIn: boolean
  checkedInAt: string | null
  faceitTeamId: string | null
  faceitTeamName: string | null
  faceitTeamAvgElo: number | null
  user: {
    id: string
    steamId: string
    steamUsername: string
    steamAvatar: string | null
    faceitLevel: number | null
    faceitElo: number | null
  }
}

export interface CreateTournamentInput {
  name: string
  format: TournamentFormat
  type: TournamentType
  minPlayers: number
  maxPlayers: number | null
  coinsWinner: number
  coinsRunnerUp: number
  registrationDeadline?: string
  formatGroupStage?: MatchFormat
  formatElimination?: MatchFormat
  formatSemiFinal: MatchFormat
  formatFinal: MatchFormat
  swissFormatRegular?: MatchFormat
  swissFormatDeciding?: MatchFormat
  elimStyle?: 'SINGLE'
}
