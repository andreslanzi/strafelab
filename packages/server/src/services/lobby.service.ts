import { prisma } from '../lib/prisma'
import { getSocketServer } from '../socket'
import { ACCEPT_TIMEOUT_MS } from '@drxft/shared'
import type { QueueMode, MatchFormat } from '@drxft/shared'
import { getTier, getModeLabel } from './matchmaking.service'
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

// ── Title generator ───────────────────────────────────────────────────────────

export function generateLobbyTitle(params: {
  mode: QueueMode
  creatorUsername: string
  faceitTeamName?: string | null
  entryFee: number
  format?: MatchFormat | null
}): string {
  if (params.mode === 'SOLO_1V1') return `1v1 vs ${params.creatorUsername}`
  if (params.mode === 'PREMADE_5V5') return `${params.format ?? 'BO1'} vs ${params.faceitTeamName ?? params.creatorUsername}`
  // SOLO_5V5
  return `MIX 10 por ${params.entryFee} coins`
}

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
    faceitTeamName: lobby.faceitTeamName ?? null,
    faceitTeamAvatar: lobby.faceitTeamAvatar ?? null,
    format: lobby.format as MatchFormat | null,
    scheduledAt: lobby.scheduledAt?.toISOString() ?? null,
    expiresAt: lobby.expiresAt?.toISOString() ?? null,
    createdAt: lobby.createdAt.toISOString(),
    members: lobby.members.map(m => ({
      userId: m.userId,
      joinedAt: m.joinedAt.toISOString(),
      faceitTeamId: m.faceitTeamId ?? null,
      faceitTeamName: m.faceitTeamName ?? null,
      faceitTeamAvatar: m.faceitTeamAvatar ?? null,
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

/** Notify all users on the matchmaking page that the public lobby list changed. */
function emitLobbyListChanged() {
  const io = getSocketServer()
  io.to('matchmaking:lobby_list').emit('lobby:list_changed')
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
  mode: QueueMode
  entryFee?: number
  minLevel?: number | null
  maxLevel?: number | null
  faceitTeamId?: string | null
  faceitTeamName?: string | null
  faceitTeamAvatar?: string | null
  format?: MatchFormat | null
  scheduledAt?: Date | null
}): Promise<{ ok: boolean; error?: string; lobby?: ReturnType<typeof formatLobby> }> {
  const {
    creatorId, mode, entryFee = 1000, minLevel, maxLevel,
    faceitTeamId, faceitTeamName, faceitTeamAvatar, format, scheduledAt,
  } = params

  // Validate user
  const user = await prisma.user.findUnique({
    where: { id: creatorId },
    select: { coins: true, steamUsername: true, matchmakingBannedUntil: true, faceitHubMember: true, faceitId: true, faceitMatchesPlayed: true, faceitStats: true },
  })
  if (!user) return { ok: false, error: 'Usuario no encontrado' }

  if (!user.faceitId)
    return { ok: false, error: 'No se encontró tu cuenta de FACEIT. Visitá tu perfil y hacé click en "Sincronizar FACEIT" para intentar de nuevo.' }

  if (!user.faceitHubMember)
    return { ok: false, error: 'Primero uníte al HUB oficial de FACEIT para poder jugar.' }

  const creatorMatchesPlayed = user.faceitMatchesPlayed
    ?? (user.faceitStats ? parseInt(String((user.faceitStats as Record<string, unknown>)['Matches'] ?? '0')) || 0 : 0)
  if (creatorMatchesPlayed < 250)
    return { ok: false, error: `Necesitás al menos 250 partidas en FACEIT para jugar. Tenés ${creatorMatchesPlayed}.` }

  // Cooldown check — banned players cannot create lobbies
  if (user.matchmakingBannedUntil && user.matchmakingBannedUntil > new Date()) {
    const minutesLeft = Math.ceil((user.matchmakingBannedUntil.getTime() - Date.now()) / 60000)
    return { ok: false, error: `Abandonaste una partida. Podés volver a jugar en ${minutesLeft} minuto${minutesLeft !== 1 ? 's' : ''}.` }
  }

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

  const maxPlayers = mode === 'SOLO_1V1' ? 2 : mode === 'PREMADE_5V5' ? 2 : 10
  const expiresAt = new Date(Date.now() + LOBBY_EXPIRY_HOURS * 60 * 60 * 1000)
  const title = generateLobbyTitle({
    mode,
    creatorUsername: user.steamUsername,
    faceitTeamName: faceitTeamName ?? null,
    entryFee,
    format: format ?? null,
  })

  const lobby = await prisma.lobby.create({
    data: {
      title,
      mode,
      isQuickPlay: false,
      entryFee,
      minLevel: minLevel ?? null,
      maxLevel: maxLevel ?? null,
      maxPlayers,
      creatorId,
      faceitTeamId: faceitTeamId ?? null,
      faceitTeamName: faceitTeamName ?? null,
      faceitTeamAvatar: faceitTeamAvatar ?? null,
      format: format ?? null,
      scheduledAt: scheduledAt ?? null,
      expiresAt,
      members: { create: { userId: creatorId } },
    },
    include: {
      members: {
        include: { user: { select: USER_SELECT } },
        orderBy: { joinedAt: 'asc' },
      },
    },
  })

  emitLobbyListChanged()
  return { ok: true, lobby: formatLobby(lobby) }
}

// ── Create quick play lobby ───────────────────────────────────────────────────

export async function createQuickPlayLobby(mode: QueueMode) {
  const expiresAt = new Date(Date.now() + QUICK_PLAY_EXPIRY_HOURS * 60 * 60 * 1000)
  const maxPlayers = mode === 'SOLO_1V1' ? 2 : 10
  const title =
    mode === 'SOLO_1V1'  ? '⚡ Quick Play 1v1'      :
    mode === 'DRAFT_5V5' ? '⚡ Quick Play 5v5 Draft' :
                           '⚡ Quick Play 5v5'
  return prisma.lobby.create({
    data: { title, mode, isQuickPlay: true, entryFee: 1000, maxPlayers, creatorId: null, expiresAt },
  })
}

// ── Ensure quick play lobbies exist (both 1v1 and 5v5) ───────────────────────

export async function ensureQuickPlayLobby() {
  const existing = await prisma.lobby.findMany({
    where: { isQuickPlay: true, status: 'OPEN' },
    select: { mode: true },
  })
  const existingModes = new Set(existing.map(l => l.mode))

  const promises: Promise<any>[] = []
  if (!existingModes.has('SOLO_1V1')) {
    console.log('[Lobby] Creating quick play 1v1 lobby...')
    promises.push(createQuickPlayLobby('SOLO_1V1'))
  }
  if (!existingModes.has('SOLO_5V5')) {
    console.log('[Lobby] Creating quick play 5v5 lobby...')
    promises.push(createQuickPlayLobby('SOLO_5V5'))
  }
  if (!existingModes.has('DRAFT_5V5')) {
    console.log('[Lobby] Creating quick play 5v5 draft lobby...')
    promises.push(createQuickPlayLobby('DRAFT_5V5'))
  }
  await Promise.all(promises)
}

// ── Join ──────────────────────────────────────────────────────────────────────

export async function joinLobby(
  userId: string,
  lobbyId: string,
  teamParams?: { faceitTeamId?: string | null; faceitTeamName?: string | null; faceitTeamAvatar?: string | null },
): Promise<{ ok: boolean; error?: string }> {
  const lobby = await getLobby(lobbyId)
  if (!lobby) return { ok: false, error: 'Lobby no encontrado' }
  if (lobby.status !== 'OPEN') return { ok: false, error: 'Este lobby ya no está disponible' }
  if (lobby.members.length >= lobby.maxPlayers) return { ok: false, error: 'El lobby está lleno' }

  if (lobby.members.some(m => m.userId === userId)) return { ok: true }

  const existingMembership = await prisma.lobbyMember.findFirst({
    where: { userId, lobby: { status: 'OPEN' } },
  })
  if (existingMembership) return { ok: false, error: 'Ya estás en otro lobby activo' }

  const activeMatch = await prisma.matchmakingParticipant.findFirst({
    where: { userId, match: { status: { in: ['WAITING_ACCEPT', 'IN_PROGRESS'] } } },
  })
  if (activeMatch) return { ok: false, error: 'Tenés un partido activo' }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { faceitLevel: true, coins: true, matchmakingBannedUntil: true, faceitHubMember: true, faceitId: true, faceitMatchesPlayed: true, faceitStats: true },
  })
  if (!user) return { ok: false, error: 'Usuario no encontrado' }

  if (!user.faceitId)
    return { ok: false, error: 'No se encontró tu cuenta de FACEIT. Visitá tu perfil y hacé click en "Sincronizar FACEIT" para intentar de nuevo.' }

  if (!user.faceitHubMember)
    return { ok: false, error: 'Primero uníte al HUB oficial de FACEIT para poder jugar.' }

  const joinerMatchesPlayed = user.faceitMatchesPlayed
    ?? (user.faceitStats ? parseInt(String((user.faceitStats as Record<string, unknown>)['Matches'] ?? '0')) || 0 : 0)
  if (joinerMatchesPlayed < 250)
    return { ok: false, error: `Necesitás al menos 250 partidas en FACEIT para jugar. Tenés ${joinerMatchesPlayed}.` }

  // Cooldown check: user abandoned a match recently
  if (user.matchmakingBannedUntil && user.matchmakingBannedUntil > new Date()) {
    const minutesLeft = Math.ceil((user.matchmakingBannedUntil.getTime() - Date.now()) / 60000)
    return { ok: false, error: `Abandonaste una partida. Podés volver a jugar en ${minutesLeft} minuto${minutesLeft !== 1 ? 's' : ''}.` }
  }

  if (user.coins < lobby.entryFee)
    return { ok: false, error: `Necesitás al menos ${lobby.entryFee} coins para unirte` }
  if (lobby.minLevel && (user.faceitLevel ?? 0) < lobby.minLevel)
    return { ok: false, error: `Nivel mínimo requerido: FACEIT ${lobby.minLevel}` }
  if (lobby.maxLevel && (user.faceitLevel ?? 0) > lobby.maxLevel)
    return { ok: false, error: `Nivel máximo permitido: FACEIT ${lobby.maxLevel}` }

  await prisma.lobbyMember.create({
    data: {
      lobbyId,
      userId,
      faceitTeamId:     teamParams?.faceitTeamId     ?? null,
      faceitTeamName:   teamParams?.faceitTeamName   ?? null,
      faceitTeamAvatar: teamParams?.faceitTeamAvatar ?? null,
    },
  })

  const updatedLobby = await getLobby(lobbyId)
  if (!updatedLobby) return { ok: false, error: 'Error interno' }

  emitLobbyUpdate(updatedLobby)
  emitLobbyListChanged()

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
  const creatorLeft = lobby.creatorId === userId && !lobby.isQuickPlay

  if (creatorLeft || remainingMembers.length === 0) {
    await prisma.lobby.update({ where: { id: lobbyId }, data: { status: 'CANCELLED' } })
    const io = getSocketServer()
    for (const m of remainingMembers) {
      io.to(`matchmaking:${m.userId}`).emit('lobby:cancelled', { lobbyId, reason: 'creator_left' })
    }
    // Always ensure quick play is available after any cancellation
    await ensureQuickPlayLobby()
  } else {
    const updatedLobby = await getLobby(lobbyId)
    if (updatedLobby) emitLobbyUpdate(updatedLobby)
  }

  const io = getSocketServer()
  io.to(`matchmaking:${userId}`).emit('lobby:cancelled', { lobbyId, reason: 'you_left' })

  return { ok: true }
}

