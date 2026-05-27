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

    // Collect all FACEIT player IDs first, then bulk-lookup in our DB
    const playerIds = (team.members ?? [])
      .map((m: any) => m.id ?? m.player_id ?? m.user_id ?? null)
      .filter(Boolean) as string[]

    const dbUsers = playerIds.length > 0
      ? await prisma.user.findMany({
          where: { faceitId: { in: playerIds } },
          select: {
            faceitId: true, steamId: true, steamUsername: true, steamAvatar: true,
            faceitLevel: true, faceitElo: true, faceitRanking: true,
          },
        })
      : []
    const dbByFaceitId = new Map(dbUsers.map(u => [u.faceitId!, u]))

    const members = await Promise.all(
      (team.members ?? []).map(async (m: any) => {
        // Team endpoint returns member id as "id" (not "player_id" / "user_id")
        const playerId: string | null = m.id ?? m.player_id ?? m.user_id ?? null
        const nickname: string | null = m.nickname ?? null

        // The team response already includes games.cs2.skill_level + avatar
        const teamLevel: number | null  = m.games?.cs2?.skill_level ?? null
        const teamAvatar: string | null = m.avatar ?? null

        // ── 1. Player is in our DB — use stored data, no extra API call ──
        const dbUser = playerId ? dbByFaceitId.get(playerId) : undefined
        if (dbUser) {
          return {
            playerId,
            nickname,
            avatar:        dbUser.steamAvatar ?? teamAvatar,
            faceitLevel:   dbUser.faceitLevel  ?? teamLevel,
            faceitElo:     dbUser.faceitElo    ?? null,
            faceitRanking: dbUser.faceitRanking ?? null,
            steamId:       dbUser.steamId,
            steamUsername: dbUser.steamUsername,
            steamAvatar:   dbUser.steamAvatar,
          }
        }

        // ── 2. Player is NOT in our DB ──
        // Team response has skill_level but NOT faceit_elo.
        // For level-10 players we need their individual profile to get elo + region (for ranking check).
        let faceitElo: number | null    = null
        let faceitRanking: number | null = null
        let region: string | null       = null

        if (playerId && teamLevel === 10) {
          try {
            const player = await faceitService.getPlayerById(playerId)
            if (player) {
              faceitElo = player.games?.cs2?.faceit_elo ?? null
              region    = player.games?.cs2?.region     ?? null
            }
          } catch { /* skip if FACEIT API fails */ }

          // Check ranking only if we got elo >= 2000
          if (region && faceitElo != null && faceitElo >= 2000) {
            try {
              const ranking = await faceitService.getPlayerRanking(playerId, region)
              if (ranking != null && ranking <= 1000) faceitRanking = ranking
            } catch { /* skip ranking fetch failures */ }
          }
        }

        return {
          playerId,
          nickname,
          avatar:        teamAvatar,
          faceitLevel:   teamLevel,
          faceitElo,
          faceitRanking,
          steamId:       null,
          steamUsername: null,
          steamAvatar:   null,
        }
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
