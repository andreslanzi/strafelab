import { Router, Response } from 'express'
import { prisma } from '../lib/prisma'
import { requireAuth, requireAdmin, optionalAuth, AuthRequest } from '../middleware/auth'
import { faceitService } from '../services/faceit.service'

export const usersRouter = Router()

const VALID_ROLES = ['IGL', 'LURKER', 'ENTRY', 'SUPPORT', 'AWPER'] as const

// PUT /api/users/me — update primary/secondary role, tradeUrl, and billing info
usersRouter.put('/me', requireAuth, async (req: AuthRequest, res: Response) => {
  const { primaryRole, secondaryRole, tradeUrl, firstName, lastName, email, address, city, country, postalCode } = req.body

  if (primaryRole !== undefined && primaryRole !== null && !VALID_ROLES.includes(primaryRole)) {
    return res.status(400).json({ error: 'Rol primario inválido' })
  }
  if (secondaryRole !== undefined && secondaryRole !== null && !VALID_ROLES.includes(secondaryRole)) {
    return res.status(400).json({ error: 'Rol secundario inválido' })
  }
  if (primaryRole && secondaryRole && primaryRole === secondaryRole) {
    return res.status(400).json({ error: 'El rol primario y secundario deben ser distintos' })
  }

  // Validate tradeUrl if provided — trim first so leading/trailing spaces don't cause false negatives
  const trimmedTradeUrl = typeof tradeUrl === 'string' ? tradeUrl.trim() : tradeUrl
  if (trimmedTradeUrl !== undefined && trimmedTradeUrl !== null && trimmedTradeUrl !== '') {
    if (!trimmedTradeUrl.includes('steamcommunity.com/tradeoffer/new/')) {
      return res.status(400).json({ error: 'Trade URL inválida. Debe ser una URL de Steam Trade (https://steamcommunity.com/tradeoffer/new/...)' })
    }
  }

  const updateData: any = {}
  // Only overwrite roles when the field was explicitly sent in the request body.
  // If the caller only changed tradeUrl (or billing fields), roles must be left untouched.
  if (primaryRole !== undefined)   updateData.primaryRole   = primaryRole   ?? null
  if (secondaryRole !== undefined) updateData.secondaryRole = secondaryRole ?? null
  if (tradeUrl !== undefined) updateData.tradeUrl = trimmedTradeUrl || null

  // Billing / personal info fields (optional, trimmed)
  const billingFields = { firstName, lastName, email, address, city, country, postalCode }
  for (const [key, val] of Object.entries(billingFields)) {
    if (val !== undefined) {
      updateData[key] = typeof val === 'string' ? (val.trim() || null) : null
    }
  }

  const user = await prisma.user.update({
    where: { id: req.userId },
    data: updateData,
    include: { medals: true },
  })

  res.json(user)
})

usersRouter.get('/:steamId', optionalAuth, async (req: AuthRequest, res: Response) => {
  const user = await prisma.user.findUnique({
    where: { steamId: req.params.steamId },
    include: { medals: true },
  })

  if (!user) return res.status(404).json({ error: 'User not found' })

  // Only expose coins to the profile owner or admins
  const isSelf = req.userId === user.id
  const isAdmin = req.isAdmin ?? false
  if (!isSelf && !isAdmin) {
    const { coins, ...publicUser } = user as any
    return res.json(publicUser)
  }

  res.json(user)
})

// GET /api/users/:steamId/faceit-teams — public, returns FACEIT CS2 teams for any profile
usersRouter.get('/:steamId/faceit-teams', async (req, res: Response) => {
  const user = await prisma.user.findUnique({
    where: { steamId: req.params.steamId },
    select: { faceitId: true },
  })

  if (!user?.faceitId) return res.json([])

  try {
    const data  = await faceitService.getPlayerTeams(user.faceitId)
    const teams = (data?.items ?? []).map((t: any) => ({
      teamId: t.team_id,
      name:   t.name,
      avatar: t.avatar ?? null,
    }))
    res.json(teams)
  } catch (err: any) {
    if (err?.response?.status === 404) return res.json([])
    console.error('[FACEIT] Error fetching teams for', req.params.steamId, err?.message)
    res.json([])
  }
})

