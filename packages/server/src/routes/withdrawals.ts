import { Router, Response } from 'express'
import { prisma } from '../lib/prisma'
import { requireAuth, requireAdmin, AuthRequest } from '../middleware/auth'
import { sendAlert } from '../lib/alert'

const withdrawalsRouter = Router()

const WITHDRAWAL_FEE_RATE = 0.10 // 10%
const MIN_WITHDRAWAL_COINS = 5000

function generateReference(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let ref = 'WD-'
  for (let i = 0; i < 6; i++) ref += chars[Math.floor(Math.random() * chars.length)]
  return ref
}

// POST /withdrawals/request — authenticated user requests a withdrawal
withdrawalsRouter.post('/request', requireAuth, async (req: AuthRequest, res: Response) => {
  const userId = req.userId!
  const { amountCoins, cbu, alias, holderName } = req.body

  if (!amountCoins || typeof amountCoins !== 'number' || amountCoins < MIN_WITHDRAWAL_COINS) {
    return res.status(400).json({ error: `El monto mínimo de retiro es ${MIN_WITHDRAWAL_COINS.toLocaleString()} coins` })
  }
  if (!cbu || !/^\d{22}$/.test(String(cbu).trim())) {
    return res.status(400).json({ error: 'CBU inválido (22 dígitos requeridos)' })
  }
  if (!holderName || String(holderName).trim().length < 2) {
    return res.status(400).json({ error: 'Nombre del titular requerido' })
  }

  const feeCoins = Math.round(amountCoins * WITHDRAWAL_FEE_RATE)
  const amountARS = amountCoins - feeCoins // net ARS to receive

  // Generate unique reference
  let reference = generateReference()
  let attempts = 0
  while (attempts < 10) {
    const exists = await prisma.withdrawalRequest.findUnique({ where: { reference } })
    if (!exists) break
    reference = generateReference()
    attempts++
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId }, select: { coins: true } })
      if (!user) throw new Error('Usuario no encontrado')
      if (user.coins < amountCoins) throw new Error('Saldo insuficiente')

      // Deduct coins immediately
      await tx.user.update({
        where: { id: userId },
        data: {
          coins: { decrement: amountCoins },
          withdrawalCbu: String(cbu).trim(),
          withdrawalAlias: alias ? String(alias).trim() : null,
        },
      })

      const withdrawal = await tx.withdrawalRequest.create({
        data: {
          userId,
          amountCoins,
          amountARS,
          feeCoins,
          cbu: String(cbu).trim(),
          alias: alias ? String(alias).trim() : null,
          holderName: String(holderName).trim(),
          reference,
        },
      })

      return withdrawal
    })

    // Notify admin via Discord
    await sendAlert('info', '💸 Nueva solicitud de retiro', `Ref: ${reference}`, [
      { name: 'Usuario ID', value: userId, inline: true },
      { name: 'Coins solicitados', value: String(amountCoins), inline: true },
      { name: 'ARS a transferir', value: `$${amountARS.toLocaleString('es-AR')}`, inline: true },
      { name: 'CBU', value: String(cbu).trim(), inline: false },
      { name: 'Titular', value: String(holderName).trim(), inline: true },
    ])

    res.json({ ok: true, reference: result.reference, amountARS, feeCoins })
  } catch (err: any) {
    res.status(400).json({ error: err.message ?? 'Error al procesar el retiro' })
  }
})

// GET /withdrawals/my-history — authenticated user's own history
withdrawalsRouter.get('/my-history', requireAuth, async (req: AuthRequest, res: Response) => {
  const userId = req.userId!
  const withdrawals = await prisma.withdrawalRequest.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: 30,
  })
  res.json(withdrawals)
})

// GET /withdrawals/admin/pending — admin: all pending
withdrawalsRouter.get('/admin/pending', requireAdmin, async (_req, res: Response) => {
  const withdrawals = await prisma.withdrawalRequest.findMany({
    where: { status: 'PENDING' },
    include: { user: { select: { id: true, steamUsername: true, faceitNickname: true, steamAvatar: true, email: true } } },
    orderBy: { createdAt: 'asc' },
  })
  res.json(withdrawals)
})

// GET /withdrawals/admin/all — admin: all with optional status filter
withdrawalsRouter.get('/admin/all', requireAdmin, async (req, res: Response) => {
  const { status } = req.query
  const withdrawals = await prisma.withdrawalRequest.findMany({
    where: status ? { status: status as any } : {},
    include: { user: { select: { id: true, steamUsername: true, faceitNickname: true, steamAvatar: true } } },
    orderBy: { createdAt: 'desc' },
    take: 200,
  })
  res.json(withdrawals)
})

// POST /withdrawals/admin/:id/approve — admin approves (marks processed, sends alert)
withdrawalsRouter.post('/admin/:id/approve', requireAdmin, async (req, res: Response) => {
  const withdrawal = await prisma.withdrawalRequest.findUnique({ where: { id: req.params.id } })
  if (!withdrawal) return res.status(404).json({ error: 'Solicitud no encontrada' })
  if (withdrawal.status !== 'PENDING') return res.status(400).json({ error: 'Solo se pueden aprobar solicitudes pendientes' })

  const updated = await prisma.withdrawalRequest.update({
    where: { id: req.params.id },
    data: { status: 'APPROVED', completedAt: new Date(), adminNotes: req.body.adminNotes ?? null },
  })

  await sendAlert('info', '✅ Retiro aprobado', `Ref: ${withdrawal.reference}`, [
    { name: 'Monto ARS', value: `$${withdrawal.amountARS.toLocaleString('es-AR')}`, inline: true },
    { name: 'CBU', value: withdrawal.cbu, inline: false },
  ])

  res.json(updated)
})

// POST /withdrawals/admin/:id/reject — admin rejects, refunds coins
withdrawalsRouter.post('/admin/:id/reject', requireAdmin, async (req, res: Response) => {
  const withdrawal = await prisma.withdrawalRequest.findUnique({ where: { id: req.params.id } })
  if (!withdrawal) return res.status(404).json({ error: 'Solicitud no encontrada' })
  if (withdrawal.status !== 'PENDING') return res.status(400).json({ error: 'Solo se pueden rechazar solicitudes pendientes' })

  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: withdrawal.userId }, data: { coins: { increment: withdrawal.amountCoins } } })
    await tx.withdrawalRequest.update({
      where: { id: withdrawal.id },
      data: { status: 'REJECTED', completedAt: new Date(), adminNotes: req.body.adminNotes ?? null },
    })
  })

  await sendAlert('warn', '❌ Retiro rechazado', `Ref: ${withdrawal.reference} — coins devueltos`, [
    { name: 'Coins devueltos', value: String(withdrawal.amountCoins), inline: true },
  ])

  res.json({ ok: true })
})

// DELETE /withdrawals/admin — bulk delete by ids (admin)
withdrawalsRouter.delete('/admin', requireAdmin, async (req, res: Response) => {
  const { ids } = req.body
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'ids array requerido' })
  }
  await prisma.withdrawalRequest.deleteMany({ where: { id: { in: ids } } })
  res.json({ ok: true, deleted: ids.length })
})

export default withdrawalsRouter
