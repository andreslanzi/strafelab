import { Router, Response } from 'express'
import { prisma } from '../lib/prisma'
import { requireAuth, AuthRequest } from '../middleware/auth'
import { faceitService } from '../services/faceit.service'

export const faceitRouter = Router()

// GET /api/faceit/teams/:teamId/members — devuelve los miembros de un equipo FACEIT con nivel (público)
// /teams/{id} no incluye skill_level en los miembros, así que fetcheamos cada player individualmente.
faceitRouter.get('/teams/:teamId/members', async (req, res: Response) => {
  try {
    const team = await faceitService.getTeamById(req.params.teamId)
    if (!team) return res.json([])

    const members = await Promise.all(
      (team.members ?? []).map(async (m: any) => {
        const playerId = m.player_id ?? m.user_id ?? null
        let faceitLevel: number | null = m.game_skill_level ?? m.skill_level ?? null
        let avatar: string | null = m.avatar ?? null

        // The /teams endpoint doesn't include skill_level — fetch per player
        if (faceitLevel == null && playerId) {
          try {
            const player = await faceitService.getPlayerById(playerId)
            faceitLevel = player?.games?.cs2?.skill_level ?? null
            if (!avatar) avatar = player?.avatar ?? null
          } catch { /* skip if individual fetch fails */ }
        }

        return { playerId, nickname: m.nickname ?? null, avatar, faceitLevel }
      })
    )

    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600')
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
