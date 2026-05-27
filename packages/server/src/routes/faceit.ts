import { Router, Response } from 'express'
import { prisma } from '../lib/prisma'
import { requireAuth, AuthRequest } from '../middleware/auth'
import { faceitService } from '../services/faceit.service'

export const faceitRouter = Router()

// GET /api/faceit/teams/:teamId/members
// Single consistent path: DB for what we have, FACEIT API only for lvl-10 ELO gaps.
faceitRouter.get('/teams/:teamId/members', async (req, res: Response) => {
  try {
    const team = await faceitService.getTeamById(req.params.teamId)
    if (!team) return res.json([])

    // Bulk DB lookup — one query for all members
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
        // Team endpoint uses "id" as the FACEIT player UUID
        const playerId: string | null   = m.id ?? m.player_id ?? m.user_id ?? null
        const nickname: string | null   = m.nickname ?? null
        const teamAvatar: string | null = m.avatar || null          // "" → null
        const teamLevel: number | null  = m.games?.cs2?.skill_level ?? null

        // DB wins where present; team response fills gaps
        const dbUser      = playerId ? dbByFaceitId.get(playerId) : undefined
        let faceitLevel   = dbUser?.faceitLevel   ?? teamLevel
        let faceitElo     = dbUser?.faceitElo     ?? null
        let faceitRanking = dbUser?.faceitRanking ?? null
        let avatar        = (dbUser?.steamAvatar || teamAvatar) ?? null

        // ELO is never in the team response.
        // Fetch individual FACEIT profile when:
        //   a) level is 10 and ELO is still unknown (ELO matters at max level)
        //   b) level is completely unknown from team response (field missing for some members)
        const needIndividualFetch = playerId && (
          (faceitLevel === 10 && faceitElo == null) ||
          faceitLevel == null
        )
        if (needIndividualFetch) {
          try {
            const player = await faceitService.getPlayerById(playerId!)
            if (player) {
              if (faceitLevel == null) faceitLevel = player.games?.cs2?.skill_level ?? null
              if (faceitElo  == null) faceitElo   = player.games?.cs2?.faceit_elo  ?? null
              const region = player.games?.cs2?.region ?? null
              if (!avatar) avatar = player.avatar || null

              if (faceitRanking == null && region && faceitElo != null && faceitElo >= 2000) {
                try {
                  const ranking = await faceitService.getPlayerRanking(playerId!, region)
                  if (ranking != null && ranking <= 1000) faceitRanking = ranking
                } catch { /* skip */ }
              }
            }
          } catch { /* skip if FACEIT API fails */ }
        }

        return {
          playerId,
          nickname,
          avatar,
          faceitLevel,
          faceitElo,
          faceitRanking,
          steamId:       dbUser?.steamId       ?? null,
          steamUsername: dbUser?.steamUsername ?? null,
          steamAvatar:   dbUser?.steamAvatar   ?? null,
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
