import axios from 'axios'
import { prisma } from '../lib/prisma'

const FACEIT_API = 'https://open.faceit.com/data/v4'
const HUB_ID = 'b13db4cd-aeae-44d4-a2ec-5a873066a3cd'

function faceitHeaders() {
  return { Authorization: `Bearer ${process.env.FACEIT_API_KEY}` }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

// Retry up to `attempts` times on 429 (rate limit), doubling the wait each time
async function fetchWithRetry<T>(fn: () => Promise<T>, attempts = 4, baseDelayMs = 2000): Promise<T> {
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn()
    } catch (err: any) {
      const is429 = err?.response?.status === 429
      const isLast = i === attempts - 1
      if (!is429 || isLast) throw err
      const wait = baseDelayMs * Math.pow(2, i) // 2s, 4s, 8s
      console.warn(`[FACEIT] 429 rate limit — retrying in ${wait}ms (attempt ${i + 1}/${attempts - 1})`)
      await sleep(wait)
    }
  }
  throw new Error('fetchWithRetry exhausted') // unreachable but satisfies TS
}

async function getPlayerBySteamId(steamId: string) {
  const response = await axios.get(`${FACEIT_API}/players`, {
    params: { game: 'cs2', game_player_id: steamId },
    headers: faceitHeaders(),
  })
  return response.data
}

async function getPlayerByNickname(nickname: string): Promise<{ player_id: string; nickname: string } | null> {
  try {
    const response = await axios.get(`${FACEIT_API}/players`, {
      params: { nickname },
      headers: faceitHeaders(),
    })
    return response.data
  } catch (err: any) {
    if (err?.response?.status === 404) return null
    throw err
  }
}

async function getPlayerStats(faceitId: string) {
  const response = await axios.get(`${FACEIT_API}/players/${faceitId}/stats/cs2`, {
    headers: faceitHeaders(),
  })
  return response.data
}

const RECENT_MATCHES_LIMIT = 100

// Only include official active-pool maps in all stat calculations
const OFFICIAL_MAPS = new Set(['mirage', 'dust2', 'inferno', 'nuke', 'ancient', 'anubis', 'vertigo', 'overpass', 'train', 'cache'])

async function getPlayerRecentStats(faceitId: string): Promise<{
  avgKills: number | null
  hsPercent: number | null
  kd: number | null
  kr: number | null
  adr: number | null
}> {
  const response = await axios.get(
    `${FACEIT_API}/players/${faceitId}/games/cs2/stats`,
    { params: { limit: RECENT_MATCHES_LIMIT }, headers: faceitHeaders() }
  )
  const allItems: any[] = response.data?.items ?? []
  // Exclude non-official maps so they don't distort per-profile averages
  const items = allItems.filter(item => {
    const map = (item.stats?.['Map'] as string | undefined)?.replace('de_', '') ?? ''
    return OFFICIAL_MAPS.has(map)
  })
  if (items.length === 0) return { avgKills: null, hsPercent: null, kd: null, kr: null, adr: null }

  const count = items.length
  let sumKills = 0, sumHs = 0, sumKd = 0, sumKr = 0, sumAdr = 0

  for (const item of items) {
    const s = item.stats ?? {}
    sumKills += parseFloat(s['Kills']        ?? '0') || 0
    sumHs    += parseFloat(s['Headshots %']  ?? '0') || 0
    sumKd    += parseFloat(s['K/D Ratio']    ?? '0') || 0
    sumKr    += parseFloat(s['K/R Ratio']    ?? '0') || 0
    sumAdr   += parseFloat(s['ADR']          ?? '0') || 0
  }

  return {
    avgKills:  Math.round((sumKills / count) * 10) / 10,
    hsPercent: Math.round((sumHs    / count) * 10) / 10,
    kd:        Math.round((sumKd    / count) * 100) / 100,
    kr:        Math.round((sumKr    / count) * 100) / 100,
    adr:       Math.round((sumAdr   / count) * 10) / 10,
  }
}

