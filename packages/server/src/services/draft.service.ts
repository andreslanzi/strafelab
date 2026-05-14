import { prisma } from '../lib/prisma'
import type { DraftState } from '@drxft/shared'

// In-memory store for confirmed teams (teamId) per tournament.
// Resets on server restart — acceptable for draft session lifecycle.
const confirmedTeamsStore = new Map<string, Set<string>>()

// Per-tournament pick lock — prevents race conditions when two captains
// fire pick events at the same millisecond. Implemented as a promise chain:
// each pick waits for the previous one to finish before reading state + writing.
// Safe for single-process deployments (Railway).
const pickLocks = new Map<string, Promise<void>>()

async function withPickLock<T>(tournamentId: string, fn: () => Promise<T>): Promise<T> {
  const prev = pickLocks.get(tournamentId) ?? Promise.resolve()
  let release!: () => void
  const next = new Promise<void>(resolve => { release = resolve })
  pickLocks.set(tournamentId, prev.then(() => next))
  await prev
  try {
    return await fn()
  } finally {
    release()
  }
}

export function getConfirmedTeams(tournamentId: string): string[] {
  return Array.from(confirmedTeamsStore.get(tournamentId) ?? [])
}

export function confirmTeam(tournamentId: string, teamId: string): string[] {
  if (!confirmedTeamsStore.has(tournamentId)) {
    confirmedTeamsStore.set(tournamentId, new Set())
  }
  confirmedTeamsStore.get(tournamentId)!.add(teamId)
  return getConfirmedTeams(tournamentId)
}

export function unconfirmTeam(tournamentId: string, teamId: string): string[] {
  confirmedTeamsStore.get(tournamentId)?.delete(teamId)
  return getConfirmedTeams(tournamentId)
}

// Snake draft order generation
// e.g. 4 teams, 4 picks each → [1,2,3,4,4,3,2,1,1,2,3,4,4,3,2,1]
export function getSnakeOrder(numTeams: number, picksPerTeam: number): number[] {
  const order: number[] = []
  for (let round = 0; round < picksPerTeam; round++) {
    if (round % 2 === 0) {
      for (let i = 1; i <= numTeams; i++) order.push(i)
    } else {
      for (let i = numTeams; i >= 1; i--) order.push(i)
    }
  }
  return order
}

// medals are fetched in a single batch query — NOT included here to avoid N+1
const PLAYER_SELECT = {
  id: true,
  steamId: true,
  steamUsername: true,
  steamAvatar: true,
  faceitLevel: true,
  faceitElo: true,
  faceitNickname: true,
  faceitRanking: true,
  primaryRole: true,
  secondaryRole: true,
  kd: true,
  kr: true,
  avgKills: true,
  winRate: true,
  hsPercent: true,
  adr: true,
  faceitStats: true,
}

