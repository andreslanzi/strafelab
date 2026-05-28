import type { MatchFormat } from './tournament'

export type MatchPhase = 'GROUP' | 'SWISS' | 'SEMI_FINAL' | 'FINAL' | 'ELIMINATION' | 'UPPER' | 'LOWER' | 'GRAND_FINAL'
export type MatchStatus = 'PENDING' | 'ONGOING' | 'COMPLETED'

export interface MapResult {
  id: string
  matchId: string
  mapNumber: number
  rounds1: number
  rounds2: number
  mapName?: string | null
}

export interface PlayerMatchStat {
  id: string
  faceitId: string
  nickname: string
  teamId: string
  kills: number
  deaths: number
  assists: number
  headshots: number
  hsPercent: number
  kd: number
  adr: number
  faceitAvatar?: string | null
  user?: { steamUsername: string; steamAvatar: string | null; faceitLevel: number | null } | null
}

export interface TournamentTeamStat {
  teamId:          string
  teamNumber:      number
  name:            string | null
  faceitTeamAvatar: string | null
  matchesPlayed:   number
  wins:            number
  losses:          number
  roundsWon:       number
  roundsLost:      number
  roundDiff:       number
  kills:           number
  deaths:          number
  kd:              number
  avgAdr:          number
}

export interface TournamentPlayerStat {
  faceitId: string
  nickname: string
  faceitAvatar?: string | null
  user?: { steamId?: string | null; steamUsername: string; steamAvatar: string | null; faceitLevel: number | null } | null
  kills: number
  deaths: number
  assists: number
  headshots: number
  kd: number
  avgAdr: number
  avgHs: number
  matchesPlayed: number
}

export interface Match {
  id: string
  tournamentId: string
  zoneId: string | null
  phase: MatchPhase
  team1Id: string | null
  team2Id: string | null
  format: MatchFormat
  winnerId: string | null
  matchOrder: number
  swissRound: number | null
  bracketRound: number | null
  winnerNextMatchId: string | null
  loserNextMatchId: string | null
  status: MatchStatus
  completedAt: string | null
  faceitMatchId: string | null
  demoUrls: string[]
  mapResults: MapResult[]
  playerStats?: PlayerMatchStat[]
  team1: { id: string; teamNumber: number; name: string | null } | null
  team2: { id: string; teamNumber: number; name: string | null } | null
}

export interface ZoneStanding {
  teamId: string
  teamNumber: number
  name: string | null
  played: number
  won: number
  lost: number
  points: number
  roundsFor: number
  roundsAgainst: number
  roundDiff: number
  members: { name: string | null; avatar: string | null; faceitLevel: number | null; isCaptain: boolean }[]
  faceitTeamId?: string | null
}

export interface ZoneStandingsRow {
  zone: number
  teamsAdvancing: number
  standings: ZoneStanding[]
}

export interface SubmitResultInput {
  mapResults: { mapNumber: number; rounds1: number; rounds2: number }[]
}

// ── Swiss system ──────────────────────────────────────────────────────────────

export type SwissTeamStatus = 'ONGOING' | 'ADVANCED' | 'ELIMINATED'

export interface SwissTeamStat {
  teamId: string
  teamNumber: number
  name: string | null
  wins: number
  losses: number
  status: SwissTeamStatus
  faceitTeamId:     string | null
  faceitTeamAvatar: string | null
}

export interface SwissBucket {
  wins: number
  losses: number
  teams: SwissTeamStat[]
}

export interface SwissStandings {
  currentRound: number
  winsToAdvance: number
  lossesToEliminate: number
  buckets: SwissBucket[]
  matches: Match[]
  /** teamId → faceit data, for avatar + profile link in cells and round rows */
  teamMeta: Record<string, { faceitTeamId: string | null; faceitTeamAvatar: string | null }>
}
