/**
 * seed-tournament.ts
 *
 * Crea N jugadores falsos y los anota en un torneo para poder testear
 * el flujo completo: draft → bracket → matches.
 *
 * Uso:
 *   pnpm seed                            → usa el primer torneo UPCOMING/REGISTRATION_OPEN
 *   pnpm seed --tournament <id>          → usa el torneo con ese ID
 *   pnpm seed --tournament <id> --n 20  → crea 20 jugadores (default: 20)
 *   pnpm seed --clean                   → elimina todos los jugadores falsos y sus registraciones
 */

import 'dotenv/config'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

// ── Config ────────────────────────────────────────────────────────────────────

const FAKE_STEAM_PREFIX = '765611980000' // prefijo para identificar jugadores seed
const DEFAULT_N = null // si no se pasa --n, se usará minPlayers del torneo

// Avatares variados — randomuser.me tiene 100 fotos reales por género
// Se asignan por índice: pares → hombres, impares → mujeres (0-based)
function fakeAvatar(index: number): string {
  const n = ((index - 1) % 50) + 1 // 1..50
  const gender = index % 2 === 0 ? 'women' : 'men'
  return `https://randomuser.me/api/portraits/${gender}/${n}.jpg`
}

// ── Team orgs for seeding ─────────────────────────────────────────────────────
// Logos: drop PNG/JPG files into packages/client/public/images/teams/
// and set avatar to the matching URL, e.g. '/images/teams/navi.png'
const TEAM_ORGS: { name: string; avatar: string | null }[] = [
  { name: 'Natus Vincere', avatar: '/images/teams/navi.png' },
  { name: 'Team Vitality', avatar: '/images/teams/vitality.png' },
  { name: 'Team Spirit',   avatar: '/images/teams/spirit.png' },
  { name: 'FURIA',         avatar: '/images/teams/furia.png' },
  { name: 'Falcons',       avatar: '/images/teams/falcons.png' },
  { name: 'Aurora',        avatar: '/images/teams/aurora.png' },
  { name: '9z',            avatar: '/images/teams/9z.png' },
  { name: 'FaZe Clan',     avatar: null },
  { name: 'G2 Esports',    avatar: null },
  { name: 'Cloud9',        avatar: null },
  { name: 'Astralis',      avatar: null },
  { name: 'Team Liquid',   avatar: null },
  { name: 'Heroic',        avatar: null },
  { name: 'BIG',           avatar: null },
  { name: 'ENCE',          avatar: null },
  { name: 'Complexity',    avatar: null },
]

// Nombres estilo CS2
const NAMES = [
  'xX_headshotr_Xx', 'devGOD', 'clutchmaster', 'awpOrNothing', 'rushB_cyka',
  'silentSniper', 'entryGOD', 'NikoWannabe', 's1mpleFan', 'ZywOo2',
  'flashbang_hero', 'oneshot_andy', 'molotov_mike', 'utility_king', 'mid_control',
  'retake_machine', 'eco_fragger', 'pistol_ace', 'CT_anchor', 'T_lurker',
  'rifler_pro', 'spray_master', 'jiggle_peek', 'info_dropper', 'smoke_wizard',
  'b_hopper', 'drop_caller', 'recon_bolt', 'flash_through', 'stack_B',
]

