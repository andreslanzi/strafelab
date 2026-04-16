import 'dotenv/config'
import { prisma } from '../lib/prisma'

async function main() {
  const cmd = process.argv[2]

  if (cmd === 'list') {
    const matches = await prisma.matchmakingMatch.findMany({
      where: { status: { in: ['IN_PROGRESS', 'WAITING_ACCEPT'] } },
      include: {
        participants: {
          include: { user: { select: { steamUsername: true, faceitElo: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
    })
    console.log(JSON.stringify(matches, null, 2))
  }

  if (cmd === 'resolve') {
    const matchId = process.argv[3]
    const winnerTeam = Number(process.argv[4]) as 1 | 2
    if (!matchId || !winnerTeam) {
      console.log('Usage: resolve <matchId> <winnerTeam 1|2>')
      process.exit(1)
    }
    const match = await prisma.matchmakingMatch.findUnique({
      where: { id: matchId },
      include: { participants: true },
    })
    if (!match) { console.log('Match not found'); process.exit(1) }

    const winners = match.participants.filter(p => p.team === winnerTeam)
    const perWinner = Math.floor(match.prizePool / winners.length)

    await prisma.$transaction(async (tx) => {
      await tx.matchmakingMatch.update({
        where: { id: matchId },
        data: { status: 'COMPLETED', winnerTeam, completedAt: new Date() },
      })
      for (const w of winners) {
        await tx.user.update({
          where: { id: w.userId },
          data: { coins: { increment: perWinner } },
        })
      }
    })
    console.log(`Match ${matchId} resolved. Team ${winnerTeam} wins. +${perWinner} coins each.`)
  }

  if (cmd === 'cancel') {
    const matchId = process.argv[3]
    if (!matchId) { console.log('Usage: cancel <matchId>'); process.exit(1) }
    const match = await prisma.matchmakingMatch.findUnique({
      where: { id: matchId },
      include: { participants: true },
    })
    if (!match) { console.log('Match not found'); process.exit(1) }

    await prisma.$transaction(async (tx) => {
      await tx.matchmakingMatch.update({
        where: { id: matchId },
        data: { status: 'CANCELLED' },
      })
      for (const p of match.participants.filter(p => p.coinsDeducted)) {
        await tx.user.update({
          where: { id: p.userId },
          data: { coins: { increment: match.entryFee } },
        })
      }
    })
    console.log(`Match ${matchId} cancelled. Coins refunded to participants.`)
  }

  await prisma.$disconnect()
}

main().catch(console.error)
