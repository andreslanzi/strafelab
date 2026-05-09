/**
 * Tournament Match Auto-Poll
 *
 * Runs every 2 minutes. For each pending tournament match (Match model),
 * fetches the FACEIT match history of team1's captain and tries to find a
 * finished match on our platform that includes all registered players.
 *
 * When found, imports the full result (map scores + per-player stats) and
 * advances the bracket — identical to what the admin-triggered
 * POST /matches/:id/faceit-result endpoint does, but automatically.
 */

import cron from 'node-cron'
import axios from 'axios'
import { prisma } from '../lib/prisma'
import { getSocketServer } from '../socket'
import { tryGenerateNextSwissRound } from '../services/bracket.service'
import { tryAdvanceBracket, tryGeneratePlayoffs } from '../routes/matches'
import {
  getChampionshipMatches,
  extractFactionPlayerIds,
  type ChampionshipMatch,
} from '../services/faceit-championship.service'

const FACEIT_API = 'https://open.faceit.com/data/v4'
import { OUR_FACEIT_IDS } from '../config/faceit.config'

function faceitHeaders() {
  return { Authorization: `Bearer ${process.env.FACEIT_API_KEY}` }
}

function extractPlayerIds(team: any): string[] {
  const list = team?.players ?? team?.roster ?? []
  return list.map((p: any) => p.player_id ?? p.id ?? '').filter(Boolean)
}

async function getPlayerRecentMatches(faceitId: string, limit = 20): Promise<any[]> {
  try {
    const { data } = await axios.get(`${FACEIT_API}/players/${faceitId}/history`, {
      params: { game: 'cs2', limit },
      headers: faceitHeaders(),
      timeout: 10000,
    })
    return data?.items ?? []
  } catch (err: any) {
    console.error(`[Tournament Poll] History fetch failed for ${faceitId}:`, err?.response?.status, err?.message)
    return []
  }
}

async function getMatchDetails(faceitMatchId: string): Promise<any | null> {
  try {
    const { data } = await axios.get(`${FACEIT_API}/matches/${faceitMatchId}`, {
      headers: faceitHeaders(),
      timeout: 10000,
    })
    return data
  } catch (err: any) {
    console.error(`[Tournament Poll] Details fetch failed for ${faceitMatchId}:`, err?.response?.status, err?.message)
    return null
  }
}

async function getMatchStats(faceitMatchId: string): Promise<any | null> {
  try {
    const { data } = await axios.get(`${FACEIT_API}/matches/${faceitMatchId}/stats`, {
      headers: faceitHeaders(),
      timeout: 10000,
    })
    return data
  } catch (err: any) {
    console.error(`[Tournament Poll] Stats fetch failed for ${faceitMatchId}:`, err?.response?.status, err?.message)
    return null
  }
}

