/**
 * seed-matchmaking.ts
 *
 * Crea jugadores falsos válidos y los mete en cola de matchmaking
 * para testear el flujo completo: queue → match found → accept → in progress.
 *
 * Uso:
 *   pnpm seed:mm                          → 9 fake users en SOLO_5V5 MID
 *   pnpm seed:mm --mode SOLO_1V1          → 1 fake user en 1v1
 *   pnpm seed:mm --tier LOW               → tier LOW (nivel 1-4)
 *   pnpm seed:mm --tier HIGH              → tier HIGH (nivel 8-10)
 *   pnpm seed:mm --clean                  → limpia queue + fake users de matchmaking
 *   pnpm seed:mm --status                 → muestra matches activos y cola
 *   pnpm seed:mm --accept <matchId>       → acepta el match como todos los fake users
 */

import 'dotenv/config'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

const FAKE_MM_PREFIX = '765611990000' // distinto al de torneos para no colisionar

const NAMES = [
  'AWPgod', 'riflerPRO', 'clutchKing', 'IGLmaster', 'entryFRAG',
  'lurkerGOD', 'supportACE', 'flashHERO', 'smokeWIZARD', 'sprayMASTER',
  'peekMASTER', 'utilityKING', 'retakeGOD', 'midCONTROL', 'oneTAP',
]

// ELO ranges por tier
const TIER_CONFIG = {
  LOW:  { levels: [1, 2, 3, 4],   eloMin: 400,  eloMax: 1000 },
  MID:  { levels: [5, 6, 7],      eloMin: 1251, eloMax: 1750 },
  HIGH: { levels: [8, 9, 10],     eloMin: 1751, eloMax: 3000 },
}

// Players needed per mode
const MODE_COUNT: Record<string, number> = {
  SOLO_1V1:    1,   // + yourself = 2
  SOLO_5V5:    9,   // + yourself = 10
  PREMADE_5V5: 9,
}

type Tier = 'LOW' | 'MID' | 'HIGH'

function randInt(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min
}

function fakeSteamId(n: number) {
  return `${FAKE_MM_PREFIX}${String(n).padStart(4, '0')}`
}

function fakeAvatar(index: number): string {
  const n = ((index - 1) % 50) + 1
  const gender = index % 2 === 0 ? 'women' : 'men'
  return `https://randomuser.me/api/portraits/${gender}/${n}.jpg`
}

const ROLES = ['IGL', 'LURKER', 'ENTRY', 'SUPPORT', 'AWPER'] as const
type Role = typeof ROLES[number]

function fakeUser(index: number, tier: Tier) {
  const config = TIER_CONFIG[tier]
  const level = config.levels[index % config.levels.length]
  const elo = randInt(config.eloMin, config.eloMax)
  const name = `${NAMES[index % NAMES.length]}_mm${index}`

  // Varied stats per user
  const kd       = parseFloat((0.9 + Math.random() * 0.8).toFixed(2))
  const winRate  = parseFloat((45 + Math.random() * 20).toFixed(1))
  const hsPercent = parseFloat((30 + Math.random() * 25).toFixed(1))
  const adr      = parseFloat((62 + Math.random() * 30).toFixed(1))
  const matches  = randInt(300, 1500)

  const avgKillsPerMatch = kd * 16
  const avgAssistsPerMatch = randInt(4, 9)
  const kr = parseFloat((avgKillsPerMatch / 26).toFixed(2))
  const lifetimeKills   = Math.round(avgKillsPerMatch   * matches)
  const lifetimeDeaths  = Math.round(16                 * matches)
  const lifetimeAssists = Math.round(avgAssistsPerMatch * matches)

  const primaryRole: Role = ROLES[index % ROLES.length]
  const secondaryRole: Role | null = Math.random() > 0.5
    ? ROLES.find(r => r !== primaryRole) ?? null
    : null

  return {
    steamId: fakeSteamId(index),
    steamUsername: name,
    steamAvatar: fakeAvatar(index),
    faceitId: `fake-mm-faceit-${String(index).padStart(4, '0')}`,
    faceitNickname: name,
    faceitLevel: level,
    faceitElo: elo,
    coins: 5000,
    steamCreatedAt: new Date('2018-01-01'),
    kd,
    winRate,
    hsPercent,
    adr,
    primaryRole,
    secondaryRole,
    faceitStats: {
      Matches:               String(matches),
      'Win Rate %':          String(winRate),
      'Average K/D Ratio':   String(kd),
      'K/R Ratio':           String(kr),
      'Average Headshots %': String(hsPercent),
      'ADR':                 String(adr),
      Kills:                 String(lifetimeKills),
      Deaths:                String(lifetimeDeaths),
      Assists:               String(lifetimeAssists),
    },
  }
}

// ── Print helpers ─────────────────────────────────────────────────────────────

