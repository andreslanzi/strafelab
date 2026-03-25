import type { UserProfile } from './user'

export interface DraftTeam {
  id: string
  tournamentId: string
  teamNumber: number
  captainId: string
  zoneId: string | null
  captain: Pick<UserProfile, 'id' | 'steamId' | 'steamUsername' | 'steamAvatar' | 'faceitLevel' | 'faceitElo' | 'faceitNickname'>
  members: DraftTeamMember[]
}

export interface DraftTeamMember {
  id: string
  userId: string
  pickOrder: number
  user: Pick<UserProfile, 'id' | 'steamId' | 'steamUsername' | 'steamAvatar' | 'faceitLevel' | 'faceitElo' | 'faceitNickname'>
}

export interface DraftState {
  tournamentId: string
  status: 'SETUP' | 'IN_PROGRESS' | 'COMPLETE'
  teams: DraftTeam[]
  pickPool: Pick<UserProfile, 'id' | 'steamId' | 'steamUsername' | 'steamAvatar' | 'faceitLevel' | 'faceitElo' | 'faceitNickname'>[]
  snakeOrder: number[]        // e.g. [1,2,3,4,4,3,2,1,1,2,3,4,4,3,2,1]
  currentPickIndex: number    // index into snakeOrder
  totalPicks: number
}

// Socket.io events
export interface ServerToClientEvents {
  'draft:state': (state: DraftState) => void
  'draft:captain_assigned': (data: { teamId: string; captain: DraftTeam['captain'] }) => void
  'draft:pick': (data: { teamId: string; user: DraftTeamMember['user']; pickOrder: number }) => void
  'draft:turn_change': (data: { teamId: string; captainId: string; pickIndex: number }) => void
  'draft:complete': (teams: DraftTeam[]) => void
  'match:result_updated': (data: { matchId: string; winnerId: string }) => void
  'tournament:status_change': (data: { tournamentId: string; status: string }) => void
}

export interface ClientToServerEvents {
  'client:pick': (data: { tournamentId: string; userId: string }) => void
  'client:join': (tournamentId: string) => void
}
