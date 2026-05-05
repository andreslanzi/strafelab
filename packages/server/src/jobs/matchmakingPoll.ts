import cron from 'node-cron'
import axios from 'axios'
import { prisma } from '../lib/prisma'
import { getSocketServer } from '../socket'
import { getModeLabel } from '../services/matchmaking.service'
import type { QueueMode } from '@drxft/shared'

const FACEIT_API = 'https://open.faceit.com/data/v4'
const HUB_ID = 'b13db4cd-aeae-44d4-a2ec-5a873066a3cd'
// All FACEIT IDs that belong to our platform (hub + individual queues).
// The history endpoint may return organizer_id as hub ID *or* as queue ID depending on match type.
const OUR_FACEIT_IDS = new Set([
  HUB_ID,                                  // hub / club
  '301e2793-a607-41c4-8d5f-1f7a94497e88', // 1v1 queue
  '71b5a63d-5897-49e9-a08e-d800ac97fcb3', // 5v5 queue
])

// In-memory miss counter for hub poll (resets on server restart — acceptable for a 5-minute window)
const matchPollMisses = new Map<string, number>()
const MAX_POLL_MISSES = 5

function faceitHeaders() {
  return { Authorization: `Bearer ${process.env.FACEIT_API_KEY}` }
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
    console.error(`[MM Poll] Failed to fetch history for ${faceitId}:`, err?.response?.status, err?.message)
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
    console.error(`[MM Poll] Failed to fetch match details ${faceitMatchId}:`, err?.response?.status, err?.message)
    return null
  }
}

function extractPlayerIds(team: any): string[] {
  // History endpoint uses "players", match details endpoint uses "roster"
  const list = team?.players ?? team?.roster ?? []
  return list.map((p: any) => p.player_id ?? p.id ?? '').filter(Boolean)
}

