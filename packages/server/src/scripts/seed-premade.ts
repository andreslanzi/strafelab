/**
 * seed-premade.ts
 *
 * Crea N equipos falsos (capitanes + datos de equipo FACEIT) y los inscribe
 * en un torneo PREMADE para testear el flujo completo:
 * inscripción → setup de zonas → bracket → matches.
 *
 * Uso:
 *   pnpm seed:premade                            → usa el primer torneo PREMADE UPCOMING/REGISTRATION_OPEN
 *   pnpm seed:premade --tournament <id>          → usa el torneo con ese ID
 *   pnpm seed:premade --tournament <id> --n 6   → crea 6 equipos (default: 6)
 *   pnpm seed:premade --clean                   → elimina todos los capitanes/equipos seed
 */

import 'dotenv/config'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

// ── Config ────────────────────────────────────────────────────────────────────

const FAKE_STEAM_PREFIX = '765611990000' // prefijo distinto al seed de draft
const FAKE_FACEIT_TEAM_PREFIX = 'fake-team-'
const DEFAULT_N = 6

// Nombres de equipos estilo CS2
const TEAM_NAMES = [
  'Toxic Lurkers', 'ECO Rounders', 'Mid Control', 'Rush B Only',
  'AWP Academy', 'Faceit Warriors', 'Silver Gods', 'Pistol Aces',
  'Stack B Squad', 'The Retakers', 'Smoke Artists', 'Flash & Clear',
  'Info Droppers', 'Spray Masters', 'CT Anchors', 'T Side Kings',
]

// Niveles y rangos ELO de FACEIT CS2
const LEVEL_RANGES: Record<number, [number, number]> = {
  5: [1251, 1400],
  6: [1401, 1530],
  7: [1531, 1750],
  8: [1751, 2000],
  9: [2001, 2250],
  10: [2251, 3000],
}

function rand(min: number, max: number) {
  return Math.random() * (max - min) + min
}
function randInt(min: number, max: number) {
  return Math.floor(rand(min, max + 1))
}
function pick<T>(arr: T[]): T {
  return arr[randInt(0, arr.length - 1)]
}

/** Genera un ELO promedio falso para un equipo de 5, centrado en el nivel del capitán */
function fakeTeamAvgElo(captainLevel: number): number {
  const [capMin, capMax] = LEVEL_RANGES[captainLevel] ?? [1200, 1400]
  const capElo = randInt(capMin, capMax)

  // Los otros 4 miembros tienen nivel cercano al capitán (±1)
  let totalElo = capElo
  for (let i = 0; i < 4; i++) {
    const memberLevel = Math.max(5, Math.min(10, captainLevel + randInt(-1, 1)))
    const [mMin, mMax] = LEVEL_RANGES[memberLevel]
    totalElo += randInt(mMin, mMax)
  }
  return Math.round(totalElo / 5)
}

function fakeSteamId(n: number) {
  return `${FAKE_STEAM_PREFIX}${String(n).padStart(4, '0')}`
}

function fakeAvatar(index: number): string {
  const n = ((index - 1) % 50) + 1
  const gender = index % 2 === 0 ? 'women' : 'men'
  return `https://randomuser.me/api/portraits/${gender}/${n}.jpg`
}

function fakeFaceitTeamId(n: number) {
  return `${FAKE_FACEIT_TEAM_PREFIX}${String(n).padStart(4, '0')}`
}

const ROLES = ['IGL', 'LURKER', 'ENTRY', 'SUPPORT', 'AWPER'] as const
type Role = typeof ROLES[number]