export async function pollTournamentMatches(): Promise<void> {
  // Find all pending/ongoing tournament matches with both teams set, no result yet
  const matches = await prisma.match.findMany({
    where: {
      status: { not: 'COMPLETED' },
      winnerId: null,
      faceitMatchId: null,
      team2Id: { not: undefined }, // exclude null (shouldn't happen) but keep for safety
      tournament: { status: 'ONGOING' },
    },
    include: {
      team1: {
        include: {
          captain: true,
          members: { include: { user: { select: { id: true, faceitId: true } } } },
        },
      },
      team2: {
        include: {
          captain: true,
          members: { include: { user: { select: { id: true, faceitId: true } } } },
        },
      },
    },
  })

  if (matches.length === 0) return
  console.log(`[Tournament Poll] Checking ${matches.length} pending match(es)...`)

  for (const match of matches) {
    // Collect all FACEIT IDs for each team (captain + members)
    const team1FaceitIds = [
      match.team1.captain.faceitId,
      ...match.team1.members.map(m => m.user.faceitId),
    ].filter(Boolean) as string[]

    const team2FaceitIds = [
      match.team2.captain.faceitId,
      ...match.team2.members.map(m => m.user.faceitId),
    ].filter(Boolean) as string[]

    const allFaceitIds = [...team1FaceitIds, ...team2FaceitIds]
    const anchorFaceitId = match.team1.captain.faceitId

    if (!anchorFaceitId || allFaceitIds.length === 0) {
      console.log(`[Tournament Poll] Match ${match.id} — no faceitId on team1 captain, skipping`)
      continue
    }

    const isSolo = allFaceitIds.length <= 2 // 1v1: only 2 players total
    const historyLimit = isSolo ? 15 : 30

    console.log(`[Tournament Poll] Match ${match.id} — fetching history for ${anchorFaceitId} (limit=${historyLimit})`)
    const recentMatches = await getPlayerRecentMatches(anchorFaceitId, historyLimit)

    let resolved = false

    for (const recentMatch of recentMatches) {
      if (resolved) break

      const status = (recentMatch.status ?? '').toUpperCase()
      if (status !== 'FINISHED') continue

      // Only consider matches that completed after the tournament started (or any recent match if no scheduledAt)
      const faceitFinishedAt = recentMatch.finished_at ? recentMatch.finished_at * 1000 : 0
      const earliestAllowed = match.scheduledAt ? match.scheduledAt.getTime() - 60 * 60 * 1000 : 0
      if (earliestAllowed > 0 && faceitFinishedAt < earliestAllowed) continue

      // Only accept matches from our platform
      const organizerId: string = recentMatch.organizer_id ?? ''
      const competitionId: string = recentMatch.competition_id ?? ''
      const isOurPlatform = OUR_FACEIT_IDS.has(organizerId) || OUR_FACEIT_IDS.has(competitionId)
      if (!isOurPlatform && (organizerId || competitionId)) continue

      // Check all our players are in this FACEIT match
      const teamsRaw = recentMatch.teams ?? {}
      const factionKeys = Object.keys(teamsRaw)
      if (factionKeys.length < 2) continue

      const roster1 = extractPlayerIds(teamsRaw[factionKeys[0]])
      const roster2 = extractPlayerIds(teamsRaw[factionKeys[1]])
      const allFaceitPlayers = [...roster1, ...roster2]

      const allFound = allFaceitIds.every(id => allFaceitPlayers.includes(id))
      if (!allFound) continue

      // ── PREMADE team-name verification ──────────────────────────────────────
      // For PREMADE 5v5 the captain may be the only member with a linked faceitId,
      // so player-ID matching alone is weak (1 out of 5). Cross-check using the
      // DraftTeam.name (= FACEIT team name stored at registration time) against
      // the faction names returned by the history endpoint.
      if (!isSolo) {
        const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
        const faceitFactionNames = factionKeys
          .map(k => normalize(teamsRaw[k]?.name ?? ''))
          .filter(Boolean)

        if (faceitFactionNames.length > 0) {
          const nameMatches = (ourName: string | null | undefined) => {
            if (!ourName) return true // no name stored → skip check
            const n = normalize(ourName)
            return faceitFactionNames.some(fn => fn.includes(n) || n.includes(fn))
          }

          const t1ok = nameMatches(match.team1.name)
          const t2ok = nameMatches(match.team2.name)

          if (!t1ok && !t2ok) {
            console.log(
              `[Tournament Poll] Match ${match.id} — PREMADE name mismatch: ` +
              `our teams="${match.team1.name}" vs "${match.team2.name}", ` +
              `FACEIT factions=[${factionKeys.map(k => teamsRaw[k]?.name).join(', ')}] — skipping`
            )
            continue
          }
        }
      }
      // ────────────────────────────────────────────────────────────────────────

      const faceitMatchId: string = recentMatch.match_id
      console.log(`[Tournament Poll] Match ${match.id} → candidate FACEIT match ${faceitMatchId}`)

      // Get full details + stats in parallel
      const [details, statsData] = await Promise.all([
        getMatchDetails(faceitMatchId),
        getMatchStats(faceitMatchId),
      ])
      if (!details) continue

      // Map our teams to FACEIT factions using player overlap
      const detailTeams = details.teams ?? {}
      const detailFactionKeys = Object.keys(detailTeams)
      if (detailFactionKeys.length < 2) continue

      const faction1Ids = new Set<string>(extractPlayerIds(detailTeams[detailFactionKeys[0]]))
      const faction2Ids = new Set<string>(extractPlayerIds(detailTeams[detailFactionKeys[1]]))

      const scoreA =
        team1FaceitIds.filter(id => faction1Ids.has(id)).length +
        team2FaceitIds.filter(id => faction2Ids.has(id)).length
      const scoreB =
        team1FaceitIds.filter(id => faction2Ids.has(id)).length +
        team2FaceitIds.filter(id => faction1Ids.has(id)).length

      if (scoreA === 0 && scoreB === 0) {
        console.log(`[Tournament Poll] Match ${match.id} — cannot map teams to factions, skipping`)
        continue
      }

      const team1IsFaction1 = scoreA >= scoreB
      const team1FactionKey = team1IsFaction1 ? detailFactionKeys[0] : detailFactionKeys[1]
      const team2FactionKey = team1IsFaction1 ? detailFactionKeys[1] : detailFactionKeys[0]
      const team1FactionId: string = detailTeams[team1FactionKey]?.faction_id ?? ''
      const team2FactionId: string = detailTeams[team2FactionKey]?.faction_id ?? ''

      // Determine winner from FACEIT result
      const winnerFaction: string = details.results?.winner
      if (!winnerFaction) continue

      const winnerId = winnerFaction === team1FactionKey ? match.team1Id : match.team2Id
      console.log(`[Tournament Poll] Match ${match.id} — winnerFaction=${winnerFaction} → winnerId=${winnerId}`)

      // Build map results from stats rounds
      const rounds: any[] = statsData?.rounds ?? []
      const mapResults: { mapNumber: number; rounds1: number; rounds2: number }[] = rounds.map(
        (round: any, i: number) => {
          const t1Team = (round.teams ?? []).find((t: any) => t.team_id === team1FactionId)
          const t2Team = (round.teams ?? []).find((t: any) => t.team_id === team2FactionId)
          return {
            mapNumber: i + 1,
            rounds1: Number(t1Team?.team_stats?.['Final Score'] ?? 0),
            rounds2: Number(t2Team?.team_stats?.['Final Score'] ?? 0),
          }
        }
      )

      // Build per-player stats (aggregated across all maps)
      const playerStatMap = new Map<string, {
        faceitId: string; nickname: string; teamId: string
        kills: number; deaths: number; assists: number; headshots: number
        _maps: number; _hsSum: number; _adrSum: number
      }>()

      for (const round of rounds) {
        for (const team of (round.teams ?? [])) {
          const isTeam1 = team.team_id === team1FactionId
          const teamId = isTeam1 ? match.team1Id : match.team2Id
          for (const player of (team.players ?? [])) {
            const ps = player.player_stats ?? {}
            const existing = playerStatMap.get(player.player_id)
            if (existing) {
              existing.kills     += Number(ps['Kills'] ?? 0)
              existing.deaths    += Number(ps['Deaths'] ?? 0)
              existing.assists   += Number(ps['Assists'] ?? 0)
              existing.headshots += Number(ps['Headshots'] ?? 0)
              existing._maps++
              existing._hsSum  += Number(ps['Headshots %'] ?? 0)
              existing._adrSum += Number(ps['ADR'] ?? ps['Average Damage per Round'] ?? 0)
            } else {
              playerStatMap.set(player.player_id, {
                faceitId:  player.player_id,
                nickname:  player.nickname,
                teamId,
                kills:     Number(ps['Kills'] ?? 0),
                deaths:    Number(ps['Deaths'] ?? 0),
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

      // Resolve faceitId → userId
      const allStatFaceitIds = [...playerStatMap.keys()]
      const dbUsers = allStatFaceitIds.length
        ? await prisma.user.findMany({
            where: { faceitId: { in: allStatFaceitIds } },
            select: { id: true, faceitId: true },
          })
        : []
      const faceitToUserId = new Map(dbUsers.map(u => [u.faceitId!, u.id]))

      const playerStatsData = [...playerStatMap.values()].map(p => ({
        matchId:   match.id,
        faceitId:  p.faceitId,
        nickname:  p.nickname,
        teamId:    p.teamId,
        userId:    faceitToUserId.get(p.faceitId) ?? null,
        kills:     p.kills,
        deaths:    p.deaths,
        assists:   p.assists,
        headshots: p.headshots,
        hsPercent: p._maps > 0 ? p._hsSum / p._maps : 0,
        kd:        p.deaths > 0 ? p.kills / p.deaths : p.kills,
        adr:       p._maps > 0 ? p._adrSum / p._maps : 0,
      }))

      // Persist everything in a single transaction (idempotency: only update if no winner yet)
      let didResolve = false
      await prisma.$transaction(async (tx) => {
        const current = await tx.match.findUnique({
          where: { id: match.id },
          select: { winnerId: true },
        })
        if (current?.winnerId) return // already resolved concurrently

        await tx.mapResult.deleteMany({ where: { matchId: match.id } })
        await tx.playerMatchStat.deleteMany({ where: { matchId: match.id } })

        if (mapResults.length > 0) {
          await tx.mapResult.createMany({
            data: mapResults.map(r => ({ matchId: match.id, ...r })),
          })
        }
        if (playerStatsData.length > 0) {
          await tx.playerMatchStat.createMany({ data: playerStatsData })
        }

        await tx.match.update({
          where: { id: match.id },
          data: {
            faceitMatchId,
            status: 'COMPLETED',
            winnerId,
            completedAt: new Date(),
          },
        })

        didResolve = true
      })

      if (!didResolve) {
        console.log(`[Tournament Poll] Match ${match.id} already resolved concurrently — skipping`)
        resolved = true
        break
      }

      // Advance the bracket
      try {
        if (match.phase === 'GROUP') {
          await tryGeneratePlayoffs(match.tournamentId)
        } else if (match.phase === 'SWISS') {
          await tryGenerateNextSwissRound(match.tournamentId)
        } else {
          await tryAdvanceBracket(match.tournamentId, match.matchOrder)
        }
      } catch (err) {
        console.error(`[Tournament Poll] Bracket advance error for match ${match.id}:`, err)
      }

      // Notify all connected clients in the tournament room
      const io = getSocketServer()
      io.to(`tournament:${match.tournamentId}`).emit('match:result_updated', {
        matchId: match.id,
        winnerId,
      })

      console.log(`[Tournament Poll] Match ${match.id} auto-resolved ✓ (faceitMatchId=${faceitMatchId})`)
      resolved = true
    }
  }
}

// ── Waitlist promotion after check-in closes ─────────────────────────────────
// Check-in closes 15 min before scheduledStartAt.
// This job runs every minute and promotes WAITLISTED players to fill slots
// left by CONFIRMED players who never checked in.
// Guard: waitlistPromotedAt prevents running more than once per tournament.

const CHECKIN_CLOSE_BUFFER_MS = 15 * 60 * 1000

async function promoteWaitlistedAfterCheckIn(): Promise<void> {
  const now = new Date()

  // Find REGISTRATION_OPEN tournaments whose check-in window just closed
  const tournaments = await prisma.tournament.findMany({
    where: {
      status: 'REGISTRATION_OPEN',
      checkInOpenAt: { not: null },
      // check-in closes at scheduledStartAt - 15 min
      scheduledStartAt: { lte: new Date(now.getTime() + CHECKIN_CLOSE_BUFFER_MS) },
      waitlistPromotedAt: null,
    },
  })

  if (tournaments.length === 0) return

  for (const t of tournaments) {
    const checkInCloseAt = new Date(new Date(t.scheduledStartAt!).getTime() - CHECKIN_CLOSE_BUFFER_MS)
    if (now < checkInCloseAt) continue // not yet closed

    console.log(`[Waitlist Promote] Processing tournament ${t.id} (${t.name})`)

    // Count confirmed players who did NOT check in → vacant slots
    const vacantSlots = await prisma.tournamentRegistration.count({
      where: { tournamentId: t.id, status: 'CONFIRMED', checkedIn: false },
    })

    // Always mark as processed, even if nothing to promote
    if (vacantSlots === 0) {
      await prisma.tournament.update({ where: { id: t.id }, data: { waitlistPromotedAt: now } })
      console.log(`[Waitlist Promote] No vacant slots for ${t.id}`)
      continue
    }

    // Get next N waitlisted players (oldest first)
    const waitlisted = await prisma.tournamentRegistration.findMany({
      where: { tournamentId: t.id, status: 'WAITLISTED' },
      orderBy: { registeredAt: 'asc' },
      take: vacantSlots,
      select: { id: true, userId: true },
    })

    if (waitlisted.length === 0) {
      await prisma.tournament.update({ where: { id: t.id }, data: { waitlistPromotedAt: now } })
      console.log(`[Waitlist Promote] No waitlisted players for ${t.id}`)
      continue
    }

    await prisma.$transaction([
      // Promote + auto check-in (window is closing, no time to do it manually)
      prisma.tournamentRegistration.updateMany({
        where: { id: { in: waitlisted.map(w => w.id) } },
        data: { status: 'CONFIRMED', checkedIn: true, checkedInAt: now },
      }),
      prisma.tournament.update({
        where: { id: t.id },
        data: { waitlistPromotedAt: now },
      }),
    ])

    console.log(`[Waitlist Promote] Promoted ${waitlisted.length}/${vacantSlots} waitlisted players for ${t.id} ✓`)

    const io = getSocketServer()
    io.to(`tournament:${t.id}`).emit('tournament:waitlist_promoted', {
      tournamentId: t.id,
      promotedCount: waitlisted.length,
      vacantSlots,
    })

    for (const w of waitlisted) {
      io.to(`matchmaking:${w.userId}`).emit('tournament:you_were_promoted', {
        tournamentId: t.id,
        tournamentName: t.name,
      })
    }
  }
}

// ── Championship match poll ───────────────────────────────────────────────────
//
// For ONGOING tournaments with a faceitChampionshipId, poll the championship's
// finished matches directly via the FACEIT Data API v4
// (GET /championships/{id}/matches?type=past). This is more efficient than the
// player-history approach and doesn't depend on OUR_FACEIT_IDS filtering.
//
// Algorithm:
//   1. Load all ONGOING tournaments with faceitChampionshipId set.
//   2. For each tournament, fetch championship past matches from FACEIT.
//   3. For each finished FACEIT match not yet linked to a drxft Match
//      (faceitMatchId null), find the matching drxft Match by player ID overlap.
//   4. Fetch full match details + stats, import result, advance bracket.

async function getMatchDetails(faceitMatchId: string): Promise<any | null> {
  try {
    const { data } = await axios.get(`${FACEIT_API}/matches/${faceitMatchId}`, {
      headers: faceitHeaders(),
      timeout: 10000,
    })
    return data
  } catch (err: any) {
    console.error(`[Championship Poll] Details fetch failed for ${faceitMatchId}:`, err?.response?.status)
    return null
  }
}

async function getMatchStats(faceitMatchId: string): Promise<any | null> {
  try {
    const { data } = await axios.get(`${FACEIT_API}/matches/${faceitMatchId}/stats`, {
      headers: faceitHeaders(),
      timeout: 10000,
    })
    return data
  } catch (err: any) {
    console.error(`[Championship Poll] Stats fetch failed for ${faceitMatchId}:`, err?.response?.status)
    return null
  }
}

export async function pollChampionshipMatches(): Promise<void> {
  // Load tournaments that are ONGOING and have a FACEIT championship linked
  const tournaments = await prisma.tournament.findMany({
    where: {
      status: 'ONGOING',
      faceitChampionshipId: { not: null },
    },
    select: {
      id: true,
      name: true,
      faceitChampionshipId: true,
      matches: {
        where: { status: { not: 'COMPLETED' } },
        select: {
          id: true,
          phase: true,
          matchOrder: true,
          format: true,
          team1Id: true,
          team2Id: true,
          faceitMatchId: true,
          team1: {
            select: {
              id: true,
              captain: { select: { faceitId: true } },
              members: { include: { user: { select: { faceitId: true } } } },
            },
          },
          team2: {
            select: {
              id: true,
              captain: { select: { faceitId: true } },
              members: { include: { user: { select: { faceitId: true } } } },
            },
          },
        },
      },
    },
  })

  if (tournaments.length === 0) return
  console.log(`[Championship Poll] Checking ${tournaments.length} championship tournament(s)…`)

  for (const tournament of tournaments) {
    const cid = tournament.faceitChampionshipId!
    const pendingMatches = tournament.matches

    if (pendingMatches.length === 0) {
      console.log(`[Championship Poll] ${tournament.name} — no pending matches, skipping`)
      continue
    }

    // Fetch finished championship matches (up to 50 — typical bracket won't exceed this)
    const champsMatches = await getChampionshipMatches(cid, 'past', 50)

    if (champsMatches.length === 0) {
      console.log(`[Championship Poll] ${tournament.name} (${cid}) — no finished championship matches yet`)
      continue
    }

    console.log(`[Championship Poll] ${tournament.name} — ${champsMatches.length} finished championship match(es), ${pendingMatches.length} pending drxft match(es)`)

    for (const cm of champsMatches) {
      const status = (cm.status ?? '').toUpperCase()
      if (status !== 'FINISHED') continue

      // Extract faction player IDs from the FACEIT match
      const factionKeys = Object.keys(cm.teams ?? {})
      if (factionKeys.length < 2) continue

      const faction1Key = factionKeys[0]
      const faction2Key = factionKeys[1]
      const f1PlayerIds = extractFactionPlayerIds(cm.teams[faction1Key])
      const f2PlayerIds = extractFactionPlayerIds(cm.teams[faction2Key])

      if (f1PlayerIds.length === 0 && f2PlayerIds.length === 0) continue

      // Find the drxft Match whose teams correspond to these factions
      let targetMatch: typeof pendingMatches[number] | null = null
      let team1IsFaction1 = true

      for (const match of pendingMatches) {
        // Skip if already linked to this specific FACEIT match (idempotency)
        if (match.faceitMatchId === cm.match_id) {
          targetMatch = null
          break
        }

        const t1FaceitIds = [
          match.team1.captain.faceitId,
          ...match.team1.members.map(m => m.user.faceitId),
        ].filter((id): id is string => !!id)

        const t2FaceitIds = [
          match.team2.captain.faceitId,
          ...match.team2.members.map(m => m.user.faceitId),
        ].filter((id): id is string => !!id)

        if (t1FaceitIds.length === 0 || t2FaceitIds.length === 0) continue

        // Score overlap in both possible orientations
        const scoreAB =
          f1PlayerIds.filter(id => t1FaceitIds.includes(id)).length +
          f2PlayerIds.filter(id => t2FaceitIds.includes(id)).length
        const scoreBA =
          f1PlayerIds.filter(id => t2FaceitIds.includes(id)).length +
          f2PlayerIds.filter(id => t1FaceitIds.includes(id)).length

        const totalKnown = t1FaceitIds.length + t2FaceitIds.length
        const threshold  = Math.max(1, Math.ceil(totalKnown * 0.5)) // at least 50% overlap

        if (scoreAB >= threshold || scoreBA >= threshold) {
          targetMatch     = match
          team1IsFaction1 = scoreAB >= scoreBA
          console.log(
            `[Championship Poll] FACEIT match ${cm.match_id} → drxft match ${match.id} ` +
            `(scoreAB=${scoreAB} scoreBA=${scoreBA} threshold=${threshold} t1IsFaction1=${team1IsFaction1})`
          )
          break
        }
      }

      if (!targetMatch) continue

      // ── Fetch full details + stats ─────────────────────────────────────────

      const [details, statsData] = await Promise.all([
        getMatchDetails(cm.match_id),
        getMatchStats(cm.match_id),
      ])
      if (!details) continue

      // Use details to get accurate faction IDs (may differ from championship match response)
      const detailFactionKeys = Object.keys(details.teams ?? {})
      if (detailFactionKeys.length < 2) continue

      const team1FactionKey  = team1IsFaction1 ? faction1Key : faction2Key
      const team2FactionKey  = team1IsFaction1 ? faction2Key : faction1Key
      const team1FactionId   = (details.teams[team1FactionKey] as any)?.faction_id ?? team1FactionKey
      const team2FactionId   = (details.teams[team2FactionKey] as any)?.faction_id ?? team2FactionKey
      const winnerFactionKey: string = details.results?.winner ?? cm.results?.winner ?? ''

      // ── Build map results ──────────────────────────────────────────────────

      const rounds: any[] = statsData?.rounds ?? []
      const mapResults = rounds.map((round: any, i: number) => {
        const t1Team = (round.teams ?? []).find((t: any) => t.team_id === team1FactionId)
        const t2Team = (round.teams ?? []).find((t: any) => t.team_id === team2FactionId)
        return {
          matchId:  targetMatch!.id,
          mapNumber: i + 1,
          rounds1:  Number(t1Team?.team_stats?.['Final Score'] ?? 0),
          rounds2:  Number(t2Team?.team_stats?.['Final Score'] ?? 0),
        }
      })

      // ── Per-player stats ───────────────────────────────────────────────────

      const playerStatMap = new Map<string, {
        faceitId: string; nickname: string; teamId: string
        kills: number; deaths: number; assists: number; headshots: number
        _maps: number; _hsSum: number; _adrSum: number
      }>()

      for (const round of rounds) {
        for (const team of (round.teams ?? [])) {
          const isTeam1 = team.team_id === team1FactionId
          const teamId  = isTeam1 ? targetMatch.team1Id : targetMatch.team2Id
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
                faceitId: pid, nickname: player.nickname, teamId,
                kills:     Number(ps['Kills']   ?? 0),
                deaths:    Number(ps['Deaths']  ?? 0),
                assists:   Number(ps['Assists'] ?? 0),
                headshots: Number(ps['Headshots'] ?? 0),
                _maps: 1,
                _hsSum:  Number(ps['Headshots %'] ?? 0),
                _adrSum: Number(ps['ADR'] ?? ps['Average Damage per Round'] ?? 0),
              })
            }
          }
        }
      }

      const allStatFaceitIds = [...playerStatMap.keys()]
      const dbUsers = allStatFaceitIds.length
        ? await prisma.user.findMany({
            where: { faceitId: { in: allStatFaceitIds } },
            select: { id: true, faceitId: true },
          })
        : []
      const faceitToUserId = new Map(dbUsers.map(u => [u.faceitId!, u.id]))

      const playerStatsData = [...playerStatMap.values()].map(p => ({
        matchId:   targetMatch!.id,
        faceitId:  p.faceitId,
        nickname:  p.nickname,
        teamId:    p.teamId,
        userId:    faceitToUserId.get(p.faceitId) ?? null,
        kills:     p.kills,
        deaths:    p.deaths,
        assists:   p.assists,
        headshots: p.headshots,
        hsPercent: p._maps > 0 ? p._hsSum  / p._maps : 0,
        kd:        p.deaths > 0 ? p.kills  / p.deaths : p.kills,
        adr:       p._maps > 0 ? p._adrSum / p._maps  : 0,
      }))

      // ── Determine winner ───────────────────────────────────────────────────

      const required = ({ BO1: 1, BO3: 2, BO5: 3 } as Record<string, number>)[targetMatch.format] ?? 1
      const mapsT1   = mapResults.filter(r => r.rounds1 > r.rounds2).length
      const mapsT2   = mapResults.filter(r => r.rounds2 > r.rounds1).length

      let winnerId: string | null =
        mapsT1 >= required ? targetMatch.team1Id :
        mapsT2 >= required ? targetMatch.team2Id :
        null

      // Fallback: use FACEIT's declared winner
      if (!winnerId && winnerFactionKey) {
        winnerId = winnerFactionKey === team1FactionKey ? targetMatch.team1Id : targetMatch.team2Id
      }

      // ── Persist (idempotent transaction) ───────────────────────────────────

      let didResolve = false
      await prisma.$transaction(async (tx) => {
        const current = await tx.match.findUnique({
          where:  { id: targetMatch!.id },
          select: { winnerId: true },
        })
        if (current?.winnerId) return // already resolved concurrently

        await tx.mapResult.deleteMany({ where: { matchId: targetMatch!.id } })
        await tx.playerMatchStat.deleteMany({ where: { matchId: targetMatch!.id } })

        if (mapResults.length > 0) {
          await tx.mapResult.createMany({ data: mapResults })
        }
        if (playerStatsData.length > 0) {
          await tx.playerMatchStat.createMany({ data: playerStatsData })
        }

        await tx.match.update({
          where: { id: targetMatch!.id },
          data: {
            faceitMatchId: cm.match_id,
            status:        winnerId ? 'COMPLETED' : 'ONGOING',
            winnerId,
            completedAt:   winnerId ? new Date() : null,
          },
        })
        didResolve = true
      })

      if (!didResolve) {
        console.log(`[Championship Poll] Match ${targetMatch.id} already resolved — skipping`)
        continue
      }

      // ── Advance bracket ────────────────────────────────────────────────────

      try {
        if (targetMatch.phase === 'GROUP') {
          await tryGeneratePlayoffs(targetMatch.tournamentId)
        } else if (targetMatch.phase === 'SWISS') {
          await tryGenerateNextSwissRound(targetMatch.tournamentId)
        } else {
          await tryAdvanceBracket(targetMatch.tournamentId, targetMatch.matchOrder)
        }
      } catch (err) {
        console.error(`[Championship Poll] Bracket advance error for match ${targetMatch.id}:`, err)
      }

      // ── Socket broadcast ───────────────────────────────────────────────────

      const io = getSocketServer()
      io.to(`tournament:${targetMatch.tournamentId}`).emit('match:result_updated', {
        matchId:  targetMatch.id,
        winnerId: winnerId ?? '',
      })

      console.log(`[Championship Poll] Match ${targetMatch.id} auto-resolved ✓ (FACEIT=${cm.match_id})`)
    }
  }
}

export function startTournamentPollJob() {
  cron.schedule('*/2 * * * *', async () => {
    try {
      await pollTournamentMatches()
    } catch (err) {
      console.error('[Tournament Poll] Unhandled error:', err)
    }
  })

  // Championship matches: poll every 2 minutes (same cadence, separate data source)
  cron.schedule('*/2 * * * *', async () => {
    try {
      await pollChampionshipMatches()
    } catch (err) {
      console.error('[Championship Poll] Unhandled error:', err)
    }
  })

  // Every minute: promote waitlisted players after check-in closes
  cron.schedule('* * * * *', async () => {
    try {
      await promoteWaitlistedAfterCheckIn()
    } catch (err) {
      console.error('[Waitlist Promote] Unhandled error:', err)
    }
  })

  console.log('[Tournament Poll] Scheduled — matches every 2 min, championship poll every 2 min, waitlist promotion every 1 min')
}
