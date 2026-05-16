import { Router, Request, Response } from 'express'
import passport from 'passport'
import { Strategy as SteamStrategy } from 'passport-steam'
import jwt from 'jsonwebtoken'
import axios from 'axios'
import { prisma } from '../lib/prisma'
import { faceitService } from '../services/faceit.service'
import { requireAuth, AuthRequest } from '../middleware/auth'
import { sendAlert } from '../lib/alert'

async function fetchSteamCreatedAt(steamId: string): Promise<Date | null> {
  try {
    const { data } = await axios.get(
      `https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/`,
      { params: { key: process.env.STEAM_API_KEY, steamids: steamId }, timeout: 5000 }
    )
    const timecreated = data?.response?.players?.[0]?.timecreated
    return timecreated ? new Date(timecreated * 1000) : null
  } catch {
    return null
  }
}

export const authRouter = Router()

const missingVars = ['STEAM_RETURN_URL', 'STEAM_REALM', 'STEAM_API_KEY'].filter(k => !process.env[k])
if (missingVars.length > 0) {
  throw new Error(`Missing required environment variables: ${missingVars.join(', ')}`)
}

passport.use(new SteamStrategy(
  {
    returnURL: process.env.STEAM_RETURN_URL!,
    realm: process.env.STEAM_REALM!,
    apiKey: process.env.STEAM_API_KEY!,
    // stateless: don't rely on in-memory session for OpenID association.
    // Required on Railway/serverless where the container can restart between
    // the initial /auth/steam redirect and the /auth/steam/return callback.
    stateless: true,
  },
  async (_identifier: string, profile: any, done: (err: Error | null, user?: any) => void) => {
    try {
      const steamId = profile.id
      const steamUsername = profile.displayName
      const steamAvatar = profile.photos?.[2]?.value || profile.photos?.[0]?.value || null

      let user = await prisma.user.findUnique({ where: { steamId } })

      if (!user) {
        const steamCreatedAt = await fetchSteamCreatedAt(steamId)
        user = await prisma.user.create({
          data: { steamId, steamUsername, steamAvatar, steamCreatedAt },
        })
        sendAlert('info', 'Nuevo usuario registrado', `**${steamUsername}** se unió a StrafeLab por primera vez.`, [
          { name: 'Steam ID', value: steamId, inline: true },
          { name: 'Perfil', value: `[Ver en Steam](https://steamcommunity.com/profiles/${steamId})`, inline: true },
        ])
      } else {
        const needsAge = !user.steamCreatedAt
        const steamCreatedAt = needsAge ? await fetchSteamCreatedAt(steamId) : undefined
        user = await prisma.user.update({
          where: { steamId },
          data: { steamUsername, steamAvatar, ...(steamCreatedAt ? { steamCreatedAt } : {}) },
        })
      }

      // Sync FACEIT data on every login (force=true bypasses the 1h throttle)
      faceitService.forceSyncPlayer(steamId, user.id).catch(console.error)

      done(null, user)
    } catch (err) {
      done(err as Error)
    }
  }
))

passport.serializeUser((user: any, done) => done(null, user))
passport.deserializeUser((user: any, done) => done(null, user))

authRouter.use(passport.initialize())

authRouter.get('/steam', passport.authenticate('steam', { session: false }))

authRouter.get('/steam/return', (req: Request, res: Response, next) => {
  const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173'

  passport.authenticate('steam', { session: false }, (err: any, user: any) => {
    try {
      if (err) {
        console.error('[auth/steam/return] passport error:', err)
        sendAlert('error', 'Login de Steam fallido', `\`\`\`${String(err)}\`\`\``, [
          { name: 'Ruta', value: '/auth/steam/return', inline: true },
          { name: 'Acción', value: 'Verificar `STEAM_API_KEY` en Railway', inline: true },
        ])
        return res.redirect(clientUrl + '?login_error=1')
      }
      if (!user) {
        console.warn('[auth/steam/return] no user returned (auth failed silently)')
        sendAlert('warn', 'Login de Steam sin usuario', 'Passport autenticó pero no devolvió usuario. Posible fallo de OpenID silencioso.')
        return res.redirect(clientUrl + '?login_error=1')
      }

      const secret = process.env.JWT_SECRET
      if (!secret) {
        console.error('[auth/steam/return] JWT_SECRET is not set!')
        sendAlert('error', 'JWT_SECRET no configurado', 'El servidor no puede generar tokens de sesión. Configurar `JWT_SECRET` en Railway de inmediato.')
        return res.redirect(clientUrl + '?login_error=1')
      }

      const token = jwt.sign(
        { userId: user.id, steamId: user.steamId },
        secret,
        { expiresIn: '15d' }
      )

      res.cookie('token', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 15 * 24 * 60 * 60 * 1000,
      })

      console.log(`[auth/steam/return] login OK — userId=${user.id} steam=${user.steamId}`)
      res.redirect(clientUrl)
    } catch (callbackErr) {
      console.error('[auth/steam/return] unexpected error:', callbackErr)
      if (!res.headersSent) res.redirect(clientUrl + '?login_error=1')
    }
  })(req, res, next)
})

