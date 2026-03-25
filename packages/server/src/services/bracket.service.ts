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

// Called after all group stage matches are done — creates playoff matches
export async function generatePlayoffMatches(tournamentId: string): Promise<void> {
  const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId } })
  if (!tournament || tournament.type !== 'GROUP_STAGE') return

  const zones = await prisma.zone.findMany({
    where: { tournamentId },
    include: {
      teams: true,
      matches: { where: { status: 'COMPLETED' }, include: { mapResults: true } },
    },
  })

  const qualifiedTeams: any[] = []

  for (const zone of zones) {
    const teamsAdvancing = zone.teamsAdvancing ?? 1
    // Calculate standings per zone
    const standings = zone.teams.map(team => {
      let won = 0
      let roundsFor = 0
      let roundsAgainst = 0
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

    standings.sort((a, b) => b.won - a.won || b.roundDiff - a.roundDiff || b.roundsFor - a.roundsFor)
    qualifiedTeams.push(...standings.slice(0, teamsAdvancing).map(s => s.team))
  }

  // Generate semi-finals and final from qualified teams
  const shuffled = shuffle(qualifiedTeams)
  let matchOrder = 1000 // offset to come after group matches

  if (shuffled.length === 4) {
    // 2 semi-finals
    await prisma.match.createMany({
      data: [
        {
          tournamentId,
          phase: 'SEMI_FINAL',
          team1Id: shuffled[0].id,
          team2Id: shuffled[1].id,
          format: tournament.formatSemiFinal,
          matchOrder: matchOrder++,
        },
        {
          tournamentId,
          phase: 'SEMI_FINAL',
          team1Id: shuffled[2].id,
          team2Id: shuffled[3].id,
          format: tournament.formatSemiFinal,
          matchOrder: matchOrder++,
        },
      ],
    })
    // Final placeholder — teams assigned after semis complete
  } else if (shuffled.length === 2) {
    // Just a final
    await prisma.match.create({
      data: {
        tournamentId,
        phase: 'FINAL',
        team1Id: shuffled[0].id,
        team2Id: shuffled[1].id,
        format: tournament.formatFinal,
        matchOrder: matchOrder++,
      },
    })
  }
}
