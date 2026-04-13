import { Router, Response } from 'express'
import { prisma } from '../lib/prisma'
import { requireAuth, AuthRequest } from '../middleware/auth'
import { faceitService } from '../services/faceit.service'

export const usersRouter = Router()

const VALID_ROLES = ['IGL', 'LURKER', 'ENTRY', 'SUPPORT', 'AWPER'] as const

// PUT /api/users/me — update primary/secondary role
usersRouter.put('/me', requireAuth, async (req: AuthRequest, res: Response) => {
  const { primaryRole, secondaryRole } = req.body

  if (primaryRole !== undefined && primaryRole !== null && !VALID_ROLES.includes(primaryRole)) {
    return res.status(400).json({ error: 'Rol primario inválido' })
  }
  if (secondaryRole !== undefined && secondaryRole !== null && !VALID_ROLES.includes(secondaryRole)) {
    return res.status(400).json({ error: 'Rol secundario inválido' })
  }
  if (primaryRole && secondaryRole && primaryRole === secondaryRole) {
    return res.status(400).json({ error: 'El rol primario y secundario deben ser distintos' })
  }

  const user = await prisma.user.update({
    where: { id: req.userId },
    data: {
      primaryRole: primaryRole ?? null,
      secondaryRole: secondaryRole ?? null,
    },
    include: { medals: true },
  })

  res.json(user)
})

usersRouter.get('/:steamId', async (req, res: Response) => {
  const user = await prisma.user.findUnique({
    where: { steamId: req.params.steamId },
    include: { medals: true },
  })

  if (!user) return res.status(404).json({ error: 'User not found' })

  res.json(user)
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
  await faceitService.forceSyncPlayer(user.steamId, user.id)

  const updated = await prisma.user.findUnique({
    where: { id: req.userId },
    include: { medals: true },
  })

  res.json(updated)
})
