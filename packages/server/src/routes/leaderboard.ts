import { Router, Request, Response } from 'express'
import { TournamentFormat } from '@prisma/client'
import { prisma } from '../lib/prisma'

export const leaderboardRouter = Router()

// GET /api/leaderboard/showcase — 6 real players with FACEIT data + stats for the landing draft modal
leaderboardRouter.get('/showcase', async (_req: Request, res: Response) => {
  try {
    // Grab up to 30 users with a FACEIT level, ordered by ELO desc
    const users = await prisma.user.findMany({
      where: { faceitLevel: { not: null }, faceitElo: { not: null } },
      orderBy: { faceitElo: 'desc' },
      take: 30,
      select: {
        id: true,
        steamUsername: true,
        steamAvatar: true,
        faceitNickname: true,
        faceitAvatar: true,
        faceitLevel: true,
        faceitElo: true,
        primaryRole: true,
      },
    })

    if (users.length === 0) return res.json([])

    // Aggregate stats from all matches (any tournament, any format)
    const userIds = users.map(u => u.id)
    const stats = await prisma.playerMatchStat.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true, kills: true, kd: true, hsPercent: true, adr: true },
    })

    // Aggregate per user
    const agg = new Map<string, { kdSum: number; hsSum: number; adrSum: number; killsSum: number; count: number }>()
    for (const s of stats) {
      if (!s.userId) continue
      const e = agg.get(s.userId) ?? { kdSum: 0, hsSum: 0, adrSum: 0, killsSum: 0, count: 0 }
      e.kdSum    += s.kd
      e.hsSum    += s.hsPercent
      e.adrSum   += s.adr
      e.killsSum += s.kills
      e.count    += 1
      agg.set(s.userId, e)
    }

    const result = users
      .map(u => {
        const a = agg.get(u.id)
        return {
          name:       u.faceitNickname ?? u.steamUsername,
          avatar:     u.faceitAvatar   ?? u.steamAvatar,
          level:      u.faceitLevel!,
          elo:        u.faceitElo!,
          role:       u.primaryRole ?? null,
          kills:      a && a.count > 0 ? Math.round(a.killsSum / a.count) : null,
          kd:         a && a.count > 0 ? Math.round(a.kdSum    / a.count * 100) / 100 : null,
          adr:        a && a.count > 0 ? Math.round(a.adrSum   / a.count * 10)  / 10  : null,
          hs:         a && a.count > 0 ? Math.round(a.hsSum    / a.count * 10)  / 10  : null,
        }
      })
      // Prefer players that have stats; among those, sort by elo desc
      .sort((a, b) => {
        const aHas = a.kd != null ? 1 : 0
        const bHas = b.kd != null ? 1 : 0
        if (aHas !== bHas) return bHas - aHas
        return b.elo - a.elo
      })
      .slice(0, 6)

    res.json(result)
  } catch (err) {
    console.error('Showcase error', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// GET /api/leaderboard?format=DRAFT|PREMADE|SOLO — stats for official completed tournaments
leaderboardRouter.get('/', async (req: Request, res: Response) => {
  const rawFormat = (req.query.format as string | undefined)?.toUpperCase()
  const allowedFormats: TournamentFormat[] = ['DRAFT', 'PREMADE', 'SOLO']
  const format = rawFormat && allowedFormats.includes(rawFormat as TournamentFormat)
    ? rawFormat as TournamentFormat
    : undefined

  try {
    // 1. All PlayerMatchStat from official completed tournaments, for registered users
    const stats = await prisma.playerMatchStat.findMany({
      where: {
        userId: { not: null },
        match: {
          tournament: {
            isOfficial: true,
            status: 'COMPLETED',
            ...(format ? { format } : {}),
          },
        },
      },
      select: {
        userId: true,
        kills: true,
        deaths: true,
        assists: true,
        headshots: true,
        hsPercent: true,
        kd: true,
        adr: true,
        matchId: true,
        match: {
          select: { tournamentId: true },
        },
        user: {
          select: {
            steamId: true,
            steamUsername: true,
            steamAvatar: true,
            faceitNickname: true,
            faceitLevel: true,
          },
        },
      },
    })

    // 2. Medals from official completed tournaments
    const medals = await prisma.medal.findMany({
      where: {
        // Filter by official completed tournaments via a nested query
        userId: { in: [...new Set(stats.map(s => s.userId as string))] },
      },
      select: { userId: true, placement: true, tournamentId: true },
    })

    // Only keep medals from official tournaments (we need to cross-reference)
    const officialTournamentIds = new Set(stats.map(s => s.match.tournamentId))
    const officialMedals = medals.filter(m => officialTournamentIds.has(m.tournamentId))

    // 3. Aggregate per user
    type Entry = {
      userId: string
      steamId: string | null
      steamUsername: string
      steamAvatar: string | null
      faceitNickname: string | null
      faceitLevel: number | null
      matchesPlayed: number
      tournamentsPlayed: number
      totalKills: number
      totalDeaths: number
      totalAssists: number
      totalHeadshots: number
      avgKD: number
      avgHSPct: number
      avgADR: number
      wins: number
      podiums: number
    }

    const map = new Map<string, {
      user: typeof stats[0]['user']
      userId: string
      kills: number; deaths: number; assists: number; headshots: number
      kdSum: number; hsSum: number; adrSum: number; count: number
      matches: Set<string>; tournaments: Set<string>
    }>()

    for (const s of stats) {
      if (!s.userId) continue
      const existing = map.get(s.userId)
      if (!existing) {
        map.set(s.userId, {
          user: s.user!,
          userId: s.userId,
          kills: s.kills,
          deaths: s.deaths,
          assists: s.assists,
          headshots: s.headshots,
          kdSum: s.kd,
          hsSum: s.hsPercent,
          adrSum: s.adr,
          count: 1,
          matches: new Set([s.matchId]),
          tournaments: new Set([s.match.tournamentId]),
        })
      } else {
        existing.kills     += s.kills
        existing.deaths    += s.deaths
        existing.assists   += s.assists
        existing.headshots += s.headshots
        existing.kdSum     += s.kd
        existing.hsSum     += s.hsPercent
        existing.adrSum    += s.adr
        existing.count     += 1
        existing.matches.add(s.matchId)
        existing.tournaments.add(s.match.tournamentId)
      }
    }

    // Medal counts per user
    const medalsByUser = new Map<string, { wins: number; podiums: number }>()
    for (const m of officialMedals) {
      const existing = medalsByUser.get(m.userId) ?? { wins: 0, podiums: 0 }
      if (m.placement === 1) existing.wins += 1
      if (m.placement <= 2) existing.podiums += 1
      medalsByUser.set(m.userId, existing)
    }

    // Build result array
    const entries: Entry[] = []
    for (const [userId, d] of map.entries()) {
      const m = medalsByUser.get(userId) ?? { wins: 0, podiums: 0 }
      entries.push({
        userId,
        steamId: d.user?.steamId ?? null,
        steamUsername: d.user?.steamUsername ?? 'Unknown',
        steamAvatar: d.user?.steamAvatar ?? null,
        faceitNickname: d.user?.faceitNickname ?? null,
        faceitLevel: d.user?.faceitLevel ?? null,
        matchesPlayed: d.matches.size,
        tournamentsPlayed: d.tournaments.size,
        totalKills: d.kills,
        totalDeaths: d.deaths,
        totalAssists: d.assists,
        totalHeadshots: d.headshots,
        avgKD:    d.count > 0 ? Math.round((d.kdSum  / d.count) * 100) / 100 : 0,
        avgHSPct: d.count > 0 ? Math.round((d.hsSum  / d.count) * 10)  / 10  : 0,
        avgADR:   d.count > 0 ? Math.round((d.adrSum / d.count) * 10)  / 10  : 0,
        wins:    m.wins,
        podiums: m.podiums,
      })
    }

    // Default sort: by total kills desc (frontend can re-sort)
    entries.sort((a, b) => b.totalKills - a.totalKills)

    // 4. Official tournaments summary for metadata
    const officialTournaments = await prisma.tournament.findMany({
      where: { isOfficial: true, status: 'COMPLETED', ...(format ? { format } : {}) },
      select: { id: true, name: true, completedAt: true, format: true },
      orderBy: { completedAt: 'desc' },
    })

    res.json({ players: entries, officialTournaments })
  } catch (err) {
    console.error('Leaderboard error', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})
