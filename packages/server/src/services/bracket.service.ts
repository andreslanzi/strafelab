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

  if (tournament.type === 'SWISS') {
    await generateSwissBracket(tournament, teams)
  } else if (tournament.type === 'GROUP_STAGE') {
    if (!zoneConfigs || zoneConfigs.length === 0) {
      throw new Error('zoneConfigs requerido para GROUP_STAGE')
    }
    const totalConfigured = zoneConfigs.reduce((s, z) => s + z.teams, 0)
    if (totalConfigured !== teams.length) {
      throw new Error(`La suma de equipos por zona (${totalConfigured}) no coincide con el total de equipos (${teams.length})`)
    }
    await generateGroupStageBracket(tournament, teams, zoneConfigs)
  } else if ((tournament.type as string) === 'DOUBLE_ELIMINATION') {
    await generateDoubleEliminationBracket(tournament, shuffle(teams))
  } else {
    await generateEliminationFromPool(tournament, shuffle(teams), 0)
  }
}

async function generateGroupStageBracket(tournament: Tournament, teams: any[], zoneConfigs: ZoneConfig[]) {
  const nZones = zoneConfigs.length

  // ── Snake seeding ──────────────────────────────────────────────────────────
  // Seeded teams (seed != null) are distributed using the snake pattern so that
  // the strongest teams never end up in the same group.
  // e.g. 3 zones, seeds 1-6:  1→A  2→B  3→C  4→C  5→B  6→A
  // Unseeded teams are shuffled randomly and fill remaining slots.
  const seeded   = [...teams].filter(t => t.seed != null).sort((a, b) => a.seed - b.seed)
  const unseeded = shuffle(teams.filter(t => t.seed == null))

  // Build per-zone team lists via snake allocation
  const zoneBuckets: (typeof teams)[] = Array.from({ length: nZones }, () => [])
  let dir = 1   // 1 = left→right, -1 = right→left
  let zi  = 0
  for (const team of [...seeded, ...unseeded]) {
    zoneBuckets[zi].push(team)
    if (zi === nZones - 1 && dir === 1)  dir = -1
    else if (zi === 0    && dir === -1) dir =  1
    else zi += dir
  }
  // ──────────────────────────────────────────────────────────────────────────

  const format = ((tournament.formatGroupStage ?? 'BO1') as MatchFormat)
  let matchOrder = 0

  for (let z = 0; z < nZones; z++) {
    const cfg       = zoneConfigs[z]
    const zoneTeams = zoneBuckets[z]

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

/**
 * Adjusts a globally-seeded teams array so that no first-round playoff matchup
 * contains two teams from the same zone.
 *
 * Pairs are (0, n-1), (1, n-2), ... — i.e. best seed vs worst seed.
 * When a conflict is detected, we scan inward from the weak end and swap
 * with the first team that is NOT from the same zone as the strong seed.
 * Only the "weak half" is touched, preserving the top seeds' positions.
 *
 * If no valid swap exists for a pair (all remaining are same zone), the pair
 * is left as-is — the constraint simply cannot be satisfied in that edge case.
 */
function avoidSameZonePairs<T extends { zoneId?: string | null }>(teams: T[]): T[] {
  const n = teams.length
  const result = [...teams]

  for (let i = 0; i < Math.floor(n / 2); i++) {
    const j = n - 1 - i
    if (!result[i].zoneId || result[i].zoneId !== result[j].zoneId) continue

    // Conflict: seed i+1 and seed n-i are from the same zone.
    // Scan from j-1 inward to find the closest different-zone swap candidate.
    for (let k = j - 1; k > i; k--) {
      if (result[k].zoneId !== result[i].zoneId) {
        ;[result[j], result[k]] = [result[k], result[j]]
        break
      }
    }
  }

  return result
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
    teamsInOrder = avoidSameZonePairs(allAdvancing.map(s => s.team))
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
export async function generateEliminationFromPool(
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

// ── Swiss system ──────────────────────────────────────────────────────────────

interface SwissTeamRecord {
  teamId: string
  teamNumber: number
  name: string | null
  elo: number
  wins: number
  losses: number
  status: 'ONGOING' | 'ADVANCED' | 'ELIMINATED'
}

/** Compute W/L/status for every team in a Swiss tournament from existing match results. */
export async function getSwissTeamStats(tournamentId: string): Promise<SwissTeamRecord[]> {
  const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId } })
  if (!tournament) return []

  const teams = await prisma.draftTeam.findMany({
    where: { tournamentId },
    include: { captain: { select: { faceitElo: true } } },
  })

  const matches = await prisma.match.findMany({
    where: { tournamentId, phase: 'SWISS', status: 'COMPLETED' },
  })

  return teams.map(team => {
    const teamMatches = matches.filter(m => m.team1Id === team.id || m.team2Id === team.id)
    const wins = teamMatches.filter(m => m.winnerId === team.id).length
    const losses = teamMatches.length - wins

    let status: 'ONGOING' | 'ADVANCED' | 'ELIMINATED'
    if (wins >= tournament.swissWinsToAdvance) status = 'ADVANCED'
    else if (losses >= tournament.swissLossesToEliminate) status = 'ELIMINATED'
    else status = 'ONGOING'

    return {
      teamId: team.id,
      teamNumber: team.teamNumber,
      name: team.name,
      elo: team.captain.faceitElo ?? 1000,
      wins,
      losses,
      status,
    }
  })
}

/** Returns true when every team is either ADVANCED or ELIMINATED. */
function isSwissComplete(stats: SwissTeamRecord[]): boolean {
  return stats.every(s => s.status !== 'ONGOING')
}

/** Pair teams within a single W:L bucket, avoiding rematches. ELO-sorted then fold-paired. */
function pairBucket(
  teams: SwissTeamRecord[],
  allMatches: { team1Id: string; team2Id: string }[],
): [string, string][] {
  const sorted = [...teams].sort((a, b) => b.elo - a.elo)
  const used = new Set<string>()
  const pairs: [string, string][] = []

  for (let i = 0; i < sorted.length; i++) {
    if (used.has(sorted[i].teamId)) continue
    for (let j = i + 1; j < sorted.length; j++) {
      if (used.has(sorted[j].teamId)) continue
      const played = allMatches.some(
        m =>
          (m.team1Id === sorted[i].teamId && m.team2Id === sorted[j].teamId) ||
          (m.team1Id === sorted[j].teamId && m.team2Id === sorted[i].teamId),
      )
      if (!played) {
        pairs.push([sorted[i].teamId, sorted[j].teamId])
        used.add(sorted[i].teamId)
        used.add(sorted[j].teamId)
        break
      }
    }
  }

  // Teams left without a partner (odd bucket) get bubbled up — handled in generateNextSwissRound
  return pairs
}

/**
 * A match is "deciding" when at least one of the two teams is one result away from
 * advancing (wins === winsToAdvance-1) OR from being eliminated (losses === lossesToEliminate-1).
 * Deciding matches use swissFormatDeciding (e.g. BO3); regular ones use swissFormatRegular (e.g. BO1).
 */
function pickSwissFormat(
  t1: SwissTeamRecord,
  t2: SwissTeamRecord,
  tournament: { swissWinsToAdvance: number; swissLossesToEliminate: number; swissFormatRegular: string; swissFormatDeciding: string },
): MatchFormat {
  const deciding =
    t1.wins === tournament.swissWinsToAdvance - 1 ||
    t1.losses === tournament.swissLossesToEliminate - 1 ||
    t2.wins === tournament.swissWinsToAdvance - 1 ||
    t2.losses === tournament.swissLossesToEliminate - 1
  return (deciding ? tournament.swissFormatDeciding : tournament.swissFormatRegular) as MatchFormat
}

/** Generate round 1 of a Swiss tournament: consecutive pairs from shuffled teams. */
async function generateSwissBracket(tournament: Tournament, teams: any[]): Promise<void> {
  const shuffled = shuffle(teams)
  // Round 1: all teams are at 0:0 — never deciding on round 1
  const format: MatchFormat = (tournament.swissFormatRegular as MatchFormat) ?? 'BO1'
  let matchOrder = 0

  for (let i = 0; i + 1 < shuffled.length; i += 2) {
    await prisma.match.create({
      data: {
        tournamentId: tournament.id,
        phase: 'SWISS',
        team1Id: shuffled[i].id,
        team2Id: shuffled[i + 1].id,
        format,
        swissRound: 1,
        matchOrder: matchOrder++,
      },
    })
  }

  await prisma.tournament.update({
    where: { id: tournament.id },
    data: { swissCurrentRound: 1 },
  })
}

/** Generate the next Swiss round after the current one is fully complete. */
export async function generateNextSwissRound(tournament: Tournament): Promise<void> {
  const teamStats = await getSwissTeamStats(tournament.id)
  if (isSwissComplete(teamStats)) return

  const ongoingTeams = teamStats.filter(s => s.status === 'ONGOING')

  // Group ONGOING teams by their W:L bucket
  const buckets = new Map<string, SwissTeamRecord[]>()
  for (const team of ongoingTeams) {
    const key = `${team.wins}:${team.losses}`
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key)!.push(team)
  }

  const allMatches = await prisma.match.findMany({
    where: { tournamentId: tournament.id, phase: 'SWISS' },
    select: { team1Id: true, team2Id: true },
  })

  const nextRound = tournament.swissCurrentRound + 1
  let matchOrder = nextRound * 100

  // Build lookup map so we can call pickSwissFormat() per pair
  const statsByTeamId = new Map(teamStats.map(s => [s.teamId, s]))

  // Collect unpaired teams for bubble resolution
  const unpaired: SwissTeamRecord[] = []

  // Sort bucket keys so higher-win buckets are processed first
  const sortedKeys = [...buckets.keys()].sort((a, b) => {
    const [aw] = a.split(':').map(Number)
    const [bw] = b.split(':').map(Number)
    return bw - aw
  })

  for (const key of sortedKeys) {
    const teams = buckets.get(key)!
    const pairs = pairBucket(teams, allMatches as { team1Id: string; team2Id: string }[])

    for (const [t1Id, t2Id] of pairs) {
      const t1 = statsByTeamId.get(t1Id)!
      const t2 = statsByTeamId.get(t2Id)!
      const fmt = pickSwissFormat(t1, t2, tournament)
      await prisma.match.create({
        data: {
          tournamentId: tournament.id,
          phase: 'SWISS',
          team1Id: t1Id,
          team2Id: t2Id,
          format: fmt,
          swissRound: nextRound,
          matchOrder: matchOrder++,
        },
      })
    }

    // Find unpaired team (odd bucket)
    const pairedIds = new Set(pairs.flat())
    const leftover = teams.filter(t => !pairedIds.has(t.teamId))
    unpaired.push(...leftover)
  }

  // Bubble: pair leftover teams with each other (cross-bucket, rematch-avoided as best effort)
  for (let i = 0; i + 1 < unpaired.length; i += 2) {
    const t1 = unpaired[i]
    const t2 = unpaired[i + 1]
    const fmt = pickSwissFormat(t1, t2, tournament)
    await prisma.match.create({
      data: {
        tournamentId: tournament.id,
        phase: 'SWISS',
        team1Id: t1.teamId,
        team2Id: t2.teamId,
        format: fmt,
        swissRound: nextRound,
        matchOrder: matchOrder++,
      },
    })
  }

  await prisma.tournament.update({
    where: { id: tournament.id },
    data: { swissCurrentRound: nextRound },
  })
}

