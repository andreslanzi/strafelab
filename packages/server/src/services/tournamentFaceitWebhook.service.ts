/**
 * FACEIT Hub webhook → Tournament match auto-resolution
 *
 * Called from the matchmaking webhook route as a fallback when no matchmaking
 * lobby matches the incoming payload. Finds the pending tournament Match by
 * overlapping the webhook's faction rosters with team members' faceitIds,
 * fetches stats from the FACEIT API, saves results and drives bracket progression.
 */

import axios from 'axios'
import { prisma } from '../lib/prisma'
import { getSocketServer } from '../socket'
import { tryAdvanceBracket } from '../routes/matches'
import { tryGenerateNextSwissRound } from './bracket.service'
import { notifyMatchResult, type TournamentForNotify } from './discord.service'

const FACEIT_API = 'https://open.faceit.com/data/v4'
function faceitHeaders() {
  return { Authorization: `Bearer ${process.env.FACEIT_API_KEY}` }
}

// ── Faction extraction ────────────────────────────────────────────────────────

interface FactionInfo {
  faceitMatchId: string
  faction1Id:    string
  faction2Id:    string
  f1PlayerIds:   string[]
  f2PlayerIds:   string[]
}

function extractFactions(payload: any): FactionInfo | null {
  const faceitMatchId: string = payload.payload?.id
  if (!faceitMatchId) return null

  const teamsRaw = payload.payload?.teams
  let f1PlayerIds: string[] = []
  let f2PlayerIds: string[] = []
  let faction1Id = ''
  let faction2Id = ''

  // FACEIT sends either an object {faction1: ..., faction2: ...} or an array
  const extractId = (p: any): string => p.id ?? p.player_id ?? ''

  if (Array.isArray(teamsRaw)) {
    f1PlayerIds = (teamsRaw[0]?.roster ?? []).map(extractId).filter(Boolean)
    f2PlayerIds = (teamsRaw[1]?.roster ?? []).map(extractId).filter(Boolean)
    faction1Id  = teamsRaw[0]?.faction_id ?? teamsRaw[0]?.id ?? ''
    faction2Id  = teamsRaw[1]?.faction_id ?? teamsRaw[1]?.id ?? ''
  } else if (teamsRaw && typeof teamsRaw === 'object') {
    const keys  = Object.keys(teamsRaw)
    faction1Id  = keys[0] ?? 'faction1'
    faction2Id  = keys[1] ?? 'faction2'
    f1PlayerIds = (teamsRaw[faction1Id]?.roster ?? []).map(extractId).filter(Boolean)
    f2PlayerIds = (teamsRaw[faction2Id]?.roster ?? []).map(extractId).filter(Boolean)
  }

  if (!faceitMatchId || (f1PlayerIds.length === 0 && f2PlayerIds.length === 0)) return null
  return { faceitMatchId, faction1Id, faction2Id, f1PlayerIds, f2PlayerIds }
}

// ── Main resolver ─────────────────────────────────────────────────────────────

