import cron from 'node-cron'
import { prisma } from '../lib/prisma'
import { getSocketServer } from '../socket'
import { notifyCheckInOpen, notifyCheckInSoon, notifyCheckInClosingSoon, notifyWaitlistCheckInOpen } from '../services/discord.service'

// Track tournaments already notified this process lifetime to avoid duplicate events
const notifiedCheckInOpen      = new Set<string>()
const notifiedCheckInSoon      = new Set<string>()  // 30 min before open
const notifiedCheckInClosing   = new Set<string>()  // before close
const notifiedWaitlistOpen     = new Set<string>()  // midpoint — waitlisted window opens

// 1 min close buffer — must match CHECKIN_CLOSE_BUFFER_MIN in routes/tournaments.ts
const CHECKIN_CLOSE_BUFFER_MS = 1 * 60_000

/**
 * Runs every minute.
 * 1. Emits tournament:checkin_open to registered players when the check-in window just opened.
 * 2. Removes CONFIRMED registrations that missed check-in when scheduledStartAt is reached.
 */
export async function runCheckInPurge(): Promise<void> {
  const now = new Date()

  const io = getSocketServer()

  const CYCLE = 65_000  // 65 s — one cron cycle + buffer

  // ── 1a. Warn 30 min before check-in opens (tournament webhook only) ──────────
  const openingSoon = await prisma.tournament.findMany({
    where: {
      status: 'REGISTRATION_OPEN',
      discordWebhookUrl: { not: null },
      checkInOpenAt: {
        gte: new Date(now.getTime() + 30 * 60_000 - CYCLE),
        lte: new Date(now.getTime() + 30 * 60_000),
      },
    },
    include: { registrations: { where: { status: 'CONFIRMED' }, select: { userId: true } } },
  })
  for (const t of openingSoon) {
    if (notifiedCheckInSoon.has(t.id)) continue
    notifiedCheckInSoon.add(t.id)
    console.log(`[CheckIn] 30-min warning for "${t.name}"`)
    void notifyCheckInSoon({ id: t.id, name: t.name, scheduledStartAt: t.scheduledStartAt, confirmedCount: t.registrations.length, discordWebhookUrl: t.discordWebhookUrl }, t.checkInOpenAt!)
  }

  // ── 1b. Notify players when check-in window just opened ─────────────────────
  const openingNow = await prisma.tournament.findMany({
    where: {
      status: 'REGISTRATION_OPEN',
      checkInOpenAt: {
        lte: now,
        gte: new Date(now.getTime() - CYCLE),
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

    void notifyCheckInOpen({
      id:               t.id,
      name:             t.name,
      checkInOpenAt:    t.checkInOpenAt!,
      scheduledStartAt: t.scheduledStartAt,
      confirmedCount:   t.registrations.length,
      discordWebhookUrl: t.discordWebhookUrl,
    })

    for (const reg of t.registrations) {
      io.to(`matchmaking:${reg.userId}`).emit('tournament:checkin_open', {
        tournamentId: t.id,
        tournamentName: t.name,
      })
    }
  }

  // ── 1c. Warn 15 min before check-in closes (close = start - 1 min → warn at start - 16 min) ──
  const closingSoon = await prisma.tournament.findMany({
    where: {
      status: 'REGISTRATION_OPEN',
      discordWebhookUrl: { not: null },
      checkInOpenAt: { not: null },
      scheduledStartAt: {
        gte: new Date(now.getTime() + 16 * 60_000 - CYCLE),
        lte: new Date(now.getTime() + 16 * 60_000),
      },
    },
    include: {
      registrations: {
        where: { status: { in: ['CONFIRMED', 'WAITLISTED'] } },
        select: { userId: true, checkedIn: true },
      },
    },
  })
  for (const t of closingSoon) {
    if (notifiedCheckInClosing.has(t.id)) continue
    notifiedCheckInClosing.add(t.id)
    const closeAt = new Date(t.scheduledStartAt!.getTime() - CHECKIN_CLOSE_BUFFER_MS)
    const checkedInCount = t.registrations.filter(r => r.checkedIn).length
    console.log(`[CheckIn] closing-soon warning for "${t.name}" (${checkedInCount}/${t.registrations.length} checked in)`)
    void notifyCheckInClosingSoon({ id: t.id, name: t.name, scheduledStartAt: t.scheduledStartAt, confirmedCount: t.registrations.length, discordWebhookUrl: t.discordWebhookUrl }, closeAt, checkedInCount)
  }

  // ── 1d. Notify WAITLISTED players when their half of the window opens (midpoint) ──
  const checkInActive = await prisma.tournament.findMany({
    where: {
      status: 'REGISTRATION_OPEN',
      checkInOpenAt: { lte: now, not: null },
      scheduledStartAt: { gt: now },
    },
    include: {
      registrations: {
        where: { status: 'WAITLISTED' },
        select: { userId: true },
      },
    },
  })
  for (const t of checkInActive) {
    if (notifiedWaitlistOpen.has(t.id)) continue
    const closeAt  = new Date(t.scheduledStartAt!.getTime() - CHECKIN_CLOSE_BUFFER_MS)
    const midPoint = new Date(t.checkInOpenAt!.getTime() + (closeAt.getTime() - t.checkInOpenAt!.getTime()) / 2)
    if (now < midPoint || now > new Date(midPoint.getTime() + CYCLE)) continue

    notifiedWaitlistOpen.add(t.id)
    console.log(`[CheckIn] Waitlist window opened for "${t.name}" — notifying ${t.registrations.length} waitlisted players`)

    void notifyWaitlistCheckInOpen({
      id:               t.id,
      name:             t.name,
      checkInOpenAt:    t.checkInOpenAt!,
      scheduledStartAt: t.scheduledStartAt,
      confirmedCount:   t.registrations.length,
      discordWebhookUrl: t.discordWebhookUrl,
    }, midPoint, closeAt)

    for (const reg of t.registrations) {
      io.to(`matchmaking:${reg.userId}`).emit('tournament:checkin_open', {
        tournamentId:  t.id,
        tournamentName: t.name,
        waitlist: true,
      })
    }
  }

  // ── 2. Settle check-in when scheduledStartAt is reached ─────────────────────
  // New logic:
  //   a) CONFIRMED + no check-in  → demote to WAITLISTED (safety net)
  //   b) WAITLISTED + checked-in  → promote to CONFIRMED (fill freed spots, by checkedInAt order)
  //   c) WAITLISTED + no check-in → refund (paid at registration) + remove
  //   d) WAITLISTED + checked-in but no spot left → refund + remove
  const tournaments = await prisma.tournament.findMany({
    where: {
      status: 'REGISTRATION_OPEN',
      checkInMinutesBefore: { not: null },
      scheduledStartAt: { lte: now },
    },
    include: {
      registrations: {
        select: { id: true, userId: true, status: true, checkedIn: true, checkedInAt: true },
      },
    },
  })

  if (tournaments.length === 0) return

  for (const tournament of tournaments) {
    const regs = tournament.registrations
    const isPaid = tournament.entryFee > 0

    // a) CONFIRMED without check-in → demote to WAITLISTED
    const toDemote = regs.filter(r => r.status === 'CONFIRMED' && !r.checkedIn)

    // b) WAITLISTED with check-in → sorted by checkedInAt (earliest first)
    const waitlistedCheckedIn = regs
      .filter(r => r.status === 'WAITLISTED' && r.checkedIn)
      .sort((a, b) => new Date(a.checkedInAt!).getTime() - new Date(b.checkedInAt!).getTime())

    // c) WAITLISTED without check-in → refund + remove
    const waitlistedNoCheckin = regs.filter(r => r.status === 'WAITLISTED' && !r.checkedIn)

    // The freed spots = number of demotions; fill them with earliest WAITLISTED check-ins
    const spotsFreed = toDemote.length
    const toPromote = waitlistedCheckedIn.slice(0, spotsFreed)
    // d) Remaining WAITLISTED checked-in who didn't get a spot → refund + remove
    const toRefundAndRemove = [
      ...waitlistedCheckedIn.slice(spotsFreed),
      ...waitlistedNoCheckin,
    ]

    if (toDemote.length === 0 && toRefundAndRemove.length === 0) {
      console.log(`[CheckIn Purge] Tournament ${tournament.id} (${tournament.name}): all confirmed players checked in ✓`)
      continue
    }

    console.log(`[CheckIn Purge] Tournament ${tournament.id} (${tournament.name}): demoting ${toDemote.length}, promoting ${toPromote.length}, removing ${toRefundAndRemove.length}`)

    await prisma.$transaction(async (tx) => {
      // a) Demote CONFIRMED → WAITLISTED
      if (toDemote.length > 0) {
        await tx.tournamentRegistration.updateMany({
          where: { id: { in: toDemote.map(r => r.id) } },
          data: { status: 'WAITLISTED' },
        })
      }

      // b) Promote earliest WAITLISTED checked-in → CONFIRMED
      if (toPromote.length > 0) {
        await tx.tournamentRegistration.updateMany({
          where: { id: { in: toPromote.map(r => r.id) } },
          data: { status: 'CONFIRMED' },
        })
      }

      // c+d) Refund + remove remaining WAITLISTED
      for (const reg of toRefundAndRemove) {
        if (isPaid) {
          const updated = await tx.user.update({
            where: { id: reg.userId },
            data: { coins: { increment: tournament.entryFee } },
            select: { coins: true },
          })
          await tx.coinTransaction.create({
            data: {
              userId: reg.userId,
              type: 'TOURNAMENT_ENTRY_REFUND',
              amount: tournament.entryFee,
              balance: updated.coins,
              description: reg.checkedIn
                ? `Reembolso — no quedaste entre los ${tournament.maxPlayers} confirmados de "${tournament.name}"`
                : `Reembolso — no realizaste el check-in para "${tournament.name}"`,
              tournamentId: tournament.id,
            },
          })
          await tx.tournament.update({
            where: { id: tournament.id },
            data: { prizePool: { decrement: tournament.entryFee } },
          })
        }
        await tx.tournamentRegistration.delete({ where: { id: reg.id } })
      }
    })

    // Socket notifications
    for (const reg of toDemote) {
      io.to(`matchmaking:${reg.userId}`).emit('tournament:checkin_removed', {
        tournamentId: tournament.id,
        tournamentName: tournament.name,
        reason: `No realizaste el check-in para "${tournament.name}". Quedaste en lista de espera.`,
      })
    }
    for (const reg of toPromote) {
      io.to(`matchmaking:${reg.userId}`).emit('tournament:checkin_promoted', {
        tournamentId: tournament.id,
        tournamentName: tournament.name,
        reason: `¡Entraste al torneo "${tournament.name}"! Tu check-in fue de los primeros en confirmarse.`,
      })
    }
    for (const reg of toRefundAndRemove) {
      io.to(`matchmaking:${reg.userId}`).emit('tournament:checkin_removed', {
        tournamentId: tournament.id,
        tournamentName: tournament.name,
        reason: reg.checkedIn
          ? `No quedaste entre los ${tournament.maxPlayers} cupos de "${tournament.name}". Tus coins fueron reembolsadas.`
          : `No realizaste el check-in para "${tournament.name}". Tus coins fueron reembolsadas.`,
      })
    }

    console.log(`[CheckIn Purge] Settled tournament ${tournament.id}: ${toPromote.length} promoted, ${toRefundAndRemove.length} refunded+removed`)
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