/**
 * Seed and generate direct-elimination playoffs from all ADVANCED Swiss teams.
 * Seeding: fewer losses = better seed; within same losses, higher ELO = better.
 * Uses the same bracketSeedOrder logic as other brackets (seed 1 vs last, etc.).
 */
async function generateSwissPlayoffs(tournament: Tournament): Promise<void> {
  // Idempotency guard — don't create twice
  const existingPlayoff = await prisma.match.findFirst({
    where: { tournamentId: tournament.id, phase: { in: ['ELIMINATION', 'SEMI_FINAL', 'FINAL'] } },
  })
  if (existingPlayoff) return

  const teamStats = await getSwissTeamStats(tournament.id)
  const advancedStats = teamStats.filter(s => s.status === 'ADVANCED')
  if (advancedStats.length < 2) return

  // Seed: fewer losses = better; same losses → higher ELO wins
  const sorted = [...advancedStats].sort((a, b) => a.losses - b.losses || b.elo - a.elo)

  // Fetch full DraftTeam objects (generateEliminationFromPool needs them)
  const allTeams = await prisma.draftTeam.findMany({
    where: { id: { in: sorted.map(s => s.teamId) } },
  })
  const teamMap = new Map(allTeams.map(t => [t.id, t]))
  const seededTeams = sorted.map(s => teamMap.get(s.teamId)).filter(Boolean)

  await generateEliminationFromPool(tournament, seededTeams, 1000)
}