// GET /api/users/:steamId/map-stats — public, returns per-map stats from last 30 matches
usersRouter.get('/:steamId/map-stats', async (req, res: Response) => {
  const user = await prisma.user.findUnique({
    where: { steamId: req.params.steamId },
    select: { faceitId: true },
  })
  if (!user?.faceitId) return res.json([])
  try {
    const stats = await faceitService.getMapStats(user.faceitId)
    res.json(stats)
  } catch (err: any) {
    if (err?.response?.status === 404) return res.json([])
    console.error('[FACEIT] Error fetching map stats for', req.params.steamId, err?.message)
    res.json([])
  }
})

// POST /api/users/:steamId/force-sync [ADMIN] — force a full FACEIT sync for any user
usersRouter.post('/:steamId/force-sync', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const user = await prisma.user.findUnique({
    where: { steamId: req.params.steamId },
    select: { id: true, steamId: true },
  })
  if (!user) return res.status(404).json({ error: 'User not found' })

  const status = await faceitService.forceSyncPlayer(user.steamId, user.id)
  res.json({ ok: true, status })
})

// PATCH /api/users/:id/organizer [ADMIN] — grant or revoke tournament organizer access
usersRouter.patch('/:id/organizer', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { canOrganize } = req.body as { canOrganize: boolean }
  if (typeof canOrganize !== 'boolean') {
    return res.status(400).json({ error: 'canOrganize must be a boolean' })
  }
  const user = await prisma.user.update({
    where: { id: req.params.id },
    data: { canOrganize },
    select: { id: true, steamUsername: true, canOrganize: true },
  })
  res.json(user)
})

// PATCH /api/users/:id/faceit-nickname [ADMIN]
// Resolves the given nickname via FACEIT API and stores both faceitId + faceitNickname.
// This ensures the permanent player UUID is also updated, so verification works correctly.
usersRouter.patch('/:id/faceit-nickname', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { faceitNickname } = req.body as { faceitNickname?: string }

  if (typeof faceitNickname !== 'string') {
    return res.status(400).json({ error: 'faceitNickname requerido' })
  }

  const trimmed = faceitNickname.trim()

  // If clearing the nickname, just null both fields
  if (!trimmed) {
    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: { faceitNickname: null, faceitId: null },
      select: { id: true, steamUsername: true, faceitNickname: true, faceitId: true },
    })
    return res.json(user)
  }

  // Look up the player by nickname to get their permanent FACEIT ID
  let faceitPlayer: { player_id: string; nickname: string } | null
  try {
    faceitPlayer = await faceitService.getPlayerByNickname(trimmed)
  } catch {
    return res.status(502).json({ error: 'No se pudo conectar con FACEIT. Intentá de nuevo.' })
  }

  if (!faceitPlayer) {
    return res.status(404).json({ error: `No se encontró el jugador "${trimmed}" en FACEIT.` })
  }

  const user = await prisma.user.update({
    where: { id: req.params.id },
    data: {
      faceitNickname: faceitPlayer.nickname, // use canonical casing from API
      faceitId: faceitPlayer.player_id,
    },
    select: { id: true, steamUsername: true, faceitNickname: true, faceitId: true },
  })

  res.json(user)
})

// GET /api/users/admin/search?q=... [ADMIN] — search users by username, FACEIT nick, or Steam ID
usersRouter.get('/admin/search', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const q = String(req.query.q ?? '').trim()
  if (!q || q.length < 2) return res.json([])

  const users = await prisma.user.findMany({
    where: {
      OR: [
        { steamUsername:   { contains: q, mode: 'insensitive' } },
        { faceitNickname:  { contains: q, mode: 'insensitive' } },
        { steamId:         { contains: q, mode: 'insensitive' } },
      ],
    },
    select: {
      id: true,
      steamId: true,
      steamUsername: true,
      steamAvatar: true,
      faceitNickname: true,
      faceitLevel: true,
      faceitElo: true,
      canOrganize: true,
      createdAt: true,
    },
    orderBy: { steamUsername: 'asc' },
    take: 15,
  })
  res.json(users)
})

