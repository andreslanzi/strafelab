import { prisma } from '../lib/prisma'
import { getSocketServer } from '../socket'
import type { QueueMode, MatchmakingTier, DraftPlayerInfo } from '@drxft/shared'
import { ACCEPT_TIMEOUT_MS } from '@drxft/shared'
import axios from 'axios'
import { createMatchmakingDraft } from './matchmaking-draft.service'

const FACEIT_API = 'https://open.faceit.com/data/v4'
function faceitHeaders() {
  return { Authorization: `Bearer ${process.env.FACEIT_API_KEY}` }
}
async function fetchFaceitMatchDetails(faceitMatchId: string): Promise<any | null> {
  try {
    const { data } = await axios.get(`${FACEIT_API}/matches/${faceitMatchId}`, {
      headers: faceitHeaders(),
      timeout: 10000,
    })
    return data
  } catch (err: any) {
    console.error('[FACEIT Webhook] Failed to fetch match details:', err?.response?.status, err?.message)
    return null
  }
}

const ENTRY_FEE = 1000
const COMMISSION = 0.10

// ── Tier ─────────────────────────────────────────────────────────────────────

export function getTier(faceitLevel: number): MatchmakingTier | null {
  if (faceitLevel >= 1 && faceitLevel <= 4) return 'LOW'
  if (faceitLevel >= 5 && faceitLevel <= 7) return 'MID'
  if (faceitLevel >= 8 && faceitLevel <= 10) return 'HIGH'
  return null
}

// ── Mode label helper ─────────────────────────────────────────────────────────

export function getModeLabel(mode: QueueMode): string {
  if (mode === 'SOLO_1V1') return '1v1'
  if (mode === 'PREMADE_5V5') return '5v5 Premade'
  return '5v5 Solo'
}

// ── Accept / Decline ──────────────────────────────────────────────────────────