/** Check if Swiss round is complete and trigger next round (or playoffs) if so. */
export async function tryGenerateNextSwissRound(tournamentId: string): Promise<void> {
  const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId } })
  if (!tournament || tournament.type !== 'SWISS') return

  const currentRoundMatches = await prisma.match.findMany({
    where: { tournamentId, phase: 'SWISS', swissRound: tournament.swissCurrentRound },
  })

  const allDone = currentRoundMatches.length > 0 && currentRoundMatches.every(m => m.status === 'COMPLETED')
  if (!allDone) return

  const teamStats = await getSwissTeamStats(tournamentId)
  if (isSwissComplete(teamStats)) {
    // All teams decided — seed ADVANCED teams and generate the playoff bracket
    await generateSwissPlayoffs(tournament)
    return
  }

  await generateNextSwissRound(tournament)
}

// ── Double Elimination ────────────────────────────────────────────────────────

// Helper: raw SQL update for DE routing fields (avoids Prisma type errors before regenerate)
async function setDeRouting(matchId: string, winnerNextId: string | null, loserNextId: string | null): Promise<void> {
  await prisma.$executeRawUnsafe(
    `UPDATE "Match" SET "winnerNextMatchId" = $1, "loserNextMatchId" = $2 WHERE "id" = $3`,
    winnerNextId,
    loserNextId,
    matchId,
  )
}

