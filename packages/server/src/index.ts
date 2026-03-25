import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import { createServer } from 'http'
import { initSocket } from './socket'
import { authRouter } from './routes/auth'
import { usersRouter } from './routes/users'
import { tournamentsRouter } from './routes/tournaments'
import { draftRouter } from './routes/draft'
import { matchesRouter } from './routes/matches'
import { faceitRouter } from './routes/faceit'
import { startFaceitSyncJob } from './jobs/faceitSync'

const app = express()
const httpServer = createServer(app)

app.use(cors({
  origin: process.env.CLIENT_URL || 'http://localhost:5173',
  credentials: true,
}))
app.use(express.json())
app.use(cookieParser())

// Routes
app.use('/auth', authRouter)
app.use('/api/users', usersRouter)
app.use('/api/tournaments', tournamentsRouter)
app.use('/api/tournaments', draftRouter)
app.use('/api/matches', matchesRouter)
app.use('/api/faceit', faceitRouter)

// Socket.io
initSocket(httpServer)

// Cron jobs
startFaceitSyncJob()

const PORT = process.env.PORT || 3001
httpServer.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`)
})