async function getPlayerById(faceitId: string) {
  const response = await axios.get(`${FACEIT_API}/players/${faceitId}`, {
    headers: faceitHeaders(),
  })
  return response.data
}

async function getPlayerTeams(faceitId: string) {
  const response = await axios.get(`${FACEIT_API}/players/${faceitId}/teams`, {
    params: { game: 'cs2' },
    headers: faceitHeaders(),
  })
  return response.data
}

async function getTeamById(teamId: string): Promise<{
  team_id: string
  name: string
  game: string
  members: Array<Record<string, unknown> & { nickname: string }>
} | null> {
  try {
    const response = await axios.get(`${FACEIT_API}/teams/${teamId}`, {
      headers: faceitHeaders(),
    })
    return response.data
  } catch (err: any) {
    if (err?.response?.status === 404) return null
    throw err
  }
}

/**
 * Calcula el ELO promedio de los 5 miembros de un equipo FACEIT.
 * Busca el equipo en la lista de equipos del capitán, obtiene los
 * player_ids de los miembros y fetchea el ELO de cada uno.
 * Retorna null si no se puede calcular.
 */
async function getTeamAvgElo(captainFaceitId: string, teamId: string): Promise<number | null> {
  try {
    const teamsData = await getPlayerTeams(captainFaceitId)
    const team = (teamsData?.items ?? []).find((t: any) => t.team_id === teamId)
    if (!team?.members?.length) return null

    const elos: number[] = []
    for (const memberId of team.members as string[]) {
      try {
        const player = await getPlayerById(memberId)
        const elo = player?.games?.cs2?.faceit_elo
        if (typeof elo === 'number' && elo > 0) elos.push(elo)
        // Small delay to avoid hitting rate limits
        await new Promise(r => setTimeout(r, 100))
      } catch {
        // Si falla un miembro individual, lo saltamos
      }
    }

    if (elos.length === 0) return null
    return Math.round(elos.reduce((a, b) => a + b, 0) / elos.length)
  } catch {
    return null
  }
}

/**
 * Check hub membership via the hub's own member roster.
 * This is the reliable fallback: GET /players/{id}/hubs only lists hubs where
 * the player has already *played* matches, so freshly-joined members won't appear there.
 * We paginate through up to 2 000 roster entries (20 × 100) which covers all realistic hubs.
 */
async function isHubMemberViaRoster(faceitId: string): Promise<boolean | null> {
  const PAGE = 50
  const MAX_PAGES = 40  // up to 2 000 members (50 × 40)
  try {
    for (let page = 0; page < MAX_PAGES; page++) {
      const { data } = await axios.get(`${FACEIT_API}/hubs/${HUB_ID}/members`, {
        params: { limit: PAGE, offset: page * PAGE },
        headers: faceitHeaders(),
        timeout: 10000,
      })
      const items: any[] = data?.items ?? []
      const found = items.some(
        (m: any) => m.player_id === faceitId || m.user_id === faceitId
      )
      console.log(`[FACEIT Hub Roster] page=${page} items=${items.length} found=${found}`)
      if (found) return true
      if (items.length < PAGE) return false  // exhausted the list
      await new Promise(r => setTimeout(r, 150)) // be nice to the rate limiter
    }
    return false
  } catch (err: any) {
    if (err?.response?.status === 404) return false
    console.error(`[FACEIT Hub Roster] Error:`, err?.response?.status, err?.response?.data ?? err?.message)
    return null
  }
}