// Helper: fetch a DE match including new routing fields via raw query
async function getDeMatch(matchId: string): Promise<any | null> {
  const rows = await prisma.$queryRawUnsafe<any[]>(
    `SELECT "id", "tournamentId", "phase", "team1Id", "team2Id", "status", "winnerId",
            "matchOrder", "bracketRound", "winnerNextMatchId", "loserNextMatchId"
     FROM "Match" WHERE "id" = $1`,
    matchId,
  )
  return rows[0] ?? null
}

// Helper: find source matches pointing to a given matchId
async function getDeSourceMatches(tournamentId: string, matchId: string): Promise<any[]> {
  return prisma.$queryRawUnsafe<any[]>(
    `SELECT "id", "status", "winnerId", "team1Id", "team2Id", "phase", "winnerNextMatchId", "loserNextMatchId"
     FROM "Match"
     WHERE "tournamentId" = $1
       AND ("winnerNextMatchId" = $2 OR "loserNextMatchId" = $2)`,
    tournamentId,
    matchId,
  )
}

/**
 * Generate a full Double Elimination bracket.
 *
 * matchOrder encoding:
 *   UB round r (1-indexed), slot s:  10000 + r*100 + s
 *   LB round r (1-indexed), slot s:  20000 + r*100 + s
 *   Grand Final:                     90000
 *
 * bracketRound field = round number (1-indexed), same scheme for UB and LB.
 */
