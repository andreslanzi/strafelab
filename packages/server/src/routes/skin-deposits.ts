import { Router, Response } from 'express'
import { Prisma } from '@prisma/client'
import { prisma } from '../lib/prisma'
import { requireAuth, requireAdmin, AuthRequest } from '../middleware/auth'
import { getInventory, InventoryFetchError, SteamInventoryItem } from '../services/steam-inventory.service'
import { getMarketPriceBatch, refreshMarketPrice } from '../services/steam-market.service'
import { classifyItem, computeCoinsOffer, isRejectedByName, MIN_VALUE_USD } from '../services/skin-tier.service'
import { getUSDtoARS } from '../services/exchange-rate.service'
import {
  notifySkinDepositSubmitted,
  notifySkinDepositHeld,
  notifySkinDepositRevoked,
} from '../services/discord.service'

export const skinDepositsRouter = Router()

const QUOTE_TTL_MS = 60 * 60 * 1000 // 1h
const HOLD_DAYS    = 8

// 15 % price buffer — we discount every Steam Market price by this factor before
// classification and coins calculation. Protects against price swings between
// quote time and trade acceptance without changing the tier logic.
const PRICE_BUFFER = 0.85

// ─── User: get admin trade target (where to send the trade) ──────────────────
skinDepositsRouter.get('/admin-target', requireAuth, async (_req: AuthRequest, res: Response) => {
  res.json({
    adminTradeUrl: process.env.ADMIN_TRADE_URL ?? null,
    adminSteamUsername: process.env.ADMIN_STEAM_USERNAME ?? null,
  })
})

// ─── User: load inventory + valuation ─────────────────────────────────────────
// POST /api/skin-deposits/inventory
// Returns: { items: [{ assetId, marketHashName, iconUrl, exterior, type, accept,
//                      tier?, marginPct?, steamMarketUSD?, coinsOffer?, rejectReason? }],
//            exchangeRate, minValueUSD }
skinDepositsRouter.post('/inventory', requireAuth, async (req: AuthRequest, res: Response) => {
  const user = await prisma.user.findUnique({
    where: { id: req.userId! },
    select: { steamId: true, tradeUrl: true },
  })
  if (!user) return res.status(404).json({ error: 'Usuario no encontrado' })
  if (!user.tradeUrl) {
    return res.status(400).json({ error: 'Necesitás configurar tu Trade URL en /profile antes de depositar skins.' })
  }

  let items
  try {
    items = await getInventory(user.steamId)
  } catch (err: any) {
    if (err instanceof InventoryFetchError) {
      const messages: Record<string, string> = {
        PRIVATE: 'Tu inventario de Steam debe ser público. Cambialo en https://steamcommunity.com/my/edit/settings → Privacy.',
        NOT_FOUND: 'No se encontró tu inventario en Steam.',
        RATE_LIMITED: 'Steam está rate-limiteando. Esperá unos minutos e intentá de nuevo.',
        NETWORK: 'No pudimos contactar a Steam. Intentá de nuevo en unos minutos.',
      }
      return res.status(err.code === 'PRIVATE' ? 400 : 502).json({ error: messages[err.code] ?? err.message })
    }
    return res.status(502).json({ error: 'Error consultando Steam' })
  }

  if (items.length === 0) {
    return res.json({ items: [], exchangeRate: await getUSDtoARS(), minValueUSD: MIN_VALUE_USD })
  }

  // Batch price fetch + classification.
  // Pre-filter by name first: skip Steam Market API calls for items that are
  // definitely rejected regardless of price (cases, graffiti, music kits, agents…).
  // This can cut 40–60% of price lookups for a typical inventory.
  const exchangeRate = await getUSDtoARS()
  const pricableNames: string[] = Array.from(new Set<string>(
    items.filter(i => !isRejectedByName(i.marketHashName)).map(i => i.marketHashName)
  ))
  const priceMap = await getMarketPriceBatch(pricableNames)

  const enriched = items.map(item => {
    const price = priceMap.get(item.marketHashName)
    // Apply 15 % buffer before any classification or coins math.
    // User sees the buffered price — not the raw Steam Market price.
    const lowestUSD = price?.lowestUSD != null ? price.lowestUSD * PRICE_BUFFER : null

    // Transient price-fetch failure (rate-limit / network) — don't show as "Sin precio",
    // show a retryable error so the user knows to reload, not that the item is worthless.
    if (price?.failed) {
      return {
        assetId: item.assetId,
        marketHashName: item.marketHashName,
        iconUrl: item.iconUrl,
        exterior: item.exterior,
        type: item.type,
        accept: false as const,
        steamMarketUSD: null,
        rejectReason: 'Error al consultar precio — recargá el inventario',
        fetchError: true,
      }
    }

    const classification = classifyItem(item.marketHashName, lowestUSD)

    if (classification.accept) {
      const coinsOffer = computeCoinsOffer(lowestUSD!, classification.marginPct, exchangeRate)
      return {
        assetId: item.assetId,
        marketHashName: item.marketHashName,
        iconUrl: item.iconUrl,
        exterior: item.exterior,
        type: item.type,
        accept: true as const,
        // NOTE: tier and marginPct intentionally omitted from response — internal only
        steamMarketUSD: lowestUSD,
        coinsOffer,
      }
    }

    return {
      assetId: item.assetId,
      marketHashName: item.marketHashName,
      iconUrl: item.iconUrl,
      exterior: item.exterior,
      type: item.type,
      accept: false as const,
      steamMarketUSD: lowestUSD,
      rejectReason: classification.rejectReason,
    }
  })

  res.json({ items: enriched, exchangeRate, minValueUSD: MIN_VALUE_USD })
})

