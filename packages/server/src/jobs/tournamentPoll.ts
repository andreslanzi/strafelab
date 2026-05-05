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

const FACEIT_API = 'https://open.faceit.com/data/v4'

// All FACEIT IDs that belong to our platform (hub + individual queues).
const OUR_FACEIT_IDS = new Set([
  'b13db4cd-aeae-44d4-a2ec-5a873066a3cd', // hub / club
  '301e2793-a607-41c4-8d5f-1f7a94497e88', // 1v1 queue
  '71b5a63d-5897-49e9-a08e-d800ac97fcb3', // 5v5 queue
])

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

// ── Stale queue entry cleanup ─────────────────────────────────────────────────
// Players who joined the matchmaking queue more than 30 minutes ago without
// finding a match are considered stale. At 25 minutes we emit a warning so
// the user can confirm they're still active (keepalive resets joinedAt).
// At 30 minutes the entry is deleted and the player is notified.

const QUEUE_EXPIRY_MS   = 2 * 60 * 1000   // TEST: 2 min → kick  (prod: 30 min)
const QUEUE_WARNING_MS  = 1 * 60 * 1000   // TEST: 1 min → warn  (prod: 25 min)

async function purgeStaleQueueEntries(): Promise<void> {
  const io = getSocketServer()
  const now = Date.now()

  const warnCutoff   = new Date(now - QUEUE_WARNING_MS)
  const expiryCutoff = new Date(now - QUEUE_EXPIRY_MS)

  // Debug: log all current queue entries
  const allEntries = await prisma.queueEntry.findMany({ select: { userId: true, joinedAt: true } })
  console.log(`[Queue Purge] tick — ${allEntries.length} entries in queue, now=${new Date(now).toISOString()}, warnCutoff=${warnCutoff.toISOString()}, expiryCutoff=${expiryCutoff.toISOString()}`)
  for (const e of allEntries) {
    const ageMs = now - e.joinedAt.getTime()
    console.log(`  user=${e.userId} joinedAt=${e.joinedAt.toISOString()} ageMs=${ageMs}`)
  }

  // ── 1. Warn players approaching expiry ────────────────────────────────────
  const aboutToExpire = await prisma.queueEntry.findMany({
    where: { joinedAt: { lte: warnCutoff, gt: expiryCutoff } },
    select: { userId: true, joinedAt: true },
  })

  console.log(`[Queue Purge] ${aboutToExpire.length} entries in warning range, ${allEntries.filter(e => e.joinedAt <= expiryCutoff).length} ready to expire`)

  for (const entry of aboutToExpire) {
    const secondsLeft = Math.ceil((entry.joinedAt.getTime() + QUEUE_EXPIRY_MS - now) / 1000)
    console.log(`[Queue Purge] Emitting queue_warning to matchmaking:${entry.userId} secondsLeft=${secondsLeft}`)
    io.to(`matchmaking:${entry.userId}`).emit('matchmaking:queue_warning', { secondsLeft })
  }

  // ── 2. Expire entries older than limit ────────────────────────────────────
  const stale = await prisma.queueEntry.findMany({
    where: { joinedAt: { lte: expiryCutoff } },
    select: { userId: true },
  })

  if (stale.length === 0) return

  await prisma.queueEntry.deleteMany({ where: { joinedAt: { lte: expiryCutoff } } })

  for (const entry of stale) {
    console.log(`[Queue Purge] Expired + emitting queue_expired to matchmaking:${entry.userId}`)
    io.to(`matchmaking:${entry.userId}`).emit('matchmaking:queue_expired', {})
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

  // Every minute: promote waitlisted after check-in closes + purge stale queue entries
  cron.schedule('* * * * *', async () => {
    try {
      await promoteWaitlistedAfterCheckIn()
    } catch (err) {
      console.error('[Waitlist Promote] Unhandled error:', err)
    }
    try {
      await purgeStaleQueueEntries()
    } catch (err) {
      console.error('[Queue Purge] Unhandled error:', err)
    }
  })

  console.log('[Tournament Poll] Scheduled — matches every 2 min, waitlist promotion + queue purge every 1 min')
}