export async function acceptMatch(userId: string, matchId: string): Promise<{ ok: boolean; error?: string }> {
  const match = await prisma.matchmakingMatch.findUnique({
    where: { id: matchId },
    include: { participants: true },
  })
  if (!match) return { ok: false, error: 'Partido no encontrado' }
  if (match.status !== 'WAITING_ACCEPT') return { ok: false, error: 'El partido ya no está esperando aceptación' }

  const participant = match.participants.find(p => p.userId === userId)
  if (!participant) return { ok: false, error: 'No sos parte de este partido' }
  if (participant.accepted) return { ok: true }

  await prisma.matchmakingParticipant.update({
    where: { id: participant.id },
    data: { accepted: true, acceptedAt: new Date() },
  })

  const totalNeeded = match.participants.length
  // Re-count from DB after the update to avoid stale-data race conditions
  const acceptedCount = await prisma.matchmakingParticipant.count({
    where: { matchId, accepted: true },
  })

  const io = getSocketServer()
  for (const p of match.participants) {
    io.to(`matchmaking:${p.userId}`).emit('matchmaking:accept_update', {
      accepted: acceptedCount,
      total: totalNeeded,
    })
  }

  // All accepted → start match (or start draft for DRAFT_5V5)
  if (acceptedCount === totalNeeded) {
    const isDraft = match.mode === 'DRAFT_5V5'

    if (isDraft) {
      // ── DRAFT_5V5: transition to IN_DRAFT, pick captains, emit draft:start ──
      let draftStarted = false
      let draftState: ReturnType<typeof createMatchmakingDraft> | null = null

      await prisma.$transaction(async (tx) => {
        const transitioned = await tx.matchmakingMatch.updateMany({
          where: { id: matchId, status: 'WAITING_ACCEPT' },
          data: { status: 'IN_DRAFT' },
        })
        if (transitioned.count === 0) return

        draftStarted = true
      })

      if (draftStarted) {
        // Fetch full participant data (ELO) to determine captains
        const fullParticipants = await prisma.matchmakingParticipant.findMany({
          where: { matchId },
          include: { user: { select: { id: true, steamUsername: true, steamAvatar: true, faceitLevel: true, faceitElo: true, faceitNickname: true, kd: true, winRate: true, hsPercent: true, adr: true, faceitMatchesPlayed: true } } },
        })

        // Sort by faceitElo descending — top 2 are captains
        const sorted = [...fullParticipants].sort((a, b) => (b.user.faceitElo ?? 0) - (a.user.faceitElo ?? 0))

        const toInfo = (p: typeof sorted[0]): DraftPlayerInfo => ({
          userId: p.user.id,
          steamUsername: p.user.steamUsername,
          steamAvatar: p.user.steamAvatar,
          faceitLevel: p.user.faceitLevel,
          faceitElo: p.user.faceitElo,
          faceitNickname: p.user.faceitNickname,
          kd: p.user.kd,
          winRate: p.user.winRate,
          hsPercent: p.user.hsPercent,
          adr: p.user.adr,
          faceitMatchesPlayed: p.user.faceitMatchesPlayed,
        })

        const captain1 = toInfo(sorted[0])
        const captain2 = toInfo(sorted[1])
        const pool = sorted.slice(2).map(toInfo)

        // Persist team assignments for captains in DB
        await prisma.matchmakingParticipant.update({
          where: { matchId_userId: { matchId, userId: captain1.userId } },
          data: { team: 1 },
        })
        await prisma.matchmakingParticipant.update({
          where: { matchId_userId: { matchId, userId: captain2.userId } },
          data: { team: 2 },
        })
        // Pool players start at team 0 (assigned during draft picks)
        for (const poolPlayer of pool) {
          await prisma.matchmakingParticipant.update({
            where: { matchId_userId: { matchId, userId: poolPlayer.userId } },
            data: { team: 0 },
          })
        }

        draftState = createMatchmakingDraft(matchId, captain1, captain2, pool)

        for (const p of match.participants) {
          io.to(`matchmaking:${p.userId}`).emit('matchmaking:draft:start', { matchId, state: draftState })
        }
      } else {
        // Race condition: send draft start to current user so they don't get stuck
        const existing = (await import('./matchmaking-draft.service')).getMatchmakingDraftState(matchId)
        if (existing) {
          io.to(`matchmaking:${userId}`).emit('matchmaking:draft:start', { matchId, state: existing })
        }
      }
    } else {
      // ── Normal flow: deduct coins → IN_PROGRESS → match_start ──
      let matchStarted = false
      await prisma.$transaction(async (tx) => {
        // Idempotency guard: only transition if still WAITING_ACCEPT.
        const transitioned = await tx.matchmakingMatch.updateMany({
          where: { id: matchId, status: 'WAITING_ACCEPT' },
          data: { status: 'IN_PROGRESS' },
        })
        if (transitioned.count === 0) return

        matchStarted = true
        // Deduct coins from all participants
        for (const p of match.participants) {
          const updated = await tx.user.update({
            where: { id: p.userId },
            data: { coins: { decrement: match.entryFee } },
          })
          await tx.matchmakingParticipant.update({
            where: { id: p.id },
            data: { coinsDeducted: true },
          })
          await tx.coinTransaction.create({
            data: {
              userId: p.userId,
              type: 'MATCH_ENTRY',
              amount: -match.entryFee,
              balance: updated.coins,
              description: `Entrada a partida ${getModeLabel(match.mode as QueueMode)}`,
              matchId,
            },
          })
        }
      })

      if (matchStarted) {
        for (const p of match.participants) {
          io.to(`matchmaking:${p.userId}`).emit('matchmaking:match_start', { matchId })
        }
      } else {
        io.to(`matchmaking:${userId}`).emit('matchmaking:match_start', { matchId })
      }
    }
  }

  return { ok: true }
}

export async function declineMatch(userId: string, matchId: string) {
  const match = await prisma.matchmakingMatch.findUnique({
    where: { id: matchId },
    include: { participants: true },
  })
  if (!match || match.status !== 'WAITING_ACCEPT') return

  await cancelMatch(matchId, 'player_declined', true)
}

const ABANDON_COOLDOWN_MS = 10 * 60 * 1000 // 10 minutes