// Test alert — admin only, call once to verify Discord webhook is wired up
authRouter.post('/test-alert', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.isAdmin) return res.status(403).json({ error: 'Forbidden' })
  await sendAlert('error', 'Test de alertas', 'Si ves este mensaje, las alertas de Discord están funcionando correctamente. 🎉', [
    { name: 'Env', value: process.env.NODE_ENV || 'unknown', inline: true },
    { name: 'Webhook', value: process.env.DISCORD_ALERT_WEBHOOK ? 'configurado ✅' : 'NO configurado ❌', inline: true },
  ])
  res.json({ ok: true, webhookConfigured: !!process.env.DISCORD_ALERT_WEBHOOK })
})

authRouter.post('/logout', (_req: Request, res: Response) => {
  res.clearCookie('token')
  res.json({ ok: true })
})

authRouter.get('/me', requireAuth, async (req: AuthRequest, res: Response) => {
  const user = await prisma.user.findUnique({
    where: { id: req.userId },
    include: { medals: true },
  })

  if (!user) return res.status(404).json({ error: 'User not found' })

  let platformWalletBalance: number | null = null
  if (req.isAdmin) {
    const wallet = await prisma.platformWallet.findUnique({ where: { id: 'main' } })
    platformWalletBalance = wallet?.balance ?? 0
  }

  res.json({
    ...user,
    isAdmin: req.isAdmin,
    ...(req.isAdmin ? { platformWalletBalance } : {}),
  })
})

// Check FACEIT hub membership in real-time and persist the result
authRouter.post('/check-hub', requireAuth, async (req: AuthRequest, res: Response) => {
  let user = await prisma.user.findUnique({ where: { id: req.userId }, select: { id: true, steamId: true, faceitId: true } })
  if (!user) return res.status(404).json({ error: 'User not found' })

  // If faceitId is missing, attempt a live sync now — the user may have linked
  // their FACEIT account since their last login and just needs a fresh sync.
  if (!user.faceitId) {
    await faceitService.forceSyncPlayer(user.steamId, user.id).catch(() => {})
    user = await prisma.user.findUnique({ where: { id: req.userId }, select: { id: true, steamId: true, faceitId: true } }) ?? user
  }

  if (!user.faceitId) {
    // Still no FACEIT account found — nothing we can do
    return res.json({ faceitHubMember: false, error: 'no_faceit_account' })
  }

  const member = await faceitService.isHubMember(user.faceitId)
  if (member !== null) {
    await prisma.user.update({ where: { id: req.userId! }, data: { faceitHubMember: member } })
  }
  res.json({ faceitHubMember: member ?? false })
})

// Force re-sync FACEIT data and return the raw faceitStats keys for debugging
authRouter.post('/sync-faceit', requireAuth, async (req: AuthRequest, res: Response) => {
  const user = await prisma.user.findUnique({ where: { id: req.userId } })
  if (!user) return res.status(404).json({ error: 'User not found' })

  await faceitService.forceSyncPlayer(user.steamId, user.id)

  const updated = await prisma.user.findUnique({ where: { id: req.userId } })
  const stats = updated?.faceitStats as Record<string, unknown> | null

  res.json({
    ok: true,
    faceitStatsKeys: stats ? Object.keys(stats) : [],
    faceitStats: stats,
    kd: updated?.kd,
    winRate: updated?.winRate,
    hsPercent: updated?.hsPercent,
    adr: updated?.adr,
  })
})
