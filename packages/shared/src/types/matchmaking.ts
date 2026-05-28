export type QueueMode = 'SOLO_1V1' | 'SOLO_5V5' | 'PREMADE_5V5' | 'DRAFT_5V5'
export type MatchmakingTier = 'LOW' | 'MID' | 'HIGH'
export type MatchmakingStatus = 'WAITING_ACCEPT' | 'IN_DRAFT' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'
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
  DRAFT_5V5: 'Draft 5v5',
}

export const ACCEPT_TIMEOUT_MS = 30_000

export interface MatchmakingParticipant {
  userId: string
  team: 1 | 2
  accepted: boolean
  user: {
    steamId?: string | null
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
  scheduledAt: string | null
  expiresAt: string | null
  createdAt: string
  members: LobbyMemberPublic[]
}

// ── Draft 5v5 types ───────────────────────────────────────────────────────────

export interface DraftPlayerInfo {
  userId: string
  steamUsername: string
  steamAvatar: string | null
  faceitLevel: number | null
  faceitElo: number | null
  faceitNickname: string | null
  // FACEIT lifetime stats (same fields shown in tournament draft)
  kd: number | null
  winRate: number | null
  hsPercent: number | null
  adr: number | null
  faceitMatchesPlayed: number | null
}

export interface MatchmakingDraftState {
  matchId: string
  captain1: DraftPlayerInfo   // team 1 captain (highest ELO)
  captain2: DraftPlayerInfo   // team 2 captain (second highest ELO)
  pool: DraftPlayerInfo[]     // unpicked players
  team1: DraftPlayerInfo[]    // includes captain1
  team2: DraftPlayerInfo[]    // includes captain2
  currentTurn: 1 | 2          // which team captain picks next
  pickIndex: number            // 0-based, into SNAKE_ORDER [1,2,2,1,1,2,2,1]
  totalPicks: number           // 8 for 5v5 (3 picks each)
  complete: boolean
  pickTurnStartedAt: number   // unix ms — when the current pick turn started; client uses this to sync the countdown on reconnect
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
  'matchmaking:draft:start': { matchId: string; state: MatchmakingDraftState }
  'matchmaking:draft:state': { matchId: string; state: MatchmakingDraftState }
}
