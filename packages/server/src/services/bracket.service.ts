import { prisma } from '../lib/prisma'
import type { Tournament, MatchFormat } from '@prisma/client'

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export interface ZoneConfig {
  teams: number
  advancing: number
}

export async function generateBracket(tournament: Tournament, zoneConfigs?: ZoneConfig[]): Promise<void> {
  const teams = await prisma.draftTeam.findMany({
    where: { tournamentId: tournament.id },
    orderBy: { teamNumber: 'asc' },
  })

  if (teams.length < 2) throw new Error('Need at least 2 teams to generate bracket')

  if (tournament.type === 'GROUP_STAGE') {
    if (!zoneConfigs || zoneConfigs.length === 0) {
      throw new Error('zoneConfigs requerido para GROUP_STAGE')
    }
    const totalConfigured = zoneConfigs.reduce((s, z) => s + z.teams, 0)
    if (totalConfigured !== teams.length) {
      throw new Error(`La suma de equipos por zona (${totalConfigured}) no coincide con el total de equipos (${teams.length})`)
    }
    await generateGroupStageBracket(tournament, teams, zoneConfigs)
  } else {
    await generateDirectEliminationBracket(tournament, teams)
  }
}

async function generateGroupStageBracket(tournament: Tournament, teams: any[], zoneConfigs: ZoneConfig[]) {
  const shuffled = shuffle(teams)
  const format = tournament.formatGroupStage!
  let matchOrder = 0
  let teamIdx = 0

  for (let z = 0; z < zoneConfigs.length; z++) {
    const cfg = zoneConfigs[z]
    const zoneTeams = shuffled.slice(teamIdx, teamIdx + cfg.teams)
    teamIdx += cfg.teams

    // Create zone with its own teamsAdvancing
    const zone = await prisma.zone.create({
      data: {
        tournamentId: tournament.id,
        zoneNumber: z + 1,
        teamsAdvancing: cfg.advancing,
      },
    })

    // Assign teams to this zone
    await prisma.draftTeam.updateMany({
      where: { id: { in: zoneTeams.map((t: any) => t.id) } },
      data: { zoneId: zone.id },
    })

    // Round-robin: every pair plays once
    for (let i = 0; i < zoneTeams.length; i++) {
      for (let j = i + 1; j < zoneTeams.length; j++) {
        await prisma.match.create({
          data: {
            tournamentId: tournament.id,
            zoneId: zone.id,
            phase: 'GROUP',
            team1Id: zoneTeams[i].id,
            team2Id: zoneTeams[j].id,
            format,
            matchOrder: matchOrder++,
          },
        })
      }
    }
  }
  // Playoff matches (SEMI_FINAL, FINAL) will be created after group stage completes
}

async function generateDirectEliminationBracket(tournament: Tournament, teams: any[]) {
  const shuffled = shuffle(teams)
  const format = tournament.formatElimination ?? tournament.formatSemiFinal

  let matchOrder = 0
  let currentRoundTeams = shuffled
  let phase: 'ELIMINATION' | 'SEMI_FINAL' | 'FINAL' = 'ELIMINATION'

  // If we're at 4 teams, skip directly to semis; if 2 teams, directly to final
  while (currentRoundTeams.length > 1) {
    const nextRoundTeams: any[] = []

    // Determine phase label for this round
    if (currentRoundTeams.length === 4) phase = 'SEMI_FINAL'
    else if (currentRoundTeams.length === 2) phase = 'FINAL'
    else phase = 'ELIMINATION'

    const roundFormat: MatchFormat =
      phase === 'FINAL'
        ? tournament.formatFinal
        : phase === 'SEMI_FINAL'
          ? tournament.formatSemiFinal
          : format

    // Handle bye for odd number of teams
    if (currentRoundTeams.length % 2 !== 0) {
      nextRoundTeams.push(currentRoundTeams.pop()) // last team gets a bye
    }

    for (let i = 0; i < currentRoundTeams.length; i += 2) {
      await prisma.match.create({
        data: {
          tournamentId: tournament.id,
          phase,
          team1Id: currentRoundTeams[i].id,
          team2Id: currentRoundTeams[i + 1].id,
          format: roundFormat,
          matchOrder: matchOrder++,
        },
      })
      // Placeholder for winner to be filled after match completes
      nextRoundTeams.push(null)
    }

    currentRoundTeams = nextRoundTeams.filter(Boolean)
    if (currentRoundTeams.length === 0) break
  }
}