// ── Cancel ────────────────────────────────────────────────────────────────────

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
  emitLobbyListChanged()

  // If a quick play lobby was cancelled, spin up a replacement
  if (lobby.isQuickPlay) {
    await ensureQuickPlayLobby()
  }

  return { ok: true }
}

// ── Start match when lobby fills ──────────────────────────────────────────────

async function startMatchFromLobby(lobbyId: string) {
  const lobby = await getLobby(lobbyId)
  if (!lobby) return
  if (lobby.members.length < lobby.maxPlayers) return

  const updated = await prisma.lobby.updateMany({
    where: { id: lobbyId, status: 'OPEN' },
    data: { status: 'IN_PROGRESS' },
  })
  if (updated.count === 0) return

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
  // Quick play has no commission — 100 % goes to the winner
  const LOBBY_COMMISSION = lobby.isQuickPlay ? 0 : 0.10
  const prizePool = Math.floor(members.length * lobby.entryFee * (1 - LOBBY_COMMISSION))

  // Custom lobbies (non-quick-play): players already committed by joining the lobby,
  // so skip the WAITING_ACCEPT phase entirely — create match as IN_PROGRESS and
  // deduct coins immediately. Quick play still uses the accept flow.
  const skipAccept = !lobby.isQuickPlay

  let match: any
  if (skipAccept) {
    // Create match + deduct coins atomically
    await prisma.$transaction(async (tx) => {
      match = await tx.matchmakingMatch.create({
        data: {
          mode: lobby.mode,
          tier,
          entryFee: lobby.entryFee,
          prizePool,
          status: 'IN_PROGRESS',
          participants: {
            create: [
              ...team1.map(m => ({ userId: m.userId, team: 1, accepted: true, acceptedAt: new Date(), coinsDeducted: true })),
              ...team2.map(m => ({ userId: m.userId, team: 2, accepted: true, acceptedAt: new Date(), coinsDeducted: true })),
            ],
          },
        },
        include: { participants: { include: { user: { select: USER_SELECT } } } },
      })

      const modeLabel = getModeLabel(lobby.mode as any)
      for (const m of members) {
        const updated = await tx.user.update({
          where: { id: m.userId },
          data: { coins: { decrement: lobby.entryFee } },
        })
        await tx.coinTransaction.create({
          data: {
            userId: m.userId,
            type: 'MATCH_ENTRY',
            amount: -lobby.entryFee,
            balance: updated.coins,
            description: `Entrada a partida ${modeLabel}`,
            matchId: match.id,
          },
        })
      }
    })
  } else {
    match = await prisma.matchmakingMatch.create({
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
      include: { participants: { include: { user: { select: USER_SELECT } } } },
    })
  }

  const io = getSocketServer()
  const t1 = match.participants.filter((p: any) => p.team === 1)
  const t2 = match.participants.filter((p: any) => p.team === 2)

  const mapParticipant = (p: typeof match.participants[number]) => ({
    userId: p.userId, team: p.team as 1 | 2, accepted: p.accepted,
    user: {
      steamUsername: p.user.steamUsername, steamAvatar: p.user.steamAvatar,
      faceitLevel: p.user.faceitLevel, faceitElo: p.user.faceitElo,
      faceitNickname: p.user.faceitNickname, primaryRole: p.user.primaryRole,
    },
  })

  const eventPayload = {
    matchId: match.id,
    team1: t1.map(mapParticipant),
    team2: t2.map(mapParticipant),
    acceptDeadlineMs: skipAccept ? 0 : ACCEPT_TIMEOUT_MS,
    prizePool: match.prizePool,
    entryFee: match.entryFee,
  }

  if (skipAccept) {
    // Notify directly that match is starting (no accept needed)
    for (const p of match.participants) {
      io.to(`matchmaking:${p.userId}`).emit('matchmaking:match_start', { matchId: match.id })
    }
    console.log(`[Lobby] Custom match ${match.id} started immediately (no accept phase)`)
  } else {
    for (const p of match.participants) {
      io.to(`matchmaking:${p.userId}`).emit('matchmaking:match_found', eventPayload)
    }
    setTimeout(() => handleAcceptTimeout(match.id), ACCEPT_TIMEOUT_MS + 2000)
  }

  console.log(`[Lobby] Started match ${match.id} from lobby ${lobbyId} (skipAccept=${skipAccept})`)

  // Immediately spin up replacement quick play lobby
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

// ── Add PREMADE team members ──────────────────────────────────────────────────

export async function addPremadeTeamMembers(lobbyId: string, faceitPlayerIds: string[]): Promise<number> {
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
    await prisma.lobbyMember.create({ data: { lobbyId, userId: user.id } }).catch(() => {})
    added++
  }

  const updatedLobby = await getLobby(lobbyId)
  if (updatedLobby) emitLobbyUpdate(updatedLobby)
  return added
}

