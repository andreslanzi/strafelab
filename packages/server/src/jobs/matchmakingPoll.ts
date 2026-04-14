import cron from 'node-cron'
import axios from 'axios'
import { prisma } from '../lib/prisma'
import { getSocketServer } from '../socket'

const FACEIT_API = 'https://open.faceit.com/data/v4'

function faceitHeaders() {
  return { Authorization: `Bearer ${process.env.FACEIT_API_KEY}` }
}

async function getPlayerRecentMatches(faceitId: string): Promise<any[]> {
  try {
    const { data } = await axios.get(`${FACEIT_API}/players/${faceitId}/history`, {
      params: { game: 'cs2', limit: 10 },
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

function extractPlayerIds(roster: any[]): string[] {
  return (roster ?? []).map((p: any) => p.player_id ?? p.id ?? '').filter(Boolean)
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
    if (participants.length < 2) {
      console.log(`[MM Poll] Match ${match.id} has fewer than 2 players with faceitId — skipping`)
      continue
    }

    // Use the first participant to fetch their recent match history
    const p1 = participants[0]
    const p1FaceitId = p1.user.faceitId!
    const allParticipantFaceitIds = participants.map(p => p.user.faceitId!)

    console.log(`[MM Poll] Fetching history for ${p1.user.faceitNickname} (${p1FaceitId})`)
    const recentMatches = await getPlayerRecentMatches(p1FaceitId)
    console.log(`[MM Poll] Got ${recentMatches.length} recent matches`)

    // Find a finished match where all participants played together
    for (const recentMatch of recentMatches) {
      if (recentMatch.status !== 'FINISHED') continue

      // Get all player IDs from both teams in this FACEIT match
      const teamsRaw = recentMatch.teams ?? {}
      const factionKeys = Object.keys(teamsRaw)
      if (factionKeys.length < 2) continue

      const faction1Key = factionKeys[0]
      const faction2Key = factionKeys[1]
      const roster1 = extractPlayerIds(teamsRaw[faction1Key]?.roster ?? [])
      const roster2 = extractPlayerIds(teamsRaw[faction2Key]?.roster ?? [])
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
      console.log(`[MM Poll] Winner faction: ${winnerFaction}`)
      if (!winnerFaction) continue

      // Map faction → our team number (team 1 / team 2 in our DB)
      // Find which of our teams corresponds to faction1 by checking player IDs
      const team1Participant = match.participants.find(p => p.team === 1)
      const team1FaceitId = team1Participant?.user.faceitId ?? ''
      const team1IsInFaction1 = roster1.includes(team1FaceitId)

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

      await prisma.$transaction(async (tx) => {
        await tx.matchmakingMatch.update({
          where: { id: match.id },
          data: { status: 'COMPLETED', winnerTeam, faceitMatchId, completedAt: new Date() },
        })
        for (const w of winners) {
          await tx.user.update({
            where: { id: w.userId },
            data: { coins: { increment: perWinner } },
          })
        }
      })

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
