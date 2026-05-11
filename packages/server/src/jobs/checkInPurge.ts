import cron from 'node-cron'
import { prisma } from '../lib/prisma'
import { getSocketServer } from '../socket'
import { notifyCheckInOpen } from '../services/discord.service'

// Track tournaments already notified this process lifetime to avoid duplicate events
const notifiedCheckInOpen = new Set<string>()

/**
 * Runs every minute.
 * 1. Emits tournament:checkin_open to registered players when the check-in window just opened.
 * 2. Removes CONFIRMED registrations that missed check-in when scheduledStartAt is reached.
 */
export async function runCheckInPurge(): Promise<void> {
  const now = new Date()

  const io = getSocketServer()

  // ── 1. Notify players when check-in window just opened ──────────────────────
  const openingNow = await prisma.tournament.findMany({
    where: {
      status: 'REGISTRATION_OPEN',
      checkInOpenAt: {
        lte: now,
        gte: new Date(now.getTime() - 65_000), // within last 65 s (one cron cycle + buffer)
      },
    },
    include: {
      registrations: {
        where: { status: 'CONFIRMED' },
        select: { userId: true },
      },
    },
  })

  for (const t of openingNow) {
    if (notifiedCheckInOpen.has(t.id)) continue
    notifiedCheckInOpen.add(t.id)
    console.log(`[CheckIn] Check-in opened for "${t.name}" — notifying ${t.registrations.length} players`)

    // Discord platform webhook
    void notifyCheckInOpen({
      id:             t.id,
      name:           t.name,
      checkInOpenAt:  t.checkInOpenAt!,
      scheduledStartAt: t.scheduledStartAt,
      confirmedCount: t.registrations.length,
      discordWebhookUrl: t.discordWebhookUrl,
    })

    // In-app socket notifications
    for (const reg of t.registrations) {
      io.to(`matchmaking:${reg.userId}`).emit('tournament:checkin_open', {
        tournamentId: t.id,
        tournamentName: t.name,
      })
    }
  }

  // ── 2. Purge players who missed check-in when scheduledStartAt is reached ───
  // Find REGISTRATION_OPEN tournaments with check-in enabled whose start time has passed
  const tournaments = await prisma.tournament.findMany({
    where: {
      status: 'REGISTRATION_OPEN',
      checkInMinutesBefore: { not: null },
      scheduledStartAt: { lte: now },
    },
    include: {
      registrations: {
        where: { status: 'CONFIRMED', checkedIn: false },
        select: { id: true, userId: true },
      },
    },
  })

  if (tournaments.length === 0) return

  for (const tournament of tournaments) {
    const toRemove = tournament.registrations
    if (toRemove.length === 0) {
      console.log(`[CheckIn Purge] Tournament ${tournament.id} (${tournament.name}): all players checked in ✓`)
      continue
    }

    console.log(`[CheckIn Purge] Tournament ${tournament.id} (${tournament.name}): removing ${toRemove.length} players who didn't check in`)

    // Delete registrations that missed check-in
    await prisma.tournamentRegistration.deleteMany({
      where: {
        id: { in: toRemove.map(r => r.id) },
      },
    })

    // Notify each removed player via socket
    for (const reg of toRemove) {
      io.to(`matchmaking:${reg.userId}`).emit('tournament:checkin_removed', {
        tournamentId: tournament.id,
        tournamentName: tournament.name,
        reason: `No realizaste el check-in para "${tournament.name}" y fuiste removido de la lista de jugadores.`,
      })
    }

    console.log(`[CheckIn Purge] Removed ${toRemove.length} players from tournament ${tournament.id}`)
  }
}

export function startCheckInPurgeJob() {
  cron.schedule('* * * * *', async () => {
    try {
      await runCheckInPurge()
    } catch (err) {
      console.error('[CheckIn Purge] Unhandled error:', err)
    }
  })
  console.log('[CheckIn Purge] Scheduled — running every minute')
}