// ── Lobby member keepalive ────────────────────────────────────────────────────

export async function lobbyKeepalive(userId: string): Promise<void> {
  await prisma.lobbyMember.updateMany({
    where: { userId, lobby: { status: 'OPEN' } },
    data: { lastSeenAt: new Date() },
  })
}

// ── Kick inactive lobby members ───────────────────────────────────────────────

const LOBBY_MEMBER_WARNING_MS =  8 * 60 * 1000  //  8 min inactive → show modal
const LOBBY_MEMBER_EXPIRY_MS  = 10 * 60 * 1000  // 10 min inactive → kick (2 min to respond)

export async function kickInactiveLobbyMembers(): Promise<void> {
  const now = Date.now()
  const expiryCutoff = new Date(now - LOBBY_MEMBER_EXPIRY_MS)
  const warnCutoff   = new Date(now - LOBBY_MEMBER_WARNING_MS)
  const io = getSocketServer()

  // ── 1. Warn members approaching inactivity limit ──────────────────────────
  const aboutToExpire = await prisma.lobbyMember.findMany({
    where: { lastSeenAt: { lt: warnCutoff, gt: expiryCutoff }, lobby: { status: 'OPEN' } },
    select: { userId: true, lastSeenAt: true },
  })

  for (const member of aboutToExpire) {
    const secondsLeft = Math.ceil((member.lastSeenAt.getTime() + LOBBY_MEMBER_EXPIRY_MS - now) / 1000)
    io.to(`matchmaking:${member.userId}`).emit('lobby:inactivity_warning', { secondsLeft })
  }

  // ── 2. Kick members past the expiry limit ────────────────────────────────
  const staleMembers = await prisma.lobbyMember.findMany({
    where: { lastSeenAt: { lte: expiryCutoff }, lobby: { status: 'OPEN' } },
    include: { lobby: { select: { id: true, isQuickPlay: true, creatorId: true, entryFee: true } } },
  })

  if (staleMembers.length === 0) return

  for (const member of staleMembers) {
    const lobbyId = member.lobbyId
    const userId = member.userId

    await prisma.lobbyMember.deleteMany({ where: { lobbyId, userId } })
    console.log(`[Lobby] Kicked inactive member ${userId} from lobby ${lobbyId}`)

    // Notify the kicked user
    io.to(`matchmaking:${userId}`).emit('lobby:cancelled', { lobbyId, reason: 'inactivity' })

    // Check remaining members
    const remaining = await prisma.lobbyMember.count({ where: { lobbyId } })

    if (remaining === 0 && !member.lobby.isQuickPlay) {
      // Empty custom lobby → cancel it
      await prisma.lobby.update({ where: { id: lobbyId }, data: { status: 'CANCELLED' } })
    } else if (!member.lobby.isQuickPlay && member.lobby.creatorId === userId) {
      // Creator of custom lobby left → cancel and notify remaining
      const others = await prisma.lobbyMember.findMany({ where: { lobbyId }, select: { userId: true } })
      await prisma.lobby.update({ where: { id: lobbyId }, data: { status: 'CANCELLED' } })
      for (const o of others) {
        io.to(`matchmaking:${o.userId}`).emit('lobby:cancelled', { lobbyId, reason: 'creator_left' })
      }
    } else {
      // Broadcast updated lobby to remaining members
      const updatedLobby = await getLobby(lobbyId)
      if (updatedLobby) emitLobbyUpdate(updatedLobby)
    }

    emitLobbyListChanged()
  }

  await ensureQuickPlayLobby()
}

