import { prisma } from '../lib/prisma'
import { notifySkinDepositReleased } from '../services/discord.service'

// Two background tasks:
//   1. releaseHeldSkinDeposits — for HELD deposits whose releaseAt has passed,
//      atomically credit coins, log CoinTransaction, mark RELEASED.
//   2. expireStaleQuotes — QUOTED/AWAITING_ACCEPT deposits older than expiresAt
//      get marked EXPIRED (they were never traded).

async function releaseHeldSkinDeposits(): Promise<void> {
  const due = await prisma.skinDeposit.findMany({
    where: { status: 'HELD', releaseAt: { lte: new Date() } },
    include: { user: { select: { id: true, steamUsername: true, coins: true } }, items: true },
  })

  for (const deposit of due) {
    try {
      await prisma.$transaction(async (tx) => {
        const updatedUser = await tx.user.update({
          where: { id: deposit.userId },
          data: { coins: { increment: deposit.totalCoinsOffer } },
        })
        await tx.coinTransaction.create({
          data: {
            userId: deposit.userId,
            type: 'SKIN_DEPOSIT',
            amount: deposit.totalCoinsOffer,
            balance: updatedUser.coins,
            description: `Depósito de skins #${deposit.id.slice(-6)} liberado tras hold de 8 días`,
            skinDepositId: deposit.id,
          },
        })
        await tx.skinDeposit.update({
          where: { id: deposit.id },
          data: { status: 'RELEASED', releasedAt: new Date() },
        })
      })

      console.log(`[SkinDeposits] Released ${deposit.id} → +${deposit.totalCoinsOffer} coins for ${deposit.user.steamUsername}`)

      notifySkinDepositReleased({
        id: deposit.id,
        username: deposit.user.steamUsername,
        totalValueUSD: deposit.totalValueUSD,
        totalCoinsOffer: deposit.totalCoinsOffer,
        itemsCount: deposit.items.length,
      }).catch(() => {})
    } catch (err: any) {
      console.error(`[SkinDeposits] Failed to release ${deposit.id}:`, err?.message ?? err)
    }
  }
}

async function expireStaleQuotes(): Promise<void> {
  const result = await prisma.skinDeposit.updateMany({
    where: {
      status: 'QUOTED',
      expiresAt: { lt: new Date() },
    },
    data: { status: 'EXPIRED' },
  })
  if (result.count > 0) {
    console.log(`[SkinDeposits] Expired ${result.count} stale QUOTED deposits`)
  }
}

export function startSkinDepositsJob() {
  const run = async () => {
    try {
      await releaseHeldSkinDeposits()
      await expireStaleQuotes()
    } catch (err) {
      console.error('[SkinDeposits] Job error:', err)
    }
  }

  // On startup
  run()

  // Every 15 minutes (release granularity ≪ hold of 8 days, plenty fast)
  setInterval(run, 15 * 60 * 1000)
  console.log('[SkinDeposits] Job started')
}
