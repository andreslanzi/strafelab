export type ItemCategory = 'GIFT_CARD' | 'CS2_SKIN' | 'FACEIT' | 'OTHER'
export type OrderStatus = 'PENDING' | 'FULFILLED' | 'CANCELLED'

export const ITEM_CATEGORY_LABELS: Record<ItemCategory, string> = {
  GIFT_CARD: 'Steam',
  CS2_SKIN:  'CS2 Skin',
  FACEIT:    'FACEIT',
  OTHER:     'Otros',
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING: 'Pendiente',
  FULFILLED: 'Entregado',
  CANCELLED: 'Cancelado',
}

export interface MarketplaceItem {
  id: string
  name: string
  description: string | null
  imageUrl: string | null
  category: ItemCategory
  priceCoins: number
  stock: number
  isActive: boolean
  createdAt: string
}

export interface MarketplaceOrder {
  id: string
  userId: string
  itemId: string
  item: MarketplaceItem
  coinsSpent: number
  status: OrderStatus
  tradeUrl: string | null
  adminNotes: string | null
  createdAt: string
  fulfilledAt: string | null
  user?: { steamUsername: string; steamAvatar: string | null }
}