// GET /api/users/admin/metrics [ADMIN] — platform user metrics
usersRouter.get('/admin/metrics', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  const now = new Date()
  // Argentina = UTC-3 — shift now to ART, floor to midnight, shift back to UTC
  const ART_OFFSET_MS = 3 * 60 * 60 * 1000
  const nowART = new Date(now.getTime() - ART_OFFSET_MS)
  const midnightART = new Date(Date.UTC(nowART.getUTCFullYear(), nowART.getUTCMonth(), nowART.getUTCDate()))
  const startOfToday = new Date(midnightART.getTime() + ART_OFFSET_MS) // back to UTC
  const ago7d  = new Date(now.getTime() - 7  * 24 * 60 * 60 * 1000)
  const ago30d = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)

  const [total, today, last7d, last30d] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { createdAt: { gte: startOfToday } } }),
    prisma.user.count({ where: { createdAt: { gte: ago7d } } }),
    prisma.user.count({ where: { createdAt: { gte: ago30d } } }),
  ])

  res.json({ total, today, last7d, last30d })
})

// POST /api/users/sync-all [ADMIN] — kick off a full FACEIT sync for every user that has a faceitId
// Runs fire-and-forget; responds immediately with how many users will be synced.
usersRouter.post('/sync-all', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  const users = await prisma.user.findMany({
    where: { faceitId: { not: null } },
    select: { id: true, steamId: true },
  })
  res.json({ ok: true, queued: users.length })
  // Run sequentially in background with a delay between each user to avoid FACEIT rate limits
  ;(async () => {
    let ok = 0, err = 0
    for (const u of users) {
      try {
        await faceitService.forceSyncPlayer(u.steamId, u.id)
        ok++
      } catch {
        err++
      }
      // 800ms between users → ~96 users takes ~77s but avoids rate limiting
      await new Promise(r => setTimeout(r, 800))
    }
    console.log(`[sync-all] done — ${ok} ok, ${err} errors out of ${users.length} users`)
  })()
})

usersRouter.post('/me/sync-faceit', requireAuth, async (req: AuthRequest, res: Response) => {
  const user = await prisma.user.findUnique({ where: { id: req.userId } })
  if (!user) return res.status(404).json({ error: 'User not found' })

  // Manual sync: enforce 5-minute cooldown (shorter than auto-sync's 1h)
  if (user.lastFaceitSync) {
    const diff = Date.now() - new Date(user.lastFaceitSync).getTime()
    if (diff < 5 * 60 * 1000) {
      const secondsLeft = Math.ceil((5 * 60 * 1000 - diff) / 1000)
      return res.status(429).json({ error: `Esperá ${secondsLeft} segundos antes de sincronizar de nuevo` })
    }
  }

  // Force sync bypasses the auto-sync throttle
  const syncResult = await faceitService.forceSyncPlayer(user.steamId, user.id)

  const updated = await prisma.user.findUnique({
    where: { id: req.userId },
    include: { medals: true },
  })

  // Tell the client whether FACEIT was actually found so it can show a useful message
  res.json({ ...updated, _faceitSyncStatus: syncResult })
})

// GET /api/users/by-faceit/:faceitPlayerId — resolve FACEIT UUID → platform user (public)
usersRouter.get('/by-faceit/:faceitPlayerId', async (req, res: Response) => {
  const user = await prisma.user.findFirst({
    where: { faceitId: req.params.faceitPlayerId },
    select: {
      steamId: true,
      steamUsername: true,
      steamAvatar: true,
      faceitNickname: true,
      faceitLevel: true,
    },
  })
  if (!user) return res.status(404).json({ error: 'User not found' })
  res.json(user)
})