// ─── User: create deposit (auto-quoted) ───────────────────────────────────────
// POST /api/skin-deposits  Body: { itemAssetIds: string[] }
skinDepositsRouter.post('/', requireAuth, async (req: AuthRequest, res: Response) => {
  const { itemAssetIds } = req.body as { itemAssetIds?: string[] }
  if (!Array.isArray(itemAssetIds) || itemAssetIds.length === 0) {
    return res.status(400).json({ error: 'Seleccioná al menos un item' })
  }
  if (itemAssetIds.length > 30) {
    return res.status(400).json({ error: 'Máximo 30 items por depósito' })
  }

  const user = await prisma.user.findUnique({
    where: { id: req.userId! },
    select: { id: true, steamId: true, steamUsername: true, tradeUrl: true },
  })
  if (!user) return res.status(404).json({ error: 'Usuario no encontrado' })
  if (!user.tradeUrl) return res.status(400).json({ error: 'Configurá tu Trade URL primero' })

  // Re-fetch inventory at submission time (security: don't trust client-side prices).
  // Uses server-side cache (3 min TTL) so if user just loaded inventory it's instant.
  let inventory
  try {
    inventory = await getInventory(user.steamId)
  } catch (err: any) {
    return res.status(502).json({ error: err?.message ?? 'Error consultando inventario de Steam' })
  }

  const itemMap = new Map<string, SteamInventoryItem>(inventory.map(i => [i.assetId, i] as const))
  const exchangeRate = await getUSDtoARS()

  // Validate every requested item is in user's inventory and acceptable
  const itemsForDeposit: {
    marketHashName: string
    assetId: string
    iconUrl: string
    steamMarketUSD: number
    tier: string
    marginPct: number
    coinsOffer: number
  }[] = []

  for (const assetId of itemAssetIds) {
    const inv = itemMap.get(assetId)
    if (!inv) {
      return res.status(400).json({ error: `Item ${assetId} no está en tu inventario o no es tradeable.` })
    }
    const price = await refreshMarketPrice(inv.marketHashName)
    // Same 15 % buffer as the inventory preview — quotes must be consistent with what user saw.
    const lowestUSD = price.lowestUSD != null ? price.lowestUSD * PRICE_BUFFER : null
    const classification = classifyItem(inv.marketHashName, lowestUSD)
    if (!classification.accept) {
      return res.status(400).json({ error: `"${inv.marketHashName}" no es elegible: ${classification.rejectReason}` })
    }
    const coinsOffer = computeCoinsOffer(lowestUSD!, classification.marginPct, exchangeRate)
    itemsForDeposit.push({
      marketHashName: inv.marketHashName,
      assetId: inv.assetId,
      iconUrl: inv.iconUrl,
      steamMarketUSD: lowestUSD!,
      tier: classification.tier,
      marginPct: classification.marginPct,
      coinsOffer,
    })
  }

  const totalValueUSD = itemsForDeposit.reduce((s, i) => s + i.steamMarketUSD, 0)
  const totalCoinsOffer = itemsForDeposit.reduce((s, i) => s + i.coinsOffer, 0)
  const totalValueARS = Math.floor(totalValueUSD * exchangeRate)

  const now = new Date()
  const expiresAt = new Date(now.getTime() + QUOTE_TTL_MS)

  const deposit = await prisma.skinDeposit.create({
    data: {
      userId: user.id,
      status: 'QUOTED',
      totalValueUSD,
      totalValueARS,
      totalCoinsOffer,
      exchangeRate,
      quotedAt: now,
      createdAt: now,
      expiresAt,
      items: {
        create: itemsForDeposit,
      },
    },
    include: { items: true },
  })

  res.json(deposit)
})

