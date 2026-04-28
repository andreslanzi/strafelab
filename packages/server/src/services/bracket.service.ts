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
  const n = shuffled.length
  const seedOrder = bracketSeedOrder(n) // 1-indexed, length = nextPow2(n)

  const format = tournament.formatElimination ?? tournament.formatSemiFinal
  let matchOrder = 0

  for (let i = 0; i < seedOrder.length; i += 2) {
    const t1 = seedOrder[i] <= n ? shuffled[seedOrder[i] - 1] : null
    const t2 = seedOrder[i + 1] <= n ? shuffled[seedOrder[i + 1] - 1] : null

    if (!t1 && !t2) continue

    if (!t1 || !t2) {
      // Synthetic bye match — auto-completed, winner advances to next round
      const advancing = (t1 ?? t2)!
      await prisma.match.create({
        data: {
          tournamentId: tournament.id,
          phase: 'ELIMINATION',
          bracketRound: 1,
          team1Id: advancing.id,
          team2Id: advancing.id,
          format,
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
          phase: 'ELIMINATION',
          bracketRound: 1,
          team1Id: t1.id,
          team2Id: t2.id,
          format,
          matchOrder: matchOrder++,
        },
      })
    }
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
    const pairs = pairBucket(teams, allMatches)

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

// ─────────────────────────────────────────────────────────────────────────────
// DOUBLE ELIMINATION BRACKET
// ─────────────────────────────────────────────────────────────────────────────
//
// Structure (N teams, N = power of 2):
//   Upper bracket: rounds 1..R where R = log2(N), standard seeding
//   Lower bracket: rounds 1..(2R-2), alternating:
//     - Odd rounds: pair lower survivors among themselves
//     - Even rounds: pair lower survivors with upper bracket losers
//   Grand Final: upper final winner vs lower final winner
//
// Teams are created lazily — a match is created only when both participants
// are known (same approach as single elimination).
// ─────────────────────────────────────────────────────────────────────────────

/** Generate the first round of the upper bracket for a double-elimination tournament. */
export async function generateDoubleEliminationFirstRound(
  tournament: { id: string; formatElimination: MatchFormat | null; formatSemiFinal: MatchFormat; formatFinal: MatchFormat },
  teams: any[],
): Promise<void> {
  const n = teams.length
  if (n < 2) return

  const seedOrder = bracketSeedOrder(n) // 1-indexed positions
  let size = 1
  while (size < n) size *= 2

  const format = tournament.formatElimination ?? tournament.formatSemiFinal

  // Map seed position → team (position 0-indexed → teams[i-1])
  const teamBySeed = (seed: number): any | null => {
    const idx = seed - 1
    return idx < n ? teams[idx] : null
  }

  let matchOrder = 0
  for (let i = 0; i < seedOrder.length; i += 2) {
    const t1 = teamBySeed(seedOrder[i])
    const t2 = teamBySeed(seedOrder[i + 1])
    if (!t1) continue
    if (!t2) {
      // Bye: t1 advances automatically to R2 of upper bracket
      await prisma.match.create({
        data: {
          tournamentId: tournament.id,
          phase: 'UPPER',
          bracketRound: 1,
          team1Id: t1.id,
          team2Id: t1.id,
          format,
          status: 'COMPLETED',
          winnerId: t1.id,
          completedAt: new Date(),
          matchOrder: matchOrder++,
        },
      })
      continue
    }
    await prisma.match.create({
      data: {
        tournamentId: tournament.id,
        phase: 'UPPER',
        bracketRound: 1,
        team1Id: t1.id,
        team2Id: t2.id,
        format,
        matchOrder: matchOrder++,
      },
    })
  }
}

/**
 * Called after any UPPER or LOWER bracket match result is saved.
 * Examines the full double-elimination state and creates whatever matches are ready.
 */
export async function tryAdvanceDoubleElimination(tournamentId: string): Promise<void> {
  const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId } })
  if (!tournament) return

  const allMatches = await prisma.match.findMany({
    where: { tournamentId, phase: { in: ['UPPER', 'LOWER', 'GRAND_FINAL'] } },
    orderBy: [{ bracketRound: 'asc' }, { matchOrder: 'asc' }],
  })

  const upper: DEMatch[] = allMatches.filter(m => m.phase === 'UPPER')
  const lower: DEMatch[] = allMatches.filter(m => m.phase === 'LOWER')
  const grandFinal = allMatches.find(m => m.phase === 'GRAND_FINAL')

  const upperByRound = groupByRound(upper)
  const lowerByRound = groupByRound(lower)

  const maxUpper = upperByRound.size ? Math.max(...upperByRound.keys()) : 0
  const maxLower = lowerByRound.size ? Math.max(...lowerByRound.keys()) : 0

  const done = (ms: typeof upper) => ms.every(m => m.status === 'COMPLETED' && m.winnerId)
  const loser = (m: typeof upper[0]) =>
    m.winnerId === m.team1Id ? m.team2Id : m.team1Id

  const formatFor = (round: number, isLower: boolean) => {
    if (!isLower && round === maxUpper + 1) return tournament.formatFinal
    return tournament.formatElimination ?? tournament.formatSemiFinal
  }

  // ── Try create next upper round ──────────────────────────────────────────
  if (maxUpper > 0) {
    const cur = upperByRound.get(maxUpper)!
    if (done(cur) && cur.length > 1 && !upperByRound.has(maxUpper + 1)) {
      const winners = cur.map(m => m.winnerId!)
      const nextRound = maxUpper + 1
      await createMatchPairs(
        tournamentId, winners, 'UPPER', nextRound,
        formatFor(nextRound, false), nextRound * 1000
      )
    }
  }

  // ── Try create lower R1 (from upper R1 losers) ───────────────────────────
  const ur1 = upperByRound.get(1)
  if (ur1 && done(ur1) && !lowerByRound.has(1) && ur1.length >= 2) {
    const losers = ur1.map(loser)
    await createMatchPairs(
      tournamentId, losers as string[], 'LOWER', 1,
      tournament.formatElimination ?? tournament.formatSemiFinal, 10000
    )
  }

  // ── Try create even lower rounds (upper loser injections) ────────────────
  // LR(2k) ← upper R(k+1) losers + LR(2k-1) winners
  for (let k = 1; k <= 10; k++) {
    const lrEven = k * 2
    if (lowerByRound.has(lrEven)) continue

    const upperFeedRound = k + 1
    const uf = upperByRound.get(upperFeedRound)
    const lrPrev = lowerByRound.get(lrEven - 1)

    if (!uf || !lrPrev || !done(uf) || !done(lrPrev)) break

    const lrPrevWinners = lrPrev.map(m => m.winnerId!)
    const upperLosers = uf.map(m => loser(m) as string)

    if (lrPrevWinners.length === 0 || upperLosers.length === 0) break

    // Pair: lrPrevWinners[i] vs upperLosers[i]
    const matchOrderBase = 20000 + lrEven * 100
    for (let i = 0; i < Math.min(lrPrevWinners.length, upperLosers.length); i++) {
      await prisma.match.create({
        data: {
          tournamentId,
          phase: 'LOWER',
          bracketRound: lrEven,
          team1Id: lrPrevWinners[i],
          team2Id: upperLosers[i],
          format: tournament.formatElimination ?? tournament.formatSemiFinal,
          matchOrder: matchOrderBase + i,
        },
      })
    }
    break
  }

  // ── Try create odd lower rounds (pair lower survivors) ───────────────────
  // LR(2k+1) ← LR(2k) winners
  for (let k = 1; k <= 10; k++) {
    const lrOdd = k * 2 + 1
    if (lowerByRound.has(lrOdd)) continue

    const lrPrev = lowerByRound.get(lrOdd - 1)
    if (!lrPrev || !done(lrPrev) || lrPrev.length < 2) break

    const winners = lrPrev.map(m => m.winnerId!)
    await createMatchPairs(
      tournamentId, winners, 'LOWER', lrOdd,
      tournament.formatElimination ?? tournament.formatSemiFinal, 30000 + lrOdd * 100
    )
    break
  }

  // ── Try create Grand Final ────────────────────────────────────────────────
  if (!grandFinal) {
    const upperFinal = upperByRound.get(maxUpper)
    const lowerFinal = lowerByRound.get(maxLower)

    if (
      upperFinal?.length === 1 && done(upperFinal) &&
      lowerFinal?.length === 1 && done(lowerFinal)
    ) {
      await prisma.match.create({
        data: {
          tournamentId,
          phase: 'GRAND_FINAL',
          bracketRound: 9999,
          team1Id: upperFinal[0].winnerId!,
          team2Id: lowerFinal[0].winnerId!,
          format: tournament.formatFinal,
          matchOrder: 99999,
        },
      })
    }
  }
}