export async function generateDoubleEliminationBracket(
  tournament: { id: string; formatSemiFinal: MatchFormat; formatFinal: MatchFormat; formatElimination: MatchFormat | null },
  teams: any[],
): Promise<void> {
  const n = teams.length
  if (n < 2) throw new Error('Need at least 2 teams')

  // P = next power of 2 >= n
  let P = 1
  while (P < n) P *= 2
  const R = Math.log2(P) // number of UB rounds

  const format: MatchFormat = tournament.formatElimination ?? tournament.formatSemiFinal

  // ── 1. Seed teams ─────────────────────────────────────────────────────────
  const seedOrder = bracketSeedOrder(n) // 1-indexed, length = P (includes byes as indices > n)

  // ── 2. Create UBR1 matches ────────────────────────────────────────────────
  // ubMatches[r][s] = match at UB round r (1-indexed), slot s (0-indexed)
  const ubMatches: any[][] = Array.from({ length: R + 1 }, () => [])
  const ubR1Count = P / 2

  // Prisma match.create doesn't accept null for team1Id/team2Id before migrate+generate.
  // Use raw INSERT for DE matches to bypass generated type checks.
  async function createDeMatch(opts: {
    tournamentId: string
    phase: string
    team1Id: string | null
    team2Id: string | null
    format: string
    status: string
    winnerId?: string | null
    completedAt?: Date | null
    matchOrder: number
    bracketRound: number
  }): Promise<{ id: string; team1Id: string | null; team2Id: string | null; phase: string }> {
    const id = require('crypto').randomUUID()
    await prisma.$executeRawUnsafe(
      `INSERT INTO "Match" ("id","tournamentId","phase","team1Id","team2Id","format","status","winnerId","completedAt","matchOrder","bracketRound","demoUrls")
       VALUES ($1,$2,$3::\"MatchPhase\",$4,$5,$6::\"MatchFormat\",$7::\"MatchStatus\",$8,$9,$10,$11,$12::text[])`,
      id,
      opts.tournamentId,
      opts.phase,
      opts.team1Id ?? null,
      opts.team2Id ?? null,
      opts.format,
      opts.status,
      opts.winnerId ?? null,
      opts.completedAt ?? null,
      opts.matchOrder,
      opts.bracketRound,
      '{}',
    )
    return { id, team1Id: opts.team1Id, team2Id: opts.team2Id, phase: opts.phase }
  }

  for (let s = 0; s < ubR1Count; s++) {
    const seed1 = seedOrder[s * 2]
    const seed2 = seedOrder[s * 2 + 1]
    const team1 = seed1 <= n ? teams[seed1 - 1] : null
    const team2 = seed2 <= n ? teams[seed2 - 1] : null

    const isByeMatch = !team1 || !team2
    const advancingTeam = team1 ?? team2

    let match: any
    if (isByeMatch) {
      match = await createDeMatch({
        tournamentId: tournament.id,
        phase: 'UPPER',
        team1Id: advancingTeam!.id,
        team2Id: advancingTeam!.id,
        format,
        status: 'COMPLETED',
        winnerId: advancingTeam!.id,
        completedAt: new Date(),
        matchOrder: 10000 + 1 * 100 + s,
        bracketRound: 1,
      })
    } else {
      match = await createDeMatch({
        tournamentId: tournament.id,
        phase: 'UPPER',
        team1Id: team1.id,
        team2Id: team2.id,
        format,
        status: 'PENDING',
        matchOrder: 10000 + 1 * 100 + s,
        bracketRound: 1,
      })
    }
    ubMatches[1].push(match)
  }

  // ── 3. Create UBR2 through UBF as shells ──────────────────────────────────
  for (let r = 2; r <= R; r++) {
    const count = P / Math.pow(2, r)
    for (let s = 0; s < count; s++) {
      const match = await createDeMatch({
        tournamentId: tournament.id,
        phase: 'UPPER',
        team1Id: null,
        team2Id: null,
        format,
        status: 'PENDING',
        matchOrder: 10000 + r * 100 + s,
        bracketRound: r,
      })
      ubMatches[r].push(match)
    }
  }

  // ── 4. Create all LB rounds as shells ─────────────────────────────────────
  // LB has 2*(R-1) rounds
  // Slot count for LB round r:  floor(P / 2^(ceil(r/2) + 1))
  const lbRounds = 2 * (R - 1)
  const lbMatches: any[][] = Array.from({ length: lbRounds + 1 }, () => [])

  for (let r = 1; r <= lbRounds; r++) {
    const count = Math.floor(P / Math.pow(2, Math.ceil(r / 2) + 1))
    for (let s = 0; s < count; s++) {
      const match = await createDeMatch({
        tournamentId: tournament.id,
        phase: 'LOWER',
        team1Id: null,
        team2Id: null,
        format,
        status: 'PENDING',
        matchOrder: 20000 + r * 100 + s,
        bracketRound: r,
      })
      lbMatches[r].push(match)
    }
  }

  // ── 5. Create Grand Final shell ───────────────────────────────────────────
  const grandFinal = await createDeMatch({
    tournamentId: tournament.id,
    phase: 'GRAND_FINAL',
    team1Id: null,
    team2Id: null,
    format: tournament.formatFinal,
    status: 'PENDING',
    matchOrder: 90000,
    bracketRound: 1,
  })

  // ── 6. Link matches with routing fields ───────────────────────────────────

  // UBR1 routing
  for (let s = 0; s < ubMatches[1].length; s++) {
    const match = ubMatches[1][s]
    const winnerNext = R >= 2 ? ubMatches[2][Math.floor(s / 2)] : grandFinal
    const isByeMatch = match.team1Id !== null && match.team1Id === match.team2Id
    const loserNextId = isByeMatch ? null : (lbMatches[1].length > 0 ? (lbMatches[1][Math.floor(s / 2)]?.id ?? null) : null)

    await setDeRouting(match.id, winnerNext.id, loserNextId)
    // Store for auto-advance step
    ubMatches[1][s] = { ...match, winnerNextMatchId: winnerNext.id }
  }

  // UBR2 through UB Final routing
  for (let r = 2; r <= R; r++) {
    for (let s = 0; s < ubMatches[r].length; s++) {
      const match = ubMatches[r][s]
      const winnerNext = r < R ? ubMatches[r + 1][Math.floor(s / 2)] : grandFinal

      // UB round k losers → LB integration round 2*(k-1).
      // Cross the slot index (mirror) so top-half UB losers fall into the bottom-half
      // of the LB and vice-versa — this prevents immediate rematches between teams
      // that already played each other in the upper bracket.
      const lbIntegrationRound = 2 * (r - 1)
      let loserNext: any = null
      if (r < R && lbIntegrationRound <= lbRounds && lbMatches[lbIntegrationRound]?.length > 0) {
        const lbSlotCount = lbMatches[lbIntegrationRound].length
        const crossedSlot = lbSlotCount - 1 - s  // mirror: slot 0 → last, slot 1 → second-last…
        loserNext = lbMatches[lbIntegrationRound][crossedSlot] ?? lbMatches[lbIntegrationRound][s]
      } else if (r === R) {
        // UB Final loser → LB Final
        const lbf = lbMatches[lbRounds]
        if (lbf && lbf.length > 0) loserNext = lbf[0]
      }

      await setDeRouting(match.id, winnerNext.id, loserNext?.id ?? null)
    }
  }

  // LB rounds routing
  for (let r = 1; r <= lbRounds; r++) {
    for (let s = 0; s < lbMatches[r].length; s++) {
      const match = lbMatches[r][s]
      let winnerNextId: string | null

      if (r === lbRounds) {
        // LB Final winner goes to Grand Final
        winnerNextId = grandFinal.id
      } else if (r % 2 === 1) {
        // Odd LB round (self-play): winner → same slot in next round (even round)
        winnerNextId = lbMatches[r + 1][s]?.id ?? null
      } else {
        // Even LB round (integration): winner → next odd round, halved slot
        winnerNextId = lbMatches[r + 1][Math.floor(s / 2)]?.id ?? null
      }

      await setDeRouting(match.id, winnerNextId, null)
    }
  }

  // ── 7. Auto-advance UBR1 byes ─────────────────────────────────────────────
  for (const match of ubMatches[1]) {
    const isByeMatch = match.team1Id !== null && match.team1Id === match.team2Id
    if (isByeMatch && match.winnerNextMatchId) {
      await assignTeamToDeMatch(match.winnerNextMatchId, match.team1Id, tournament.id)
    }
  }
}

