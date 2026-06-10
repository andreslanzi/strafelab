import type { UserProfile } from './user'
import type { LobbyPublic } from './matchmaking'

// Fields returned for every player in the draft (pool, captain, team member)
export type DraftPlayer = Pick<UserProfile,
  'id' | 'steamId' | 'steamUsername' | 'steamAvatar' |
  'faceitLevel' | 'faceitElo' | 'faceitNickname' | 'faceitRanking' |
  'primaryRole' | 'secondaryRole' | 'kd' | 'winRate' | 'hsPercent' | 'adr' | 'faceitStats'
> & {
  medals?: { id: string; tournamentName: string; placement: 1 | 2; trophyImageUrl: string | null }[]
}

export interface DraftTeam {
  id: string
  tournamentId: string
  teamNumber: number
  captainId: string
  zoneId: string | null
  name: string | null
  captain: DraftPlayer
  members: DraftTeamMember[]
}

export interface DraftTeamMember {
  id: string
  userId: string
  pickOrder: number
  user: DraftPlayer
}

export interface DraftState {
  tournamentId: string
  status: 'SETUP' | 'IN_PROGRESS' | 'COMPLETE'
  teams: DraftTeam[]
  pickPool: DraftPlayer[]
  snakeOrder: number[]        // e.g. [1,2,3,4,4,3,2,1,1,2,3,4,4,3,2,1]
  currentPickIndex: number    // index into snakeOrder
  totalPicks: number
  confirmedTeams: string[]    // teamIds that have confirmed their FACEIT lineup
}

// Socket.io events
export interface ServerToClientEvents {
  'draft:state': (state: DraftState) => void
  'draft:captain_assigned': (data: { teamId: string; captain: DraftTeam['captain'] }) => void
  'draft:pick': (data: { teamId: string; user: DraftTeamMember['user']; pickOrder: number }) => void
  'draft:turn_change': (data: { teamId: string; captainId: string; pickIndex: number }) => void
  'draft:complete': (teams: DraftTeam[]) => void
  'draft:team_confirmed': (data: { teamId: string; confirmedTeams: string[]; teamName?: string }) => void
  'match:result_updated': (data: { matchId: string; winnerId: string }) => void
  'tournament:status_change': (data: { tournamentId: string; status: string }) => void
  'tournament:started': (data: { tournamentId: string }) => void
  'tournament:closed': (data: { tournamentId: string; winnerPlayerIds: string[]; runnerUpPlayerIds: string[]; prizePerWinner: number; prizePerRunnerUp: number }) => void
  // Matchmaking events
  'matchmaking:queue_update': (data: { position: number; totalInQueue: number }) => void
  'matchmaking:match_found': (data: { matchId: string; team1: any[]; team2: any[]; acceptDeadlineMs: number; prizePool: number; entryFee: number }) => void
  'matchmaking:accept_update': (data: { accepted: number; total: number }) => void
  'matchmaking:match_start': (data: { matchId: string }) => void
  'matchmaking:match_cancelled': (data: { reason: string; requeued?: boolean }) => void
  'matchmaking:match_completed': (data: { matchId: string; winnerTeam: number; coinsWon: number; faceitMatchId?: string | null }) => void
  'matchmaking:finish_requested': (data: { matchId: string; requestCount: number; totalPlayers: number }) => void
  'matchmaking:result_reported': (data: { matchId: string; reportCount: number; totalTeams: number }) => void
  'matchmaking:dispute': (data: { matchId: string }) => void
  'matchmaking:rival_abandoned': (data: { matchId: string; coinsAwarded: number; abandonerName: string }) => void
  'matchmaking:faceit_started': (data: { matchId: string; faceitMatchId: string }) => void
  // Tournament check-in / waitlist
  'tournament:checkin_removed': (data: { tournamentId: string; tournamentName: string; reason: string }) => void
  'tournament:checkin_open': (data: { tournamentId: string; tournamentName: string; waitlist?: boolean }) => void
  'tournament:checkin_promoted': (data: { tournamentId: string; tournamentName: string; reason: string }) => void
  'tournament:waitlist_promoted': (data: { tournamentId: string; promotedCount: number; vacantSlots: number }) => void
  'tournament:you_were_promoted': (data: { tournamentId: string; tournamentName: string }) => void
  // Lobby events
  'lobby:update': (data: { lobby: LobbyPublic }) => void
  'lobby:cancelled': (data: { lobbyId: string; reason: string }) => void
  'lobby:inactivity_warning': (data: { secondsLeft: number }) => void
  'lobby:list_changed': () => void
  // Matchmaking draft events
  'matchmaking:draft:start': (data: { matchId: string; state: import('./matchmaking').MatchmakingDraftState }) => void
  'matchmaking:draft:state': (data: { matchId: string; state: import('./matchmaking').MatchmakingDraftState }) => void
  // Leaderboard events
  'leaderboard:updated': (data: { leaderboardId: string; faceitMatchId: string }) => void
  'leaderboard:finalized': (data: { leaderboardId: string }) => void
  'leaderboard:closed': (data: { leaderboardId: string }) => void
}

export interface ClientToServerEvents {
  'client:pick': (data: { tournamentId: string; userId: string }) => void
  'client:join': (tournamentId: string) => void
  'client:confirm_team': (data: { tournamentId: string; teamId: string }) => void
  'client:unconfirm_team': (data: { tournamentId: string; teamId: string }) => void
  'matchmaking:draft:pick': (data: { matchId: string; pickedUserId: string }) => void
  'leaderboard:join': (leaderboardId: string) => void
}