export async function abandonMatch(userId: string, matchId: string, isAdmin = false): Promise<{ ok: boolean; error?: string }> {
  const match = await prisma.matchmakingMatch.findUnique({
    where: { id: matchId },
    include: { participants: true },
  })
  if (!match) return { ok: false, error: 'Partido no encontrado' }
  if (match.status !== 'IN_PROGRESS') return { ok: false, error: 'El partido no está en curso' }

  const participant = match.participants.find(p => p.userId === userId)
  if (!participant) return { ok: false, error: 'No sos parte de este partido' }

  // Block abandon if the FACEIT match already started (webhook-based detection)
  if (match.faceitStartedAt) {
    return { ok: false, error: 'El partido ya comenzó en FACEIT — no podés abandonarlo desde la plataforma.' }
  }

  // Fallback: if we have a faceitMatchId, check the FACEIT API directly
  if (match.faceitMatchId) {
    try {
      const details = await fetchFaceitMatchDetails(match.faceitMatchId)
      if (details && !['cancelled', 'aborted', 'finished'].includes(details.status ?? '')) {
        return { ok: false, error: 'El partido está activo en FACEIT — no podés abandonarlo desde la plataforma.' }
      }
    } catch {
      // If FACEIT API fails, err on the side of caution and block
      return { ok: false, error: 'No se pudo verificar el estado del partido en FACEIT. Intentá de nuevo.' }
    }
  }

  // Refund the 9 non-abandoning players their entry fee.
  // The abandoner's entry fee stays with the platform as a penalty.
  const others = match.participants.filter(p => p.userId !== userId)
  const refundAmount = match.entryFee
  const bannedUntil = new Date(Date.now() + ABANDON_COOLDOWN_MS)

  await prisma.$transaction(async (tx) => {
    // Status → CANCELLED (no game was actually played)
    await tx.matchmakingMatch.update({
      where: { id: matchId },
      data: { status: 'CANCELLED', completedAt: new Date() },
    })
    // Apply cooldown to the abandoner — skip for admins (owner is testing)
    if (!isAdmin) {
      await tx.user.update({
        where: { id: userId },
        data: { matchmakingBannedUntil: bannedUntil },
      })
    }
    // Refund all other 9 players
    for (const other of others) {
      const updated = await tx.user.update({
        where: { id: other.userId },
        data: { coins: { increment: refundAmount } },
      })
      await tx.coinTransaction.create({
        data: {
          userId:      other.userId,
          type:        'MATCH_REFUND',
          amount:      refundAmount,
          balance:     updated.coins,
          description: 'Reembolso — un jugador abandonó la partida',
          matchId,
        },
      })
    }
    // Log the penalty for the abandoner (entry fee forfeited)
    const abandoner = await tx.user.findUnique({ where: { id: userId }, select: { coins: true } })
    await tx.coinTransaction.create({
      data: {
        userId,
        type:        'MATCH_ABANDON_PENALTY',
        amount:      0,
        balance:     abandoner?.coins ?? 0,
        description: 'Abandono de partida — entrada no reembolsada',
        matchId,
      },
    })
  })

  const io = getSocketServer()

  // Notify the abandoner
  io.to(`matchmaking:${userId}`).emit('matchmaking:match_cancelled', { reason: 'player_abandoned' })

  // Fetch abandoner's username for the notification
  const abandoner = await prisma.user.findUnique({
    where: { id: userId },
    select: { steamUsername: true },
  })

  // Notify all other 9 players with the refund amount and abandoner's name
  for (const other of others) {
    io.to(`matchmaking:${other.userId}`).emit('matchmaking:rival_abandoned', {
      matchId,
      coinsAwarded: refundAmount,
      abandonerName: abandoner?.steamUsername ?? 'Un jugador',
    })
  }

  return { ok: true }
}

export async function handleAcceptTimeout(matchId: string) {
  const match = await prisma.matchmakingMatch.findUnique({ where: { id: matchId } })
  if (!match || match.status !== 'WAITING_ACCEPT') return
  await cancelMatch(matchId, 'timeout', true)
}