// Niveles y rangos ELO de FACEIT CS2
const LEVEL_RANGES: Record<number, [number, number]> = {
  5:  [1251, 1400],
  6:  [1401, 1530],
  7:  [1531, 1750],
  8:  [1751, 2000],
  9:  [2001, 2250],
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

function fakeSteamId(n: number) {
  return `${FAKE_STEAM_PREFIX}${String(n).padStart(4, '0')}`
}

const ROLES = ['IGL', 'LURKER', 'ENTRY', 'SUPPORT', 'AWPER'] as const
type Role = typeof ROLES[number]

function fakePlayer(index: number) {
  const level = randInt(5, 10)
  const [eloMin, eloMax] = LEVEL_RANGES[level]
  const elo = randInt(eloMin, eloMax)
  const kd = parseFloat(rand(0.9, 1.9).toFixed(2))
  const winRate = parseFloat(rand(45, 68).toFixed(1))
  const hsPercent = parseFloat(rand(30, 58).toFixed(1))
  const adr = parseFloat(rand(62, 95).toFixed(1))
  const matches = randInt(200, 3000)
  const nickname = `${pick(NAMES)}_${index}`

  // Derived stats
  const avgKillsPerMatch = kd * 16        // ~16 deaths per match avg
  const avgAssistsPerMatch = randInt(4, 9)
  const kr = parseFloat((avgKillsPerMatch / 26).toFixed(2))  // ~26 rounds per match
  const lifetimeKills   = Math.round(avgKillsPerMatch   * matches)
  const lifetimeDeaths  = Math.round(16                 * matches)
  const lifetimeAssists = Math.round(avgAssistsPerMatch * matches)

  // Roles
  const primaryRole: Role = pick(ROLES)
  const secondaryRole: Role | null = Math.random() > 0.4
    ? pick(ROLES.filter(r => r !== primaryRole) as Role[])
    : null

  return {
    steamId: fakeSteamId(index),
    steamUsername: nickname,
    steamAvatar: fakeAvatar(index),
    faceitId: `fake-faceit-${String(index).padStart(4, '0')}`,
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
      'ADR':                 String(adr),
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
  const nArg = nIdx !== -1 ? parseInt(args[nIdx + 1]) : DEFAULT_N

  // ── CLEAN mode ────────────────────────────────────────────────────────────
  if (isClean) {
    const fakeUsers = await prisma.user.findMany({
      where: { steamId: { startsWith: FAKE_STEAM_PREFIX } },
      select: { id: true },
    })
    const ids = fakeUsers.map(u => u.id)
    if (ids.length === 0) {
      console.log('No hay jugadores seed que eliminar.')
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

    // Delete in FK-dependency order (children before parents)
    await prisma.coinTransaction.deleteMany({ where: { userId: { in: ids } } })
    await prisma.payment.deleteMany({ where: { userId: { in: ids } } })
    await prisma.matchmakingParticipant.deleteMany({ where: { userId: { in: ids } } })
    await prisma.medal.deleteMany({ where: { userId: { in: ids } } })
    await prisma.lobbyMember.deleteMany({ where: { userId: { in: ids } } })
    await prisma.marketplaceOrder.deleteMany({ where: { userId: { in: ids } } })
    // Match children first
    if (matchIds.length > 0) {
      await prisma.playerMatchStat.deleteMany({ where: { matchId: { in: matchIds } } })
      await prisma.mapResult.deleteMany({ where: { matchId: { in: matchIds } } })
      await prisma.match.deleteMany({ where: { id: { in: matchIds } } })
    }
    await prisma.playerMatchStat.deleteMany({ where: { userId: { in: ids } } })
    await prisma.teamMember.deleteMany({ where: { userId: { in: ids } } })
    await prisma.tournamentRegistration.deleteMany({ where: { userId: { in: ids } } })
    await prisma.draftTeam.deleteMany({ where: { captainId: { in: ids } } })
    await prisma.user.deleteMany({ where: { id: { in: ids } } })
    console.log(`✓ Eliminados ${ids.length} jugadores seed.`)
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
      where: { status: { in: ['UPCOMING', 'REGISTRATION_OPEN'] } },
      orderBy: { createdAt: 'desc' },
    })
    if (!tournament) {
      console.error('✗ No hay torneos UPCOMING o REGISTRATION_OPEN. Creá uno primero desde la app.')
      process.exit(1)
    }
  }

  const n = nArg ?? tournament.minPlayers
  const isPaid = tournament.entryFee > 0

  // How many confirmed slots remain before we hit maxPlayers
  const currentConfirmed = await prisma.tournamentRegistration.count({
    where: { tournamentId: tournament.id, status: 'CONFIRMED' },
  })
  const maxSlots = tournament.maxPlayers ?? Infinity
  const slotsLeft = Math.max(0, maxSlots - currentConfirmed)

  console.log(`\n📋 Torneo: "${tournament.name}" (${tournament.id})`)
  console.log(`   Status: ${tournament.status} | Min: ${tournament.minPlayers} | Max: ${tournament.maxPlayers ?? '∞'} jugadores`)
  console.log(`   Entry fee: ${isPaid ? `${tournament.entryFee.toLocaleString()} coins` : 'Gratis'}`)
  console.log(`   Confirmados actuales: ${currentConfirmed}${tournament.maxPlayers ? ` / ${tournament.maxPlayers}` : ''}`)
  console.log(`   Creando: ${n} jugadores seed (${Math.min(n, slotsLeft)} CONFIRMED + ${Math.max(0, n - slotsLeft)} WAITLISTED)\n`)

  // ── Abrir registro si está UPCOMING ───────────────────────────────────────
  if (tournament.status === 'UPCOMING') {
    await prisma.tournament.update({
      where: { id: tournament.id },
      data: { status: 'REGISTRATION_OPEN' },
    })
    console.log('✓ Torneo pasado a REGISTRATION_OPEN')
  }

  // ── Crear o reusar jugadores falsos ───────────────────────────────────────
  // For paid tournaments give each player plenty of coins to cover the fee
  const startingCoins = isPaid ? tournament.entryFee * 3 : 0
  console.log(`Creando/actualizando ${n} jugadores seed${isPaid ? ` (${startingCoins.toLocaleString()} coins cada uno)` : ''}...`)

  const playerData = Array.from({ length: n }, (_, i) => ({ ...fakePlayer(i + 1), coins: startingCoins }))
  const steamIds   = playerData.map(p => p.steamId)

  // Find which steamIds already exist
  const existing = await prisma.user.findMany({
    where: { steamId: { in: steamIds } },
    select: { id: true, steamId: true },
  })
  const existingSteamIds = new Set(existing.map(u => u.steamId))
  const toCreate = playerData.filter(p => !existingSteamIds.has(p.steamId))

  // Bulk-create new users in one query
  if (toCreate.length > 0) {
    await prisma.user.createMany({ data: toCreate, skipDuplicates: true })
  }
  // Top up coins for existing users in one query (only needed for paid tournaments)
  if (isPaid && existing.length > 0) {
    await prisma.user.updateMany({
      where: { steamId: { in: existing.map(u => u.steamId) } },
      data:  { coins: startingCoins },
    })
  }

  // Fetch all N players in one query to get their DB ids
  const players = await prisma.user.findMany({
    where: { steamId: { in: steamIds } },
    select: { id: true, steamId: true, steamUsername: true },
  })
  console.log(`✓ ${players.length} jugadores listos`)

  // ── Registrar en el torneo ─────────────────────────────────────────────────
  const alreadyRegistered = await prisma.tournamentRegistration.findMany({
    where: { tournamentId: tournament.id, userId: { in: players.map(p => p.id) } },
    select: { userId: true },
  })
  const alreadyIds = new Set(alreadyRegistered.map(r => r.userId))
  const toRegister = players.filter(p => !alreadyIds.has(p.id))

  if (toRegister.length > 0) {
    // Assign a real org logo to each player (round-robin).
    const orgFor = (playerIndex: number) =>
      TEAM_ORGS[playerIndex % TEAM_ORGS.length]

    // Re-count confirmed inside the registration loop so the slot counter stays
    // accurate even when some players were already registered before this run.
    let confirmedSoFar = currentConfirmed

    if (isPaid) {
      // Split into confirmed / waitlisted up-front
      const confirmedPlayers  = toRegister.slice(0, Math.max(0, maxSlots - confirmedSoFar))
      const waitlistedPlayers = toRegister.slice(confirmedPlayers.length)

      // ── CONFIRMED: deduct coins + coinTransaction + registration in parallel ──
      // tournament.prizePool is updated once at the end (avoids N serial write-conflicts)
      if (confirmedPlayers.length > 0) {
        await Promise.all(confirmedPlayers.map(async (player, idx) => {
          const org = orgFor(idx)
          const updatedUser = await prisma.user.update({
            where: { id: player.id },
            data:  { coins: { decrement: tournament.entryFee } },
            select: { coins: true },
          })
          await prisma.coinTransaction.create({
            data: {
              userId:       player.id,
              type:         'TOURNAMENT_ENTRY_FEE',
              amount:       -tournament.entryFee,
              balance:      updatedUser.coins,
              description:  `Fee de entrada — ${tournament.name} [seed]`,
              tournamentId: tournament.id,
            },
          })
          await prisma.tournamentRegistration.create({
            data: {
              userId:           player.id,
              tournamentId:     tournament.id,
              status:           'CONFIRMED',
              faceitTeamAvatar: org.avatar,
              faceitTeamName:   org.name,
            },
          })
        }))
        // Increment prizePool once for all confirmed players
        await prisma.tournament.update({
          where: { id: tournament.id },
          data:  { prizePool: { increment: tournament.entryFee * confirmedPlayers.length } },
        })
      }

      // ── WAITLISTED: deduct coins + coinTransaction + registration in parallel ──
      // Everyone pays at registration; WAITLISTED get a refund if they don't make it in.
      if (waitlistedPlayers.length > 0) {
        await Promise.all(waitlistedPlayers.map(async (player, idx) => {
          const org = orgFor(confirmedPlayers.length + idx)
          const updatedUser = await prisma.user.update({
            where: { id: player.id },
            data:  { coins: { decrement: tournament.entryFee } },
            select: { coins: true },
          })
          await prisma.coinTransaction.create({
            data: {
              userId:       player.id,
              type:         'TOURNAMENT_ENTRY_FEE',
              amount:       -tournament.entryFee,
              balance:      updatedUser.coins,
              description:  `Fee de entrada (lista de espera) — ${tournament.name} [seed]`,
              tournamentId: tournament.id,
            },
          })
          await prisma.tournamentRegistration.create({
            data: {
              userId:           player.id,
              tournamentId:     tournament.id,
              status:           'WAITLISTED',
              faceitTeamAvatar: org.avatar,
              faceitTeamName:   org.name,
            },
          })
        }))
        // Increment prizePool for waitlisted players too (refunded at check-in settle if they don't get in)
        await prisma.tournament.update({
          where: { id: tournament.id },
          data:  { prizePool: { increment: tournament.entryFee * waitlistedPlayers.length } },
        })
      }

      console.log(`  → ${confirmedPlayers.length} CONFIRMED, ${waitlistedPlayers.length} WAITLISTED`)
    } else {
      // Free tournament: bulk insert, first N get CONFIRMED, rest WAITLISTED
      const confirmed  = toRegister.slice(0, Math.max(0, maxSlots - confirmedSoFar))
      const waitlisted = toRegister.slice(confirmed.length)

      if (confirmed.length > 0) {
        await prisma.tournamentRegistration.createMany({
          data: confirmed.map((p, idx) => {
            const org = orgFor(idx)
            return {
              userId:           p.id,
              tournamentId:     tournament.id,
              status:           'CONFIRMED' as const,
              faceitTeamAvatar: org.avatar,
              faceitTeamName:   org.name,
            }
          }),
          skipDuplicates: true,
        })
      }
      if (waitlisted.length > 0) {
        await prisma.tournamentRegistration.createMany({
          data: waitlisted.map((p, idx) => {
            const org = orgFor(confirmed.length + idx)
            return {
              userId:           p.id,
              tournamentId:     tournament.id,
              status:           'WAITLISTED' as const,
              faceitTeamAvatar: org.avatar,
              faceitTeamName:   org.name,
            }
          }),
          skipDuplicates: true,
        })
        console.log(`  → ${confirmed.length} CONFIRMED, ${waitlisted.length} WAITLISTED`)
      }
    }
  }

  const totalRegistered = alreadyIds.size + toRegister.length
  const newConfirmed  = Math.min(toRegister.length, Math.max(0, maxSlots - currentConfirmed))
  const newWaitlisted = toRegister.length - newConfirmed
  const updatedTournament = await prisma.tournament.findUnique({
    where: { id: tournament.id },
    select: { prizePool: true },
  })
  console.log(`✓ ${toRegister.length} nuevas registraciones (${totalRegistered} total en el torneo)`)
  if (newWaitlisted > 0) {
    console.log(`  📋 ${newConfirmed} confirmados + ${newWaitlisted} en lista de espera`)
  }
  if (isPaid) {
    console.log(`💰 Prize pool acumulado: ${(updatedTournament?.prizePool ?? 0).toLocaleString()} coins`)
  }

  // ── Resumen ────────────────────────────────────────────────────────────────
  console.log(`
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  Torneo listo para testear:
  ID:        ${tournament.id}
  URL:       http://localhost:5173/tournaments/${tournament.id}
  Fee:       ${isPaid ? `${tournament.entryFee.toLocaleString()} coins` : 'Gratis'}
  Prize pool: ${(updatedTournament?.prizePool ?? 0).toLocaleString()} coins
  ${newWaitlisted > 0 ? `\n  ⏳ ${newWaitlisted} jugadores en lista de espera (podés probar el DnD en el Draft Room)` : ''}
  Próximos pasos:
  1. Abrí la URL arriba (logueado como admin)
  2. Abrí el Draft Room e iniciá el draft
  3. Asigná capitanes y hacé los picks
  4. Generá el bracket

  Para limpiar:  pnpm seed --clean
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
`)
}

main()
  .catch(e => { console.error(e); process.exit(1) })
  .finally(() => prisma.$disconnect())