export async function pollMatchmakingResults(): Promise<void> {
  const activeMatches = await prisma.matchmakingMatch.findMany({
    where: { status: 'IN_PROGRESS' },
    include: {
      participants: {
        include: { user: { select: { id: true, faceitId: true, faceitNickname: true } } },
      },
    },
  })

  if (activeMatches.length === 0) return

  console.log(`[MM Poll] Checking ${activeMatches.length} active match(es)...`)

  for (const match of activeMatches) {
    const participants = match.participants.filter(p => p.user.faceitId)
    const expectedCount = match.participants.length

    if (participants.length === 0) {
      console.log(`[MM Poll] Match ${match.id} — no participants have faceitId — skipping`)
      continue
    }
    if (participants.length < expectedCount) {
      console.log(`[MM Poll] Match ${match.id} — only ${participants.length}/${expectedCount} have faceitId — attempting partial resolution`)
    }

    // Fetch more history for 5v5 since players play more frequently
    const historyLimit = match.mode === 'SOLO_1V1' ? 20 : 30

    // Use the first participant to fetch their recent match history
    const p1 = participants[0]
    const p1FaceitId = p1.user.faceitId!
    const allParticipantFaceitIds = participants.map(p => p.user.faceitId!)

    console.log(`[MM Poll] Fetching history for ${p1.user.faceitNickname} (${p1FaceitId}), limit=${historyLimit}`)
    const recentMatches = await getPlayerRecentMatches(p1FaceitId, historyLimit)
    console.log(`[MM Poll] Got ${recentMatches.length} recent matches`)

    // Find a finished match where all participants played together
    for (const recentMatch of recentMatches) {
      const status = (recentMatch.status ?? '').toUpperCase()
      if (status !== 'FINISHED') continue

      // Only consider FACEIT matches that started after our match was created
      // This prevents resolving a newer active match with an older completed match's result
      const faceitStartedAt = recentMatch.started_at ? recentMatch.started_at * 1000 : 0
      if (faceitStartedAt < match.createdAt.getTime()) {
        console.log(`[MM Poll] Skipping ${recentMatch.match_id} — started before our match was created`)
        continue
      }

      // Only process matches from our platform.
      // organizer_id = hub owner account UUID (NOT the hub ID itself).
      // competition_id = hub/queue UUID (this IS the hub ID we registered).
      // Accept the match if EITHER field matches one of our known IDs.
      const organizerId: string = recentMatch.organizer_id ?? ''
      const competitionId: string = recentMatch.competition_id ?? ''
      const isOurPlatform = OUR_FACEIT_IDS.has(organizerId) || OUR_FACEIT_IDS.has(competitionId)
      if (!isOurPlatform && (organizerId || competitionId)) {
        console.log(`[MM Poll] Skipping ${recentMatch.match_id} — organizer=${organizerId} competition=${competitionId}`)
        continue
      }

      console.log(`[MM Poll] Candidate match ${recentMatch.match_id} status=${status} organizer=${organizerId} competition=${competitionId}`)

      // Get all player IDs from both teams in this FACEIT match
      const teamsRaw = recentMatch.teams ?? {}
      const factionKeys = Object.keys(teamsRaw)
      console.log(`[MM Poll]   factionKeys=${factionKeys}, playing_players=${JSON.stringify(recentMatch.playing_players)}`)
      if (factionKeys.length < 2) continue

      const faction1Key = factionKeys[0]
      const faction2Key = factionKeys[1]
      const roster1 = extractPlayerIds(teamsRaw[faction1Key])
      const roster2 = extractPlayerIds(teamsRaw[faction2Key])
      console.log(`[MM Poll]   roster1=${roster1}, roster2=${roster2}`)
      const allFaceitPlayers = [...roster1, ...roster2]

      // Check if all our participants are in this match
      const allParticipantsFound = allParticipantFaceitIds.every(id => allFaceitPlayers.includes(id))
      if (!allParticipantsFound) continue

      const faceitMatchId: string = recentMatch.match_id
      console.log(`[MM Poll] Found matching FACEIT match: ${faceitMatchId}`)

      // Skip if already processed
      if (match.faceitMatchId === faceitMatchId) {
        console.log(`[MM Poll] Already linked to ${faceitMatchId} — skipping`)
        continue
      }

      // Get full match details for winner
      const details = await getMatchDetails(faceitMatchId)
      if (!details) continue

      const winnerFaction: string = details.results?.winner
      console.log(`[MM Poll] Winner faction: ${winnerFaction}, results: ${JSON.stringify(details.results)}`)
      if (!winnerFaction) continue

      // Re-extract rosters from full match details (uses "roster" field).
      // IMPORTANT: use winnerFaction directly as the key into detailTeams — both come
      // from the same details response so the keys are guaranteed to match.
      // Do NOT use faction1Key/faction2Key from the history endpoint here — those keys
      // may differ from the details endpoint's team keys, causing empty rosters.
      const detailTeams = details.teams ?? {}
      const detailFactionKeys = Object.keys(detailTeams)
      console.log(`[MM Poll] detailTeams keys=${detailFactionKeys}, winnerFaction=${winnerFaction}`)

      const winnerRoster = extractPlayerIds(detailTeams[winnerFaction])
      console.log(`[MM Poll] Winner roster (${winnerFaction}): ${winnerRoster}`)
      const winnerParticipant = match.participants.find(p =>
        p.user.faceitId && winnerRoster.includes(p.user.faceitId)
      )

      let winnerTeam: 1 | 2
      if (winnerParticipant) {
        winnerTeam = winnerParticipant.team as 1 | 2
        console.log(`[MM Poll] Winner found: userId=${winnerParticipant.userId}, team=${winnerTeam}`)
      } else {
        // Winner's faceitId not linked on our platform.
        // Find the loser's faction and look up their DB participant — their team LOST.
        const loserFactionKey = detailFactionKeys.find(k => k !== winnerFaction)
        const loserRoster = loserFactionKey ? extractPlayerIds(detailTeams[loserFactionKey]) : []
        const loserParticipant = match.participants.find(p =>
          p.user.faceitId && loserRoster.includes(p.user.faceitId)
        )
        if (loserParticipant) {
          winnerTeam = loserParticipant.team === 1 ? 2 : 1
          console.log(`[MM Poll] Winner not in DB — loser is userId=${loserParticipant.userId} team=${loserParticipant.team} → winnerTeam=${winnerTeam}`)
        } else {
          console.log(`[MM Poll] Neither winner nor loser found in DB — cannot resolve match ${match.id}`)
          continue
        }
      }

      const winners = match.participants.filter(p => p.team === winnerTeam)
      const perWinner = Math.floor(match.prizePool / winners.length)

      console.log(`[MM Poll] Resolving match ${match.id} — team ${winnerTeam} wins, +${perWinner} coins each`)

      const modeLabel = getModeLabel(match.mode as QueueMode)
      let didResolve = false
      await prisma.$transaction(async (tx) => {
        // Idempotency guard: only update if still IN_PROGRESS.
        // Prevents double-payout when webhook fires at the same time as a poll cycle.
        const updated = await tx.matchmakingMatch.updateMany({
          where: { id: match.id, status: 'IN_PROGRESS' },
          data: { status: 'COMPLETED', winnerTeam, faceitMatchId, completedAt: new Date() },
        })
        if (updated.count === 0) return // already resolved by a concurrent process

        didResolve = true
        for (const w of winners) {
          const updatedUser = await tx.user.update({
            where: { id: w.userId },
            data: { coins: { increment: perWinner } },
          })
          await tx.coinTransaction.create({
            data: {
              userId: w.userId,
              type: 'MATCH_WIN',
              amount: perWinner,
              balance: updatedUser.coins,
              description: `Victoria partida ${modeLabel}`,
              matchId: match.id,
            },
          })
        }
      })

      if (!didResolve) {
        console.log(`[MM Poll] Match ${match.id} already resolved — idempotency guard triggered, skipping`)
        break
      }

      const io = getSocketServer()
      for (const p of match.participants) {
        io.to(`matchmaking:${p.userId}`).emit('matchmaking:match_completed', {
          matchId: match.id,
          winnerTeam,
          coinsWon: p.team === winnerTeam ? perWinner : 0,
          faceitMatchId,
        })
      }

      console.log(`[MM Poll] Match ${match.id} resolved successfully ✓`)
      break // done with this match
    }
  }
}

