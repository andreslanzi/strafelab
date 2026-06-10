import { Server } from 'socket.io'
import { Server as HttpServer } from 'http'
import jwt from 'jsonwebtoken'
import type { ServerToClientEvents, ClientToServerEvents, DraftState } from '@drxft/shared'
import { getDraftState, makePick, confirmTeam, unconfirmTeam } from '../services/draft.service'
import { makeMatchmakingPick, getMatchmakingDraftState } from '../services/matchmaking-draft.service'

// Short-lived cache for getDraftState — absorbs the burst of 40 simultaneous
// client:join events when the admin starts the draft. TTL: 4 seconds.
// Invalidated immediately after each successful pick so active picks always
// read and broadcast fully up-to-date state.
const JOIN_CACHE_TTL_MS = 4_000
const draftJoinCache = new Map<string, { state: DraftState; expiresAt: number }>()

async function getCachedDraftState(tournamentId: string): Promise<DraftState | null> {
  const cached = draftJoinCache.get(tournamentId)
  if (cached && cached.expiresAt > Date.now()) return cached.state
  const state = await getDraftState(tournamentId)
  if (state) draftJoinCache.set(tournamentId, { state, expiresAt: Date.now() + JOIN_CACHE_TTL_MS })
  return state
}

function invalidateDraftJoinCache(tournamentId: string) {
  draftJoinCache.delete(tournamentId)
}

let io: Server<ClientToServerEvents, ServerToClientEvents>