export async function resolveFromFaceitWebhookForTournament(payload: any): Promise<boolean> {
  if (payload.event !== 'match_status_finished') return false

  const factions = extractFactions(payload)
  if (!factions) return false

  const { faceitMatchId, faction1Id, faction2Id, f1PlayerIds, f2PlayerIds } = factions
  console.log('[Tournament Webhook] faceitMatchId:', faceitMatchId)
  console.log('[Tournament Webhook] faction1 players:', f1PlayerIds)
  console.log('[Tournament Webhook] faction2 players:', f2PlayerIds)

  // ── Find the matching pending tournament Match ────────────────────────────

  const pendingMatches = await prisma.match.findMany({
    where: { status: { in: ['PENDING', 'ONGOING'] }, winnerId: null },
    include: {
      tournament: { select: { format: true } },
      team1: { include: { captain: true, members: { include: { user: true } } } },
      team2: { include: { captain: true, members: { include: { user: true } } } },
    },
  })

  console.log('[Tournament Webhook] Pending tournament matches:', pendingMatches.length)

  type PendingMatch = typeof pendingMatches[number]
  let targetMatch: PendingMatch | null = null
  let team1IsFaction1 = true

  for (const m of pendingMatches) {
    // DE matches may have TBD slots — skip if teams aren't assigned yet
    if (!m.team1 || !m.team2) continue

    const t1Ids = new Set<string>(
      [m.team1.captain.faceitId, ...m.team1.members.map(mb => mb.user.faceitId)]
        .filter((id): id is string => !!id)
    )
    const t2Ids = new Set<string>(
      [m.team2.captain.faceitId, ...m.team2.members.map(mb => mb.user.faceitId)]
        .filter((id): id is string => !!id)
    )

    // Score: how many faction players overlap with each team
    const scoreAB =
      f1PlayerIds.filter(id => t1Ids.has(id)).length +
      f2PlayerIds.filter(id => t2Ids.has(id)).length
    const scoreBA =
      f1PlayerIds.filter(id => t2Ids.has(id)).length +
      f2PlayerIds.filter(id => t1Ids.has(id)).length

    console.log(`[Tournament Webhook] Match ${m.id} (${m.tournament.format}): scoreAB=${scoreAB} scoreBA=${scoreBA} t1Known=${t1Ids.size} t2Known=${t2Ids.size}`)

    // ── Overlap threshold by tournament format ────────────────────────────
    //
    // PREMADE  : only the captain is guaranteed to have a faceitId on the
    //            platform — the other 4 teammates may not be registered.
    //            Require at least 1 match per side (captain is enough).
    //
    // SOLO / DRAFT : every player registered individually, so all known
    //                faceitIds should appear in the matching faction.
    //                Require ALL known IDs per side to match — prevents
    //                false positives when multiple matches run in parallel.
    //
    const isPremade = m.tournament.format === 'PREMADE'

    const meetsThreshold = (factionIds: string[], knownIds: Set<string>): boolean => {
      if (knownIds.size === 0) return false
      if (isPremade) {
        // At least 1 known player found in this faction
        return factionIds.some(id => knownIds.has(id))
      } else {
        // All known players must be present in this faction
        return [...knownIds].every(id => factionIds.includes(id))
      }
    }

    const abOk = meetsThreshold(f1PlayerIds, t1Ids) && meetsThreshold(f2PlayerIds, t2Ids)
    const baOk = meetsThreshold(f1PlayerIds, t2Ids) && meetsThreshold(f2PlayerIds, t1Ids)

    if (abOk || baOk) {
      targetMatch     = m
      team1IsFaction1 = abOk && (!baOk || scoreAB >= scoreBA)
      console.log('[Tournament Webhook] Matched tournament match:', m.id, '— team1IsFaction1:', team1IsFaction1)
      break
    }
  }

  if (!targetMatch) {
    console.log('[Tournament Webhook] No matching tournament match found')
    return false
  }

  // Idempotency: if already resolved (shouldn't happen but guard it)
  if (targetMatch.winnerId) {
    console.log('[Tournament Webhook] Match already has a winner — skipping')
    return true
  }

  // ── Fetch FACEIT API details + stats ──────────────────────────────────────

  const [detailsRes, statsRes] = await Promise.all([
    axios.get(`${FACEIT_API}/matches/${faceitMatchId}`, { headers: faceitHeaders(), timeout: 10000 }).catch(() => null),
    axios.get(`${FACEIT_API}/matches/${faceitMatchId}/stats`, { headers: faceitHeaders(), timeout: 10000 }).catch(() => null),
  ])

  if (!detailsRes?.data) {
    console.log('[Tournament Webhook] Failed to fetch FACEIT match details')
    return false
  }

  // Resolve the actual winner faction from the API (more reliable than webhook payload)
  const details = detailsRes.data
  const winnerFactionId: string = details.results?.winner ?? payload.payload?.results?.winner ?? ''

  const team1FactionId = team1IsFaction1 ? faction1Id : faction2Id
  const team2FactionId = team1IsFaction1 ? faction2Id : faction1Id

  // ── Build map results ─────────────────────────────────────────────────────

  const rounds: any[] = statsRes?.data?.rounds ?? []
  if (rounds.length === 0) {
    console.log('[Tournament Webhook] No rounds data in stats — aborting')
    return false
  }

  function prettifyMap(raw: string): string | null {
    if (!raw) return null
    return raw.replace(/^de_/, '').replace(/^(.)/, (c: string) => c.toUpperCase())
  }

  const mapResults = rounds.map((round: any, i: number) => {
    const t1Team = (round.teams ?? []).find((t: any) => t.team_id === team1FactionId)
    const t2Team = (round.teams ?? []).find((t: any) => t.team_id === team2FactionId)
    const rawMap: string = round.round_stats?.['Map'] ?? ''
    return {
      matchId:   targetMatch!.id,
      mapNumber: i + 1,
      rounds1:   Number(t1Team?.team_stats?.['Final Score'] ?? 0),
      rounds2:   Number(t2Team?.team_stats?.['Final Score'] ?? 0),
      mapName:   prettifyMap(rawMap),
    }
  })

  // ── Aggregate per-player stats ────────────────────────────────────────────

  // Build player avatar map from FACEIT roster (for players not registered on the platform)
  const playerAvatarMap = new Map<string, string>()
  const allRosterPlayers = [
    ...(details.teams?.faction1?.roster ?? details.teams?.faction1?.players ?? []),
    ...(details.teams?.faction2?.roster ?? details.teams?.faction2?.players ?? []),
  ]
  for (const p of allRosterPlayers) {
    const pid = p.player_id ?? p.id ?? ''
    if (pid && p.avatar) playerAvatarMap.set(pid, p.avatar)
  }

  const playerStatMap = new Map<string, {
    faceitId:  string; nickname: string; teamId: string; faceitAvatar: string | null
    kills: number; deaths: number; assists: number; headshots: number
    _maps: number; _hsSum: number; _adrSum: number
  }>()

  for (const round of rounds) {
    for (const team of (round.teams ?? [])) {
      const isTeam1 = team.team_id === team1FactionId
      const teamId  = (isTeam1 ? targetMatch.team1Id : targetMatch.team2Id)!
      for (const player of (team.players ?? [])) {
        const ps  = player.player_stats ?? {}
        const pid = player.player_id
        const existing = playerStatMap.get(pid)
        if (existing) {
          existing.kills     += Number(ps['Kills']   ?? 0)
          existing.deaths    += Number(ps['Deaths']  ?? 0)
          existing.assists   += Number(ps['Assists'] ?? 0)
          existing.headshots += Number(ps['Headshots'] ?? 0)
          existing._maps++
          existing._hsSum  += Number(ps['Headshots %'] ?? 0)
          existing._adrSum += Number(ps['ADR'] ?? ps['Average Damage per Round'] ?? 0)
        } else {
          playerStatMap.set(pid, {
            faceitId:    pid,
            nickname:    player.nickname,
            teamId,
            faceitAvatar: playerAvatarMap.get(pid) ?? null,
            kills:     Number(ps['Kills']   ?? 0),
            deaths:    Number(ps['Deaths']  ?? 0),
            assists:   Number(ps['Assists'] ?? 0),
            headshots: Number(ps['Headshots'] ?? 0),
            _maps:     1,
            _hsSum:    Number(ps['Headshots %'] ?? 0),
            _adrSum:   Number(ps['ADR'] ?? ps['Average Damage per Round'] ?? 0),
          })
        }
      }
    }
  }

  const allFaceitIds = [...playerStatMap.keys()]
  const dbUsers = allFaceitIds.length
    ? await prisma.user.findMany({ where: { faceitId: { in: allFaceitIds } }, select: { id: true, faceitId: true } })
    : []
  const faceitToUserId = new Map(dbUsers.map(u => [u.faceitId!, u.id]))

  const playerStatsData = [...playerStatMap.values()].map(p => ({
    matchId:     targetMatch!.id,
    faceitId:    p.faceitId,
    nickname:    p.nickname,
    teamId:      p.teamId,
    userId:      faceitToUserId.get(p.faceitId) ?? null,
    faceitAvatar: p.faceitAvatar,
    kills:       p.kills,
    deaths:      p.deaths,
    assists:     p.assists,
    headshots:   p.headshots,
    hsPercent:   p._maps > 0 ? p._hsSum  / p._maps : 0,
    kd:          p.deaths > 0 ? p.kills  / p.deaths : p.kills,
    adr:         p._maps > 0 ? p._adrSum / p._maps : 0,
  }))

  // ── Determine winner ──────────────────────────────────────────────────────

  const required = ({ BO1: 1, BO3: 2, BO5: 3 } as Record<string, number>)[targetMatch.format] ?? 1
  const mapsT1   = mapResults.filter(r => r.rounds1 > r.rounds2).length
  const mapsT2   = mapResults.filter(r => r.rounds2 > r.rounds1).length

  // Cross-check with FACEIT's declared winner for robustness
  let winnerId: string | null =
    mapsT1 >= required ? targetMatch.team1Id :
    mapsT2 >= required ? targetMatch.team2Id :
    null

  if (!winnerId && winnerFactionId) {
    winnerId = winnerFactionId === team1FactionId ? targetMatch.team1Id : targetMatch.team2Id
  }

  console.log(`[Tournament Webhook] Maps T1=${mapsT1} T2=${mapsT2} required=${required} → winnerId=${winnerId}`)

  // ── Persist ───────────────────────────────────────────────────────────────

  await prisma.$transaction([
    prisma.mapResult.deleteMany({ where: { matchId: targetMatch.id } }),
    prisma.playerMatchStat.deleteMany({ where: { matchId: targetMatch.id } }),
    prisma.mapResult.createMany({ data: mapResults }),
    ...(playerStatsData.length ? [prisma.playerMatchStat.createMany({ data: playerStatsData })] : []),
    prisma.match.update({
      where: { id: targetMatch.id },
      data: {
        faceitMatchId,
        status:      winnerId ? 'COMPLETED' : 'ONGOING',
        winnerId,
        completedAt: winnerId ? new Date() : null,
      },
    }),
  ])

  // ── Bracket progression ───────────────────────────────────────────────────

  if (winnerId) {
    if (targetMatch.phase === 'GROUP') {
      // GROUP playoffs are generated manually by admin via PlayoffBracketEditor
    } else if (targetMatch.phase === 'SWISS') {
      await tryGenerateNextSwissRound(targetMatch.tournamentId)
    } else {
      await tryAdvanceBracket(targetMatch.tournamentId, targetMatch.matchOrder)
    }
  }

  // ── Socket broadcast ──────────────────────────────────────────────────────

  const io = getSocketServer()
  io.to(`tournament:${targetMatch.tournamentId}`).emit('match:result_updated', {
    matchId:  targetMatch.id,
    winnerId: winnerId ?? '',
  })

  // ── Discord notification ──────────────────────────────────────────────────

  if (winnerId) {
    const tournament = await (prisma.tournament.findUnique as any)({
      where:  { id: targetMatch.tournamentId },
      select: { id: true, name: true, format: true, type: true, maxPlayers: true, entryFee: true, prizePool: true, discordWebhookUrl: true },
    }) as TournamentForNotify | null
    if (tournament) {
      const hasOwnWebhook   = !!(tournament as any).discordWebhookUrl
      const importantPhases = ['SEMI_FINAL', 'FINAL', 'GRAND_FINAL']
      if (hasOwnWebhook || importantPhases.includes(targetMatch.phase)) {
        const t: TournamentForNotify = { ...tournament }
        const roundScore = mapResults.map(r => `${r.rounds1}–${r.rounds2}`).join('  ·  ')
        void notifyMatchResult(
          t,
          targetMatch.phase,
          targetMatch.team1?.name ?? 'Team 1',
          roundScore,
          targetMatch.team2?.name ?? 'Team 2',
        )
      }
    }
  }

  console.log('[Tournament Webhook] Successfully resolved tournament match:', targetMatch.id)
  return true
}
