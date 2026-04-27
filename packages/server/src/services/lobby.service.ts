import { prisma } from '../lib/prisma'
import { getSocketServer } from '../socket'
import { ACCEPT_TIMEOUT_MS } from '@drxft/shared'
import type { QueueMode } from '@drxft/shared'
import { getTier } from './matchmaking.service'
import { handleAcceptTimeout } from './matchmaking.service'

// ── Constants ─────────────────────────────────────────────────────────────────

const LOBBY_EXPIRY_HOURS = 2
const QUICK_PLAY_EXPIRY_HOURS = 24

const USER_SELECT = {
  id: true,
  steamUsername: true,
  steamAvatar: true,
  faceitLevel: true,
  faceitElo: true,
  faceitNickname: true,
  primaryRole: true,
} as const

// ── Helpers ───────────────────────────────────────────────────────────────────

async function getLobby(lobbyId: string) {
  return prisma.lobby.findUnique({
    where: { id: lobbyId },
    include: {
      members: {
        include: { user: { select: USER_SELECT } },
        orderBy: { joinedAt: 'asc' },
      },
    },
  })
}

export function formatLobby(lobby: NonNullable<Awaited<ReturnType<typeof getLobby>>>) {
  return {
    id: lobby.id,
    title: lobby.title,
    mode: lobby.mode as QueueMode,
    isQuickPlay: lobby.isQuickPlay,
    entryFee: lobby.entryFee,
    minLevel: lobby.minLevel,
    maxLevel: lobby.maxLevel,
    maxPlayers: lobby.maxPlayers,
    status: lobby.status,
    creatorId: lobby.creatorId,
    faceitTeamId: lobby.faceitTeamId,
    expiresAt: lobby.expiresAt?.toISOString() ?? null,
    createdAt: lobby.createdAt.toISOString(),
    members: lobby.members.map(m => ({
      userId: m.userId,
      joinedAt: m.joinedAt.toISOString(),
      user: {
        steamUsername: m.user.steamUsername,
        steamAvatar: m.user.steamAvatar,
        faceitLevel: m.user.faceitLevel,
        faceitElo: m.user.faceitElo,
        faceitNickname: m.user.faceitNickname,
        primaryRole: m.user.primaryRole,
      },
    })),
  }
}

function emitLobbyUpdate(lobby: NonNullable<Awaited<ReturnType<typeof getLobby>>>) {
  const io = getSocketServer()
  const formatted = formatLobby(lobby)
  for (const m of lobby.members) {
    io.to(`matchmaking:${m.userId}`).emit('lobby:update', { lobby: formatted })
  }
}

// ── Public queries ────────────────────────────────────────────────────────────

export async function getOpenLobbies() {
  const lobbies = await prisma.lobby.findMany({
    where: { status: 'OPEN' },
    include: {
      members: {
        include: { user: { select: USER_SELECT } },
        orderBy: { joinedAt: 'asc' },
      },
    },
    orderBy: [{ isQuickPlay: 'desc' }, { createdAt: 'asc' }],
  })
  return lobbies.map(formatLobby)
}

// ── Create ────────────────────────────────────────────────────────────────────

