/**
 * FACEIT Championship API — wrapper for the Data API v4 championship endpoints.
 *
 * Used by the hybrid Path A integration: admin creates the championship on FACEIT
 * manually, pastes the championship_id into drxft, and this service polls for
 * finished matches to auto-import results into the bracket.
 *
 * Public API key is the same `FACEIT_API_KEY` already in use throughout the platform.
 */

import axios from 'axios'

const FACEIT_API = 'https://open.faceit.com/data/v4'

function faceitHeaders() {
  return { Authorization: `Bearer ${process.env.FACEIT_API_KEY}` }
}

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ChampionshipPlayer {
  player_id: string
  nickname:  string
  avatar?:   string
}

export interface ChampionshipFaction {
  faction_id: string
  name:       string
  type:       string
  // FACEIT sends players as "players" in history but "roster" in some endpoints
  players?: ChampionshipPlayer[]
  roster?:  ChampionshipPlayer[]
}

export interface ChampionshipMatch {
  match_id:    string
  status:      string  // 'SCHEDULED' | 'READY' | 'ONGOING' | 'FINISHED' | 'CANCELLED' | 'ABORTED'
  teams:       Record<string, ChampionshipFaction>
  results?:    { winner: string; score: Record<string, number> }
  started_at?: number  // unix timestamp
  finished_at?: number
  competition_id?: string
  competition_name?: string
  organizer_id?: string
}

export interface ChampionshipInfo {
  championship_id:   string
  name:              string
  game:              string
  status:            string  // 'UPCOMING' | 'ONGOING' | 'FINISHED' | 'CANCELLED'
  organizer_id:      string
  current_round?:    number
  total_rounds?:     number
  slots?:            number
  check_in_clear?:   boolean
  subscriptions_url?: string
}

// ─── API calls ────────────────────────────────────────────────────────────────

/**
 * Fetch championship metadata. Returns null if not found (404).
 * Use this to validate a championship ID before storing it.
 */
export async function getChampionship(championshipId: string): Promise<ChampionshipInfo | null> {
  try {
    const { data } = await axios.get(
      `${FACEIT_API}/championships/${championshipId}`,
      { headers: faceitHeaders(), timeout: 10000 },
    )
    return data
  } catch (err: any) {
    if (err?.response?.status === 404) return null
    console.error(`[Championship] getChampionship ${championshipId}:`, err?.response?.status, err?.message)
    throw err
  }
}

/**
 * List matches for a championship.
 *
 * @param type  'all' | 'upcoming' | 'ongoing' | 'past'
 *              Use 'past' to get finished matches, 'ongoing' for live, 'upcoming' for scheduled.
 */
export async function getChampionshipMatches(
  championshipId: string,
  type: 'all' | 'upcoming' | 'ongoing' | 'past' = 'past',
  limit  = 20,
  offset = 0,
): Promise<ChampionshipMatch[]> {
  try {
    const { data } = await axios.get(
      `${FACEIT_API}/championships/${championshipId}/matches`,
      {
        params:  { type, limit, offset },
        headers: faceitHeaders(),
        timeout: 10000,
      },
    )
    return data?.items ?? []
  } catch (err: any) {
    console.error(`[Championship] getChampionshipMatches ${championshipId}:`, err?.response?.status, err?.message)
    return []
  }
}

/**
 * Get subscriptions (registered players/teams) for a championship.
 * Useful to verify players registered on FACEIT match the drxft roster.
 */
export async function getChampionshipSubscriptions(
  championshipId: string,
  limit  = 20,
  offset = 0,
): Promise<any[]> {
  try {
    const { data } = await axios.get(
      `${FACEIT_API}/championships/${championshipId}/subscriptions`,
      {
        params:  { limit, offset },
        headers: faceitHeaders(),
        timeout: 10000,
      },
    )
    return data?.items ?? []
  } catch (err: any) {
    console.error(`[Championship] getChampionshipSubscriptions ${championshipId}:`, err?.response?.status, err?.message)
    return []
  }
}

/**
 * Extract player IDs from a faction object.
 * FACEIT uses 'players' or 'roster' depending on the endpoint/version.
 */
export function extractFactionPlayerIds(faction: ChampionshipFaction): string[] {
  const list = faction.players ?? faction.roster ?? []
  return list.map(p => p.player_id).filter(Boolean)
}