function teamLabel(team: any[], label: string) {
  console.log(`\n  ${label}:`)
  for (const p of team) {
    const u = p.user ?? p
    const role = u.primaryRole ? ` [${u.primaryRole}]` : ''
    console.log(`    • ${u.steamUsername} — ELO ${u.faceitElo} Lv${u.faceitLevel}${role}`)
  }
}

// ── Commands ──────────────────────────────────────────────────────────────────

async function cmdClean() {
  const fakeUsers = await prisma.user.findMany({
    where: { steamId: { startsWith: FAKE_MM_PREFIX } },
    select: { id: true },
  })
  const ids = fakeUsers.map(u => u.id)

  if (ids.length === 0) {
    console.log('No hay fake MM users que limpiar.')
    return
  }

  await prisma.matchmakingParticipant.deleteMany({ where: { userId: { in: ids } } })
  await prisma.queueEntry.deleteMany({ where: { userId: { in: ids } } })
  await prisma.user.deleteMany({ where: { id: { in: ids } } })

  // Also clean orphan matches with no real participants
  const emptyMatches = await prisma.matchmakingMatch.findMany({
    where: { participants: { none: {} } },
  })
  if (emptyMatches.length > 0) {
    await prisma.matchmakingMatch.deleteMany({ where: { id: { in: emptyMatches.map(m => m.id) } } })
  }

  console.log(`✓ Eliminados ${ids.length} fake MM users y sus datos.`)
}

async function cmdStatus() {
  const queue = await prisma.queueEntry.findMany({
    include: { user: { select: { steamUsername: true, faceitElo: true, faceitLevel: true } } },
    orderBy: { joinedAt: 'asc' },
  })

  const matches = await prisma.matchmakingMatch.findMany({
    where: { status: { in: ['WAITING_ACCEPT', 'IN_PROGRESS'] } },
    include: {
      participants: {
        include: { user: { select: { steamUsername: true, faceitElo: true, faceitLevel: true, primaryRole: true } } },
        orderBy: { team: 'asc' },
      },
    },
    orderBy: { createdAt: 'desc' },
  })

  console.log(`\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`)
  console.log(`  COLA: ${queue.length} jugadores esperando`)
  for (const e of queue) {
    console.log(`  • ${e.user.steamUsername} — ${e.mode} ${e.tier} ELO ${e.user.faceitElo}`)
  }

  console.log(`\n  MATCHES ACTIVOS: ${matches.length}`)
  for (const m of matches) {
    console.log(`\n  Match ${m.id} [${m.status}] ${m.mode} ${m.tier}`)
    console.log(`  Entrada: ${m.entryFee} coins | Premio: ${m.prizePool} coins`)
    const t1 = m.participants.filter(p => p.team === 1)
    const t2 = m.participants.filter(p => p.team === 2)
    teamLabel(t1, 'Equipo 1')
    teamLabel(t2, 'Equipo 2')
    const accepted = m.participants.filter(p => p.accepted).length
    console.log(`\n  Aceptaron: ${accepted}/${m.participants.length}`)
  }
  console.log(`\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`)
}

async function cmdAccept(matchId: string) {
  const match = await prisma.matchmakingMatch.findUnique({
    where: { id: matchId },
    include: { participants: { include: { user: { select: { steamId: true, steamUsername: true } } } } },
  })

  if (!match) { console.error('Match no encontrado:', matchId); return }
  if (match.status !== 'WAITING_ACCEPT') {
    console.log(`Estado actual: ${match.status}. Solo se puede aceptar en WAITING_ACCEPT.`)
    return
  }

  console.log(`\nAceptando match ${matchId} como todos los participantes...`)

  for (const p of match.participants) {
    await prisma.matchmakingParticipant.update({
      where: { id: p.id },
      data: { accepted: true, acceptedAt: new Date() },
    })
    await prisma.user.update({
      where: { id: p.userId },
      data: { coins: { decrement: match.entryFee } },
    })
    await prisma.matchmakingParticipant.update({
      where: { id: p.id },
      data: { coinsDeducted: true },
    })
    console.log(`  ✓ ${p.user.steamUsername}`)
  }

  await prisma.matchmakingMatch.update({
    where: { id: matchId },
    data: { status: 'IN_PROGRESS' },
  })

  console.log(`\n✓ Match pasado a IN_PROGRESS. Todos aceptaron.`)
  console.log(`  Jugá en el HUB de FACEIT. El resultado se importa via webhook.`)
}

