import { Router, Response } from 'express'
import { prisma } from '../lib/prisma'
import { requireAuth, requireAdmin, AuthRequest } from '../middleware/auth'
import { sendAlert } from '../lib/alert'

const CATEGORY_LABELS: Record<string, string> = {
  GIFT_CARD: '🎁 Gift Card',
  CS2_SKIN:  '🔫 CS2 Skin',
  FACEIT:    '⚡ FACEIT',
  OTHER:     '📦 Otro',
}

const APP_URL = (process.env.APP_URL ?? 'https://www.strafe-lab.com').replace(/\/$/, '')

export const marketplaceRouter = Router()

// ── GET /api/marketplace/items ────────────────────────────────────────────────
// Public — returns active items with stock > 0
// Optional query: ?category=GIFT_CARD | CS2_SKIN
// Admin sees all items regardless of isActive/stock
marketplaceRouter.get('/items', async (req: AuthRequest, res: Response) => {
  const { category } = req.query
  const isAdmin = req.isAdmin ?? false

  const where: any = {}
  if (!isAdmin) {
    where.isActive = true
    where.stock = { gt: 0 }
  }
  if (category && ['GIFT_CARD', 'CS2_SKIN', 'FACEIT', 'OTHER'].includes(category as string)) {
    where.category = category
  }

  const items = await prisma.marketplaceItem.findMany({
    where,
    orderBy: [{ category: 'asc' }, { priceCoins: 'asc' }],
  })

  res.json(items)
})

// ── POST /api/marketplace/items ───────────────────────────────────────────────
// Admin — create a new item
marketplaceRouter.post('/items', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { name, description, imageUrl, category, priceCoins, stock } = req.body

  if (!name || typeof name !== 'string') {
    return res.status(400).json({ error: 'Nombre requerido' })
  }
  if (!['GIFT_CARD', 'CS2_SKIN', 'FACEIT', 'OTHER'].includes(category)) {
    return res.status(400).json({ error: 'Categoría inválida' })
  }
  if (!priceCoins || priceCoins < 1) {
    return res.status(400).json({ error: 'Precio inválido' })
  }
  if (stock == null || stock < 0) {
    return res.status(400).json({ error: 'Stock inválido' })
  }

  const item = await prisma.marketplaceItem.create({
    data: {
      name: name.trim(),
      description: description?.trim() || null,
      imageUrl: imageUrl?.trim() || null,
      category,
      priceCoins: Number(priceCoins),
      stock: Number(stock),
    },
  })

  res.status(201).json(item)
})

// ── PUT /api/marketplace/items/:id ────────────────────────────────────────────
// Admin — update item fields (name, price, stock, isActive, etc.)
marketplaceRouter.put('/items/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { name, description, imageUrl, category, priceCoins, stock, isActive } = req.body

  const existing = await prisma.marketplaceItem.findUnique({ where: { id: req.params.id } })
  if (!existing) return res.status(404).json({ error: 'Item no encontrado' })

  const data: any = {}
  if (name !== undefined) data.name = String(name).trim()
  if (description !== undefined) data.description = description?.trim() || null
  if (imageUrl !== undefined) data.imageUrl = imageUrl?.trim() || null
  if (category !== undefined) {
    if (!['GIFT_CARD', 'CS2_SKIN', 'FACEIT', 'OTHER'].includes(category)) {
      return res.status(400).json({ error: 'Categoría inválida' })
    }
    data.category = category
  }
  if (priceCoins !== undefined) data.priceCoins = Number(priceCoins)
  if (stock !== undefined) data.stock = Number(stock)
  if (isActive !== undefined) data.isActive = Boolean(isActive)

  const item = await prisma.marketplaceItem.update({
    where: { id: req.params.id },
    data,
  })

  res.json(item)
})

