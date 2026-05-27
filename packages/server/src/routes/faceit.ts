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
        let faceitElo: number | null = null
        let faceitRanking: number | null = null
        let avatar: string | null = m.avatar ?? null
        let region: string | null = null

        // The /teams endpoint doesn't include skill_level — fetch per player
        if (playerId) {
          try {
            const player = await faceitService.getPlayerById(playerId)
            if (player) {
              if (faceitLevel == null) faceitLevel = player?.games?.cs2?.skill_level ?? null
              if (!avatar) avatar = player?.avatar ?? null
              faceitElo = player?.games?.cs2?.faceit_elo ?? null
              region = player?.games?.cs2?.region ?? null
            }
          } catch { /* skip if individual fetch fails */ }
        }

        // Only fetch ranking for high-elo players to reduce API calls
        if (playerId && region && faceitElo != null && faceitElo >= 2000) {
          try {
            const ranking = await faceitService.getPlayerRanking(playerId, region)
            if (ranking != null && ranking <= 1000) faceitRanking = ranking
          } catch { /* skip ranking fetch failures */ }
        }

        // Cross-reference our DB by faceitId to get steamId (for UserPopover)
        let steamId: string | null = null
        let steamUsername: string | null = null
        let steamAvatar: string | null = null
        if (playerId) {
          try {
            const dbUser = await prisma.user.findFirst({
              where: { faceitId: playerId },
              select: { steamId: true, steamUsername: true, steamAvatar: true },
            })
            if (dbUser) {
              steamId = dbUser.steamId
              steamUsername = dbUser.steamUsername
              steamAvatar = dbUser.steamAvatar
            }
          } catch { /* skip if DB lookup fails */ }
        }

        return { playerId, nickname: m.nickname ?? null, avatar, faceitLevel, faceitElo, faceitRanking, steamId, steamUsername, steamAvatar }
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