async function isHubMember(faceitId: string): Promise<boolean | null> {
  // Primary check: GET /players/{id}/hubs — fast but only includes hubs where
  // the player has already played hub matches (not mere join/registration).
  try {
    const { data } = await axios.get(`${FACEIT_API}/players/${faceitId}/hubs`, {
      params: { limit: 50, offset: 0 },
      headers: faceitHeaders(),
      timeout: 10000,
    })

    const items: any[] = data?.items ?? []
    const found = items.some((h: any) => h.hub_id === HUB_ID)
    console.log(`[FACEIT Hub Check] player=${faceitId} hubs=${items.length} foundInActivity=${found}`)

    if (found) return true
  } catch (err: any) {
    if (err?.response?.status === 404) {
      console.log(`[FACEIT Hub Check] player=${faceitId} → 404 on /hubs endpoint`)
    } else {
      console.error(`[FACEIT Hub Check] Error for player ${faceitId}:`, err?.response?.status, err?.response?.data ?? err?.message)
    }
    // Fall through to roster check
  }

  // Fallback: check the hub's actual member roster.
  // This catches players who joined the hub but haven't played any hub matches yet.
  console.log(`[FACEIT Hub Check] player=${faceitId} not found via activity — checking roster…`)
  return isHubMemberViaRoster(faceitId)
}

async function getPlayerRanking(faceitId: string, region: string): Promise<number | null> {
  try {
    // limit=1 → only the target player centered; `start` is their 0-indexed regional position
    const response = await axios.get(
      `${FACEIT_API}/rankings/games/cs2/regions/${region}/players/${faceitId}`,
      { params: { limit: 1 }, headers: faceitHeaders() }
    )
    const data = response.data

    // `start` is the 0-indexed position of the first returned item, which is the player themselves.
    // Guard: items must be non-empty — after a FACEIT season reset, unranked players can receive
    // { start: 0, items: [] } which would incorrectly show them as ranked #1.
    if (data?.start != null && (data?.items?.length ?? 0) > 0) return (data.start as number) + 1

    // Fallback: look for explicit position field inside items
    const playerItem = data?.items?.find((i: any) => i.player_id === faceitId)
    if (playerItem?.position != null) return playerItem.position as number

    return null
  } catch (err: any) {
    console.error(`[FACEIT Ranking] Error player=${faceitId} region=${region}:`,
      err?.response?.status, JSON.stringify(err?.response?.data ?? err?.message))
    return null
  }
}

type SyncStatus = 'ok' | 'not_found' | 'error' | 'skipped'