async function cmdSeed(mode: string, tier: Tier) {
  const count = MODE_COUNT[mode] ?? 9

  console.log(`\nCreando ${count} fake users para ${mode} tier ${tier}...`)

  const players = []
  for (let i = 1; i <= count; i++) {
    const data = fakeUser(i, tier)
    const user = await prisma.user.upsert({
      where: { steamId: data.steamId },
      update: { faceitElo: data.faceitElo, faceitLevel: data.faceitLevel, coins: data.coins },
      create: data,
    })
    players.push(user)
    process.stdout.write(`  ${i}/${count} ${user.steamUsername} (ELO ${user.faceitElo})\r`)
  }
  console.log(`\n✓ ${players.length} fake users listos`)

  // Determine tier for queue
  const tierMap: Record<string, string> = { LOW: 'LOW', MID: 'MID', HIGH: 'HIGH' }
  const queueTier = tierMap[tier]

  // Add all to queue
  for (const p of players) {
    await prisma.queueEntry.upsert({
      where: { userId: p.id },
      update: { mode: mode as any, tier: queueTier as any, joinedAt: new Date() },
      create: { userId: p.id, mode: mode as any, tier: queueTier as any },
    })
  }
  console.log(`✓ ${players.length} players en cola ${mode} ${tier}`)

  // Check if admin user is also in queue and count total
  const totalInQueue = await prisma.queueEntry.count({ where: { mode: mode as any, tier: queueTier as any } })
  const needed = mode === 'SOLO_1V1' ? 2 : 10

  console.log(`\n  Cola actual: ${totalInQueue}/${needed} jugadores`)

  if (totalInQueue < needed) {
    console.log(`\n⚠️  Faltan ${needed - totalInQueue} jugadores más para armar el match.`)
    console.log(`   Entrá vos en cola desde la app → /matchmaking y seleccioná ${mode} ${tier}`)
    console.log(`   Una vez que entres, el match se armará automáticamente.`)
  } else {
    // Try to form match directly
    console.log(`\n🎮 Suficientes jugadores. Intentando armar match...`)

    // Import and run matchmaking directly
    const { tryMatch } = await import('../services/matchmaking.service')
    await tryMatch(mode as any, queueTier as any)

    // Check result
    const match = await prisma.matchmakingMatch.findFirst({
      where: {
        mode: mode as any,
        tier: queueTier as any,
        status: 'WAITING_ACCEPT',
      },
      include: {
        participants: {
          include: { user: { select: { steamUsername: true, faceitElo: true, faceitLevel: true, primaryRole: true } } },
          orderBy: { team: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    })

    if (match) {
      const t1 = match.participants.filter(p => p.team === 1)
      const t2 = match.participants.filter(p => p.team === 2)
      const avgElo1 = Math.round(t1.reduce((s, p) => s + (p.user.faceitElo ?? 0), 0) / t1.length)
      const avgElo2 = Math.round(t2.reduce((s, p) => s + (p.user.faceitElo ?? 0), 0) / t2.length)

      console.log(`\n✅ Match creado: ${match.id}`)
      console.log(`   Modo: ${match.mode} | Tier: ${match.tier} | Estado: ${match.status}`)
      console.log(`   Entrada: ${match.entryFee} coins | Premio: ${match.prizePool} coins`)
      teamLabel(t1, `Equipo 1 (avg ELO ${avgElo1})`)
      teamLabel(t2, `Equipo 2 (avg ELO ${avgElo2})`)
      console.log(`\n   Diferencia de ELO: ${Math.abs(avgElo1 - avgElo2)}`)

      console.log(`
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  Próximos pasos para testear:

  1. Abrí la app → /matchmaking → el modal debería aparecer automáticamente
     (si entraste vos en cola antes de correr el seed)

  2. O aceptar manualmente todos los fakes:
     pnpm seed:mm --accept ${match.id}

  3. Ver estado actual:
     pnpm seed:mm --status
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
`)
    } else {
      console.log(`\n⚠️  No se pudo armar el match automáticamente.`)
      console.log(`   Verificá que haya suficientes jugadores del mismo tier en cola.`)
    }
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2)

  if (args.includes('--clean')) return cmdClean()
  if (args.includes('--status')) return cmdStatus()

  const acceptIdx = args.indexOf('--accept')
  if (acceptIdx !== -1) return cmdAccept(args[acceptIdx + 1])

  const modeIdx = args.indexOf('--mode')
  const tierIdx = args.indexOf('--tier')

  const mode = modeIdx !== -1 ? args[modeIdx + 1] : 'SOLO_5V5'
  const tier = (tierIdx !== -1 ? args[tierIdx + 1] : 'MID') as Tier

  if (!['SOLO_1V1', 'SOLO_5V5', 'PREMADE_5V5'].includes(mode)) {
    console.error('Modo inválido. Usá: SOLO_1V1, SOLO_5V5, PREMADE_5V5')
    process.exit(1)
  }
  if (!['LOW', 'MID', 'HIGH'].includes(tier)) {
    console.error('Tier inválido. Usá: LOW, MID, HIGH')
    process.exit(1)
  }

  await cmdSeed(mode, tier)
}

main()
  .catch(e => { console.error(e); process.exit(1) })
  .finally(() => prisma.$disconnect())