/** Genera datos de un capitán (el usuario Strafe Lab que representa al equipo) */
function fakeCaptain(index: number) {
  const level = randInt(6, 10)
  const [eloMin, eloMax] = LEVEL_RANGES[level]
  const elo = randInt(eloMin, eloMax)
  const kd = parseFloat(rand(0.9, 1.9).toFixed(2))
  const winRate = parseFloat(rand(45, 68).toFixed(1))
  const hsPercent = parseFloat(rand(30, 58).toFixed(1))
  const adr = parseFloat(rand(62, 95).toFixed(1))
  const matches = randInt(300, 3000)
  const nickname = `cap_${pick(TEAM_NAMES).replace(/\s/g, '_').toLowerCase()}_${index}`

  const avgKillsPerMatch = kd * 16
  const avgAssistsPerMatch = randInt(4, 9)
  const kr = parseFloat((avgKillsPerMatch / 26).toFixed(2))
  const lifetimeKills   = Math.round(avgKillsPerMatch   * matches)
  const lifetimeDeaths  = Math.round(16                 * matches)
  const lifetimeAssists = Math.round(avgAssistsPerMatch * matches)

  const primaryRole: Role = pick(ROLES)
  const secondaryRole: Role | null = Math.random() > 0.4
    ? pick(ROLES.filter(r => r !== primaryRole) as Role[])
    : null

  return {
    steamId: fakeSteamId(index),
    steamUsername: nickname,
    steamAvatar: fakeAvatar(index),
    faceitId: `fake-premade-cap-${String(index).padStart(4, '0')}`,
    faceitNickname: nickname,
    faceitLevel: level,
    faceitElo: elo,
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
      ADR:                   String(adr),
      Kills:                 String(lifetimeKills),
      Deaths:                String(lifetimeDeaths),
      Assists:               String(lifetimeAssists),
    },
    coins: 0,
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2)
  const isClean = args.includes('--clean')
  const tournamentIdx = args.indexOf('--tournament')
  const nIdx = args.indexOf('--n')

  const tournamentId = tournamentIdx !== -1 ? args[tournamentIdx + 1] : null
  const n = nIdx !== -1 ? parseInt(args[nIdx + 1]) : DEFAULT_N

  // ── CLEAN mode ────────────────────────────────────────────────────────────
  if (isClean) {
    const fakeUsers = await prisma.user.findMany({
      where: { steamId: { startsWith: FAKE_STEAM_PREFIX } },
      select: { id: true },
    })
    const ids = fakeUsers.map(u => u.id)
    if (ids.length === 0) {
      console.log('No hay capitanes seed premade que eliminar.')
      return
    }
    // Resolve team IDs before deleting anything
    const fakeTeams = await prisma.draftTeam.findMany({
      where: { captainId: { in: ids } },
      select: { id: true },
    })
    const teamIds = fakeTeams.map(t => t.id)

    // Find matches that reference these teams
    const fakeMatches = await prisma.match.findMany({
      where: { OR: [{ team1Id: { in: teamIds } }, { team2Id: { in: teamIds } }] },
      select: { id: true },
    })
    const matchIds = fakeMatches.map(m => m.id)

    if (matchIds.length > 0) {
      await prisma.playerMatchStat.deleteMany({ where: { matchId: { in: matchIds } } })
      await prisma.mapResult.deleteMany({ where: { matchId: { in: matchIds } } })
      await prisma.match.deleteMany({ where: { id: { in: matchIds } } })
    }
    await prisma.tournamentRegistration.deleteMany({ where: { userId: { in: ids } } })
    await prisma.teamMember.deleteMany({ where: { userId: { in: ids } } })
    await prisma.draftTeam.deleteMany({ where: { captainId: { in: ids } } })
    await prisma.user.deleteMany({ where: { id: { in: ids } } })
    console.log(`✓ Eliminados ${ids.length} capitanes seed premade.`)
    return
  }

  // ── Resolve tournament ─────────────────────────────────────────────────────
  let tournament
  if (tournamentId) {
    tournament = await prisma.tournament.findUnique({ where: { id: tournamentId } })
    if (!tournament) {
      console.error(`✗ Torneo no encontrado: ${tournamentId}`)
      process.exit(1)
    }
  } else {
    tournament = await prisma.tournament.findFirst({
      where: {
        format: 'PREMADE',
        status: { in: ['UPCOMING', 'REGISTRATION_OPEN'] },
      },
      orderBy: { createdAt: 'desc' },
    })
    if (!tournament) {
      console.error('✗ No hay torneos PREMADE UPCOMING o REGISTRATION_OPEN.')
      console.error('  Creá uno desde la app con Formato = "Premade" primero.')
      process.exit(1)
    }
  }

  if (tournament.format !== 'PREMADE') {
    console.error(`✗ El torneo "${tournament.name}" no es PREMADE (es ${tournament.format}).`)
    console.error('  Usá "pnpm seed" para torneos draft.')
    process.exit(1)
  }

  // maxPlayers = máximo de equipos para torneos premade
  const maxTeams = tournament.maxPlayers
  const toCreate = Math.min(n, maxTeams)

  console.log(`\n📋 Torneo: "${tournament.name}" (${tournament.id})`)
  console.log(`   Formato: PREMADE | Bracket: ${tournament.type}`)
  console.log(`   Status: ${tournament.status} | Máx. equipos: ${maxTeams}`)
  console.log(`   Creando ${toCreate} equipos seed...\n`)

  // ── Abrir registro si está UPCOMING ───────────────────────────────────────
  if (tournament.status === 'UPCOMING') {
    await prisma.tournament.update({
      where: { id: tournament.id },
      data: { status: 'REGISTRATION_OPEN' },
    })
    console.log('✓ Torneo pasado a REGISTRATION_OPEN\n')
  }

  // ── Crear capitanes falsos ─────────────────────────────────────────────────
  const captains = []
  for (let i = 1; i <= toCreate; i++) {
    const data = fakeCaptain(i)
    const user = await prisma.user.upsert({
      where: { steamId: data.steamId },
      update: {},
      create: data,
    })
    captains.push(user)
    process.stdout.write(`  ${i}/${toCreate} ${user.steamUsername}\r`)
  }
  console.log(`\n✓ ${captains.length} capitanes creados`)

  // ── Registrar cada capitán con su equipo FACEIT falso ────────────────────
  const alreadyRegistered = await prisma.tournamentRegistration.findMany({
    where: {
      tournamentId: tournament.id,
      userId: { in: captains.map(c => c.id) },
    },
    select: { userId: true },
  })
  const alreadyIds = new Set(alreadyRegistered.map(r => r.userId))

  const teamNames = [...TEAM_NAMES]
  let teamIndex = 0

  const toRegister = captains.filter(c => !alreadyIds.has(c.id))
  let registered = 0

  for (const captain of toRegister) {
    const teamName = teamNames[teamIndex % teamNames.length]
    const faceitTeamId = fakeFaceitTeamId(teamIndex + 1)
    teamIndex++

    const confirmedCount = await prisma.tournamentRegistration.count({
      where: { tournamentId: tournament.id, status: 'CONFIRMED' },
    })
    const status = confirmedCount < maxTeams ? 'CONFIRMED' : 'WAITLISTED'

    const faceitTeamAvgElo = fakeTeamAvgElo(captain.faceitLevel ?? 7)

    await prisma.tournamentRegistration.create({
      data: {
        userId: captain.id,
        tournamentId: tournament.id,
        status,
        faceitTeamId,
        faceitTeamName: teamName,
        faceitTeamAvgElo,
      },
    })

    const statusLabel = status === 'CONFIRMED' ? '✓' : '⏳'
    console.log(`  ${statusLabel} ${captain.steamUsername} → "${teamName}" ~${faceitTeamAvgElo} ELO (${status})`)
    registered++
  }

  const totalRegistered = alreadyIds.size + registered
  console.log(`\n✓ ${registered} nuevas inscripciones (${totalRegistered} equipos total)`)

  // ── Resumen ────────────────────────────────────────────────────────────────
  // Mostrar tabla de equipos inscritos
  const allRegs = await prisma.tournamentRegistration.findMany({
    where: { tournamentId: tournament.id, status: 'CONFIRMED' },
    include: { user: { select: { steamUsername: true, faceitLevel: true } } },
    orderBy: { registeredAt: 'asc' },
  })

  console.log(`
┌─────────────────────────────────────────────────────────┐
│  Equipos inscriptos (CONFIRMED)                         │
├──────────────────────────────────────────────┬──────────┤
│ Equipo FACEIT                                │ Capitán  │`)

  for (const reg of allRegs) {
    const team = (reg.faceitTeamName ?? '—').padEnd(44)
    const cap = (reg.user.steamUsername ?? '—').substring(0, 8).padEnd(8)
    console.log(`│ ${team} │ ${cap} │`)
  }

  console.log(`└──────────────────────────────────────────────┴──────────┘

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  Torneo premade listo para testear:
  ID:     ${tournament.id}
  URL:    http://localhost:5173/tournaments/${tournament.id}

  Próximos pasos:
  1. Abrí la URL (logueado como admin)
  2. Ir al Draft Room → configurar zonas
  3. Asignar equipos a zonas y generar bracket
  4. Jugar partidos y cerrar el torneo

  Para limpiar:  pnpm seed:premade --clean
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
`)
}

main()
  .catch(e => { console.error(e); process.exit(1) })
  .finally(() => prisma.$disconnect())
