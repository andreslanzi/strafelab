import { Router, Response, Request } from 'express'
import crypto from 'crypto'
import { MercadoPagoConfig, Preference, Payment } from 'mercadopago'
import { prisma } from '../lib/prisma'
import { requireAuth, requireAdmin, AuthRequest } from '../middleware/auth'
import { notifyDeposit } from '../lib/depositNotify'

export const paymentsRouter = Router()

const MIN_AMOUNT = 100
const MAX_AMOUNT = 50000
// MercadoPago commission: 5.99% base + 21% IVA over the commission ≈ 7.25%
// We use 7.99% to have a small buffer and avoid rounding losses
const MP_FEE_RATE = 0.0799

function getMpClient() {
  return new MercadoPagoConfig({
    accessToken: process.env.MERCADOPAGO_ACCESS_TOKEN!,
  })
}

// POST /api/payments/create-preference
paymentsRouter.post('/create-preference', requireAuth, async (req: AuthRequest, res: Response) => {
  const { amountARS, tournamentId } = req.body as { amountARS: number; tournamentId?: string }

  if (!amountARS || isNaN(amountARS) || amountARS < MIN_AMOUNT || amountARS > MAX_AMOUNT) {
    return res.status(400).json({ error: `El monto debe estar entre $${MIN_AMOUNT} y $${MAX_AMOUNT} ARS` })
  }

  const amount = Math.floor(amountARS)

  // ── Optional tournament linking ───────────────────────────────────────────
  let linkedTournamentId: string | null = null
  let tournamentName: string | null = null
  if (tournamentId) {
    const tournament = await prisma.tournament.findUnique({
      where: { id: tournamentId },
      select: { id: true, name: true, entryFee: true, status: true },
    })
    if (!tournament) return res.status(404).json({ error: 'Torneo no encontrado' })
    if (!['UPCOMING', 'REGISTRATION_OPEN'].includes(tournament.status)) {
      return res.status(400).json({ error: 'El torneo no está aceptando inscripciones' })
    }
    if (tournament.entryFee === 0) {
      return res.status(400).json({ error: 'Este torneo es gratuito, inscribíte directamente' })
    }
    if (amount < tournament.entryFee) {
      return res.status(400).json({ error: `El monto mínimo para inscribirte es $${tournament.entryFee.toLocaleString()} ARS` })
    }
    linkedTournamentId = tournamentId
    tournamentName = tournament.name
  }

  // Gross up the charge so that after MP's commission we receive exactly `amount`
  const grossAmount = Math.ceil(amount / (1 - MP_FEE_RATE))

  const user = await prisma.user.findUnique({ where: { id: req.userId! }, select: { steamUsername: true } })
  if (!user) return res.status(404).json({ error: 'Usuario no encontrado' })

  const client = getMpClient()
  const preferenceApi = new Preference(client)

  const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173'

  const title = tournamentName
    ? `Inscripción ${tournamentName} — ${amount.toLocaleString()} coins`
    : `Recarga de monedas — ${amount.toLocaleString()} coins`

  const preference = await preferenceApi.create({
    body: {
      items: [
        {
          id: 'coins',
          title,
          quantity: 1,
          unit_price: grossAmount,
          currency_id: 'ARS',
        },
      ],
      payer: { name: user.steamUsername },
      back_urls: {
        success: `${clientUrl}/payments/result?status=success`,
        failure: `${clientUrl}/payments/result?status=failure`,
        pending: `${clientUrl}/payments/result?status=pending`,
      },
      auto_return: 'approved',
      notification_url: `${process.env.SERVER_URL || 'http://localhost:3001'}/api/payments/webhook`,
      external_reference: req.userId!,
      metadata: { userId: req.userId!, tournamentId: linkedTournamentId },
    },
  })

  // Save pending payment
  await prisma.payment.create({
    data: {
      userId: req.userId!,
      amountARS: amount,
      coinsAwarded: amount,
      preferenceId: preference.id!,
      tournamentId: linkedTournamentId,
    },
  })

  res.json({ initPoint: preference.init_point })
})