export async function getDraftState(tournamentId: string): Promise<DraftState | null> {
  const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId } })
  if (!tournament) return null

  const teams = await prisma.draftTeam.findMany({
    where: { tournamentId },
    include: {
      captain: { select: PLAYER_SELECT },
      members: {
        include: { user: { select: PLAYER_SELECT } },
        orderBy: { pickOrder: 'asc' },
      },
    },
    orderBy: { teamNumber: 'asc' },
  })

  // Pool = confirmed registrations that are not captains.
  // If the tournament uses check-in, only include players who actually checked in.
  const checkInRequired = !!tournament.checkInOpenAt
  const captainIds = teams.map(t => t.captainId)
  const registrations = await prisma.tournamentRegistration.findMany({
    where: {
      tournamentId,
      status: 'CONFIRMED',
      ...(checkInRequired ? { checkedIn: true } : {}),
      userId: { notIn: captainIds },
    },
    include: { user: { select: PLAYER_SELECT } },
  })

  // Remove already picked players from the pool
  const pickedUserIds = teams.flatMap(t => t.members.map(m => m.userId))
  const pickPool = registrations
    .filter(r => !pickedUserIds.includes(r.userId))
    .map(r => r.user)

  // Batch-fetch all medals for all relevant users in ONE query (avoids N+1)
  const allUserIds = [
    ...captainIds,
    ...pickedUserIds,
    ...pickPool.map(p => p.id),
  ]
  const allMedals = allUserIds.length > 0
    ? await prisma.medal.findMany({
        where: { userId: { in: allUserIds } },
        select: { id: true, userId: true, tournamentName: true, placement: true, trophyImageUrl: true },
        orderBy: { awardedAt: 'desc' },
      })
    : []
  const medalsByUserId = new Map<string, typeof allMedals>()
  for (const medal of allMedals) {
    if (!medalsByUserId.has(medal.userId)) medalsByUserId.set(medal.userId, [])
    medalsByUserId.get(medal.userId)!.push(medal)
  }

  const numTeams = teams.length
  const picksPerTeam = 4 // captain counts as 1, need 4 more
  const snakeOrder = numTeams > 0 ? getSnakeOrder(numTeams, picksPerTeam) : []
  const totalPicks = snakeOrder.length

  const currentPickIndex = teams.reduce((sum, t) => sum + t.members.length, 0)

  const isDraftComplete = currentPickIndex >= totalPicks

  // Prisma returns Json fields as `JsonValue` (string|number|boolean|object|null)
  // which is broader than the `Record<string,string|number>|null` in DraftPlayer.
  // The cast is safe: faceitStats is always stored as a JSON object or null.
  return {
    tournamentId,
    status: isDraftComplete
      ? 'COMPLETE'
      : tournament.draftStartedAt
        ? 'IN_PROGRESS'
        : 'SETUP',
    teams: teams.map(t => ({
      id: t.id,
      tournamentId: t.tournamentId,
      teamNumber: t.teamNumber,
      captainId: t.captainId,
      zoneId: t.zoneId,
      captain: { ...t.captain, medals: medalsByUserId.get(t.captain.id) ?? [] },
      members: t.members.map(m => ({
        id: m.id,
        userId: m.userId,
        pickOrder: m.pickOrder,
        user: { ...m.user, medals: medalsByUserId.get(m.userId) ?? [] },
      })),
    })),
    pickPool: pickPool.map(p => ({ ...p, medals: medalsByUserId.get(p.id) ?? [] })),
    snakeOrder,
    currentPickIndex,
    totalPicks,
    confirmedTeams: getConfirmedTeams(tournamentId),
  } as unknown as DraftState
}

export async function makePick(
  tournamentId: string,
  pickerTeamId: string,
  targetUserId: string,
  isAdmin: boolean
): Promise<{ ok: boolean; error?: string; state?: DraftState }> {
  return withPickLock(tournamentId, async () => {
    // Read state INSIDE the lock so we always see the latest committed pick
    const state = await getDraftState(tournamentId)
    if (!state) return { ok: false, error: 'Tournament not found' }
    if (state.status !== 'IN_PROGRESS') return { ok: false, error: 'Draft not in progress' }

    const currentTeamNumber = state.snakeOrder[state.currentPickIndex]
    const currentTeam = state.teams.find(t => t.teamNumber === currentTeamNumber)

    if (!currentTeam) return { ok: false, error: 'No team found for current turn' }

    if (!isAdmin && currentTeam.id !== pickerTeamId) {
      return { ok: false, error: 'Not your turn' }
    }

    if (!state.pickPool.find(p => p.id === targetUserId)) {
      return { ok: false, error: 'Player not in pick pool' }
    }

    const pickOrder = state.currentPickIndex + 1

    try {
      await prisma.teamMember.create({
        data: { teamId: currentTeam.id, userId: targetUserId, pickOrder },
      })
    } catch (err: any) {
      // P2002 = unique constraint violation — concurrent pick snuck through (shouldn't happen
      // with the lock, but guard defensively). Return current state so client stays in sync.
      if (err?.code === 'P2002') {
        const fresh = await getDraftState(tournamentId)
        return { ok: false, error: 'Pick conflict — state refreshed', state: fresh ?? undefined }
      }
      throw err
    }

    // Fetch fresh state once after the write and return it — caller doesn't need another DB round-trip
    const fresh = await getDraftState(tournamentId)
    return { ok: true, state: fresh ?? undefined }
  })
}