// Called after all group stage matches are done — creates playoff matches.
// orderedTeamIds: optional custom order from the frontend editor.
// Default: cross-seeding (1st of zone A vs 2nd of zone B, etc.)
export async function generatePlayoffMatches(tournamentId: string, orderedTeamIds?: string[]): Promise<void> {
  const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId } })
  if (!tournament || tournament.type !== 'GROUP_STAGE') return

  let teamsInOrder: any[]

  if (orderedTeamIds && orderedTeamIds.length >= 2) {
    // Use frontend-provided order
    const allTeams = await prisma.draftTeam.findMany({
      where: { id: { in: orderedTeamIds } },
    })
    const teamMap = new Map(allTeams.map(t => [t.id, t]))
    teamsInOrder = orderedTeamIds.map(id => teamMap.get(id)).filter(Boolean)
  } else {
    // Compute global seeding: rank ALL advancing teams across all zones by points → round diff
    const zones = await prisma.zone.findMany({
      where: { tournamentId },
      include: {
        teams: true,
        matches: { where: { status: 'COMPLETED' }, include: { mapResults: true } },
      },
      orderBy: { zoneNumber: 'asc' },
    })

    // Compute stats per team and collect only advancing teams from each zone
    const allAdvancing: { team: any; won: number; roundDiff: number; roundsFor: number }[] = []

    for (const zone of zones) {
      const standings = zone.teams.map(team => {
        let won = 0, roundsFor = 0, roundsAgainst = 0
        for (const match of zone.matches) {
          const isT1 = match.team1Id === team.id
          const isT2 = match.team2Id === team.id
          if (!isT1 && !isT2) continue
          if (match.winnerId === team.id) won++
          for (const map of match.mapResults) {
            roundsFor += isT1 ? map.rounds1 : map.rounds2
            roundsAgainst += isT1 ? map.rounds2 : map.rounds1
          }
        }
        return { team, won, roundDiff: roundsFor - roundsAgainst, roundsFor }
      })
      // Sort within zone to determine who advances
      standings.sort((a, b) => b.won - a.won || b.roundDiff - a.roundDiff || b.roundsFor - a.roundsFor)
      const teamsAdvancing = zone.teamsAdvancing ?? 1
      for (const s of standings.slice(0, teamsAdvancing)) {
        allAdvancing.push(s)
      }
    }

    // Global sort: best team across all zones first, worst last
    // Seeding order: [1st overall, 2nd overall, ..., Nth overall]
    // Pairing in generateEliminationFromPool: [0] vs [N-1], [1] vs [N-2], ...
    // → best team plays worst, 2nd best plays 2nd worst, etc.
    allAdvancing.sort((a, b) => b.won - a.won || b.roundDiff - a.roundDiff || b.roundsFor - a.roundsFor)
    teamsInOrder = allAdvancing.map(s => s.team)
  }

  if (teamsInOrder.length < 2) return
  await generateEliminationFromPool(tournament, teamsInOrder, 1000)
}

// Standard bracket seeding: returns 1-indexed seed positions in bracket match order.
// E.g. n=8 → [1,8,4,5,2,7,3,6]
// Adjacent pairs are the first-round matchups; grouping those pairs gives semi-final halves.
// This guarantees seeds 1 and 2 are always on opposite halves of the bracket.
function bracketSeedOrder(n: number): number[] {
  // Round up to the next power of 2
  let size = 1
  while (size < n) size *= 2

  let positions = [1]
  let current = 1
  while (current < size) {
    current *= 2
    const next: number[] = []
    for (const p of positions) {
      next.push(p)
      next.push(current + 1 - p)
    }
    positions = next
  }
  return positions
}

// Creates only the first round of the elimination bracket.
// Subsequent rounds (SEMI_FINAL, FINAL) are created dynamically by tryCreateSemifinals / tryCreateFinal
// as match results come in.
// Teams are in seed order (index 0 = best seed). Non-existing seeds become synthetic bye matches.
async function generateEliminationFromPool(
  tournament: { id: string; formatSemiFinal: MatchFormat; formatFinal: MatchFormat; formatElimination: MatchFormat | null },
  teams: any[],
  matchOrderStart: number,
): Promise<void> {
  const n = teams.length
  const seedOrder = bracketSeedOrder(n) // 1-indexed positions in bracket match order

  // Phase label is determined by the bracket size, not the number of real teams
  let size = 1
  while (size < n) size *= 2

  let phase: 'ELIMINATION' | 'SEMI_FINAL' | 'FINAL'
  if (size <= 2)      phase = 'FINAL'
  else if (size <= 4) phase = 'SEMI_FINAL'
  else                phase = 'ELIMINATION'

  const roundFormat: MatchFormat =
    phase === 'FINAL'      ? tournament.formatFinal
    : phase === 'SEMI_FINAL' ? tournament.formatSemiFinal
    : (tournament.formatElimination ?? tournament.formatSemiFinal)

  let matchOrder = matchOrderStart

  // Process adjacent pairs in bracket order
  for (let i = 0; i < seedOrder.length; i += 2) {
    const seed1 = seedOrder[i]     // 1-indexed
    const seed2 = seedOrder[i + 1] // 1-indexed
    const team1 = seed1 <= n ? teams[seed1 - 1] : null
    const team2 = seed2 <= n ? teams[seed2 - 1] : null

    if (!team1 && !team2) continue

    if (!team1 || !team2) {
      // One side has no opponent → synthetic bye (auto-completed)
      const advancing = (team1 ?? team2)!
      await prisma.match.create({
        data: {
          tournamentId: tournament.id,
          phase,
          team1Id: advancing.id,
          team2Id: advancing.id,
          format: roundFormat,
          status: 'COMPLETED',
          winnerId: advancing.id,
          completedAt: new Date(),
          matchOrder: matchOrder++,
        },
      })
    } else {
      await prisma.match.create({
        data: {
          tournamentId: tournament.id,
          phase,
          team1Id: team1.id,
          team2Id: team2.id,
          format: roundFormat,
          matchOrder: matchOrder++,
        },
      })
    }
  }
}