// POST /api/payments/webhook — MercadoPago notification
paymentsRouter.post('/webhook', async (req: Request, res: Response) => {
  // Validate signature
  const secret = process.env.MERCADOPAGO_WEBHOOK_SECRET
  if (secret) {
    const xSignature = req.headers['x-signature'] as string
    const xRequestId = req.headers['x-request-id'] as string
    const dataId = req.query['data.id'] as string

    if (xSignature && xRequestId && dataId) {
      const manifest = `id:${dataId};request-id:${xRequestId};ts:${xSignature.split(',').find(s => s.startsWith('ts='))?.split('=')[1]};`
      const expectedHash = crypto
        .createHmac('sha256', secret)
        .update(manifest)
        .digest('hex')
      const receivedHash = xSignature.split(',').find(s => s.startsWith('v1='))?.split('=')[1]
      if (expectedHash !== receivedHash) {
        return res.status(401).json({ error: 'Invalid signature' })
      }
    }
  }

  const { type, data } = req.body
  console.log('[Webhook] received:', JSON.stringify({ type, dataId: data?.id, body: req.body }))
  if (type !== 'payment' || !data?.id) return res.sendStatus(200)

  try {
    const client = getMpClient()
    const paymentApi = new Payment(client)
    const mpPayment = await paymentApi.get({ id: data.id })

    const preferenceId = (mpPayment as any).preference_id as string | null | undefined
    const externalRef = (mpPayment as any).external_reference as string | null | undefined
    const status = mpPayment.status
    const mpId = String(mpPayment.id)

    console.log('[Webhook] payment fetched:', { mpId, status, preferenceId, externalRef })

    // Look up payment: prefer preferenceId, fall back to external_reference (userId)
    let payment = preferenceId
      ? await prisma.payment.findUnique({ where: { preferenceId }, include: { tournament: { select: { id: true, name: true, status: true, entryFee: true, maxPlayers: true } } } })
      : null

    if (!payment && externalRef) {
      console.log('[Webhook] preferenceId not found, trying external_reference (userId):', externalRef)
      payment = await prisma.payment.findFirst({
        where: { userId: externalRef, status: 'PENDING' },
        orderBy: { createdAt: 'desc' },
        include: { tournament: { select: { id: true, name: true, status: true, entryFee: true, maxPlayers: true } } },
      })
    }

    if (!payment) {
      console.log('[Webhook] no payment found for preferenceId:', preferenceId, 'externalRef:', externalRef)
      return res.sendStatus(200)
    }
    if (payment.status === 'APPROVED') {
      console.log('[Webhook] already approved, skipping (idempotent)')
      return res.sendStatus(200)
    }

    console.log('[Webhook] processing status:', status, 'for payment:', payment.id)

    if (status === 'approved') {
      let autoRegistered = false
      let regSkipReason: string | null = null

      await prisma.$transaction(async (tx) => {
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: 'APPROVED', mercadopagoId: mpId, completedAt: new Date() },
        })
        // ── 1. Credit coins ──────────────────────────────────────────────────
        const updatedUser = await tx.user.update({
          where: { id: payment.userId },
          data: { coins: { increment: payment.coinsAwarded } },
        })
        await tx.coinTransaction.create({
          data: {
            userId: payment.userId,
            type: 'PAYMENT',
            amount: payment.coinsAwarded,
            balance: updatedUser.coins,
            description: `Recarga MercadoPago — $${payment.amountARS.toLocaleString()} ARS`,
          },
        })
        // ── 2. Optional: auto-register to linked tournament ──────────────────
        if (payment.tournamentId && payment.tournament) {
          const confirmedCount = await tx.tournamentRegistration.count({
            where: { tournamentId: payment.tournamentId, status: 'CONFIRMED' },
          })
          const alreadyReg = await tx.tournamentRegistration.findUnique({
            where: { userId_tournamentId: { userId: payment.userId, tournamentId: payment.tournamentId } },
          })
          const tournamentOpen = ['UPCOMING', 'REGISTRATION_OPEN'].includes(payment.tournament.status)
          const notFull = payment.tournament.maxPlayers === null || confirmedCount < payment.tournament.maxPlayers
          const canAfford = updatedUser.coins >= payment.tournament.entryFee

          if (!tournamentOpen) {
            regSkipReason = 'torneo cerrado'
          } else if (alreadyReg) {
            regSkipReason = 'ya inscripto'
          } else if (!notFull) {
            regSkipReason = 'torneo lleno'
          } else if (!canAfford) {
            regSkipReason = 'saldo insuficiente post-crédito'
          } else {
            const userAfterFee = await tx.user.update({
              where: { id: payment.userId },
              data: { coins: { decrement: payment.tournament.entryFee } },
              select: { coins: true },
            })
            await tx.coinTransaction.create({
              data: {
                userId: payment.userId,
                type: 'TOURNAMENT_ENTRY_FEE',
                amount: -payment.tournament.entryFee,
                balance: userAfterFee.coins,
                description: `Inscripción — ${payment.tournament.name} (via MercadoPago)`,
                tournamentId: payment.tournamentId,
              },
            })
            await tx.tournamentRegistration.create({
              data: { userId: payment.userId, tournamentId: payment.tournamentId, status: 'CONFIRMED' },
            })
            await tx.tournament.update({
              where: { id: payment.tournamentId },
              data: { prizePool: { increment: payment.tournament.entryFee } },
            })
            autoRegistered = true
          }
        }
      })

      if (payment.tournamentId && payment.tournament) {
        console.log(`[Webhook] tournament auto-registration: ${autoRegistered ? 'OK' : `skipped (${regSkipReason})`}`)
      }

      // Discord: pago aprobado
      const mpUser = await prisma.user.findUnique({ where: { id: payment.userId }, select: { steamUsername: true } })
      const mpFields: { name: string; value: string; inline: boolean }[] = [
        { name: 'Usuario',  value: mpUser?.steamUsername ?? payment.userId, inline: true },
        { name: 'Monto',    value: `$${payment.amountARS.toLocaleString()} ARS`, inline: true },
        { name: 'Coins',    value: payment.coinsAwarded.toLocaleString(), inline: true },
        { name: 'MP ID',    value: mpId, inline: true },
      ]
      if (payment.tournamentId && payment.tournament) {
        mpFields.push({
          name: 'Torneo',
          value: autoRegistered
            ? `✅ Inscripto a ${payment.tournament.name}`
            : `⚠️ ${payment.tournament.name} — omitido (${regSkipReason})`,
          inline: false,
        })
      }
      notifyDeposit('success', '💳 Pago MercadoPago aprobado — coins acreditados', mpFields)

    } else if (status === 'rejected') {
      await prisma.payment.update({
        where: { id: payment.id },
        data: { status: 'REJECTED', mercadopagoId: mpId },
      })
      const user = await prisma.user.findUnique({ where: { id: payment.userId }, select: { steamUsername: true } })
      notifyDeposit('warning', '⚠️ Pago MercadoPago rechazado', [
        { name: 'Usuario', value: user?.steamUsername ?? payment.userId, inline: true },
        { name: 'Monto',   value: `$${payment.amountARS.toLocaleString()} ARS`, inline: true },
        { name: 'MP ID',   value: mpId, inline: true },
      ])
    } else if (status === 'cancelled') {
      await prisma.payment.update({
        where: { id: payment.id },
        data: { status: 'CANCELLED', mercadopagoId: mpId },
      })
    }
  } catch (err) {
    console.error('Payment webhook error:', err)
    notifyDeposit('danger', '🚨 Error crítico en webhook MercadoPago — coins NO acreditados', [
      { name: 'Error',     value: String(err).slice(0, 300), inline: false },
      { name: 'MP ID',     value: String(data?.id ?? 'unknown'), inline: true },
    ])
  }

  res.sendStatus(200)
})

