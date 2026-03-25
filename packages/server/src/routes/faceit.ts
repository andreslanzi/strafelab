import { Router, Response } from 'express'
import { prisma } from '../lib/prisma'
import { requireAuth, AuthRequest } from '../middleware/auth'
import { faceitService } from '../services/faceit.service'

export const faceitRouter = Router()

// GET /api/faceit/my-teams — devuelve los equipos CS2 del usuario en FACEIT
faceitRouter.get('/my-teams', requireAuth, async (req: AuthRequest, res: Response) => {
  const user = await prisma.user.findUnique({
    where: { id: req.userId! },
    select: { faceitId: true },
  })

  if (!user?.faceitId) {
    return res.status(400).json({ error: 'No tenés cuenta de FACEIT vinculada' })
  }

  try {
    const data = await faceitService.getPlayerTeams(user.faceitId)
    // La API devuelve { items: [...] } con los equipos del jugador
    const teams = (data?.items ?? []).map((t: any) => ({
      teamId: t.team_id,
      name: t.name,
      avatar: t.avatar ?? null,
    }))
    res.json(teams)
  } catch (err: any) {
    if (err?.response?.status === 404) {
      return res.json([])
    }
    console.error('[FACEIT] Error fetching teams:', err?.message)
    res.status(500).json({ error: 'Error al obtener equipos de FACEIT' })
  }
})
