import 'dotenv/config'
import express, { Request, Response, NextFunction } from 'express'
import session from 'express-session'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import { createServer } from 'http'
import path from 'path'
import { initSocket } from './socket'
import { authRouter } from './routes/auth'
import { usersRouter } from './routes/users'
import { tournamentsRouter } from './routes/tournaments'
import { draftRouter } from './routes/draft'
import { matchesRouter } from './routes/matches'
import { faceitRouter } from './routes/faceit'
import { matchmakingRouter } from './routes/matchmaking'
import { paymentsRouter } from './routes/payments'
import { marketplaceRouter } from './routes/marketplace'
import { skinDepositsRouter } from './routes/skin-deposits'
import { bankTransfersRouter } from './routes/bank-transfers'
import withdrawalsRouter from './routes/withdrawals'
import { statsRouter } from './routes/stats'
import { leaderboardRouter } from './routes/leaderboard'
import { leaderboardsRouter } from './routes/leaderboards'
import { prisma } from './lib/prisma'
import { startFaceitSyncJob } from './jobs/faceitSync'
import { startMatchmakingPollJob } from './jobs/matchmakingPoll'
import { startCheckInPurgeJob } from './jobs/checkInPurge'
import { startLobbyJob } from './jobs/lobbyJob'
import { startTournamentPollJob } from './jobs/tournamentPoll'
import { startSkinDepositsJob } from './jobs/skinDeposits'
import { startLeaderboardJob } from './jobs/leaderboardJob'
import { warmBulkPriceCache, scheduleBulkPriceRefresh } from './services/steam-market.service'

// Prevent the process from dying on unhandled async errors — log and keep running
process.on('unhandledRejection', (reason, promise) => {
  console.error('[unhandledRejection]', promise, 'reason:', reason)
})
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err)
})

const app = express()
const httpServer = createServer(app)
const isProd = process.env.NODE_ENV === 'production'

// Railway (and most PaaS) terminate TLS at the load balancer and forward
// requests over HTTP internally. Without this, req.protocol is always 'http'
// which breaks the OpenID return_to URL comparison (https vs http → 500).
app.set('trust proxy', 1)

// In dev, allow Vite dev server origin. In prod, same-origin so CORS is only
// needed if you ever move to a separate frontend domain.
if (!isProd) {
  app.use(cors({
    origin: process.env.CLIENT_URL || 'http://localhost:5173',
    credentials: true,
  }))
}

app.use(session({
  secret: process.env.JWT_SECRET || 'dev-secret',
  resave: true,
  saveUninitialized: true,
  cookie: {
    secure: isProd,
    sameSite: isProd ? 'lax' : false,
    maxAge: 5 * 60 * 1000, // 5 min — only needed for the OpenID handshake
  },
}))
app.use(express.json())
app.use(cookieParser())

// Health check — used by Railway and by the client to warm up the server
app.get('/health', (_req, res) => res.json({ ok: true }))