/**
 * Called after any ELIMINATION / SEMI_FINAL / FINAL match result is saved.
 * Advances the bracket one PAIR at a time — as soon as both matches in a pair
 * are completed, the next-round match is created immediately without waiting
 * for the rest of the round to finish.
 * Uses bracketRound to identify rounds; only operates on matches that have bracketRound set.
 */
export async function tryAdvanceSingleElimination(tournamentId: string): Promise<void> {
  const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId } })
  if (!tournament) return

  const allMatches = await prisma.match.findMany({
    where: {
      tournamentId,
      phase: { in: ['ELIMINATION', 'SEMI_FINAL', 'FINAL'] },
      bracketRound: { not: null },
    },
    orderBy: [{ bracketRound: 'asc' }, { matchOrder: 'asc' }],
  })
  if (!allMatches.length) return

  // Group by round
  const byRound = new Map<number, typeof allMatches>()
  for (const m of allMatches) {
    const r = m.bracketRound!
    if (!byRound.has(r)) byRound.set(r, [])
    byRound.get(r)!.push(m)
  }

  for (const [r, roundMatches] of [...byRound.entries()].sort(([a], [b]) => a - b)) {
    // If this round has only 1 match it's the final — nothing to advance to
    if (roundMatches.length <= 1) continue

    const nextRoundMatches = byRound.get(r + 1) ?? []

    // How many matches will the next round have?
    const nextRoundSize = Math.ceil(roundMatches.length / 2)

    let phase: 'ELIMINATION' | 'SEMI_FINAL' | 'FINAL'
    if (nextRoundSize === 1)     phase = 'FINAL'
    else if (nextRoundSize <= 2) phase = 'SEMI_FINAL'
    else                         phase = 'ELIMINATION'

    const format: MatchFormat =
      phase === 'FINAL'       ? tournament.formatFinal
      : phase === 'SEMI_FINAL' ? tournament.formatSemiFinal
      : (tournament.formatElimination ?? tournament.formatSemiFinal)

    // Newly created in this call (for in-call idempotency since byRound is a snapshot)
    const createdThisCall: { team1Id: string; team2Id: string }[] = []

    // Process each pair
    for (let pi = 0; pi + 1 < roundMatches.length; pi += 2) {
      const m0 = roundMatches[pi]
      const m1 = roundMatches[pi + 1]

      // Both must be completed with a winner
      if (m0.status !== 'COMPLETED' || !m0.winnerId) continue
      if (m1.status !== 'COMPLETED' || !m1.winnerId) continue

      const w0 = m0.winnerId
      const w1 = m1.winnerId

      // Skip bye-vs-bye (shouldn't happen but guard)
      if (w0 === w1) continue

      // Idempotency: skip if either winner is already placed in round r+1
      const all = [...nextRoundMatches, ...createdThisCall]
      const alreadyExists = all.some(
        m => m.team1Id === w0 || m.team2Id === w0 || m.team1Id === w1 || m.team2Id === w1,
      )
      if (alreadyExists) continue

      const pairIndex = pi / 2
      await prisma.match.create({
        data: {
          tournamentId,
          phase,
          bracketRound: r + 1,
          team1Id: w0,
          team2Id: w1,
          format,
          matchOrder: (r + 1) * 1000 + pairIndex,
        },
      })
      createdThisCall.push({ team1Id: w0, team2Id: w1 })
    }

    // Handle odd last match (no pair partner) → synthetic bye in next round
    if (roundMatches.length % 2 !== 0) {
      const last = roundMatches[roundMatches.length - 1]
      if (last.status === 'COMPLETED' && last.winnerId) {
        const w = last.winnerId
        const all = [...nextRoundMatches, ...createdThisCall]
        const alreadyExists = all.some(m => m.team1Id === w || m.team2Id === w)
        if (!alreadyExists) {
          const pairIndex = Math.floor(roundMatches.length / 2)
          await prisma.match.create({
            data: {
              tournamentId,
              phase,
              bracketRound: r + 1,
              team1Id: w,
              team2Id: w,
              format,
              status: 'COMPLETED',
              winnerId: w,
              completedAt: new Date(),
              matchOrder: (r + 1) * 1000 + pairIndex,
            },
          })
          createdThisCall.push({ team1Id: w, team2Id: w })
        }
      }
    }
  }
}

type DEMatch = {
  id: string
  phase: string
  bracketRound: number | null
  status: string
  winnerId: string | null
  team1Id: string
  team2Id: string
}

function groupByRound(matches: DEMatch[]) {
  const map = new Map<number, DEMatch[]>()
  for (const m of matches) {
    const r = m.bracketRound ?? 1
    if (!map.has(r)) map.set(r, [])
    map.get(r)!.push(m)
  }
  return map
}

async function createMatchPairs(
  tournamentId: string,
  teams: string[],
  phase: 'UPPER' | 'LOWER',
  bracketRound: number,
  format: MatchFormat,
  matchOrderBase: number,
): Promise<void> {
  for (let i = 0; i + 1 < teams.length; i += 2) {
    await prisma.match.create({
      data: {
        tournamentId,
        phase,
        bracketRound,
        team1Id: teams[i],
        team2Id: teams[i + 1],
        format,
        matchOrder: matchOrderBase + i,
      },
    })
  }
}
