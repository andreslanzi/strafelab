import { Router, Response } from 'express'
import { prisma } from '../lib/prisma'
import { requireAuth, requireAdmin, AuthRequest } from '../middleware/auth'
import { sendAlert } from '../lib/alert'

export const bankTransfersRouter = Router()

const MIN_AMOUNT = 100
const MAX_AMOUNT = 500000

/** 6-char alphanumeric reference, e.g. "BT-XK7P3Q" */
function generateReference(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let ref = ''
  for (let i = 0; i < 6; i++) ref += chars[Math.floor(Math.random() * chars.length)]
  return `BT-${ref}`
}

// POST /api/bank-transfers/request  (authenticated)
bankTransfersRouter.post('/request', requireAuth, async (req: AuthRequest, res: Response) => {
  const { amountARS, purpose = 'COINS', tournamentId, payerCbu, payerName } = req.body as {
    amountARS: number
    purpose?: 'COINS' | 'TOURNAMENT_ENTRY'
    tournamentId?: string
    payerCbu?: string
    payerName?: string
  }

  const cbuClean = payerCbu?.trim().replace(/\D/g, '') ?? ''
  if (cbuClean.length !== 22) {
    return res.status(400).json({ error: 'El CBU debe tener exactamente 22 dígitos' })
  }
  if (!payerName?.trim()) {
    return res.status(400).json({ error: 'Ingresá el nombre del titular de tu cuenta' })
  }

  if (!amountARS || isNaN(amountARS) || amountARS < MIN_AMOUNT || amountARS > MAX_AMOUNT) {
    return res.status(400).json({ error: `El monto debe estar entre $${MIN_AMOUNT} y $${MAX_AMOUNT} ARS` })
  }

  const amount = Math.floor(amountARS)

  if (purpose === 'TOURNAMENT_ENTRY') {
    if (!tournamentId) return res.status(400).json({ error: 'Falta el ID del torneo' })

    const tournament = await prisma.tournament.findUnique({
      where: { id: tournamentId },
      select: { id: true, name: true, entryFee: true, status: true, maxPlayers: true },
    })
    if (!tournament) return res.status(404).json({ error: 'Torneo no encontrado' })
    if (!['UPCOMING', 'REGISTRATION_OPEN'].includes(tournament.status)) {
      return res.status(400).json({ error: 'El torneo no está abierto para inscripciones' })
    }
    if (tournament.entryFee === 0) {
      return res.status(400).json({ error: 'Este torneo es gratuito, no requiere transferencia' })
    }
    if (amount !== tournament.entryFee) {
      return res.status(400).json({ error: `El monto debe ser exactamente $${tournament.entryFee} ARS (entry fee del torneo)` })
    }

    // Check not already registered
    const existing = await prisma.tournamentRegistration.findUnique({
      where: { userId_tournamentId: { userId: req.userId!, tournamentId } },
    })
    if (existing) return res.status(400).json({ error: 'Ya estás registrado en este torneo' })

    // Check pending bank transfer for this tournament
    const existingBt = await prisma.bankTransfer.findFirst({
      where: { userId: req.userId!, tournamentId, status: 'PENDING' },
    })
    if (existingBt) return res.status(400).json({ error: 'Ya tenés una transferencia pendiente para este torneo' })
  }

  // Generate unique reference
  let reference = generateReference()
  let attempts = 0
  while (await prisma.bankTransfer.findUnique({ where: { reference } })) {
    reference = generateReference()
    if (++attempts > 10) return res.status(500).json({ error: 'Error generando referencia' })
  }

  const bt = await prisma.bankTransfer.create({
    data: {
      userId: req.userId!,
      amountARS: amount,
      coinsAwarded: amount,
      reference,
      purpose,
      tournamentId: purpose === 'TOURNAMENT_ENTRY' ? tournamentId : null,
      payerCbu: cbuClean,
      payerName: payerName!.trim(),
    },
  })

  // Discord notification is deferred until the user confirms they sent the transfer
  // (see POST /:id/confirm-sent below)

  res.json({
    id: bt.id,
    reference: bt.reference,
    amountARS: bt.amountARS,
    cbu: process.env.BANK_CBU ?? '',
    alias: process.env.BANK_ALIAS ?? '',
    holder: process.env.BANK_HOLDER ?? '',
  })
})