// Sitemap for completed official matches (SEO)
app.get('/sitemap-matches.xml', async (_req, res) => {
  try {
    const matches = await prisma.match.findMany({
      where: {
        status: 'COMPLETED',
        tournament: { isOfficial: true },
        playerStats: { some: {} },
      },
      select: { id: true, completedAt: true },
      orderBy: { completedAt: 'desc' },
      take: 5000,
    })
    const siteUrl = 'https://www.strafe-lab.com'
    const urls = matches
      .map(m => `<url><loc>${siteUrl}/matches/${m.id}</loc>${m.completedAt ? `<lastmod>${m.completedAt.toISOString()}</lastmod>` : ''}<changefreq>never</changefreq><priority>0.6</priority></url>`)
      .join('\n')
    res.setHeader('Content-Type', 'application/xml; charset=utf-8')
    res.setHeader('Cache-Control', 'public, max-age=3600')
    res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`)
  } catch (err) {
    console.error('Sitemap error', err)
    res.status(500).send('')
  }
})

// API Routes
app.use('/auth', authRouter)
app.use('/api/users', usersRouter)
app.use('/api/tournaments', tournamentsRouter)
app.use('/api/tournaments', draftRouter)
app.use('/api/matches', matchesRouter)
app.use('/api/faceit', faceitRouter)
app.use('/api/matchmaking', matchmakingRouter)
app.use('/api/payments', paymentsRouter)
app.use('/api/marketplace', marketplaceRouter)
app.use('/api/skin-deposits', skinDepositsRouter)
app.use('/api/bank-transfers', bankTransfersRouter)
app.use('/api/withdrawals', withdrawalsRouter)
app.use('/api/stats', statsRouter)
app.use('/api/leaderboard', leaderboardRouter)
app.use('/api/leaderboards', leaderboardsRouter)

// Serve React build in production
if (isProd) {
  const clientDist = path.join(__dirname, '../../client/dist')
  app.use(express.static(clientDist, { maxAge: '1y', immutable: true, index: false }))

  // ── OG / social-preview middleware ────────────────────────────────────────
  // WhatsApp, Discord, Telegram, Twitter etc. are bots that don't run JS.
  // When they hit /tournaments/:id we return a minimal HTML page with the
  // correct Open Graph tags so the banner image appears in link previews.
  const BOT_UA = /whatsapp|discordbot|twitterbot|telegrambot|facebookexternalhit|facebookbot|slackbot|linkedinbot|applebot|googlebot|bingbot|ia_archiver|preview/i

  // Escape characters that would break the HTML attribute values
  const esc = (s: string) => s.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;')

  // Strip basic markdown so descriptions read cleanly in previews
  const stripMd = (s: string) =>
    s.replace(/^#{1,6}\s+/gm, '').replace(/\*{1,3}([^*]+)\*{1,3}/g, '$1')
     .replace(/_{1,2}([^_]+)_{1,2}/g, '$1').replace(/`([^`]+)`/g, '$1')
     .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\n+/g, ' ').trim()

  // Infer MIME type from image URL extension (default to jpeg for unknown)
  const inferMime = (url: string) => {
    const ext = url.split('?')[0].split('.').pop()?.toLowerCase()
    if (ext === 'png') return 'image/png'
    if (ext === 'webp') return 'image/webp'
    if (ext === 'gif') return 'image/gif'
    return 'image/jpeg'
  }

  app.get('/tournaments/:id', async (req, res, next) => {
    const ua = req.headers['user-agent'] ?? ''
    if (!BOT_UA.test(ua)) return next()

    try {
      const tournament = await prisma.tournament.findUnique({
        where: { id: req.params.id },
        select: { name: true, description: true, bannerImageUrl: true, entryFee: true, maxPlayers: true, status: true },
      })
      if (!tournament) return next()

      const siteUrl  = 'https://www.strafe-lab.com'
      const pageUrl  = `${siteUrl}/tournaments/${req.params.id}`
      const image    = tournament.bannerImageUrl ?? null
      const rawDesc  = tournament.description
        ? stripMd(tournament.description).slice(0, 200)
        : `Torneo ${tournament.entryFee > 0 ? `con entrada de ${tournament.entryFee.toLocaleString()} coins` : 'gratuito'}${tournament.maxPlayers ? ` · ${tournament.maxPlayers} jugadores` : ''} — StrafeLab`

      const title    = esc(tournament.name)
      const desc     = esc(rawDesc)
      const imgTags  = image ? `
<meta property="og:image"            content="${image}"/>
<meta property="og:image:secure_url" content="${image}"/>
<meta property="og:image:width"      content="1200"/>
<meta property="og:image:height"     content="630"/>
<meta property="og:image:type"       content="${inferMime(image)}"/>
<meta name="twitter:image"           content="${image}"/>` : ''

      res.setHeader('Cache-Control', 'public, max-age=60')
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.send(`<!DOCTYPE html>
<html prefix="og: https://ogp.me/ns#">
<head>
<meta charset="utf-8"/>
<title>${title} — StrafeLab</title>
<meta property="og:type"         content="website"/>
<meta property="og:site_name"    content="StrafeLab"/>
<meta property="og:url"          content="${pageUrl}"/>
<meta property="og:title"        content="${title}"/>
<meta property="og:description"  content="${desc}"/>${imgTags}
<meta name="twitter:card"        content="${image ? 'summary_large_image' : 'summary'}"/>
<meta name="twitter:title"       content="${title}"/>
<meta name="twitter:description" content="${desc}"/>
</head>
<body><a href="${pageUrl}">${title}</a></body>
</html>`)
    } catch {
      next()
    }
  })

  // ── OG / social-preview middleware for match pages ───────────────────────
  app.get('/matches/:matchId', async (req, res, next) => {
    const ua = req.headers['user-agent'] ?? ''
    if (!BOT_UA.test(ua)) return next()

    try {
      const match = await prisma.match.findUnique({
        where: { id: req.params.matchId },
        select: {
          id: true, phase: true, format: true, status: true,
          tournament: { select: { name: true, bannerImageUrl: true, isOfficial: true } },
          team1: { select: { name: true } },
          team2: { select: { name: true } },
          winner: { select: { name: true } },
          mapResults: { select: { rounds1: true, rounds2: true } },
          playerStats: { select: { id: true } },
        },
      })
      if (!match) return next()

      const siteUrl = 'https://www.strafe-lab.com'
      const pageUrl = `${siteUrl}/matches/${match.id}`
      const image = match.tournament?.bannerImageUrl ?? null

      const t1 = match.team1?.name ?? 'Equipo 1'
      const t2 = match.team2?.name ?? 'Equipo 2'
      const title = esc(`${t1} vs ${t2} — ${match.tournament?.name ?? 'StrafeLab'}`)

      // Dynamic description
      let rawDesc: string
      if (match.status === 'COMPLETED' && match.winner) {
        const loser = match.winner.name === t1 ? t2 : t1
        const w1 = match.mapResults.filter(m => m.rounds1 > m.rounds2).length
        const w2 = match.mapResults.filter(m => m.rounds2 > m.rounds1).length
        const [ws, ls] = match.winner.name === t1 ? [w1, w2] : [w2, w1]
        rawDesc = `${match.winner.name} derrotó a ${loser} ${ws}–${ls} · ${match.format} · ${match.phase} — StrafeLab`
      } else {
        rawDesc = `${t1} vs ${t2} · ${match.format} · ${match.phase} — StrafeLab`
      }
      const desc = esc(rawDesc.slice(0, 200))

      // noindex for non-indexable matches
      const isIndexable = match.status === 'COMPLETED' &&
        match.playerStats.length >= 4 &&
        match.tournament?.isOfficial === true
      const robotsTag = isIndexable
        ? '<meta name="robots" content="index, follow"/>'
        : '<meta name="robots" content="noindex, nofollow"/>'

      const imgTags = image ? `
<meta property="og:image"            content="${image}"/>
<meta property="og:image:secure_url" content="${image}"/>
<meta property="og:image:width"      content="1200"/>
<meta property="og:image:height"     content="630"/>
<meta property="og:image:type"       content="${inferMime(image)}"/>
<meta name="twitter:image"           content="${image}"/>` : ''

      res.setHeader('Cache-Control', 'public, max-age=60')
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.send(`<!DOCTYPE html>
<html prefix="og: https://ogp.me/ns#">
<head>
<meta charset="utf-8"/>
<title>${title}</title>
${robotsTag}
<link rel="canonical" href="${pageUrl}"/>
<meta property="og:type"         content="website"/>
<meta property="og:site_name"    content="StrafeLab"/>
<meta property="og:url"          content="${pageUrl}"/>
<meta property="og:title"        content="${title}"/>
<meta property="og:description"  content="${desc}"/>${imgTags}
<meta name="twitter:card"        content="${image ? 'summary_large_image' : 'summary'}"/>
<meta name="twitter:title"       content="${title}"/>
<meta name="twitter:description" content="${desc}"/>
</head>
<body><a href="${pageUrl}">${title}</a></body>
</html>`)
    } catch {
      next()
    }
  })

  // index.html — never cache so users always get the latest deploy
  app.get('*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')
    res.sendFile(path.join(clientDist, 'index.html'))
  })
}

