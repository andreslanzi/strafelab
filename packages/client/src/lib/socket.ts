import { io } from 'socket.io-client'
import type { ServerToClientEvents, ClientToServerEvents } from '@drxft/shared'

export const socket = io('/', {
  withCredentials: true,
  autoConnect: false,
})

export type AppSocket = typeof socket
