import { Router, Response } from 'express'
import { prisma } from '../lib/prisma'
import { requireAuth, AuthRequest } from '../middleware/auth'
import { faceitService } from '../services/faceit.service'

export const faceitRouter = Router()

// GET /api/faceit/teams/:teamId/members — devuelve los miembros de un equipo FACEIT (público)
faceitRouter.get('/teams/:teamId/members', async (req, res: Response) => {
  try {
    const team = await faceitService.getTeamById(req.params.teamId)
    if (!team) return res.json([])
    const members = (team.members ?? []).map((m: any) => ({
      playerId:    m.player_id  ?? null,
      nickname:    m.nickname   ?? null,
      avatar:      m.avatar     ?? null,
      faceitLevel: m.game_skill_level ?? m.skill_level ?? null,
    }))
    res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=300')
    res.json(members)
  } catch (err: any) {
    if (err?.response?.status === 404) return res.json([])
    console.error('[FACEIT] Error fetching team members:', err?.message)
    res.json([])
  }
})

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