// ─── User: their deposits ─────────────────────────────────────────────────────
skinDepositsRouter.get('/mine', requireAuth, async (req: AuthRequest, res: Response) => {
  const deposits = await prisma.skinDeposit.findMany({
    where: { userId: req.userId! },
    orderBy: { createdAt: 'desc' },
    include: { items: true },
    take: 50,
  })
  res.json(deposits)
})

// ─── User: HELD coins summary ─────────────────────────────────────────────────
skinDepositsRouter.get('/mine/pending', requireAuth, async (req: AuthRequest, res: Response) => {
  const held = await prisma.skinDeposit.findMany({
    where: { userId: req.userId!, status: 'HELD' },
    select: { id: true, totalCoinsOffer: true, releaseAt: true, tradeAcceptedAt: true },
    orderBy: { releaseAt: 'asc' },
  })
  const totalHeldCoins = held.reduce((s, d) => s + d.totalCoinsOffer, 0)
  res.json({ deposits: held, totalHeldCoins })
})

// ─── User: mark trade sent (QUOTED → AWAITING_ACCEPT) ─────────────────────────
skinDepositsRouter.post('/:id/sent', requireAuth, async (req: AuthRequest, res: Response) => {
  const deposit = await prisma.skinDeposit.findUnique({
    where: { id: req.params.id },
    include: { user: { select: { steamUsername: true } }, items: true },
  })
  if (!deposit) return res.status(404).json({ error: 'Depósito no encontrado' })
  if (deposit.userId !== req.userId) return res.status(403).json({ error: 'No autorizado' })
  if (deposit.status !== 'QUOTED') {
    return res.status(400).json({ error: `El depósito está en estado ${deposit.status}, no se puede marcar como enviado` })
  }
  if (deposit.expiresAt < new Date()) {
    await prisma.skinDeposit.update({ where: { id: deposit.id }, data: { status: 'EXPIRED' } })
    return res.status(400).json({ error: 'El quote expiró. Volvé a iniciar el depósito.' })
  }

  const updated = await prisma.skinDeposit.update({
    where: { id: deposit.id },
    data: { status: 'AWAITING_ACCEPT', userSentTradeAt: new Date() },
    include: { items: true },
  })

  // Fire-and-forget Discord notif to admin
  notifySkinDepositSubmitted({
    id: deposit.id,
    username: deposit.user.steamUsername,
    totalValueUSD: deposit.totalValueUSD,
    totalCoinsOffer: deposit.totalCoinsOffer,
    itemsCount: deposit.items.length,
  }).catch(() => {})

  res.json(updated)
})

// ─── User: cancel ──────────────────────────────────────────────────────────────
skinDepositsRouter.delete('/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const deposit = await prisma.skinDeposit.findUnique({ where: { id: req.params.id } })
  if (!deposit) return res.status(404).json({ error: 'Depósito no encontrado' })
  if (deposit.userId !== req.userId) return res.status(403).json({ error: 'No autorizado' })
  if (!['QUOTED', 'AWAITING_ACCEPT'].includes(deposit.status)) {
    return res.status(400).json({ error: `No se puede cancelar un depósito en estado ${deposit.status}` })
  }

  const updated = await prisma.skinDeposit.update({
    where: { id: deposit.id },
    data: { status: 'CANCELLED' },
  })
  res.json(updated)
})

