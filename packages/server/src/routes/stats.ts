import { Router } from 'express'
import { prisma } from '../lib/prisma'

export const statsRouter = Router()

// GET /api/stats — public, no auth required
// Returns real platform stats shown on the landing page.
// - players:     total registered users
// - mapsPlayed:  tournament map results + completed matchmaking matches
//                (matchmaking doesn't store per-map records, so each completed match = 1 unit)
statsRouter.get('/', async (_req, res) => {
  const [players, tournamentMaps, matchmakingMatches, killsAgg, hsAgg] = await Promise.all([
    prisma.user.count(),
    prisma.mapResult.count(),
    prisma.matchmakingMatch.count({ where: { status: 'COMPLETED' } }),
    prisma.playerMatchStat.aggregate({ _sum: { kills: true } }),
    prisma.playerMatchStat.aggregate({ _sum: { headshots: true } }),
  ])

  res.json({
    players,
    mapsPlayed: tournamentMaps + matchmakingMatches,
    totalKills: killsAgg._sum.kills ?? 0,
    totalHeadshots: hsAgg._sum.headshots ?? 0,
  })
})