// ── Expire stale lobbies ──────────────────────────────────────────────────────

export async function expireStaleLobbies() {
  const expired = await prisma.lobby.findMany({
    where: { status: 'OPEN', expiresAt: { lt: new Date() } },
    include: { members: { include: { user: { select: USER_SELECT } } } },
  })

  for (const lobby of expired) {
    await prisma.lobby.update({ where: { id: lobby.id }, data: { status: 'EXPIRED' } })
    const io = getSocketServer()
    for (const m of lobby.members) {
      io.to(`matchmaking:${m.userId}`).emit('lobby:cancelled', { lobbyId: lobby.id, reason: 'expired' })
    }
    emitLobbyListChanged()
    console.log(`[Lobby] Expired lobby ${lobby.id}`)
  }

  // Always ensure quick play after cleanup
  await ensureQuickPlayLobby()
}

// ── Seed fake lobbies (admin/dev only) ────────────────────────────────────────

export async function seedFakeLobbies(count = 5): Promise<number> {
  // Fetch real users to use as fake members
  const users = await prisma.user.findMany({ select: { id: true, steamUsername: true }, take: 20 })
  if (users.length === 0) return 0

  const modes: QueueMode[] = ['SOLO_5V5', 'SOLO_5V5', 'PREMADE_5V5', 'SOLO_1V1', 'SOLO_5V5']
  const fees = [500, 1000, 1000, 2000, 5000]
  const teamNames = ['Los Cracks', 'Team Nexus', 'Alpha Squad', 'Dark Matter', 'Five Kings']
  const playerCounts = [3, 5, 7, 1, 8] // how many fake players to add per lobby

  let created = 0
  for (let i = 0; i < Math.min(count, modes.length); i++) {
    const mode = modes[i]
    const fee = fees[i]
    const maxPlayers = mode === 'SOLO_1V1' ? 2 : 10
    const teamName = teamNames[i]
    const title =
      mode === 'SOLO_1V1' ? `1v1 vs FakePlayer${i + 1}` :
      mode === 'PREMADE_5V5' ? `BO1 vs ${teamName}` :
      `MIX 10 por ${fee} coins`

    const lobby = await prisma.lobby.create({
      data: {
        title,
        mode,
        isQuickPlay: false,
        entryFee: fee,
        maxPlayers,
        creatorId: null,
        expiresAt: new Date(Date.now() + 30 * 60 * 1000), // 30 min — fake lobbies expire fast
      },
    })

    // Add random users as members (without duplicating)
    const shuffled = [...users].sort(() => Math.random() - 0.5)
    const memberCount = Math.min(playerCounts[i], shuffled.length, maxPlayers)
    for (let j = 0; j < memberCount; j++) {
      await prisma.lobbyMember.create({
        data: { lobbyId: lobby.id, userId: shuffled[j].id },
      }).catch(() => {})
    }

    created++
    console.log(`[Lobby] Seeded fake lobby: "${title}" (${memberCount}/${maxPlayers})`)
  }

  emitLobbyListChanged()
  return created
}