async function syncPlayer(steamId: string, userId: string, force = false): Promise<SyncStatus> {
  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user) return 'skipped'

  // Throttle: skip if synced in the last hour (bypass with force=true)
  if (!force && user.lastFaceitSync) {
    const diff = Date.now() - new Date(user.lastFaceitSync).getTime()
    if (diff < 60 * 60 * 1000) return 'skipped'
  }

  try {
    const playerData = await getPlayerBySteamId(steamId)

    const faceitId = playerData.player_id
    const faceitNickname = playerData.nickname
    const faceitAvatar: string | null = playerData.avatar || null
    const isCalibrating = playerData.games?.cs2?.is_calibrating === true
    // If the player is in calibration keep the previously stored level so a seasonal
    // reset doesn't lower their level and block them from tournaments they earned access to.
    const faceitLevel = isCalibrating
      ? (user.faceitLevel ?? playerData.games?.cs2?.skill_level ?? null)
      : (playerData.games?.cs2?.skill_level ?? null)
    const faceitElo = isCalibrating
      ? (user.faceitElo ?? playerData.games?.cs2?.faceit_elo ?? null)
      : (playerData.games?.cs2?.faceit_elo ?? null)
    const region = playerData.games?.cs2?.region ?? null
    // Personal data available from FACEIT profile
    const country = playerData.country ?? null
    console.log(`[FACEIT Sync] player=${faceitId} nickname=${faceitNickname} elo=${faceitElo} region=${region} calibrating=${isCalibrating}`)

    // Ranking requires a separate API call — not included in the /players response
    const faceitRanking = region ? await getPlayerRanking(faceitId, region) : null
    console.log(`[FACEIT Sync] ranking result for ${faceitNickname}: ${faceitRanking}`)

    let kd: number | null = null
    let kr: number | null = null
    let avgKills: number | null = null
    let winRate: number | null = null
    let hsPercent: number | null = null
    let adr: number | null = null
    let faceitMatchesPlayed: number | null = null
    let faceitStats: Record<string, string | number> | null = null

    // Fetch lifetime stats for winRate, matchesPlayed and the full faceitStats blob
    try {
      const stats = await fetchWithRetry(() => getPlayerStats(faceitId))
      const lifetime = stats.lifetime
      winRate = parseFloat(lifetime?.['Win Rate %'] ?? '0') || null
      faceitMatchesPlayed = parseInt(lifetime?.['Matches'] ?? '0') || null
      if (lifetime && typeof lifetime === 'object') {
        faceitStats = lifetime as Record<string, string | number>
      }
    } catch {
      // Stats endpoint may fail; continue with basic info
    }

    // Fetch per-match averages from the last 100 matches
    try {
      const recent = await fetchWithRetry(() => getPlayerRecentStats(faceitId))
      kd        = recent.kd
      kr        = recent.kr
      avgKills  = recent.avgKills
      hsPercent = recent.hsPercent
      adr       = recent.adr
    } catch {
      // Recent stats endpoint may fail; keep nulls
    }

    const hubMember = await isHubMember(faceitId)

    console.log(`[FACEIT Sync] writing DB for steamId=${steamId} faceitId=${faceitId} hub=${hubMember} kd=${kd} elo=${faceitElo}`)

    // Only overwrite stat fields when we actually got data — never overwrite good data with null
    const statFields = {
      ...(kd             !== null && { kd }),
      ...(kr             !== null && { kr }),
      ...(avgKills       !== null && { avgKills }),
      ...(winRate        !== null && { winRate }),
      ...(hsPercent      !== null && { hsPercent }),
      ...(adr            !== null && { adr }),
      ...(faceitStats    !== null && { faceitStats }),
      ...(faceitMatchesPlayed !== null && { faceitMatchesPlayed }),
    }

    try {
      await prisma.user.update({
        where: { id: userId },
        data: {
          faceitId,
          faceitNickname,
          ...(faceitAvatar !== null && { faceitAvatar }),
          faceitLevel,
          faceitElo,
          faceitRanking,
          ...statFields,
          ...(hubMember !== null && { faceitHubMember: hubMember }),
          ...(country !== null && { country }),
          lastFaceitSync: new Date(),
        },
      })
    } catch (dbErr: any) {
      console.error(`[FACEIT Sync] DB update failed for steamId=${steamId}:`, dbErr?.message, dbErr?.code)
      // Retry without faceitStats in case the JSON payload is the culprit
      const { faceitStats: _dropped, ...statFieldsNoBlob } = statFields as any
      await prisma.user.update({
        where: { id: userId },
        data: {
          faceitId,
          faceitNickname,
          ...(faceitAvatar !== null && { faceitAvatar }),
          faceitLevel,
          faceitElo,
          faceitRanking,
          ...statFieldsNoBlob,
          ...(hubMember !== null && { faceitHubMember: hubMember }),
          ...(country !== null && { country }),
          lastFaceitSync: new Date(),
        },
      })
      console.log(`[FACEIT Sync] DB retry (without faceitStats) succeeded for steamId=${steamId}`)
    }

    return 'ok'
  } catch (err: any) {
    if (err?.response?.status === 404) {
      // No FACEIT account linked to this Steam ID — expected, not an error
      console.log(`[FACEIT Sync] No account found for steamId=${steamId}`)
      // Update lastFaceitSync so throttle still applies
      await prisma.user.update({ where: { id: userId }, data: { lastFaceitSync: new Date() } }).catch(() => {})
      return 'not_found'
    }
    console.error(`[FACEIT Sync] failed for steamId=${steamId} status=${err?.response?.status ?? 'no-http'} msg=${err?.message}`, err?.response?.data ?? '')
    return 'error'
  }
}

