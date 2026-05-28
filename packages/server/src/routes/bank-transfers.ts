import { Router, Response } from 'express'
import { prisma } from '../lib/prisma'
import { requireAuth, requireAdmin, AuthRequest } from '../middleware/auth'
import { notifyDeposit } from '../lib/depositNotify'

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
// Always purpose=COINS. Optional tournamentId: if provided, admin approval will
// also auto-register the user to that tournament after crediting coins.
bankTransfersRouter.post('/request', requireAuth, async (req: AuthRequest, res: Response) => {
  const { amountARS, tournamentId, payerCbu, payerName, faceitTeamId, faceitTeamName, faceitTeamAvatar } = req.body as {
    amountARS: number
    tournamentId?: string
    payerCbu?: string
    payerName?: string
    faceitTeamId?: string
    faceitTeamName?: string
    faceitTeamAvatar?: string | null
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

  // ── Optional tournament linking ─────────────────────────────────────────────
  let linkedTournamentId: string | null = null
  if (tournamentId) {
    const tournament = await prisma.tournament.findUnique({
      where: { id: tournamentId },
      select: { id: true, name: true, entryFee: true, status: true, maxPlayers: true, format: true },
    })
    if (!tournament) return res.status(404).json({ error: 'Torneo no encontrado' })
    if (!['UPCOMING', 'REGISTRATION_OPEN'].includes(tournament.status)) {
      return res.status(400).json({ error: 'El torneo no está aceptando inscripciones' })
    }
    if (tournament.entryFee === 0) {
      return res.status(400).json({ error: 'Este torneo es gratuito, inscribíte directamente sin transferencia' })
    }
    if (amount < tournament.entryFee) {
      return res.status(400).json({ error: `El monto mínimo para inscribirte a este torneo es $${tournament.entryFee.toLocaleString()} ARS` })
    }
    // For PREMADE tournaments, a FACEIT team selection is required
    if (tournament.format === 'PREMADE' && !faceitTeamId) {
      return res.status(400).json({ error: 'Este torneo es por equipos — seleccioná tu equipo de FACEIT antes de continuar' })
    }
    // Check not already registered
    const existing = await prisma.tournamentRegistration.findUnique({
      where: { userId_tournamentId: { userId: req.userId!, tournamentId } },
    })
    if (existing) return res.status(400).json({ error: 'Ya estás inscrito en este torneo' })
    // Check no pending transfer for same tournament
    const pendingBt = await prisma.bankTransfer.findFirst({
      where: { userId: req.userId!, tournamentId, status: 'PENDING' },
    })
    if (pendingBt) return res.status(400).json({ error: 'Ya tenés una transferencia pendiente para este torneo' })

    linkedTournamentId = tournamentId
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
      purpose: 'COINS',
      tournamentId: linkedTournamentId,
      payerCbu: cbuClean,
      payerName: payerName!.trim(),
      // Store FACEIT team selection for PREMADE tournaments
      faceitTeamId: faceitTeamId ?? null,
      faceitTeamName: faceitTeamName ?? null,
      faceitTeamAvatar: faceitTeamAvatar ?? null,
    },
  })

  // Notify on creation so admin knows immediately, even if user never reaches confirm-sent
  {
    const user = await prisma.user.findUnique({ where: { id: req.userId! }, select: { steamUsername: true } })
    const tournament = linkedTournamentId
      ? await prisma.tournament.findUnique({ where: { id: linkedTournamentId }, select: { name: true, entryFee: true } })
      : null
    const fields: { name: string; value: string; inline: boolean }[] = [
      { name: 'Usuario', value: user?.steamUsername ?? req.userId!, inline: true },
      { name: 'Monto',   value: `$${amount.toLocaleString()} ARS`, inline: true },
      { name: 'Coins',   value: `${amount.toLocaleString()} coins`, inline: true },
      { name: 'Ref',     value: bt.reference, inline: true },
      { name: 'Pagador', value: `${bt.payerName} — CBU: ${bt.payerCbu}`, inline: false },
    ]
    if (tournament) fields.push({ name: 'Torneo vinculado', value: `${tournament.name} (fee: ${tournament.entryFee.toLocaleString()} coins)`, inline: false })
    notifyDeposit('info', '🏦 Nuevo pedido de transferencia bancaria', fields)
  }

  res.json({
    id: bt.id,
    reference: bt.reference,
    amountARS: bt.amountARS,
    tournamentId: bt.tournamentId,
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
    include: {
      user: { select: { steamUsername: true } },
      tournament: { select: { name: true, entryFee: true } },
    },
  })
  if (!bt) return res.status(404).json({ error: 'Transferencia no encontrada' })
  if (bt.userId !== req.userId!) return res.status(403).json({ error: 'No autorizado' })
  if (bt.status !== 'PENDING') return res.status(400).json({ error: 'Esta transferencia ya fue procesada' })

  const fields: { name: string; value: string; inline: boolean }[] = [
    { name: 'Usuario', value: bt.user.steamUsername ?? bt.userId, inline: true },
    { name: 'Monto',   value: `$${bt.amountARS.toLocaleString()} ARS`, inline: true },
    { name: 'Coins',   value: `${bt.coinsAwarded.toLocaleString()} coins`, inline: true },
    { name: 'Ref',     value: bt.reference, inline: true },
    { name: 'Pagador', value: `${bt.payerName ?? '-'} — CBU: ${bt.payerCbu ?? '-'}`, inline: false },
  ]
  if (bt.tournament) {
    fields.push({ name: 'Torneo vinculado', value: `${bt.tournament.name} (fee: ${bt.tournament.entryFee.toLocaleString()} coins)`, inline: false })
  }

  notifyDeposit('info', '🏦 Transferencia enviada — revisión pendiente', fields)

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
// Flow: always credit coins, then optionally auto-register to linked tournament.
bankTransfersRouter.post('/admin/:id/approve', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { adminNotes } = req.body as { adminNotes?: string }

  const bt = await prisma.bankTransfer.findUnique({
    where: { id: req.params.id },
    include: {
      user: { select: { steamUsername: true } },
      tournament: { select: { id: true, name: true, status: true, entryFee: true, maxPlayers: true, format: true } },
    },
  })
  if (!bt) return res.status(404).json({ error: 'Transferencia no encontrada' })
  if (bt.status !== 'PENDING') return res.status(400).json({ error: 'La transferencia ya fue procesada' })

  let autoRegistered = false
  let registrationSkipReason: string | null = null

  await prisma.$transaction(async (tx) => {
    // ── 1. Always credit coins ──────────────────────────────────────────────
    const updatedUser = await tx.user.update({
      where: { id: bt.userId },
      data: { coins: { increment: bt.coinsAwarded } },
      select: { coins: true },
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

    // ── 2. Optional: auto-register to linked tournament ─────────────────────
    if (bt.tournamentId && bt.tournament) {
      const confirmedCount = await tx.tournamentRegistration.count({
        where: { tournamentId: bt.tournamentId, status: 'CONFIRMED' },
      })
      const alreadyReg = await tx.tournamentRegistration.findUnique({
        where: { userId_tournamentId: { userId: bt.userId, tournamentId: bt.tournamentId } },
      })

      const tournamentOpen = ['UPCOMING', 'REGISTRATION_OPEN'].includes(bt.tournament.status)
      const notFull = bt.tournament.maxPlayers === null || confirmedCount < bt.tournament.maxPlayers
      const canAfford = updatedUser.coins >= bt.tournament.entryFee

      if (!tournamentOpen) {
        registrationSkipReason = 'torneo cerrado'
      } else if (alreadyReg) {
        registrationSkipReason = 'ya inscripto'
      } else if (!notFull) {
        registrationSkipReason = 'torneo lleno'
      } else if (!canAfford) {
        registrationSkipReason = 'saldo insuficiente post-crédito'
      } else {
        // Deduct entry fee and register
        const userAfterFee = await tx.user.update({
          where: { id: bt.userId },
          data: { coins: { decrement: bt.tournament.entryFee } },
          select: { coins: true },
        })
        await tx.coinTransaction.create({
          data: {
            userId: bt.userId,
            type: 'TOURNAMENT_ENTRY_FEE',
            amount: -bt.tournament.entryFee,
            balance: userAfterFee.coins,
            description: `Inscripción — ${bt.tournament.name} (via transferencia ${bt.reference})`,
            tournamentId: bt.tournamentId,
          },
        })
        await tx.tournamentRegistration.create({
          data: {
            userId: bt.userId,
            tournamentId: bt.tournamentId,
            status: 'CONFIRMED',
            // Carry over FACEIT team selection for PREMADE tournaments
            ...(bt.tournament?.format === 'PREMADE' && bt.faceitTeamId ? {
              faceitTeamId:     bt.faceitTeamId,
              faceitTeamName:   bt.faceitTeamName,
              faceitTeamAvatar: bt.faceitTeamAvatar,
            } : {}),
          },
        })
        await tx.tournament.update({
          where: { id: bt.tournamentId },
          data: { prizePool: { increment: bt.tournament.entryFee } },
        })
        autoRegistered = true
      }
    }

    // ── 3. Close the bank transfer ──────────────────────────────────────────
    const notes = [adminNotes, registrationSkipReason ? `[inscripción omitida: ${registrationSkipReason}]` : null]
      .filter(Boolean).join(' ') || null
    await tx.bankTransfer.update({
      where: { id: bt.id },
      data: { status: 'APPROVED', completedAt: new Date(), adminNotes: notes },
    })
  })

  // Discord alert
  const alertFields: { name: string; value: string; inline: boolean }[] = [
    { name: 'Usuario', value: bt.user.steamUsername, inline: true },
    { name: 'Monto',   value: `$${bt.amountARS.toLocaleString()} ARS`, inline: true },
    { name: 'Coins',   value: bt.coinsAwarded.toLocaleString(), inline: true },
    { name: 'Ref',     value: bt.reference, inline: true },
  ]
  if (bt.tournament) {
    alertFields.push({
      name: 'Torneo',
      value: autoRegistered
        ? `✅ Inscripto a ${bt.tournament.name}`
        : `⚠️ ${bt.tournament.name} — omitido (${registrationSkipReason})`,
      inline: false,
    })
  }
  notifyDeposit('success', '✅ Transferencia bancaria aprobada — coins acreditados', alertFields)

  return res.json({ ok: true, autoRegistered, registrationSkipReason })
})

// POST /api/bank-transfers/admin/:id/reject  (admin)
bankTransfersRouter.post('/admin/:id/reject', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { adminNotes } = req.body as { adminNotes?: string }

  const bt = await prisma.bankTransfer.findUnique({ where: { id: req.params.id } })
  if (!bt) return res.status(404).json({ error: 'Transferencia no encontrada' })
  if (bt.status !== 'PENDING') return res.status(400).json({ error: 'La transferencia ya fue procesada' })

  const btWithUser = await prisma.bankTransfer.update({
    where: { id: bt.id },
    data: { status: 'REJECTED', completedAt: new Date(), adminNotes: adminNotes ?? null },
    include: { user: { select: { steamUsername: true } } },
  })

  notifyDeposit('warning', '❌ Transferencia bancaria rechazada', [
    { name: 'Usuario', value: btWithUser.user.steamUsername ?? bt.userId, inline: true },
    { name: 'Monto',   value: `$${bt.amountARS.toLocaleString()} ARS`, inline: true },
    { name: 'Ref',     value: bt.reference, inline: true },
    ...(adminNotes ? [{ name: 'Motivo', value: adminNotes, inline: false }] : []),
  ])

  res.json({ ok: true })
})

// DELETE /api/bank-transfers/admin  [ADMIN] — eliminar transferencias bancarias (single o bulk)
// body: { ids: string[] }
bankTransfersRouter.delete('/admin', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { ids } = req.body as { ids?: string[] }
  if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: 'ids requeridos' })
  const { count } = await prisma.bankTransfer.deleteMany({ where: { id: { in: ids } } })
  res.json({ ok: true, deleted: count })
})
