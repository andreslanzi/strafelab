import { Server } from 'socket.io'
import { Server as HttpServer } from 'http'
import jwt from 'jsonwebtoken'
import type { ServerToClientEvents, ClientToServerEvents } from '@drxft/shared'
import { getDraftState, makePick, confirmTeam, unconfirmTeam } from '../services/draft.service'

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

      // Send current draft state on join
      const state = await getDraftState(tournamentId)
      if (state) socket.emit('draft:state', state)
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

    socket.on('client:pick', async ({ tournamentId, userId }) => {
      const { userId: socketUserId, isAdmin } = socket.data

      if (!socketUserId) {
        socket.emit('draft:state', (await getDraftState(tournamentId))!)
        return
      }

      // Find captain's team
      const { prisma } = await import('../lib/prisma')
      const team = await prisma.draftTeam.findFirst({
        where: { tournamentId, captainId: socketUserId },
      })

      const result = await makePick(tournamentId, team?.id ?? '', userId, isAdmin ?? false)

      if (!result.ok) {
        // Send updated state back to the requesting socket
        const state = await getDraftState(tournamentId)
        if (state) socket.emit('draft:state', state)
        return
      }

      const state = await getDraftState(tournamentId)
      if (!state) return

      const pickedMember = state.teams.flatMap(t => t.members).find(m => m.userId === userId)
      const pickedTeam = state.teams.find(t => t.members.some(m => m.userId === userId))

      if (pickedMember && pickedTeam) {
        io.to(`tournament:${tournamentId}`).emit('draft:pick', {
          teamId: pickedTeam.id,
          user: pickedMember.user,
          pickOrder: pickedMember.pickOrder,
        })
      }

      if (state.status === 'COMPLETE') {
        io.to(`tournament:${tournamentId}`).emit('draft:complete', state.teams)
      } else {
        const nextTeamNumber = state.snakeOrder[state.currentPickIndex]
        const nextTeam = state.teams.find(t => t.teamNumber === nextTeamNumber)
        if (nextTeam) {
          io.to(`tournament:${tournamentId}`).emit('draft:turn_change', {
            teamId: nextTeam.id,
            captainId: nextTeam.captainId,
            pickIndex: state.currentPickIndex,
          })
        }
      }
    })
  })

  return io
}

export function getSocketServer() {
  return io
}