// ── DELETE /api/marketplace/items/:id ────────────────────────────────────────
// Admin — soft-delete (set isActive=false) if pending orders exist, otherwise hard delete
marketplaceRouter.delete('/items/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const item = await prisma.marketplaceItem.findUnique({ where: { id: req.params.id } })
  if (!item) return res.status(404).json({ error: 'Artículo no encontrado' })

  // Check if item has pending orders — if so, deactivate only
  const pendingOrders = await prisma.marketplaceOrder.count({
    where: { itemId: req.params.id, status: 'PENDING' }
  })

  if (pendingOrders > 0) {
    await prisma.marketplaceItem.update({ where: { id: req.params.id }, data: { isActive: false } })
    return res.json({ ok: true, action: 'deactivated', reason: 'Has pending orders' })
  }

  await prisma.marketplaceItem.delete({ where: { id: req.params.id } })
  res.json({ ok: true, action: 'deleted' })
})

// ── POST /api/marketplace/orders ─────────────────────────────────────────────
// Auth — purchase an item
marketplaceRouter.post('/orders', requireAuth, async (req: AuthRequest, res: Response) => {
  const { itemId } = req.body

  if (!itemId || typeof itemId !== 'string') {
    return res.status(400).json({ error: 'itemId requerido' })
  }

  // Load item
  const item = await prisma.marketplaceItem.findUnique({ where: { id: itemId } })
  if (!item) return res.status(404).json({ error: 'Item no encontrado' })
  if (!item.isActive) return res.status(400).json({ error: 'Este item ya no está disponible' })
  if (item.stock <= 0) return res.status(400).json({ error: 'Sin stock disponible' })

  // Load user
  const user = await prisma.user.findUnique({ where: { id: req.userId } })
  if (!user) return res.status(404).json({ error: 'Usuario no encontrado' })

  // Check balance
  if (user.coins < item.priceCoins) {
    return res.status(400).json({ error: `Coins insuficientes. Necesitás ${item.priceCoins.toLocaleString()} coins` })
  }

  // For CS2 skins, require a Trade URL
  if (item.category === 'CS2_SKIN' && !user.tradeUrl) {
    return res.status(400).json({
      error: 'Necesitás agregar tu Steam Trade URL en tu perfil antes de canjear skins',
      code: 'TRADE_URL_MISSING',
    })
  }

  // Execute purchase atomically
  const order = await prisma.$transaction(async (tx) => {
    // Decrement stock (check again inside transaction)
    const updatedItem = await tx.marketplaceItem.update({
      where: { id: itemId },
      data: { stock: { decrement: 1 } },
    })
    if (updatedItem.stock < 0) {
      throw new Error('OUT_OF_STOCK')
    }

    // Deduct coins from user
    const updatedUser = await tx.user.update({
      where: { id: req.userId },
      data: { coins: { decrement: item.priceCoins } },
    })

    // Create the order (snapshot tradeUrl at purchase time)
    const newOrder = await tx.marketplaceOrder.create({
      data: {
        userId: req.userId!,
        itemId,
        coinsSpent: item.priceCoins,
        status: 'PENDING',
        tradeUrl: item.category === 'CS2_SKIN' ? user.tradeUrl : null,
      },
      include: { item: true },
    })

    // Coin transaction audit log
    await tx.coinTransaction.create({
      data: {
        userId: req.userId!,
        type: 'MARKETPLACE_PURCHASE',
        amount: -item.priceCoins,
        balance: updatedUser.coins,
        description: `Canje marketplace: ${item.name}`,
      },
    })

    return newOrder
  }).catch((err) => {
    if (err.message === 'OUT_OF_STOCK') return null
    throw err
  })

  if (!order) {
    return res.status(400).json({ error: 'Sin stock disponible' })
  }

  // ── Discord admin alert ──────────────────────────────────────────────────
  const fields: { name: string; value: string; inline?: boolean }[] = [
    { name: 'Item',       value: item.name,                                  inline: true },
    { name: 'Categoría', value: CATEGORY_LABELS[item.category] ?? item.category, inline: true },
    { name: 'Coins',     value: `${item.priceCoins.toLocaleString()} 🪙`,   inline: true },
    { name: 'Estado',    value: '⏳ PENDIENTE — requiere entrega manual',    inline: false },
    { name: 'Admin',     value: `[Ver orden en admin](${APP_URL}/admin)`,    inline: false },
  ]
  if (item.category === 'CS2_SKIN' && user.tradeUrl) {
    fields.push({ name: 'Trade URL', value: user.tradeUrl, inline: false })
  }
  sendAlert(
    'info',
    `🛒 Nueva orden de marketplace`,
    `**${user.steamUsername}** canjeó **${item.name}**.`,
    fields,
  )

  res.status(201).json(order)
})