// POST /api/bank-transfers/:id/confirm-sent  (authenticated)
// Called when the user confirms they've already sent the transfer.
// This is the moment we notify the admin on Discord to review it.
bankTransfersRouter.post('/:id/confirm-sent', requireAuth, async (req: AuthRequest, res: Response) => {
  const bt = await prisma.bankTransfer.findUnique({
    where: { id: req.params.id },
    include: { user: { select: { steamUsername: true } } },
  })
  if (!bt) return res.status(404).json({ error: 'Transferencia no encontrada' })
  if (bt.userId !== req.userId!) return res.status(403).json({ error: 'No autorizado' })
  if (bt.status !== 'PENDING') return res.status(400).json({ error: 'Esta transferencia ya fue procesada' })

  sendAlert('info', '🏦 Transferencia enviada — revisión pendiente',
    'Un usuario confirmó que ya realizó la transferencia. Revisá el panel de admin para aprobarla.',
    [
      { name: 'Usuario', value: bt.user.steamUsername ?? bt.userId, inline: true },
      { name: 'Monto',   value: `$${bt.amountARS.toLocaleString()} ARS`, inline: true },
      { name: 'Coins',   value: `${bt.coinsAwarded.toLocaleString()} coins`, inline: true },
      { name: 'Ref',     value: bt.reference, inline: true },
      { name: 'Pagador', value: `${bt.payerName ?? '-'} — CBU: ${bt.payerCbu ?? '-'}`, inline: false },
    ]
  )

  res.json({ ok: true })
})

// GET /api/bank-transfers/my-history  (authenticated)
bankTransfersRouter.get('/my-history', requireAuth, async (req: AuthRequest, res: Response) => {
  const transfers = await prisma.bankTransfer.findMany({
    where: { userId: req.userId! },
    orderBy: { createdAt: 'desc' },
    take: 30,
    include: { tournament: { select: { id: true, name: true } } },
  })
  res.json(transfers)
})

// GET /api/bank-transfers/admin/pending  (admin)
bankTransfersRouter.get('/admin/pending', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  const transfers = await prisma.bankTransfer.findMany({
    where: { status: 'PENDING' },
    orderBy: { createdAt: 'asc' },
    include: {
      user: { select: { id: true, steamId: true, steamUsername: true, steamAvatar: true, email: true } },
      tournament: { select: { id: true, name: true, entryFee: true } },
    },
  })
  res.json(transfers)
})

// GET /api/bank-transfers/admin/all  (admin)
bankTransfersRouter.get('/admin/all', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const status = (req.query.status as string) || undefined
  const transfers = await prisma.bankTransfer.findMany({
    where: status ? { status: status as any } : undefined,
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: {
      user: { select: { id: true, steamId: true, steamUsername: true, steamAvatar: true, email: true } },
      tournament: { select: { id: true, name: true, entryFee: true } },
    },
  })
  res.json(transfers)
})