export async function createLobby(params: {
  creatorId: string
  title: string
  mode: QueueMode
  isQuickPlay?: boolean
  entryFee?: number
  minLevel?: number | null
  maxLevel?: number | null
  faceitTeamId?: string | null
}): Promise<{ ok: boolean; error?: string; lobby?: ReturnType<typeof formatLobby> }> {
  const { creatorId, title, mode, isQuickPlay = false, entryFee = 1000, minLevel, maxLevel, faceitTeamId } = params

  // Validate user
  const user = await prisma.user.findUnique({ where: { id: creatorId }, select: { coins: true } })
  if (!user) return { ok: false, error: 'Usuario no encontrado' }
  if (user.coins < entryFee) return { ok: false, error: `Necesitás ${entryFee} coins para crear este lobby` }

  // Not already in a lobby
  const inLobby = await prisma.lobbyMember.findFirst({
    where: { userId: creatorId, lobby: { status: 'OPEN' } },
  })
  if (inLobby) return { ok: false, error: 'Ya estás en otro lobby' }

  // Not in an active match
  const activeMatch = await prisma.matchmakingParticipant.findFirst({
    where: { userId: creatorId, match: { status: { in: ['WAITING_ACCEPT', 'IN_PROGRESS'] } } },
  })
  if (activeMatch) return { ok: false, error: 'Tenés un partido activo' }

  const maxPlayers = mode === 'SOLO_1V1' ? 2 : 10
  const expiresAt = new Date(Date.now() + (isQuickPlay ? QUICK_PLAY_EXPIRY_HOURS : LOBBY_EXPIRY_HOURS) * 60 * 60 * 1000)

  const lobby = await prisma.lobby.create({
    data: {
      title: title.trim(),
      mode,
      isQuickPlay,
      entryFee,
      minLevel: minLevel ?? null,
      maxLevel: maxLevel ?? null,
      maxPlayers,
      creatorId,
      faceitTeamId: faceitTeamId ?? null,
      expiresAt,
      members: {
        create: { userId: creatorId },
      },
    },
    include: {
      members: {
        include: { user: { select: USER_SELECT } },
        orderBy: { joinedAt: 'asc' },
      },
    },
  })

  return { ok: true, lobby: formatLobby(lobby) }
}

// ── Create quick play (server-managed, no creator member) ─────────────────────

export async function createQuickPlayLobby() {
  const expiresAt = new Date(Date.now() + QUICK_PLAY_EXPIRY_HOURS * 60 * 60 * 1000)
  return prisma.lobby.create({
    data: {
      title: '⚡ Quick Play 5v5',
      mode: 'SOLO_5V5',
      isQuickPlay: true,
      entryFee: 1000,
      maxPlayers: 10,
      creatorId: null,
      expiresAt,
    },
  })
}

// ── Ensure quick play lobby exists ────────────────────────────────────────────

export async function ensureQuickPlayLobby() {
  const existing = await prisma.lobby.findFirst({
    where: { isQuickPlay: true, status: 'OPEN' },
  })
  if (existing) return existing
  console.log('[Lobby] Creating new quick play lobby...')
  return createQuickPlayLobby()
}

// ── Join ──────────────────────────────────────────────────────────────────────

export async function joinLobby(userId: string, lobbyId: string): Promise<{ ok: boolean; error?: string }> {
  const lobby = await getLobby(lobbyId)
  if (!lobby) return { ok: false, error: 'Lobby no encontrado' }
  if (lobby.status !== 'OPEN') return { ok: false, error: 'Este lobby ya no está disponible' }
  if (lobby.members.length >= lobby.maxPlayers) return { ok: false, error: 'El lobby está lleno' }

  // Already a member
  if (lobby.members.some(m => m.userId === userId)) return { ok: true }

  // Not already in another open lobby
  const existingMembership = await prisma.lobbyMember.findFirst({
    where: { userId, lobby: { status: 'OPEN' } },
  })
  if (existingMembership) return { ok: false, error: 'Ya estás en otro lobby activo' }

  // Not in an active match
  const activeMatch = await prisma.matchmakingParticipant.findFirst({
    where: { userId, match: { status: { in: ['WAITING_ACCEPT', 'IN_PROGRESS'] } } },
  })
  if (activeMatch) return { ok: false, error: 'Tenés un partido activo' }

  // Level and coins check
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { faceitLevel: true, coins: true },
  })
  if (!user) return { ok: false, error: 'Usuario no encontrado' }
  if (user.coins < lobby.entryFee) return { ok: false, error: `Necesitás al menos ${lobby.entryFee} coins para unirte` }
  if (lobby.minLevel && (user.faceitLevel ?? 0) < lobby.minLevel)
    return { ok: false, error: `Nivel mínimo requerido: FACEIT ${lobby.minLevel}` }
  if (lobby.maxLevel && (user.faceitLevel ?? 0) > lobby.maxLevel)
    return { ok: false, error: `Nivel máximo permitido: FACEIT ${lobby.maxLevel}` }

  await prisma.lobbyMember.create({ data: { lobbyId, userId } })

  const updatedLobby = await getLobby(lobbyId)
  if (!updatedLobby) return { ok: false, error: 'Error interno' }

  // Broadcast update to all members
  emitLobbyUpdate(updatedLobby)

  // If full → start match
  if (updatedLobby.members.length >= updatedLobby.maxPlayers) {
    await startMatchFromLobby(lobbyId)
  }

  return { ok: true }
}

