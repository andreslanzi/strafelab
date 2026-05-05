export type QueueMode = 'SOLO_1V1' | 'SOLO_5V5' | 'PREMADE_5V5'
export type MatchmakingTier = 'LOW' | 'MID' | 'HIGH'
export type MatchmakingStatus = 'WAITING_ACCEPT' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'
export type LobbyStatus = 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'EXPIRED'

export const TIER_LABELS: Record<MatchmakingTier, string> = {
  LOW: 'Low (Nivel 1–4)',
  MID: 'Mid (Nivel 5–7)',
  HIGH: 'High (Nivel 8–10)',
}

export const TIER_COLORS: Record<MatchmakingTier, string> = {
  LOW: 'text-green-400 border-green-500/40 bg-green-500/10',
  MID: 'text-yellow-400 border-yellow-500/40 bg-yellow-500/10',
  HIGH: 'text-red-400 border-red-500/40 bg-red-500/10',
}

export const MODE_LABELS: Record<QueueMode, string> = {
  SOLO_1V1: 'Solo 1v1',
  SOLO_5V5: 'Solo 5v5',
  PREMADE_5V5: 'Premade 5v5',
}

export const ACCEPT_TIMEOUT_MS = 30_000

export interface MatchmakingParticipant {
  userId: string
  team: 1 | 2
  accepted: boolean
  user: {
    steamUsername: string
    steamAvatar: string | null
    faceitLevel: number | null
    faceitElo: number | null
    faceitNickname: string | null
    primaryRole: string | null
  }
}

export interface MatchmakingMatchPublic {
  id: string
  mode: QueueMode
  tier: MatchmakingTier
  status: MatchmakingStatus
  entryFee: number
  prizePool: number
  winnerTeam: number | null
  createdAt: string
  completedAt: string | null
  participants: MatchmakingParticipant[]
}

// ── Lobby types ───────────────────────────────────────────────────────────────

export interface LobbyMemberPublic {
  userId: string
  joinedAt: string
  faceitTeamId: string | null
  faceitTeamName: string | null
  faceitTeamAvatar: string | null
  user: {
    steamUsername: string
    steamAvatar: string | null
    faceitLevel: number | null
    faceitElo: number | null
    faceitNickname: string | null
    primaryRole: string | null
  }
}

export interface LobbyPublic {
  id: string
  title: string
  mode: QueueMode
  isQuickPlay: boolean
  entryFee: number
  minLevel: number | null
  maxLevel: number | null
  maxPlayers: number
  status: LobbyStatus
  creatorId: string | null
  faceitTeamId: string | null
  faceitTeamName: string | null
  faceitTeamAvatar: string | null
  format: 'BO1' | 'BO3' | 'BO5' | null
  expiresAt: string | null
  createdAt: string
  members: LobbyMemberPublic[]
}

// Socket events emitted by server
export interface MatchmakingSocketEvents {
  'matchmaking:queue_update': { position: number; totalInQueue: number }
  'matchmaking:match_found': {
    matchId: string
    team1: MatchmakingParticipant[]
    team2: MatchmakingParticipant[]
    acceptDeadlineMs: number
    prizePool: number
    entryFee: number
  }
  'matchmaking:accept_update': { accepted: number; total: number }
  'matchmaking:match_start': { matchId: string }
  'matchmaking:match_cancelled': { reason: 'player_declined' | 'timeout' | 'player_abandoned'; requeued?: boolean }
  'matchmaking:match_completed': { matchId: string; winnerTeam: 1 | 2; coinsWon: number; faceitMatchId?: string | null }
  'matchmaking:queue_warning': { secondsLeft: number }
  'matchmaking:queue_expired': Record<string, never>
}
