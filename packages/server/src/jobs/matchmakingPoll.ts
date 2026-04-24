import cron from 'node-cron'
import axios from 'axios'
import { prisma } from '../lib/prisma'
import { getSocketServer } from '../socket'
import { getModeLabel } from '../services/matchmaking.service'
import type { QueueMode } from '@drxft/shared'

const FACEIT_API = 'https://open.faceit.com/data/v4'
// Our FACEIT hub/club ID — used to filter out matches from other competitions
const HUB_ORGANIZER_ID = 'b13db4cd-aeae-44d4-a2ec-5a873066a3cd'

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

      // Only process matches from our hub — ignore matches from other competitions
      const organizerId: string = recentMatch.organizer_id ?? recentMatch.competition_id ?? ''
      if (organizerId && organizerId !== HUB_ORGANIZER_ID) {
        console.log(`[MM Poll] Skipping ${recentMatch.match_id} — different organizer: ${organizerId}`)
        continue
      }

      console.log(`[MM Poll] Candidate match ${recentMatch.match_id} status=${status} organizer=${organizerId}`)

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

      // Re-extract rosters from full match details (uses "roster" field)
      const detailTeams = details.teams ?? {}
      const detailRoster1 = extractPlayerIds(detailTeams[faction1Key])
      const detailRoster2 = extractPlayerIds(detailTeams[faction2Key])
      console.log(`[MM Poll] Detail roster1=${detailRoster1}, roster2=${detailRoster2}`)

      // Map faction → our team number (team 1 / team 2 in our DB)
      const team1Participant = match.participants.find(p => p.team === 1)
      const team1FaceitId = team1Participant?.user.faceitId ?? ''
      const team1IsInFaction1 = detailRoster1.includes(team1FaceitId)

      // faction1Key won → if our team 1 is in faction1, team 1 wins. Otherwise team 2.
      let winnerTeam: 1 | 2
      if (winnerFaction === faction1Key) {
        winnerTeam = team1IsInFaction1 ? 1 : 2
      } else {
        winnerTeam = team1IsInFaction1 ? 2 : 1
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
        })
      }

      console.log(`[MM Poll] Match ${match.id} resolved successfully ✓`)
      break // done with this match
    }
  }
}

export function startMatchmakingPollJob() {
  // Poll every 2 minutes
  cron.schedule('*/2 * * * *', async () => {
    try {
      await pollMatchmakingResults()
    } catch (err) {
      console.error('[MM Poll] Unhandled error:', err)
    }
  })

  console.log('[MM Poll] Scheduled — checking FACEIT player history every 2 minutes')
}