// Fast poll: only SOLO_1V1 matches, every 30 seconds
async function pollSolo1v1Results(): Promise<void> {
  const activeMatches = await prisma.matchmakingMatch.findMany({
    where: { status: 'IN_PROGRESS', mode: 'SOLO_1V1' },
    include: {
      participants: {
        include: { user: { select: { id: true, faceitId: true, faceitNickname: true } } },
      },
    },
  })

  if (activeMatches.length === 0) return
  console.log(`[MM Poll 1v1] Checking ${activeMatches.length} active 1v1 match(es)...`)

  for (const match of activeMatches) {
    const participants = match.participants.filter(p => p.user.faceitId)
    if (participants.length === 0) continue

    const p1 = participants[0]
    const allParticipantFaceitIds = participants.map(p => p.user.faceitId!)

    const recentMatches = await getPlayerRecentMatches(p1.user.faceitId!, 10)

    for (const recentMatch of recentMatches) {
      const status = (recentMatch.status ?? '').toUpperCase()
      if (status !== 'FINISHED') continue

      const faceitStartedAt = recentMatch.started_at ? recentMatch.started_at * 1000 : 0
      if (faceitStartedAt < match.createdAt.getTime()) continue

      const organizerId: string = recentMatch.organizer_id ?? ''
      const competitionId: string = recentMatch.competition_id ?? ''
      const isOurPlatform = OUR_FACEIT_IDS.has(organizerId) || OUR_FACEIT_IDS.has(competitionId)
      if (!isOurPlatform && (organizerId || competitionId)) continue
      console.log(`[MM Poll 1v1] Candidate ${recentMatch.match_id} organizer=${organizerId} competition=${competitionId}`)

      const teamsRaw = recentMatch.teams ?? {}
      const factionKeys = Object.keys(teamsRaw)
      if (factionKeys.length < 2) continue

      const faction1Key = factionKeys[0]
      const faction2Key = factionKeys[1]
      const roster1 = extractPlayerIds(teamsRaw[faction1Key])
      const roster2 = extractPlayerIds(teamsRaw[faction2Key])
      const allFaceitPlayers = [...roster1, ...roster2]

      const allParticipantsFound = allParticipantFaceitIds.every(id => allFaceitPlayers.includes(id))
      if (!allParticipantsFound) continue

      const faceitMatchId: string = recentMatch.match_id
      if (match.faceitMatchId === faceitMatchId) break

      console.log(`[MM Poll 1v1] Found FACEIT match ${faceitMatchId} for match ${match.id}`)

      const details = await getMatchDetails(faceitMatchId)
      if (!details) continue

      const winnerFaction: string = details.results?.winner
      if (!winnerFaction) continue

      // Use winnerFaction directly as the key into detailTeams — same response, keys guaranteed to match.
      const detailTeams = details.teams ?? {}
      const allFactionKeys = Object.keys(detailTeams)
      console.log(`[MM Poll 1v1] detailTeams keys=${allFactionKeys}, winnerFaction=${winnerFaction}`)

      const winnerRoster = extractPlayerIds(detailTeams[winnerFaction])
      const winnerParticipant = match.participants.find(p =>
        p.user.faceitId && winnerRoster.includes(p.user.faceitId)
      )

      let winnerTeam: 1 | 2
      if (winnerParticipant) {
        winnerTeam = winnerParticipant.team as 1 | 2
        console.log(`[MM Poll 1v1] Winner found: userId=${winnerParticipant.userId}, team=${winnerTeam}`)
      } else {
        // Winner's faceitId not linked on our platform — find the loser and invert.
        const loserFactionKey = allFactionKeys.find(k => k !== winnerFaction)
        const loserRoster = loserFactionKey ? extractPlayerIds(detailTeams[loserFactionKey]) : []
        const loserParticipant = match.participants.find(p =>
          p.user.faceitId && loserRoster.includes(p.user.faceitId)
        )
        if (loserParticipant) {
          winnerTeam = loserParticipant.team === 1 ? 2 : 1
          console.log(`[MM Poll 1v1] Winner not in DB — loser is userId=${loserParticipant.userId} team=${loserParticipant.team} → winnerTeam=${winnerTeam}`)
        } else {
          console.log(`[MM Poll 1v1] Neither winner nor loser found in DB — cannot resolve match ${match.id}`)
          break
        }
      }

      const winners = match.participants.filter(p => p.team === winnerTeam)
      const perWinner = Math.floor(match.prizePool / winners.length)

      console.log(`[MM Poll 1v1] Resolving match ${match.id} — team ${winnerTeam} wins, +${perWinner} coins`)

      let didResolve = false
      await prisma.$transaction(async (tx) => {
        const updated = await tx.matchmakingMatch.updateMany({
          where: { id: match.id, status: 'IN_PROGRESS' },
          data: { status: 'COMPLETED', winnerTeam, faceitMatchId, completedAt: new Date() },
        })
        if (updated.count === 0) return

        didResolve = true
        const modeLabel = getModeLabel(match.mode as QueueMode)
        for (const w of winners) {
          const updatedUser = await tx.user.update({
            where: { id: w.userId },
            data: { coins: { increment: perWinner } },
          })
          await tx.coinTransaction.create({
            data: {
              userId: w.userId,
              type: 'MATCH_WIN',
              amount: perWinner,
              balance: updatedUser.coins,
              description: `Victoria partida ${modeLabel}`,
              matchId: match.id,
            },
          })
        }
      })

      if (didResolve) {
        const io = getSocketServer()
        for (const p of match.participants) {
          io.to(`matchmaking:${p.userId}`).emit('matchmaking:match_completed', {
            matchId: match.id,
            winnerTeam,
            coinsWon: p.team === winnerTeam ? perWinner : 0,
            faceitMatchId,
          })
        }
        console.log(`[MM Poll 1v1] Match ${match.id} resolved ✓`)
      }
      break
    }
  }
}