async function syncAllUsers(): Promise<void> {
  const users = await prisma.user.findMany({
    where: { faceitId: { not: null } },
    select: { id: true, steamId: true },
  })

  console.log(`[FACEIT Sync] Syncing ${users.length} users...`)

  for (const user of users) {
    await syncPlayer(user.steamId, user.id)
    // Small delay to avoid rate limiting
    await new Promise(resolve => setTimeout(resolve, 200))
  }

  console.log('[FACEIT Sync] Done.')
}

export interface MapStat {
  map: string
  matches: number
  wins: number
  losses: number
  winRate: number
  avgKills: number
  avgKd: number
  avgHs: number
  avgAdr: number
}

async function getMapStats(faceitId: string): Promise<MapStat[]> {
  const response = await axios.get(
    `${FACEIT_API}/players/${faceitId}/games/cs2/stats`,
    { params: { limit: RECENT_MATCHES_LIMIT }, headers: faceitHeaders() }
  )
  const allItems: any[] = response.data?.items ?? []
  // Only aggregate official maps
  const items = allItems.filter(item => {
    const map = (item.stats?.['Map'] as string | undefined)?.replace('de_', '') ?? ''
    return OFFICIAL_MAPS.has(map)
  })
  if (items.length === 0) return []

  const mapAgg: Record<string, {
    matches: number; wins: number
    sumKills: number; sumKd: number; sumHs: number; sumAdr: number
  }> = {}

  for (const item of items) {
    const s   = item.stats ?? {}
    const map = (s['Map'] as string | undefined)?.replace('de_', '') ?? 'unknown'
    const won = s['Result'] === '1'

    if (!mapAgg[map]) mapAgg[map] = { matches: 0, wins: 0, sumKills: 0, sumKd: 0, sumHs: 0, sumAdr: 0 }
    const m = mapAgg[map]
    m.matches++
    if (won) m.wins++
    m.sumKills += parseFloat(s['Kills']       ?? '0') || 0
    m.sumKd    += parseFloat(s['K/D Ratio']   ?? '0') || 0
    m.sumHs    += parseFloat(s['Headshots %'] ?? '0') || 0
    m.sumAdr   += parseFloat(s['ADR']         ?? '0') || 0
  }

  return Object.entries(mapAgg)
    .map(([map, d]) => ({
      map,
      matches:  d.matches,
      wins:     d.wins,
      losses:   d.matches - d.wins,
      winRate:  Math.round((d.wins / d.matches) * 100),
      avgKills: Math.round((d.sumKills / d.matches) * 10) / 10,
      avgKd:    Math.round((d.sumKd    / d.matches) * 100) / 100,
      avgHs:    Math.round((d.sumHs    / d.matches) * 10) / 10,
      avgAdr:   Math.round((d.sumAdr   / d.matches) * 10) / 10,
    }))
    .sort((a, b) => b.matches - a.matches)
}

async function getHubMatches(
  hubId: string,
  type: 'past' | 'ongoing' | 'upcoming' = 'past',
  limit = 100,
  offset = 0,
): Promise<any[]> {
  try {
    const { data } = await axios.get(
      `${FACEIT_API}/hubs/${hubId}/matches`,
      {
        params: { type, limit, offset },
        headers: faceitHeaders(),
        timeout: 15000,
      },
    )
    return data?.items ?? []
  } catch (err: any) {
    console.error(`[FACEIT Hub] getHubMatches ${hubId}:`, err?.response?.status, err?.message)
    return []
  }
}

export const faceitService = {
  syncPlayer,
  syncAllUsers,
  getPlayerTeams,
  getTeamAvgElo,
  getTeamById,
  getPlayerById,
  getPlayerByNickname,
  getMapStats,
  isHubMember,
  getHubMatches,
  getPlayerRanking,
  forceSyncPlayer: (steamId: string, userId: string) => syncPlayer(steamId, userId, true),
}