// GET /api/payments/my-history
paymentsRouter.get('/my-history', requireAuth, async (req: AuthRequest, res: Response) => {
  const payments = await prisma.payment.findMany({
    where: { userId: req.userId! },
    orderBy: { createdAt: 'desc' },
    take: 20,
  })
  res.json(payments)
})

// GET /api/payments/admin/transactions [ADMIN]
// Returns all MercadoPago deposits + marketplace orders with user billing info
paymentsRouter.get('/admin/transactions', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  const userSelect = {
    id: true,
    steamId: true,
    steamUsername: true,
    steamAvatar: true,
    firstName: true,
    lastName: true,
    email: true,
    address: true,
    city: true,
    country: true,
    postalCode: true,
    coins: true,
  }

  const [deposits, orders] = await Promise.all([
    prisma.payment.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { user: { select: userSelect } },
    }),
    prisma.marketplaceOrder.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        user: { select: userSelect },
        item: { select: { id: true, name: true, category: true, imageUrl: true } },
      },
    }),
  ])

  res.json({ deposits, orders })
})

// GET /api/payments/admin/platform-stats [ADMIN]
// KPIs: total coins issued via MP + BT, platform wallet balance
paymentsRouter.get('/admin/platform-stats', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  const [mpAgg, btAgg, wallet] = await Promise.all([
    prisma.payment.aggregate({
      _sum: { coinsAwarded: true },
      where: { status: 'APPROVED' },
    }),
    prisma.bankTransfer.aggregate({
      _sum: { coinsAwarded: true },
      where: { status: 'APPROVED' },
    }),
    prisma.platformWallet.findUnique({ where: { id: 'main' } }),
  ])
  res.json({
    mpCoinsIssued:     mpAgg._sum.coinsAwarded  ?? 0,
    btCoinsIssued:     btAgg._sum.coinsAwarded  ?? 0,
    platformBalance:   wallet?.balance           ?? 0,
  })
})

// GET /api/payments/admin/coin-usage [ADMIN]
// All CoinTransactions (last 500) with user info for the usage analytics tab
paymentsRouter.get('/admin/coin-usage', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const type = (req.query.type as string | undefined) || undefined
  const txs = await prisma.coinTransaction.findMany({
    where: type ? { type: type as any } : undefined,
    orderBy: { createdAt: 'desc' },
    take: 500,
    include: {
      user: { select: { id: true, steamId: true, steamUsername: true, steamAvatar: true } },
      tournament: { select: { id: true, name: true } },
    },
  })
  res.json(txs)
})

// DELETE /api/payments/admin/deposits  [ADMIN] — eliminar depósitos (single o bulk)
// body: { ids: string[] }
paymentsRouter.delete('/admin/deposits', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { ids } = req.body as { ids?: string[] }
  if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: 'ids requeridos' })
  const { count } = await prisma.payment.deleteMany({ where: { id: { in: ids } } })
  res.json({ ok: true, deleted: count })
})

// DELETE /api/payments/admin/coin-usage  [ADMIN] — eliminar coin transactions
// body: { ids: string[] }
paymentsRouter.delete('/admin/coin-usage', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { ids } = req.body as { ids?: string[] }
  if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: 'ids requeridos' })
  const { count } = await prisma.coinTransaction.deleteMany({ where: { id: { in: ids } } })
  res.json({ ok: true, deleted: count })
})