// ── Expire stale IN_PROGRESS matches ─────────────────────────────────────────
// Matches that have been IN_PROGRESS for > 4 hours are cancelled and coins refunded.
// This guards against matches that were never resolved (e.g. server crash, FACEIT outage).

async function expireStaleMatches(): Promise<void> {
  const cutoff = new Date(Date.now() - 4 * 60 * 60 * 1000) // 4 hours ago

  const staleMatches = await prisma.matchmakingMatch.findMany({
    where: { status: 'IN_PROGRESS', createdAt: { lt: cutoff } },
    include: { participants: true },
  })

  if (staleMatches.length === 0) return
  console.log(`[MM Expire] Found ${staleMatches.length} stale match(es) to expire`)

  const io = getSocketServer()
  const modeLabel = getModeLabel as (m: string) => string

  for (const match of staleMatches) {
    console.log(`[MM Expire] Expiring match ${match.id} (created ${match.createdAt.toISOString()})`)

    await prisma.$transaction(async (tx) => {
      const updated = await tx.matchmakingMatch.updateMany({
        where: { id: match.id, status: 'IN_PROGRESS' },
        data: { status: 'CANCELLED', completedAt: new Date() },
      })
      if (updated.count === 0) return // already resolved concurrently

      // Refund entry fee to all participants who were charged
      for (const p of match.participants.filter(p => p.coinsDeducted)) {
        const updatedUser = await tx.user.update({
          where: { id: p.userId },
          data: { coins: { increment: match.entryFee } },
        })
        await tx.coinTransaction.create({
          data: {
            userId: p.userId,
            type: 'MATCH_REFUND',
            amount: match.entryFee,
            balance: updatedUser.coins,
            description: `Reembolso — partida ${getModeLabel(match.mode as any)} expirada`,
            matchId: match.id,
          },
        })
      }
    })

    for (const p of match.participants) {
      io.to(`matchmaking:${p.userId}`).emit('matchmaking:match_cancelled', {
        reason: 'expired',
        requeued: false,
      })
    }

    console.log(`[MM Expire] Match ${match.id} expired and refunded ✓`)
  }
}