async function cancelMatch(matchId: string, reason: 'player_declined' | 'timeout', requeueAccepted = false) {
  const match = await prisma.matchmakingMatch.findUnique({
    where: { id: matchId },
    include: { participants: true },
  })
  if (!match || match.status !== 'WAITING_ACCEPT') return

  await prisma.matchmakingMatch.update({
    where: { id: matchId },
    data: { status: 'CANCELLED' },
  })

  // Refund any already-deducted coins (shouldn't happen in WAITING_ACCEPT, but safety check)
  for (const p of match.participants.filter(p => p.coinsDeducted)) {
    const updated = await prisma.user.update({
      where: { id: p.userId },
      data: { coins: { increment: match.entryFee } },
    })
    await prisma.coinTransaction.create({
      data: {
        userId: p.userId,
        type: 'MATCH_REFUND',
        amount: match.entryFee,
        balance: updated.coins,
        description: 'Reembolso — partida cancelada',
        matchId,
      },
    })
  }

  const io = getSocketServer()

  for (const p of match.participants) {
    io.to(`matchmaking:${p.userId}`).emit('matchmaking:match_cancelled', { reason, requeued: false })
  }
}

// ── FACEIT Hub webhook: resolve match result ───────────────────────────────────

export async function resolveFromFaceitWebhook(payload: any): Promise<boolean> {
  console.log('[FACEIT Webhook] Received:', JSON.stringify(payload, null, 2))

  // Handle match started: lock the abandon button and store faceitMatchId
  if (payload.event === 'match_status_ongoing') {
    return handleFaceitMatchOngoing(payload)
  }

  if (payload.event !== 'match_status_finished') {
    console.log('[FACEIT Webhook] Ignored event:', payload.event)
    return false
  }

  const faceitMatchId: string = payload.payload?.id

  // FACEIT sends teams as object {faction1: ..., faction2: ...} or as array
  const teamsRaw = payload.payload?.teams
  let team1FaceitIds: string[] = []
  let team2FaceitIds: string[] = []
  let faction1Id: string = ''
  let faction2Id: string = ''

  // Helper: extract player ID from a roster item — FACEIT uses 'id' in webhooks, 'player_id' in REST API
  const extractPlayerId = (p: any): string => p.id ?? p.player_id ?? ''

  if (Array.isArray(teamsRaw)) {
    // Array format
    team1FaceitIds = (teamsRaw[0]?.roster ?? []).map(extractPlayerId).filter(Boolean)
    team2FaceitIds = (teamsRaw[1]?.roster ?? []).map(extractPlayerId).filter(Boolean)
    faction1Id = teamsRaw[0]?.faction_id ?? teamsRaw[0]?.id ?? ''
    faction2Id = teamsRaw[1]?.faction_id ?? teamsRaw[1]?.id ?? ''
  } else if (teamsRaw && typeof teamsRaw === 'object') {
    // Object format {faction1: ..., faction2: ...}
    const factionKeys = Object.keys(teamsRaw)
    faction1Id = factionKeys[0] ?? 'faction1'
    faction2Id = factionKeys[1] ?? 'faction2'
    team1FaceitIds = (teamsRaw[faction1Id]?.roster ?? []).map(extractPlayerId).filter(Boolean)
    team2FaceitIds = (teamsRaw[faction2Id]?.roster ?? []).map(extractPlayerId).filter(Boolean)
  }

  console.log('[FACEIT Webhook] faction1Id:', faction1Id, 'team1Players:', team1FaceitIds)
  console.log('[FACEIT Webhook] faction2Id:', faction2Id, 'team2Players:', team2FaceitIds)

  const allFaceitIds = [...team1FaceitIds, ...team2FaceitIds]
  console.log('[FACEIT Webhook] Match:', faceitMatchId, 'All player IDs from webhook:', allFaceitIds)

  if (!faceitMatchId || allFaceitIds.length === 0) {
    console.log('[FACEIT Webhook] No match ID or no players extracted — aborting')
    return false
  }

  // Find users by faceitId — try all extracted IDs
  const users = await prisma.user.findMany({
    where: { faceitId: { in: allFaceitIds } },
    select: { id: true, faceitId: true },
  })
  const userIds = users.map(u => u.id)
  console.log('[FACEIT Webhook] Matched users in DB:', userIds.length, '/', allFaceitIds.length, '— IDs:', userIds)

  if (userIds.length === 0) {
    console.log('[FACEIT Webhook] No users found in DB — check that faceitId is stored correctly')
    return false
  }

  // Find an IN_PROGRESS match where participants overlap with found users.
  //
  // The threshold is naturally adaptive by match type:
  //
  //   1v1 quick play / custom     → 2 players in FACEIT match, both registered
  //                                  → userIds.length = 2, every() checks both ✓
  //
  //   5v5 solo quick play / mix   → 10 players, all registered on the platform
  //                                  → userIds.length = 10, every() checks all 10 ✓
  //
  //   5v5 premade PCW             → 10 players in FACEIT, only 2 captains registered
  //                                  → userIds.length = 2, every() checks both captains ✓
  //
  // No explicit format branching needed — every() on DB-found users handles all cases.
  const pendingMatches = await prisma.matchmakingMatch.findMany({
    where: { status: 'IN_PROGRESS' },
    include: { participants: { select: { userId: true, team: true } } },
    orderBy: { createdAt: 'desc' },
  })

  console.log('[FACEIT Webhook] Pending IN_PROGRESS matches:', pendingMatches.length)

  const targetMatch = pendingMatches.find(m => {
    const participantIds = m.participants.map(p => p.userId)
    // All DB-identified users must be participants in this match
    const allIncomingInMatch = userIds.every(id => participantIds.includes(id))
    console.log(`[FACEIT Webhook] Match ${m.id}: participants=${participantIds.length}, dbMatched=${userIds.length}, allInMatch=${allIncomingInMatch}`)
    return allIncomingInMatch
  })

  console.log('[FACEIT Webhook] Target match found:', targetMatch?.id ?? 'none')
  if (!targetMatch) return false

  // Determine winner team from FACEIT result.
  // Strategy: always fetch full match details from the API so that winnerFactionId
  // and the team rosters come from the SAME response — keys are guaranteed to match.
  // The webhook payload's results.winner is used only as a fast-path hint; if missing
  // we fall back to the API anyway. We always re-extract the winning roster from the
  // API details to avoid cross-source key mismatches.
  let winnerFactionId: string = payload.payload?.results?.winner ?? ''
  let apiTeams: Record<string, any> | null = null

  // Always fetch details so we have API-sourced roster data alongside the winner key
  const details = await fetchFaceitMatchDetails(faceitMatchId)
  if (details) {
    if (!winnerFactionId) {
      winnerFactionId = details?.results?.winner ?? ''
      console.log('[FACEIT Webhook] API results.winner:', winnerFactionId, '| full results:', JSON.stringify(details?.results))
    }
    apiTeams = details.teams ?? null
  }

  if (!winnerFactionId) {
    console.log('[FACEIT Webhook] Could not determine winner — aborting')
    return false
  }

  console.log('[FACEIT Webhook] Winner faction:', winnerFactionId, '| apiTeams keys:', Object.keys(apiTeams ?? {}))

  // Use winnerFactionId directly as the key into the API-sourced teams object.
  // This is the only reliable mapping — winnerFactionId and apiTeams both come
  // from the same details response so the key is guaranteed to exist.
  let winnerFaceitIds: string[] = []
  if (apiTeams && apiTeams[winnerFactionId]) {
    const extractPlayerId = (p: any): string => p.player_id ?? p.id ?? ''
    winnerFaceitIds = (apiTeams[winnerFactionId]?.roster ?? []).map(extractPlayerId).filter(Boolean)
    console.log('[FACEIT Webhook] Winner roster from API:', winnerFaceitIds)
  } else {
    // API teams unavailable — fall back to webhook payload faction comparison
    console.log('[FACEIT Webhook] apiTeams missing key, falling back to payload faction comparison')
    winnerFaceitIds = winnerFactionId === faction1Id ? team1FaceitIds : team2FaceitIds
  }

  const winnerUser = users.find(u => winnerFaceitIds.includes(u.faceitId!))
  let winnerTeam: 1 | 2
  if (winnerUser) {
    const winnerParticipant = targetMatch.participants.find(p => p.userId === winnerUser.id)
    winnerTeam = (winnerParticipant?.team ?? 1) as 1 | 2
    console.log(`[FACEIT Webhook] Winner mapped via faceitId ${winnerUser.faceitId} → DB team ${winnerTeam}`)
  } else {
    // Fallback: winner faction not found in DB users → the unregistered player won
    // So the registered user's team LOST → winner is the other team
    const registeredParticipant = targetMatch.participants.find(p => userIds.includes(p.userId))
    winnerTeam = registeredParticipant?.team === 1 ? 2 : 1
    console.log(`[FACEIT Webhook] Winner is unregistered player → DB team ${winnerTeam} wins`)
  }

  const winners = targetMatch.participants.filter(p => p.team === winnerTeam)
  const perWinner = Math.floor(targetMatch.prizePool / winners.length)
  const modeLabel = getModeLabel(targetMatch.mode as QueueMode)

  let didResolve = false
  await prisma.$transaction(async (tx) => {
    // Idempotency guard: only update if still IN_PROGRESS.
    // Prevents double-payout when webhook and polling fire concurrently.
    const updated = await tx.matchmakingMatch.updateMany({
      where: { id: targetMatch.id, status: 'IN_PROGRESS' },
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
          matchId: targetMatch.id,
        },
      })
    }
  })

  if (!didResolve) {
    console.log('[FACEIT Webhook] Match already resolved — idempotency guard triggered, skipping')
    return false
  }

  const io = getSocketServer()
  for (const p of targetMatch.participants) {
    io.to(`matchmaking:${p.userId}`).emit('matchmaking:match_completed', {
      matchId: targetMatch.id,
      winnerTeam,
      coinsWon: p.team === winnerTeam ? perWinner : 0,
      faceitMatchId,
    })
  }

  return true
}