// ─── Admin: list active deposits ──────────────────────────────────────────────
skinDepositsRouter.get('/admin', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  const deposits = await prisma.skinDeposit.findMany({
    where: { status: { in: ['AWAITING_ACCEPT', 'HELD'] } },
    orderBy: { createdAt: 'asc' }, // oldest first — actionable
    include: {
      items: true,
      user: { select: { id: true, steamId: true, steamUsername: true, steamAvatar: true, tradeUrl: true } },
    },
  })

  // Live re-pricing for AWAITING_ACCEPT deposits — admin needs to see if price moved
  const enriched = await Promise.all(
    deposits.map(async d => {
      let liveTotalUSD: number | null = null
      if (d.status === 'AWAITING_ACCEPT') {
        let sum = 0
        for (const it of d.items) {
          const price = await refreshMarketPrice(it.marketHashName)
          if (price.lowestUSD == null) { sum = NaN; break }
          sum += price.lowestUSD
        }
        liveTotalUSD = isNaN(sum) ? null : sum
      }
      const deltaPct =
        liveTotalUSD != null && d.totalValueUSD > 0
          ? ((liveTotalUSD - d.totalValueUSD) / d.totalValueUSD) * 100
          : null
      return { ...d, liveTotalUSD, deltaPct }
    })
  )

  res.json(enriched)
})

// ─── Admin: history (all deposits) ────────────────────────────────────────────
skinDepositsRouter.get('/admin/history', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { status, userId, dateFrom, dateTo, minValueUSD, limit = '100', offset = '0' } = req.query

  const where: Prisma.SkinDepositWhereInput = {}
  if (typeof status === 'string') {
    where.status = status as any
  } else if (Array.isArray(status)) {
    where.status = { in: status as any }
  }
  if (typeof userId === 'string') where.userId = userId
  if (typeof dateFrom === 'string') where.createdAt = { ...(where.createdAt as any), gte: new Date(dateFrom) }
  if (typeof dateTo === 'string') where.createdAt = { ...(where.createdAt as any), lte: new Date(dateTo) }
  if (typeof minValueUSD === 'string') where.totalValueUSD = { gte: Number(minValueUSD) }

  const [deposits, total] = await Promise.all([
    prisma.skinDeposit.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        items: true,
        user: { select: { id: true, steamId: true, steamUsername: true, steamAvatar: true } },
        inventoryRows: { select: { id: true, liquidated: true, liquidationUSD: true, liquidationPlatform: true } },
        coinTransactions: { select: { id: true, amount: true, createdAt: true } },
      },
      take: Math.min(Number(limit) || 100, 500),
      skip: Number(offset) || 0,
    }),
    prisma.skinDeposit.count({ where }),
  ])

  // KPIs (over the entire matching set, not just the page)
  const kpiAgg = await prisma.skinDeposit.aggregate({
    where,
    _count: { _all: true },
    _sum: { totalValueUSD: true, totalValueARS: true, totalCoinsOffer: true },
  })

  const releasedCount = await prisma.skinDeposit.count({ where: { ...where, status: 'RELEASED' } })
  const releasedSum = await prisma.skinDeposit.aggregate({
    where: { ...where, status: 'RELEASED' },
    _sum: { totalValueUSD: true, totalCoinsOffer: true, totalValueARS: true },
  })

  const rejectedCount = await prisma.skinDeposit.count({ where: { ...where, status: 'REJECTED' } })
  const expiredCount = await prisma.skinDeposit.count({ where: { ...where, status: 'EXPIRED' } })
  const revokedCount = await prisma.skinDeposit.count({ where: { ...where, status: 'REVOKED' } })
  const cancelledCount = await prisma.skinDeposit.count({ where: { ...where, status: 'CANCELLED' } })

  // P&L: sum of liquidationUSD - costBasisARS (with appropriate exchangeRate)
  const liquidatedRows = await prisma.skinInventory.findMany({
    where: { liquidated: true },
    select: { liquidationUSD: true, costBasisARS: true, deposit: { select: { exchangeRate: true } } },
  })
  let realizedPnLUSD = 0
  let realizedPnLARS = 0
  for (const row of liquidatedRows) {
    if (row.liquidationUSD == null) continue
    const xr = row.deposit?.exchangeRate ?? 1000
    realizedPnLUSD += row.liquidationUSD - row.costBasisARS / xr
    realizedPnLARS += row.liquidationUSD * xr - row.costBasisARS
  }

  const unrealizedRows = await prisma.skinInventory.findMany({
    where: { liquidated: false },
    select: { steamMarketUSDAtAcquisition: true, costBasisARS: true, deposit: { select: { exchangeRate: true } } },
  })
  let unrealizedInventoryUSD = 0
  for (const row of unrealizedRows) {
    unrealizedInventoryUSD += row.steamMarketUSDAtAcquisition * 0.88 // ~88% asumiendo Skinport fee
  }

  res.json({
    deposits,
    total,
    kpis: {
      depositsCreated: kpiAgg._count._all,
      releasedCount,
      conversionPct: kpiAgg._count._all > 0 ? (releasedCount / kpiAgg._count._all) * 100 : 0,
      totalCoinsPaid: releasedSum._sum.totalCoinsOffer ?? 0,
      totalCostBasisARS: releasedSum._sum.totalValueARS ?? 0,
      totalSteamMarketUSD: releasedSum._sum.totalValueUSD ?? 0,
      realizedPnLUSD,
      realizedPnLARS,
      unrealizedInventoryUSD,
      rejectedCount,
      expiredCount,
      revokedCount,
      cancelledCount,
      rejectionRatePct: kpiAgg._count._all > 0 ? (rejectedCount / kpiAgg._count._all) * 100 : 0,
      revokeRatePct: kpiAgg._count._all > 0 ? (revokedCount / kpiAgg._count._all) * 100 : 0,
    },
  })
})