// ── Hub ongoing match poll ────────────────────────────────────────────────────
// Every minute: for each IN_PROGRESS match without a FACEIT link yet, check if
// there is an ongoing match in our hub that contains all participants.
// After MAX_POLL_MISSES consecutive misses (5 minutes) → cancel + refund everyone.

async function getHubOngoingMatches(): Promise<any[]> {
  try {
    const { data } = await axios.get(`${FACEIT_API}/hubs/${HUB_ID}/matches`, {
      params: { status: 'ongoing', limit: 20 },
      headers: faceitHeaders(),
      timeout: 10000,
    })
    return data?.items ?? []
  } catch (err: any) {
    console.error(`[MM Hub Poll] Failed to fetch hub ongoing matches:`, err?.response?.status, err?.message)
    return []
  }
}

async function pollForOngoingHubMatches(): Promise<void> {
  const matches = await prisma.matchmakingMatch.findMany({
    where: { status: 'IN_PROGRESS', faceitStartedAt: null },
    include: {
      participants: {
        include: { user: { select: { id: true, faceitId: true } } },
      },
    },
  })

  if (matches.length === 0) return
  console.log(`[MM Hub Poll] Checking ${matches.length} unlinked IN_PROGRESS match(es)...`)

  // Fetch hub ongoing matches once and reuse across all local matches
  const hubMatches = await getHubOngoingMatches()
  console.log(`[MM Hub Poll] Hub has ${hubMatches.length} ongoing match(es)`)

  const io = getSocketServer()

  for (const match of matches) {
    const participants = match.participants.filter(p => p.user.faceitId)

    if (participants.length === 0) {
      // Bot / test matches — no FACEIT IDs; increment miss counter as normal so they
      // still auto-cancel after 5 minutes if somehow stuck in IN_PROGRESS.
    }

    const participantFaceitIds = participants.map(p => p.user.faceitId!)

    // Try to match against hub ongoing matches
    let foundFaceitMatchId: string | null = null
    if (participantFaceitIds.length > 0) {
      for (const hubMatch of hubMatches) {
        const teamsRaw = hubMatch.teams ?? {}
        const factionKeys = Object.keys(teamsRaw)
        if (factionKeys.length < 2) continue

        const allHubPlayers: string[] = []
        for (const key of factionKeys) {
          allHubPlayers.push(...extractPlayerIds(teamsRaw[key]))
        }

        const allFound = participantFaceitIds.every(id => allHubPlayers.includes(id))
        if (!allFound) continue

        foundFaceitMatchId = hubMatch.match_id as string
        break
      }
    }

    if (foundFaceitMatchId) {
      matchPollMisses.delete(match.id)
      console.log(`[MM Hub Poll] Match ${match.id} → FACEIT ${foundFaceitMatchId} (ongoing)`)

      await prisma.matchmakingMatch.updateMany({
        where: { id: match.id, status: 'IN_PROGRESS', faceitStartedAt: null },
        data: { faceitStartedAt: new Date(), faceitMatchId: foundFaceitMatchId },
      })

      for (const p of match.participants) {
        io.to(`matchmaking:${p.userId}`).emit('matchmaking:faceit_started', {
          matchId: match.id,
          faceitMatchId: foundFaceitMatchId,
        })
      }
      continue
    }

    // No ongoing hub match found — increment miss counter
    const misses = (matchPollMisses.get(match.id) ?? 0) + 1
    matchPollMisses.set(match.id, misses)
    console.log(`[MM Hub Poll] Match ${match.id} not found in hub — miss ${misses}/${MAX_POLL_MISSES}`)

    if (misses >= MAX_POLL_MISSES) {
      console.log(`[MM Hub Poll] Match ${match.id} exceeded miss limit — cancelling and refunding all players`)
      matchPollMisses.delete(match.id)

      let didCancel = false
      await prisma.$transaction(async (tx) => {
        const updated = await tx.matchmakingMatch.updateMany({
          where: { id: match.id, status: 'IN_PROGRESS' },
          data: { status: 'CANCELLED', completedAt: new Date() },
        })
        if (updated.count === 0) return // already resolved concurrently

        didCancel = true
        const modeLabel = getModeLabel(match.mode as QueueMode)
        for (const p of match.participants.filter(p => p.coinsDeducted)) {
          const updatedUser = await tx.user.update({
            where: { id: p.userId },
            data: { coins: { increment: match.entryFee } },
          })
          await tx.coinTransaction.create({
            data: {
              userId: p.userId,
              type: 'MATCH_REFUND',
              amount: match.entryFee,
              balance: updatedUser.coins,
              description: `Reembolso — partida ${modeLabel} cancelada (no iniciada en FACEIT en 5 min)`,
              matchId: match.id,
            },
          })
        }
      })

      if (didCancel) {
        for (const p of match.participants) {
          io.to(`matchmaking:${p.userId}`).emit('matchmaking:match_cancelled', {
            reason: 'no_show',
            requeued: false,
          })
        }
        console.log(`[MM Hub Poll] Match ${match.id} cancelled and refunded ✓`)
      }
    }
  }
}

export function startMatchmakingPollJob() {
  // General poll every 2 minutes (5v5, PREMADE)
  cron.schedule('*/2 * * * *', async () => {
    try {
      await pollMatchmakingResults()
    } catch (err) {
      console.error('[MM Poll] Unhandled error:', err)
    }
  })

  // Fast poll every 30 seconds for 1v1 matches
  cron.schedule('*/30 * * * * *', async () => {
    try {
      await pollSolo1v1Results()
    } catch (err) {
      console.error('[MM Poll 1v1] Unhandled error:', err)
    }
  })

  // Expire stale IN_PROGRESS matches every hour
  cron.schedule('0 * * * *', async () => {
    try {
      await expireStaleMatches()
    } catch (err) {
      console.error('[MM Expire] Unhandled error:', err)
    }
  })

  // Hub poll every 1 minute — detect ongoing FACEIT matches; cancel after 5 misses
  cron.schedule('* * * * *', async () => {
    try {
      await pollForOngoingHubMatches()
    } catch (err) {
      console.error('[MM Hub Poll] Unhandled error:', err)
    }
  })

  console.log('[MM Poll] Scheduled — general every 2 min, 1v1 every 30 sec, hub poll every 1 min, expire every hour')
}