// POST /api/bank-transfers/admin/:id/approve  (admin)
bankTransfersRouter.post('/admin/:id/approve', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { adminNotes } = req.body as { adminNotes?: string }

  const bt = await prisma.bankTransfer.findUnique({
    where: { id: req.params.id },
    include: { user: { select: { steamUsername: true } }, tournament: { select: { name: true, status: true, entryFee: true } } },
  })
  if (!bt) return res.status(404).json({ error: 'Transferencia no encontrada' })
  if (bt.status !== 'PENDING') return res.status(400).json({ error: 'La transferencia ya fue procesada' })

  if (bt.purpose === 'COINS') {
    await prisma.$transaction(async (tx) => {
      const updatedUser = await tx.user.update({
        where: { id: bt.userId },
        data: { coins: { increment: bt.coinsAwarded } },
      })
      await tx.coinTransaction.create({
        data: {
          userId: bt.userId,
          type: 'PAYMENT',
          amount: bt.coinsAwarded,
          balance: updatedUser.coins,
          description: `Recarga transferencia bancaria — $${bt.amountARS.toLocaleString()} ARS (ref: ${bt.reference})`,
        },
      })
      await tx.bankTransfer.update({
        where: { id: bt.id },
        data: { status: 'APPROVED', completedAt: new Date(), adminNotes: adminNotes ?? null },
      })
    })

    sendAlert('info', 'Transferencia bancaria aprobada', `Coins acreditados por transferencia manual.`, [
      { name: 'Usuario', value: bt.user.steamUsername, inline: true },
      { name: 'Monto', value: `$${bt.amountARS.toLocaleString()} ARS`, inline: true },
      { name: 'Coins', value: bt.coinsAwarded.toLocaleString(), inline: true },
      { name: 'Ref', value: bt.reference, inline: true },
    ])
    return res.json({ ok: true })
  }

  // TOURNAMENT_ENTRY
  if (!bt.tournamentId) return res.status(400).json({ error: 'Falta tournamentId en la transferencia' })

  const tournament = await prisma.tournament.findUnique({
    where: { id: bt.tournamentId },
    select: { status: true, entryFee: true, name: true },
  })
  if (!tournament) return res.status(404).json({ error: 'Torneo no encontrado' })
  if (!['UPCOMING', 'REGISTRATION_OPEN'].includes(tournament.status)) {
    return res.status(400).json({ error: 'El torneo ya no acepta inscripciones' })
  }

  const alreadyReg = await prisma.tournamentRegistration.findUnique({
    where: { userId_tournamentId: { userId: bt.userId, tournamentId: bt.tournamentId } },
  })
  if (alreadyReg) {
    // Mark approved anyway (idempotent) but don't double-register
    await prisma.bankTransfer.update({
      where: { id: bt.id },
      data: { status: 'APPROVED', completedAt: new Date(), adminNotes: (adminNotes ?? '') + ' [ya registrado]' },
    })
    return res.json({ ok: true, warning: 'Usuario ya estaba registrado' })
  }

  await prisma.$transaction(async (tx) => {
    await tx.tournamentRegistration.create({
      data: { userId: bt.userId, tournamentId: bt.tournamentId!, status: 'CONFIRMED' },
    })
    // Accounting entry: entry fee paid via bank transfer (no coin balance change)
    const user = await tx.user.findUnique({ where: { id: bt.userId }, select: { coins: true } })
    await tx.coinTransaction.create({
      data: {
        userId: bt.userId,
        type: 'TOURNAMENT_ENTRY_FEE',
        amount: 0, // no coin deduction — paid via bank transfer
        balance: user?.coins ?? 0,
        description: `Inscripción — ${tournament.name} (pagado por transferencia ${bt.reference})`,
        tournamentId: bt.tournamentId!,
      },
    })
    await tx.tournament.update({
      where: { id: bt.tournamentId! },
      data: { prizePool: { increment: bt.coinsAwarded } },
    })
    await tx.bankTransfer.update({
      where: { id: bt.id },
      data: { status: 'APPROVED', completedAt: new Date(), adminNotes: adminNotes ?? null },
    })
  })

  sendAlert('info', 'Inscripción por transferencia aprobada', `Usuario inscripto a torneo por transferencia bancaria.`, [
    { name: 'Usuario', value: bt.user.steamUsername, inline: true },
    { name: 'Torneo', value: tournament.name, inline: true },
    { name: 'Ref', value: bt.reference, inline: true },
  ])
  res.json({ ok: true })
})

// POST /api/bank-transfers/admin/:id/reject  (admin)
bankTransfersRouter.post('/admin/:id/reject', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { adminNotes } = req.body as { adminNotes?: string }

  const bt = await prisma.bankTransfer.findUnique({ where: { id: req.params.id } })
  if (!bt) return res.status(404).json({ error: 'Transferencia no encontrada' })
  if (bt.status !== 'PENDING') return res.status(400).json({ error: 'La transferencia ya fue procesada' })

  await prisma.bankTransfer.update({
    where: { id: bt.id },
    data: { status: 'REJECTED', completedAt: new Date(), adminNotes: adminNotes ?? null },
  })

  res.json({ ok: true })
})