export function initSocket(httpServer: HttpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: process.env.CLIENT_URL || 'http://localhost:5173',
      credentials: true,
    },
  })

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token || socket.handshake.headers?.cookie
      ?.split(';')
      .find((c: string) => c.trim().startsWith('token='))
      ?.split('=')[1]

    if (!token) return next() // allow unauthenticated spectators

    try {
      const payload = jwt.verify(token, process.env.JWT_SECRET!) as { userId: string; steamId: string }
      socket.data.userId = payload.userId
      socket.data.steamId = payload.steamId
      socket.data.isAdmin = payload.steamId === process.env.ADMIN_STEAM_ID
    } catch {
      // invalid token — allow as spectator
    }

    next()
  })

  io.on('connection', (socket) => {
    // Auto-join matchmaking personal room for authenticated users
    if (socket.data.userId) {
      socket.join(`matchmaking:${socket.data.userId}`)
      // Global room so all users on the matchmaking page get lobby list updates
      socket.join('matchmaking:lobby_list')
    }

    socket.on('client:join', async (tournamentId) => {
      socket.join(`tournament:${tournamentId}`)

      // Use short-lived cache — absorbs the 40-connection burst when the draft starts
      // without hammering the DB with 160 concurrent queries.
      const state = await getCachedDraftState(tournamentId)
      if (state) socket.emit('draft:state', state)
    })

    // Join a leaderboard room to receive live point/rank updates.
    socket.on('leaderboard:join', (leaderboardId) => {
      socket.join(`leaderboard:${leaderboardId}`)
    })

    socket.on('client:confirm_team', async ({ tournamentId, teamId }) => {
      const { userId: socketUserId, isAdmin } = socket.data
      if (!socketUserId) return

      // Validate: must be captain of this team OR admin
      const { prisma } = await import('../lib/prisma')
      const team = await prisma.draftTeam.findFirst({
        where: { id: teamId, tournamentId },
      })
      if (!team) return
      if (!isAdmin && team.captainId !== socketUserId) return

      const confirmedTeams = confirmTeam(tournamentId, teamId)
      io.to(`tournament:${tournamentId}`).emit('draft:team_confirmed', { teamId, confirmedTeams })
    })

    socket.on('client:unconfirm_team', async ({ tournamentId, teamId }: { tournamentId: string; teamId: string }) => {
      const { isAdmin } = socket.data
      if (!isAdmin) return

      const confirmedTeams = unconfirmTeam(tournamentId, teamId)
      io.to(`tournament:${tournamentId}`).emit('draft:team_confirmed', { teamId, confirmedTeams })
    })

    // ── Matchmaking Draft 5v5 ─────────────────────────────────────────────────
    socket.on('matchmaking:draft:pick', async ({ matchId, pickedUserId }: { matchId: string; pickedUserId: string }) => {
      const { userId: captainId, isAdmin } = socket.data
      if (!captainId) return

      const result = makeMatchmakingPick(matchId, captainId, pickedUserId, isAdmin ?? false)
      if (!result.ok || !result.state) {
        // Send current state back to the captain so their UI stays in sync
        const current = getMatchmakingDraftState(matchId)
        if (current) socket.emit('matchmaking:draft:state', { matchId, state: current })
        return
      }

      const { state } = result

      const { prisma } = await import('../lib/prisma')

      if (state.complete) {
        // Draft complete → persist final team assignments to DB, then transition to IN_PROGRESS + deduct coins

        // Persist final team assignments
        for (const p of state.team1) {
          await prisma.matchmakingParticipant.update({
            where: { matchId_userId: { matchId, userId: p.userId } },
            data: { team: 1 },
          })
        }
        for (const p of state.team2) {
          await prisma.matchmakingParticipant.update({
            where: { matchId_userId: { matchId, userId: p.userId } },
            data: { team: 2 },
          })
        }

        // Fetch match for entryFee / participants
        const match = await prisma.matchmakingMatch.findUnique({
          where: { id: matchId },
          include: { participants: true },
        })
        if (!match) return

        // Emit final draft state to all participants
        for (const p of match.participants) {
          io.to(`matchmaking:${p.userId}`).emit('matchmaking:draft:state', { matchId, state })
        }

        let matchStarted = false
        await prisma.$transaction(async (tx) => {
          const transitioned = await tx.matchmakingMatch.updateMany({
            where: { id: matchId, status: 'IN_DRAFT' },
            data: { status: 'IN_PROGRESS' },
          })
          if (transitioned.count === 0) return

          matchStarted = true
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
                description: `Entrada a partida 5v5 Draft`,
                matchId,
              },
            })
          }
        })

        if (matchStarted) {
          for (const p of match.participants) {
            io.to(`matchmaking:${p.userId}`).emit('matchmaking:match_start', { matchId })
          }
        }
      } else {
        // Broadcast updated draft state to all participants
        const participants = await prisma.matchmakingParticipant.findMany({
          where: { matchId },
          select: { userId: true },
        })
        for (const p of participants) {
          io.to(`matchmaking:${p.userId}`).emit('matchmaking:draft:state', { matchId, state })
        }
      }
    })

    // ── Tournament Draft ──────────────────────────────────────────────────────
    socket.on('client:pick', async ({ tournamentId, userId }) => {
      const { userId: socketUserId, isAdmin } = socket.data

      if (!socketUserId) {
        // Unauthenticated spectator — send current state and bail
        const state = await getCachedDraftState(tournamentId)
        if (state) socket.emit('draft:state', state)
        return
      }

      // Find captain's team
      const { prisma } = await import('../lib/prisma')
      const team = await prisma.draftTeam.findFirst({
        where: { tournamentId, captainId: socketUserId },
      })

      // makePick is serialized per-tournament via a lock and returns the fresh
      // state after the write — no second getDraftState call needed.
      const result = await makePick(tournamentId, team?.id ?? '', userId, isAdmin ?? false)

      if (!result.ok) {
        // Send back the state included in the result (or fetch if not present)
        const state = result.state ?? await getDraftState(tournamentId)
        if (state) socket.emit('draft:state', state)
        return
      }

      const state = result.state
      if (!state) return

      // Invalidate the join cache so any late joiner gets fresh state
      invalidateDraftJoinCache(tournamentId)

      // Broadcast full state to all clients in the room
      io.to(`tournament:${tournamentId}`).emit('draft:state', state)

      if (state.status === 'COMPLETE') {
        io.to(`tournament:${tournamentId}`).emit('draft:complete', state.teams)
      }
    })
  })

  return io
}

export function getSocketServer() {
  return io
}