/**
 * Assign a team to the next available slot in a DE match.
 * Fills team1 first, then team2. Checks readiness after assignment.
 */
export async function assignTeamToDeMatch(
  matchId: string,
  teamId: string,
  tournamentId: string,
): Promise<void> {
  const match = await getDeMatch(matchId)
  if (!match) return
  if (match.status === 'COMPLETED') return

  if (match.team1Id === null) {
    await prisma.$executeRawUnsafe(`UPDATE "Match" SET "team1Id" = $1 WHERE "id" = $2`, teamId, matchId)
  } else if (match.team2Id === null) {
    await prisma.$executeRawUnsafe(`UPDATE "Match" SET "team2Id" = $1 WHERE "id" = $2`, teamId, matchId)
  } else {
    // Both slots already filled
    return
  }

  await checkDeMatchReadiness(matchId, tournamentId)
}

/**
 * Check if a DE match is ready to play (both teams assigned).
 * Auto-completes bye situations; emits socket event when match is ready.
 */
export async function checkDeMatchReadiness(matchId: string, tournamentId: string): Promise<void> {
  const { getSocketServer } = await import('../socket')
  const match = await getDeMatch(matchId)
  if (!match || match.status === 'COMPLETED') return

  if (match.team1Id !== null && match.team2Id !== null) {
    if (match.team1Id === match.team2Id) {
      // Both byes merged — auto-complete as bye
      await prisma.match.update({
        where: { id: matchId },
        data: { status: 'COMPLETED', winnerId: match.team1Id, completedAt: new Date() },
      })
      if (match.winnerNextMatchId) {
        await assignTeamToDeMatch(match.winnerNextMatchId, match.team1Id, tournamentId)
      }
    } else {
      // Match is ready — notify via socket
      const io = getSocketServer()
      io.to(`tournament:${tournamentId}`).emit('match:result_updated', { matchId, winnerId: '' })
    }
    return
  }

  // Only 1 team is set — check if all source matches are done
  const sourceMatches = await getDeSourceMatches(tournamentId, matchId)

  if (sourceMatches.length === 0) return

  const allCompleted = sourceMatches.every((m: any) => m.status === 'COMPLETED')
  if (!allCompleted) return

  // All source matches done but only 1 team → auto-complete as a bye advance
  const teamId = match.team1Id ?? match.team2Id
  if (!teamId) return

  await prisma.match.update({
    where: { id: matchId },
    data: { status: 'COMPLETED', winnerId: teamId, completedAt: new Date() },
  })
  if (match.winnerNextMatchId) {
    await assignTeamToDeMatch(match.winnerNextMatchId, teamId, tournamentId)
  }
}