// ─── Admin: deposit detail (drill-down) ───────────────────────────────────────
skinDepositsRouter.get('/admin/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const deposit = await prisma.skinDeposit.findUnique({
    where: { id: req.params.id },
    include: {
      items: true,
      user: { select: { id: true, steamId: true, steamUsername: true, steamAvatar: true, tradeUrl: true } },
      inventoryRows: true,
      coinTransactions: true,
    },
  })
  if (!deposit) return res.status(404).json({ error: 'Depósito no encontrado' })
  res.json(deposit)
})

// ─── Admin: action (state machine transitions) ────────────────────────────────
skinDepositsRouter.patch('/:id/admin', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { action, rejectionReason, adminNotes } = req.body as {
    action: 'MARK_TRADE_ACCEPTED' | 'REJECT' | 'MARK_REVOKED'
    rejectionReason?: string
    adminNotes?: string
  }

  const deposit = await prisma.skinDeposit.findUnique({
    where: { id: req.params.id },
    include: { items: true, user: { select: { steamUsername: true } } },
  })
  if (!deposit) return res.status(404).json({ error: 'Depósito no encontrado' })

  switch (action) {
    case 'MARK_TRADE_ACCEPTED': {
      if (deposit.status !== 'AWAITING_ACCEPT') {
        return res.status(400).json({ error: `Solo se puede aceptar desde AWAITING_ACCEPT, actual: ${deposit.status}` })
      }
      const now = new Date()
      const releaseAt = new Date(now.getTime() + HOLD_DAYS * 24 * 60 * 60 * 1000)
      const updated = await prisma.$transaction(async (tx) => {
        const u = await tx.skinDeposit.update({
          where: { id: deposit.id },
          data: {
            status: 'HELD',
            tradeAcceptedAt: now,
            releaseAt,
            adminNotes: adminNotes ?? deposit.adminNotes,
          },
        })
        // Create inventory rows for each item
        for (const it of deposit.items) {
          await tx.skinInventory.create({
            data: {
              skinDepositId: deposit.id,
              marketHashName: it.marketHashName,
              assetId: it.assetId,
              costBasisCoins: it.coinsOffer,
              costBasisARS: Math.floor(it.coinsOffer), // 1 coin = 1 ARS
              steamMarketUSDAtAcquisition: it.steamMarketUSD,
              acquiredFromUserId: deposit.userId,
              acquiredAt: now,
            },
          })
        }
        return u
      })

      notifySkinDepositHeld({
        id: deposit.id,
        username: deposit.user.steamUsername,
        totalValueUSD: deposit.totalValueUSD,
        totalCoinsOffer: deposit.totalCoinsOffer,
        itemsCount: deposit.items.length,
        releaseAt,
      }).catch(() => {})

      return res.json(updated)
    }

    case 'REJECT': {
      if (!['QUOTED', 'AWAITING_ACCEPT'].includes(deposit.status)) {
        return res.status(400).json({ error: `No se puede rechazar un depósito en ${deposit.status}` })
      }
      const updated = await prisma.skinDeposit.update({
        where: { id: deposit.id },
        data: {
          status: 'REJECTED',
          rejectedAt: new Date(),
          rejectionReason: rejectionReason ?? null,
          adminNotes: adminNotes ?? deposit.adminNotes,
        },
      })
      return res.json(updated)
    }

    case 'MARK_REVOKED': {
      if (deposit.status !== 'HELD') {
        return res.status(400).json({ error: `Solo se puede marcar revocada desde HELD, actual: ${deposit.status}` })
      }
      const updated = await prisma.$transaction(async (tx) => {
        const u = await tx.skinDeposit.update({
          where: { id: deposit.id },
          data: {
            status: 'REVOKED',
            revokedAt: new Date(),
            adminNotes: adminNotes ?? deposit.adminNotes,
          },
        })
        // Skin no longer in our inventory — remove
        await tx.skinInventory.deleteMany({ where: { skinDepositId: deposit.id, liquidated: false } })
        return u
      })

      notifySkinDepositRevoked({
        id: deposit.id,
        username: deposit.user.steamUsername,
        totalValueUSD: deposit.totalValueUSD,
        totalCoinsOffer: deposit.totalCoinsOffer,
        itemsCount: deposit.items.length,
      }).catch(() => {})

      return res.json(updated)
    }

    default:
      return res.status(400).json({ error: 'Acción inválida' })
  }
})