// ── Leave ─────────────────────────────────────────────────────────────────────

export async function leaveLobby(userId: string, lobbyId: string): Promise<{ ok: boolean; error?: string }> {
  const lobby = await getLobby(lobbyId)
  if (!lobby) return { ok: false, error: 'Lobby no encontrado' }
  if (lobby.status !== 'OPEN') return { ok: false, error: 'Este lobby ya no está disponible' }

  const member = lobby.members.find(m => m.userId === userId)
  if (!member) return { ok: false, error: 'No estás en este lobby' }

  await prisma.lobbyMember.deleteMany({ where: { lobbyId, userId } })

  const remainingMembers = lobby.members.filter(m => m.userId !== userId)

  // Cancel if: creator left non-quick-play lobby, or no members remain
  const creatorLeft = lobby.creatorId === userId && !lobby.isQuickPlay
  if (creatorLeft || remainingMembers.length === 0) {
    await prisma.lobby.update({ where: { id: lobbyId }, data: { status: 'CANCELLED' } })
    const io = getSocketServer()
    for (const m of remainingMembers) {
      io.to(`matchmaking:${m.userId}`).emit('lobby:cancelled', { lobbyId, reason: 'creator_left' })
    }
  } else {
    const updatedLobby = await getLobby(lobbyId)
    if (updatedLobby) emitLobbyUpdate(updatedLobby)
  }

  // Notify the user who left
  const io = getSocketServer()
  io.to(`matchmaking:${userId}`).emit('lobby:cancelled', { lobbyId, reason: 'you_left' })

  return { ok: true }
}

// ── Cancel (creator or admin) ─────────────────────────────────────────────────

export async function cancelLobby(userId: string, lobbyId: string, isAdmin = false): Promise<{ ok: boolean; error?: string }> {
  const lobby = await getLobby(lobbyId)
  if (!lobby) return { ok: false, error: 'Lobby no encontrado' }
  if (lobby.status !== 'OPEN') return { ok: false, error: 'El lobby ya no está activo' }

  if (!isAdmin && lobby.creatorId !== userId) return { ok: false, error: 'Solo el creador puede cancelar el lobby' }

  await prisma.lobby.update({ where: { id: lobbyId }, data: { status: 'CANCELLED' } })

  const io = getSocketServer()
  for (const m of lobby.members) {
    io.to(`matchmaking:${m.userId}`).emit('lobby:cancelled', { lobbyId, reason: 'cancelled_by_host' })
  }

  return { ok: true }
}

// ── Start match when lobby fills ──────────────────────────────────────────────