// ── FACEIT match started handler ──────────────────────────────────────────────

async function handleFaceitMatchOngoing(payload: any): Promise<boolean> {
  const faceitMatchId: string = payload.payload?.id
  if (!faceitMatchId) return false

  // Extract player IDs same as in resolveFromFaceitWebhook
  const teamsRaw = payload.payload?.teams
  let allFaceitPlayerIds: string[] = []

  const extractId = (p: any): string => p.id ?? p.player_id ?? ''
  if (Array.isArray(teamsRaw)) {
    allFaceitPlayerIds = [
      ...(teamsRaw[0]?.roster ?? []).map(extractId),
      ...(teamsRaw[1]?.roster ?? []).map(extractId),
    ].filter(Boolean)
  } else if (teamsRaw && typeof teamsRaw === 'object') {
    const keys = Object.keys(teamsRaw)
    for (const k of keys) {
      allFaceitPlayerIds.push(...(teamsRaw[k]?.roster ?? []).map(extractId).filter(Boolean))
    }
  }

  console.log('[FACEIT Ongoing] faceitMatchId:', faceitMatchId, '— players:', allFaceitPlayerIds)

  if (allFaceitPlayerIds.length === 0) return false

  // Find matching DB users
  const users = await prisma.user.findMany({
    where: { faceitId: { in: allFaceitPlayerIds } },
    select: { id: true },
  })
  const userIds = users.map(u => u.id)
  if (userIds.length === 0) return false

  // Find the IN_PROGRESS matchmaking match
  const pending = await prisma.matchmakingMatch.findMany({
    where: { status: 'IN_PROGRESS', faceitStartedAt: null },
    include: { participants: { select: { userId: true } } },
    orderBy: { createdAt: 'desc' },
  })

  const target = pending.find(m => {
    const participantIds = m.participants.map(p => p.userId)
    return userIds.every(id => participantIds.includes(id))
  })

  if (!target) {
    console.log('[FACEIT Ongoing] No matching IN_PROGRESS match found')
    return false
  }

  // Mark as started
  await prisma.matchmakingMatch.update({
    where: { id: target.id },
    data: { faceitStartedAt: new Date(), faceitMatchId },
  })

  console.log('[FACEIT Ongoing] Marked match', target.id, 'as started — abandon button locked')

  // Notify participants to hide the abandon button
  const io = getSocketServer()
  for (const p of target.participants) {
    io.to(`matchmaking:${p.userId}`).emit('matchmaking:faceit_started', { matchId: target.id, faceitMatchId })
  }

  return true
}