// ─── Admin: inventory list ────────────────────────────────────────────────────
skinDepositsRouter.get('/admin/inventory', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  const inventory = await prisma.skinInventory.findMany({
    orderBy: { acquiredAt: 'desc' },
    include: {
      acquiredFrom: { select: { id: true, steamId: true, steamUsername: true, steamAvatar: true } },
      deposit: { select: { id: true, exchangeRate: true } },
    },
  })

  // KPIs
  let costBasisARS = 0
  let liquidatedUSD = 0
  let liquidatedCount = 0
  let unrealizedUSD = 0
  for (const row of inventory) {
    costBasisARS += row.costBasisARS
    if (row.liquidated && row.liquidationUSD != null) {
      liquidatedUSD += row.liquidationUSD
      liquidatedCount += 1
    } else if (!row.liquidated) {
      unrealizedUSD += row.steamMarketUSDAtAcquisition * 0.88
    }
  }

  res.json({
    inventory,
    kpis: {
      total: inventory.length,
      liquidatedCount,
      pendingCount: inventory.length - liquidatedCount,
      costBasisARS,
      liquidatedUSD,
      unrealizedUSD,
    },
  })
})

// ─── Admin: mark inventory liquidated ─────────────────────────────────────────
skinDepositsRouter.patch('/admin/inventory/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { liquidationPlatform, liquidationUSD } = req.body as {
    liquidationPlatform?: string
    liquidationUSD?: number
  }
  if (!liquidationPlatform || typeof liquidationUSD !== 'number' || liquidationUSD < 0) {
    return res.status(400).json({ error: 'Faltan platform y/o priceUSD válidos' })
  }
  const updated = await prisma.skinInventory.update({
    where: { id: req.params.id },
    data: {
      liquidated: true,
      liquidationPlatform,
      liquidationUSD,
      liquidatedAt: new Date(),
    },
  })
  res.json(updated)
})

// DELETE /api/skin-deposits/admin/history  [ADMIN] — eliminar registros del historial (single o bulk)
// body: { ids: string[] }
skinDepositsRouter.delete('/admin/history', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { ids } = req.body as { ids?: string[] }
  if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: 'ids requeridos' })
  const { count } = await prisma.skinDeposit.deleteMany({ where: { id: { in: ids } } })
  res.json({ ok: true, deleted: count })
})

// DELETE /api/skin-deposits/admin/inventory  [ADMIN] — eliminar items del inventario (single o bulk)
// body: { ids: string[] }
skinDepositsRouter.delete('/admin/inventory', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { ids } = req.body as { ids?: string[] }
  if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: 'ids requeridos' })
  const { count } = await prisma.skinInventory.deleteMany({ where: { id: { in: ids } } })
  res.json({ ok: true, deleted: count })
})