// Global error middleware — catches any unhandled errors thrown in route handlers
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[Express error]', err)
  if (!res.headersSent) {
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Socket.io
initSocket(httpServer)

// Cron jobs
startFaceitSyncJob()
startMatchmakingPollJob()
startCheckInPurgeJob()
startLobbyJob()
startTournamentPollJob()
startSkinDepositsJob()
startLeaderboardJob()

// Pre-warm Steam Market bulk price cache on startup + schedule 30-min refresh
warmBulkPriceCache()
scheduleBulkPriceRefresh()

/**
 * On startup, cancel any matches that were left in WAITING_ACCEPT state from a
 * previous server instance (crash, deploy restart, Railway cycling).
 * Players in those matches have already paid but their setTimeout accept-timer
 * is gone — they would be stuck unable to re-queue. We refund and cancel.
 */
async function cleanupStuckMatches() {
  const stuck = await prisma.matchmakingMatch.findMany({
    where: { status: 'WAITING_ACCEPT' },
    include: { participants: { select: { userId: true, coinsDeducted: true } } },
  })
  if (stuck.length === 0) return

  console.log(`[startup:cleanup] ${stuck.length} matchmaking match(es) stuck in WAITING_ACCEPT — cancelling & refunding`)

  for (const match of stuck) {
    try {
      await prisma.$transaction(async (tx) => {
        for (const p of match.participants) {
          // Only refund if coins were actually deducted for this participant
          if (!p.coinsDeducted) continue
          const refundAmount = match.entryFee

          const u = await tx.user.update({
            where: { id: p.userId },
            data: { coins: { increment: refundAmount } },
            select: { coins: true },
          })
          await tx.coinTransaction.create({
            data: {
              userId: p.userId,
              type: 'MATCH_REFUND',
              amount: refundAmount,
              balance: u.coins,
              description: 'Reembolso — partida cancelada por reinicio del servidor',
              matchId: match.id,
            },
          })
        }

        await tx.matchmakingMatch.update({ where: { id: match.id }, data: { status: 'CANCELLED' } })
      })
      console.log(`[startup:cleanup] Cancelled match ${match.id}, refunded ${match.participants.filter(p => p.coinsDeducted).length} player(s)`)
    } catch (err) {
      console.error(`[startup:cleanup] Failed to cleanup match ${match.id}:`, err)
    }
  }
}

const PORT = process.env.PORT || 3001
httpServer.listen(PORT, async () => {
  console.log(`Server running on port ${PORT}`)

  // Log masked DB URL and test the connection immediately
  const dbUrl = process.env.DATABASE_URL ?? '(not set)'
  try {
    const url = new URL(dbUrl)
    console.log(`DATABASE_URL host=${url.hostname} port=${url.port} db=${url.pathname} user=${url.username} pw_length=${url.password.length}`)
  } catch {
    console.log(`DATABASE_URL could not be parsed as URL — value starts with: ${dbUrl.slice(0, 30)}`)
  }

  try {
    await prisma.$connect()
    console.log('✅ Database connection OK')
    await cleanupStuckMatches()
  } catch (err: any) {
    console.error('❌ Database connection FAILED:', err?.message ?? err)
  }

  // Warn if FACEIT webhook secret is not configured — webhook validation will be skipped
  if (!process.env.FACEIT_HUB_WEBHOOK_SECRET) {
    const msg = '[⚠ CONFIG] FACEIT_HUB_WEBHOOK_SECRET is not set — FACEIT webhook requests will NOT be validated. Set this env var in production to prevent unauthorized result injection.'
    if (isProd) {
      console.error(msg)
    } else {
      console.warn(msg)
    }
  }
})
