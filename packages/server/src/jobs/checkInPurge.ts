import cron from 'node-cron'
import { prisma } from '../lib/prisma'
import { getSocketServer } from '../socket'

/**
 * Runs every minute. When a tournament's scheduledStartAt is reached and it has
 * a check-in phase configured, removes all CONFIRMED registrations that never
 * checked in and notifies the affected players via socket.
 */
export async function runCheckInPurge(): Promise<void> {
  const now = new Date()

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

  const io = getSocketServer()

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