async function startMatchFromLobby(lobbyId: string) {
  const lobby = await getLobby(lobbyId)
  if (!lobby) return
  if (lobby.members.length < lobby.maxPlayers) return

  // Mark lobby as in progress atomically
  const updated = await prisma.lobby.updateMany({
    where: { id: lobbyId, status: 'OPEN' },
    data: { status: 'IN_PROGRESS' },
  })
  if (updated.count === 0) return // already started

  // Balance teams by ELO (snake draft style)
  const members = lobby.members
  const sorted = [...members].sort((a, b) => (b.user.faceitElo ?? 0) - (a.user.faceitElo ?? 0))
  const team1: typeof members = []
  const team2: typeof members = []
  let sum1 = 0
  let sum2 = 0
  for (const m of sorted) {
    if (sum1 <= sum2) { team1.push(m); sum1 += m.user.faceitElo ?? 0 }
    else { team2.push(m); sum2 += m.user.faceitElo ?? 0 }
  }

  const avgLevel = Math.round(members.reduce((s, m) => s + (m.user.faceitLevel ?? 5), 0) / members.length)
  const tier = getTier(avgLevel) ?? 'MID'
  const prizePool = members.length * lobby.entryFee

  const match = await prisma.matchmakingMatch.create({
    data: {
      mode: lobby.mode,
      tier,
      entryFee: lobby.entryFee,
      prizePool,
      participants: {
        create: [
          ...team1.map(m => ({ userId: m.userId, team: 1 })),
          ...team2.map(m => ({ userId: m.userId, team: 2 })),
        ],
      },
    },
    include: {
      participants: {
        include: { user: { select: USER_SELECT } },
      },
    },
  })

  // Emit match_found to all participants
  const io = getSocketServer()
  const t1 = match.participants.filter(p => p.team === 1)
  const t2 = match.participants.filter(p => p.team === 2)

  const mapParticipant = (p: typeof match.participants[number]) => ({
    userId: p.userId,
    team: p.team as 1 | 2,
    accepted: p.accepted,
    user: {
      steamUsername: p.user.steamUsername,
      steamAvatar: p.user.steamAvatar,
      faceitLevel: p.user.faceitLevel,
      faceitElo: p.user.faceitElo,
      faceitNickname: p.user.faceitNickname,
      primaryRole: p.user.primaryRole,
    },
  })

  const eventPayload = {
    matchId: match.id,
    team1: t1.map(mapParticipant),
    team2: t2.map(mapParticipant),
    acceptDeadlineMs: ACCEPT_TIMEOUT_MS,
    prizePool: match.prizePool,
    entryFee: match.entryFee,
  }

  for (const p of match.participants) {
    io.to(`matchmaking:${p.userId}`).emit('matchmaking:match_found', eventPayload)
  }

  // Accept timeout
  setTimeout(() => handleAcceptTimeout(match.id), ACCEPT_TIMEOUT_MS + 2000)

  console.log(`[Lobby] Started match ${match.id} from lobby ${lobbyId}`)

  // If quick play, spin up a replacement
  if (lobby.isQuickPlay) {
    await ensureQuickPlayLobby()
  }
}

// ── Get user's current lobby ──────────────────────────────────────────────────

export async function getUserActiveLobby(userId: string) {
  const membership = await prisma.lobbyMember.findFirst({
    where: { userId, lobby: { status: 'OPEN' } },
    include: {
      lobby: {
        include: {
          members: {
            include: { user: { select: USER_SELECT } },
            orderBy: { joinedAt: 'asc' },
          },
        },
      },
    },
  })
  if (!membership) return null
  return formatLobby(membership.lobby)
}

// ── Add PREMADE team members to lobby ─────────────────────────────────────────

export async function addPremadeTeamMembers(
  lobbyId: string,
  faceitPlayerIds: string[],
): Promise<number> {
  // Find platform users matching these FACEIT IDs
  const users = await prisma.user.findMany({
    where: { faceitId: { in: faceitPlayerIds } },
    select: { id: true },
  })

  let added = 0
  for (const user of users) {
    const lobby = await getLobby(lobbyId)
    if (!lobby || lobby.status !== 'OPEN') break
    if (lobby.members.some(m => m.userId === user.id)) continue
    if (lobby.members.length >= lobby.maxPlayers) break

    await prisma.lobbyMember.create({
      data: { lobbyId, userId: user.id },
    }).catch(() => {}) // ignore duplicate key
    added++
  }

  const updatedLobby = await getLobby(lobbyId)
  if (updatedLobby) emitLobbyUpdate(updatedLobby)

  return added
}

// ── Expire stale lobbies ──────────────────────────────────────────────────────

export async function expireStaleLobbies() {
  const expired = await prisma.lobby.findMany({
    where: {
      status: 'OPEN',
      expiresAt: { lt: new Date() },
    },
    include: {
      members: { include: { user: { select: USER_SELECT } } },
    },
  })

  for (const lobby of expired) {
    await prisma.lobby.update({ where: { id: lobby.id }, data: { status: 'EXPIRED' } })
    const io = getSocketServer()
    for (const m of lobby.members) {
      io.to(`matchmaking:${m.userId}`).emit('lobby:cancelled', { lobbyId: lobby.id, reason: 'expired' })
    }
    console.log(`[Lobby] Expired lobby ${lobby.id}`)
  }

  // Always ensure a quick play lobby exists after cleanup
  if (expired.some(l => l.isQuickPlay)) {
    await ensureQuickPlayLobby()
  }
}
