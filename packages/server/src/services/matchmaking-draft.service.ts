import type { DraftPlayerInfo, MatchmakingDraftState } from '@drxft/shared'

// Snake draft order for 8 picks total (3 picks each captain + 2 automatic = 10 players)
// Captain1 auto-assigned team1, Captain2 auto-assigned team2.
// Remaining 8 players are drafted: [1,2,2,1,1,2,2,1]
export const SNAKE_ORDER: (1 | 2)[] = [1, 2, 2, 1, 1, 2, 2, 1]

// In-memory store, keyed by matchId
const draftStates = new Map<string, MatchmakingDraftState>()

export function createMatchmakingDraft(
  matchId: string,
  captain1: DraftPlayerInfo,
  captain2: DraftPlayerInfo,
  pool: DraftPlayerInfo[],
): MatchmakingDraftState {
  const state: MatchmakingDraftState = {
    matchId,
    captain1,
    captain2,
    pool: [...pool],
    team1: [captain1],
    team2: [captain2],
    currentTurn: SNAKE_ORDER[0], // team 1 picks first
    pickIndex: 0,
    totalPicks: SNAKE_ORDER.length,
    complete: false,
    pickTurnStartedAt: Date.now(),
  }
  draftStates.set(matchId, state)
  return state
}

export function getMatchmakingDraftState(matchId: string): MatchmakingDraftState | undefined {
  return draftStates.get(matchId)
}

export function makeMatchmakingPick(
  matchId: string,
  captainUserId: string,
  pickedUserId: string,
  isAdmin = false,
): { ok: boolean; error?: string; state?: MatchmakingDraftState } {
  const state = draftStates.get(matchId)
  if (!state) return { ok: false, error: 'Draft no encontrado' }
  if (state.complete) return { ok: false, error: 'El draft ya finalizó' }

  if (!isAdmin) {
    // Verify it's this captain's turn
    const isCaptain1 = state.captain1.userId === captainUserId
    const isCaptain2 = state.captain2.userId === captainUserId
    if (!isCaptain1 && !isCaptain2) return { ok: false, error: 'No sos capitán de este draft' }

    const myTeam: 1 | 2 = isCaptain1 ? 1 : 2
    if (myTeam !== state.currentTurn) return { ok: false, error: 'No es tu turno de elegir' }
  }

  // Find the picked player in the pool
  const playerIdx = state.pool.findIndex(p => p.userId === pickedUserId)
  if (playerIdx === -1) return { ok: false, error: 'Jugador no disponible en el pool' }

  const [picked] = state.pool.splice(playerIdx, 1)

  if (state.currentTurn === 1) {
    state.team1.push(picked)
  } else {
    state.team2.push(picked)
  }

  state.pickIndex += 1

  if (state.pickIndex >= state.totalPicks) {
    // Draft complete: any remaining pool players (shouldn't happen in 5v5) go to team1
    state.complete = true
    state.currentTurn = 1 // irrelevant
  } else {
    state.currentTurn = SNAKE_ORDER[state.pickIndex]
    state.pickTurnStartedAt = Date.now() // reset clock for next captain's turn
  }

  return { ok: true, state }
}

export function clearMatchmakingDraft(matchId: string) {
  draftStates.delete(matchId)
}