// ── GET /api/marketplace/orders/mine ─────────────────────────────────────────
// Auth — user's own order history
marketplaceRouter.get('/orders/mine', requireAuth, async (req: AuthRequest, res: Response) => {
  const orders = await prisma.marketplaceOrder.findMany({
    where: { userId: req.userId },
    include: { item: true },
    orderBy: { createdAt: 'desc' },
    take: 50,
  })

  res.json(orders)
})

// ── GET /api/marketplace/orders ───────────────────────────────────────────────
// Admin — all orders with user + item info, paginated
marketplaceRouter.get('/orders', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const page = Math.max(1, Number(req.query.page) || 1)
  const status = req.query.status as string | undefined
  const PAGE_SIZE = 20

  const where: any = {}
  if (status && ['PENDING', 'FULFILLED', 'CANCELLED'].includes(status)) {
    where.status = status
  }

  const [orders, total] = await Promise.all([
    prisma.marketplaceOrder.findMany({
      where,
      include: {
        item: true,
        user: { select: { steamUsername: true, steamAvatar: true, tradeUrl: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.marketplaceOrder.count({ where }),
  ])

  res.json({ orders, total, page, pages: Math.ceil(total / PAGE_SIZE) })
})

// ── PUT /api/marketplace/orders/:id ──────────────────────────────────────────
// Admin — fulfill or cancel an order
marketplaceRouter.put('/orders/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { status, adminNotes } = req.body

  if (status !== 'FULFILLED' && status !== 'CANCELLED') {
    return res.status(400).json({ error: 'Estado inválido. Debe ser FULFILLED o CANCELLED' })
  }

  const order = await prisma.marketplaceOrder.findUnique({
    where: { id: req.params.id },
    include: { user: true },
  })
  if (!order) return res.status(404).json({ error: 'Orden no encontrada' })
  if (order.status !== 'PENDING') {
    return res.status(400).json({ error: 'Solo se pueden modificar órdenes en estado PENDING' })
  }

  const data: any = {
    status,
    adminNotes: adminNotes?.trim() || null,
  }
  if (status === 'FULFILLED') data.fulfilledAt = new Date()

  const updated = await prisma.$transaction(async (tx) => {
    const updatedOrder = await tx.marketplaceOrder.update({
      where: { id: req.params.id },
      data,
      include: { item: true, user: { select: { steamUsername: true, steamAvatar: true } } },
    })

    // Refund coins if cancelling
    if (status === 'CANCELLED') {
      const updatedUser = await tx.user.update({
        where: { id: order.userId },
        data: { coins: { increment: order.coinsSpent } },
      })
      await tx.coinTransaction.create({
        data: {
          userId: order.userId,
          type: 'MARKETPLACE_REFUND',
          amount: order.coinsSpent,
          balance: updatedUser.coins,
          description: `Reembolso marketplace: ${updatedOrder.item.name}`,
        },
      })
    }

    return updatedOrder
  })

  res.json(updated)
})

// DELETE /api/marketplace/admin/orders  [ADMIN] — eliminar órdenes (single o bulk)
// body: { ids: string[] }
marketplaceRouter.delete('/admin/orders', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { ids } = req.body as { ids?: string[] }
  if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: 'ids requeridos' })
  const { count } = await prisma.marketplaceOrder.deleteMany({ where: { id: { in: ids } } })
  res.json({ ok: true, deleted: count })
})
