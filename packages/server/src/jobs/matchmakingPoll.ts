import cron from 'node-cron'
import axios from 'axios'
import { prisma } from '../lib/prisma'
import { getSocketServer } from '../socket'

const FACEIT_API = 'https://open.faceit.com/data/v4'
const HUB_ID = 'b13db4cd-aeae-44d4-a2ec-5a873066a3cd'

function faceitHeaders() {
  return { Authorization: `Bearer ${process.env.FACEIT_API_KEY}` }
}

async function fetchRecentHubMatches(): Promise<any[]> {
  try {
    const { data } = await axios.get(`${FACEIT_API}/hubs/${HUB_ID}/matches`, {
      params: { type: 'past', offset: 0, limit: 20 },
      headers: faceitHeaders(),
      timeout: 10000,
    })
    return data?.items ?? []
  } catch (err: any) {
    console.error('[MM Poll] Failed to fetch hub matches:', err?.response?.status, err?.message)
    return []
  }
}

async function fetchMatchDetails(faceitMatchId: string): Promise<any | null> {
  try {
    const { data } = await axios.get(`${FACEIT_API}/matches/${faceitMatchId}`, {
      headers: faceitHeaders(),
      timeout: 10000,
    })
    return data
  } catch (err: any) {
    console.error('[MM Poll] Failed to fetch match details:', faceitMatchId, err?.response?.status)
    return null
  }
}

export async function pollMatchmakingResults(): Promise<void> {
  // Get all our IN_PROGRESS matches
  const activeMatches = await prisma.matchmakingMatch.findMany({
    where: { status: 'IN_PROGRESS' },
    include: {
      participants: {
        include: { user: { select: { id: true, faceitId: true } } },
      },
    },
  })

  if (activeMatches.length === 0) return

  console.log(`[MM Poll] Checking ${activeMatches.length} active match(es) against FACEIT hub...`)

  // Build a map of faceitId → userId for quick lookup
  const faceitIdToUserId: Record<string, string> = {}
  for (const match of activeMatches) {
    for (const p of match.participants) {
      if (p.user.faceitId) {
        faceitIdToUserId[p.user.faceitId] = p.user.id
      }
    }
  }

  const allFaceitIds = Object.keys(faceitIdToUserId)
  if (allFaceitIds.length === 0) {
    console.log('[MM Poll] No participants have faceitId stored — skipping')
    return
  }

  // Fetch recent finished matches from the hub
  const hubMatches = await fetchRecentHubMatches()
  console.log(`[MM Poll] Got ${hubMatches.length} recent finished matches from hub`)

  for (const hubMatch of hubMatches) {
    const faceitMatchId: string = hubMatch.match_id
    const status: string = hubMatch.status

    if (status !== 'FINISHED') continue

    // Extract player IDs from this hub match
    const teamsRaw = hubMatch.teams ?? {}
    const faction1Key = Object.keys(teamsRaw)[0] ?? 'faction1'
    const faction2Key = Object.keys(teamsRaw)[1] ?? 'faction2'

    const roster1: string[] = (teamsRaw[faction1Key]?.roster ?? []).map((p: any) => p.player_id ?? p.id ?? '').filter(Boolean)
    const roster2: string[] = (teamsRaw[faction2Key]?.roster ?? []).map((p: any) => p.player_id ?? p.id ?? '').filter(Boolean)
    const allPlayers = [...roster1, ...roster2]

    // Check if any player in this hub match is in our active matches
    const matchingFaceitIds = allPlayers.filter(fid => allFaceitIds.includes(fid))
    if (matchingFaceitIds.length === 0) continue

    console.log(`[MM Poll] Hub match ${faceitMatchId} has ${matchingFaceitIds.length} of our players`)

    // Get full match details for winner info
    const details = await fetchMatchDetails(faceitMatchId)
    if (!details) continue

    const winnerFaction: string = details.results?.winner
    if (!winnerFaction) {
      console.log(`[MM Poll] Match ${faceitMatchId} has no winner yet`)
      continue
    }

    // Map hub match players → our user IDs
    const detailRoster1: string[] = (details.teams?.[faction1Key]?.roster ?? []).map((p: any) => p.player_id ?? p.id ?? '').filter(Boolean)
    const detailRoster2: string[] = (details.teams?.[faction2Key]?.roster ?? []).map((p: any) => p.player_id ?? p.id ?? '').filter(Boolean)

    const team1UserIds = detailRoster1.map(fid => faceitIdToUserId[fid]).filter(Boolean)
    const team2UserIds = detailRoster2.map(fid => faceitIdToUserId[fid]).filter(Boolean)
    const allUserIds = [...team1UserIds, ...team2UserIds].sort()

    console.log(`[MM Poll] team1Users: ${team1UserIds}, team2Users: ${team2UserIds}, winner: ${winnerFaction}`)

    // Find the matching active match
    const targetMatch = activeMatches.find(m => {
      const participantIds = m.participants.map(p => p.userId).sort()
      return (
        participantIds.length === allUserIds.length &&
        participantIds.every((id, i) => id === allUserIds[i])
      )
    })

    if (!targetMatch) {
      console.log(`[MM Poll] No active match found for players ${allUserIds}`)
      continue
    }

    // Skip if already processed
    if (targetMatch.faceitMatchId === faceitMatchId) {
      console.log(`[MM Poll] Match ${targetMatch.id} already linked to ${faceitMatchId}`)
      continue
    }

    // Determine winner team (1 or 2)
    const winnerTeam: 1 | 2 = winnerFaction === faction1Key ? 1 : 2
    const winners = targetMatch.participants.filter(p => p.team === winnerTeam)
    const perWinner = Math.floor(targetMatch.prizePool / winners.length)

    console.log(`[MM Poll] Resolving match ${targetMatch.id} — team ${winnerTeam} wins, +${perWinner} coins each`)

    await prisma.$transaction(async (tx) => {
      await tx.matchmakingMatch.update({
        where: { id: targetMatch.id },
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
    for (const p of targetMatch.participants) {
      io.to(`matchmaking:${p.userId}`).emit('matchmaking:match_completed', {
        matchId: targetMatch.id,
        winnerTeam,
        coinsWon: p.team === winnerTeam ? perWinner : 0,
      })
    }

    console.log(`[MM Poll] Match ${targetMatch.id} resolved successfully`)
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

  console.log('[MM Poll] Scheduled — checking FACEIT hub every 2 minutes')
}
