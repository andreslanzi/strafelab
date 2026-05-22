import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import { SteamLoginButton } from '../components/SteamLoginButton'
import type { MarketplaceItem, MarketplaceOrder, ItemCategory, OrderStatus } from '@drxft/shared'
import { ITEM_CATEGORY_LABELS, ORDER_STATUS_LABELS } from '@drxft/shared'
import { ConfirmModal } from '../components/ConfirmModal'
import { NumberInput } from '../components/NumberInput'
import { FaCoins } from 'react-icons/fa6'

// ── Icons ─────────────────────────────────────────────────────────────────────

function GiftCardIcon() {
  return (
    <svg className="w-8 h-8 text-green-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="7" width="20" height="14" rx="2" />
      <path d="M16 7V5a2 2 0 0 0-4 0v2M8 7V5a2 2 0 0 0-4 0v2M12 12v5M9.5 12H15" />
    </svg>
  )
}

function SkinIcon() {
  return (
    <svg className="w-8 h-8 text-orange-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8.5 3 3 8.5l9 9 5.5-5.5-9-9Z" />
      <path d="m14.5 3 3 3-1.5 1.5" />
      <path d="M3 14.5 6 17.5" />
      <circle cx="18.5" cy="18.5" r="2.5" />
    </svg>
  )
}

function FaceitIcon() {
  return (
    <svg className="w-8 h-8 text-[#FF5500]" viewBox="0 0 24 24" fill="currentColor">
      <path d="M3 3h8v2H5v4h6v2H5v6h6v2H3V3Zm10 0h8v2h-6v14h6v2h-8V3Z" />
    </svg>
  )
}

function OtherIcon() {
  return (
    <svg className="w-8 h-8 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v4l3 3" />
    </svg>
  )
}

function CoinIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return <FaCoins className={className} />
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function statusBadge(status: OrderStatus) {
  const base = 'text-xs px-2 py-0.5 rounded-full font-medium border'
  if (status === 'PENDING') return `${base} bg-yellow-500/10 text-yellow-400 border-yellow-500/30`
  if (status === 'FULFILLED') return `${base} bg-green-500/10 text-green-400 border-green-500/30`
  return `${base} bg-slate-500/10 text-slate-400 border-slate-500/30`
}

function categoryBadge(category: ItemCategory) {
  const base = 'text-xs px-2 py-0.5 rounded-full font-medium border'
  if (category === 'GIFT_CARD') return `${base} bg-green-500/10 text-green-400 border-green-500/30`
  if (category === 'CS2_SKIN')  return `${base} bg-orange-500/10 text-orange-400 border-orange-500/30`
  if (category === 'FACEIT')    return `${base} bg-[#FF5500]/10 text-[#FF5500] border-[#FF5500]/30`
  return `${base} bg-slate-500/10 text-slate-400 border-slate-500/30`
}

function CategoryIcon({ category }: { category: ItemCategory }) {
  if (category === 'GIFT_CARD') return <GiftCardIcon />
  if (category === 'CS2_SKIN')  return <SkinIcon />
  if (category === 'FACEIT')    return <FaceitIcon />
  return <OtherIcon />
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
}

// ── CS2 skin name helpers ─────────────────────────────────────────────────────

const SKIN_EXTERIOR_RE = /\s*\((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)$/

function parseSkinName(name: string) {
  const isStatTrak = name.startsWith('StatTrak™')
  const base       = name.replace(/^StatTrak™\s*/, '')
  const extMatch   = SKIN_EXTERIOR_RE.exec(base)
  const exterior   = extMatch?.[1] ?? null
  const noExt      = extMatch ? base.slice(0, extMatch.index) : base
  const pipe       = noExt.indexOf(' | ')
  return {
    isStatTrak,
    weapon:   pipe >= 0 ? noExt.slice(0, pipe) : noExt,
    skinName: pipe >= 0 ? noExt.slice(pipe + 3) : '',
    exterior,
  }
}

function parseSkinFloat(description: string | null | undefined): string | null {
  return /^Float:\s*([\d.]+)/.exec(description ?? '')?.[1] ?? null
}

function exteriorBadge(exterior: string): string {
  switch (exterior) {
    case 'Factory New':    return 'text-green-400 bg-green-500/10 border-green-500/30'
    case 'Minimal Wear':   return 'text-sky-400 bg-sky-500/10 border-sky-500/30'
    case 'Field-Tested':   return 'text-yellow-400 bg-yellow-500/10 border-yellow-500/30'
    case 'Well-Worn':      return 'text-orange-400 bg-orange-500/10 border-orange-500/30'
    case 'Battle-Scarred': return 'text-red-400 bg-red-500/10 border-red-500/30'
    default:               return 'text-slate-400 bg-slate-500/10 border-slate-500/30'
  }
}

// ── Item Card ─────────────────────────────────────────────────────────────────

function ItemCard({
  item,
  userCoins,
  onBuy,
}: {
  item: MarketplaceItem
  userCoins: number | undefined
  onBuy: (item: MarketplaceItem) => void
}) {
  const canAfford = userCoins != null && userCoins >= item.priceCoins
  const lowStock  = item.stock <= 3
  const isSkin    = item.category === 'CS2_SKIN'

  const { isStatTrak, weapon, skinName, exterior } = isSkin
    ? parseSkinName(item.name)
    : { isStatTrak: false, weapon: '', skinName: '', exterior: null }
  const floatVal = isSkin ? parseSkinFloat(item.description) : null

  return (
    <div className="rounded-xl border border-slate-700/60 bg-slate-900 overflow-hidden flex flex-col h-full hover:border-brand-500/40 transition-colors">

      {/* ── Image — fixed 160px so all cards align ── */}
      <div className={`relative h-40 shrink-0 flex items-center justify-center ${isSkin ? 'bg-gradient-to-b from-slate-800 to-slate-900' : 'bg-slate-800/70'}`}>
        {item.imageUrl ? (
          <img
            src={item.imageUrl}
            alt={item.name}
            className="w-full h-full object-contain p-4"
          />
        ) : (
          <div className="flex flex-col items-center gap-2 text-slate-400">
            <CategoryIcon category={item.category} />
          </div>
        )}
        {isSkin && isStatTrak && (
          <span className="absolute top-2.5 left-2.5 text-[10px] font-bold tracking-wide px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-400 border border-orange-500/30">
            StatTrak™
          </span>
        )}
      </div>

      {/* ── Content ── */}
      <div className="flex-1 flex flex-col p-4 gap-3">

        {isSkin ? (
          /* CS2 skin: weapon · skin name · badges — min-h so rows align */
          <div className="flex-1 flex flex-col justify-between gap-2 min-h-[72px]">
            <div className="min-w-0">
              {weapon && (
                <p className="text-[11px] font-medium text-slate-500 leading-none mb-1 truncate uppercase tracking-wider">
                  {weapon}
                </p>
              )}
              <h3 className="font-bold text-slate-100 text-sm leading-snug truncate">
                {skinName || item.name}
              </h3>
            </div>

            <div className="flex flex-wrap gap-1.5 items-center">
              {exterior && (
                <span className={`inline-flex items-center text-[11px] font-medium px-2 py-0.5 rounded-full border ${exteriorBadge(exterior)}`}>
                  {exterior}
                </span>
              )}
              {floatVal && (
                <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700/80">
                  <span className="text-slate-400 text-[9px]">◆</span>{floatVal}
                </span>
              )}
            </div>
          </div>
        ) : (
          /* Gift card / FACEIT / Other: category badge + name */
          <div className="flex-1 flex flex-col gap-1.5 min-h-[72px]">
            <span className={`self-start ${categoryBadge(item.category)}`}>{ITEM_CATEGORY_LABELS[item.category]}</span>
            <h3 className="font-semibold text-slate-200 text-sm leading-tight">{item.name}</h3>
          </div>
        )}

        {/* ── Footer ── */}
        <div className="space-y-2.5 pt-3 border-t border-slate-800">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <CoinIcon className="w-4 h-4 text-yellow-400" />
              <span className="font-bold text-yellow-400 tabular-nums text-sm">{item.priceCoins.toLocaleString()}</span>
            </div>
            {isSkin && (
              <span className={`text-xs tabular-nums ${lowStock ? 'text-red-400' : 'text-slate-500'}`}>
                {item.stock} disp{item.stock !== 1 ? 's.' : '.'}
              </span>
            )}
          </div>
          <button
            onClick={() => onBuy(item)}
            disabled={!canAfford || item.stock === 0}
            className="w-full btn-primary text-sm py-1.5 disabled:opacity-40"
            title={!canAfford ? `Necesitás ${item.priceCoins.toLocaleString()} coins` : undefined}
          >
            {item.stock === 0 ? 'Sin stock' : !canAfford ? 'Coins insuficientes' : 'Canjear'}
          </button>
        </div>

      </div>
    </div>
  )
}

// ── Purchase Modal ────────────────────────────────────────────────────────────

function PurchaseModal({
  item,
  userCoins,
  tradeUrl,
  onConfirm,
  onClose,
  isPending,
  error,
}: {
  item: MarketplaceItem
  userCoins: number
  tradeUrl: string | null | undefined
  onConfirm: () => void
  onClose: () => void
  isPending: boolean
  error: string | null
}) {
  const balanceAfter = userCoins - item.priceCoins
  const needsTradeUrl = item.category === 'CS2_SKIN'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-sm space-y-4 p-6">
        <h2 className="text-lg font-bold text-slate-200">Confirmar canje</h2>

        {/* Item preview */}
        {(() => {
          const isSkin = item.category === 'CS2_SKIN'
          const { isStatTrak, weapon, skinName, exterior } = isSkin ? parseSkinName(item.name) : { isStatTrak: false, weapon: '', skinName: '', exterior: null }
          const floatVal = isSkin ? parseSkinFloat(item.description) : null
          return (
            <div className="flex items-center gap-3 p-3 bg-slate-800 rounded-xl">
              <div className={`w-14 h-14 rounded-lg flex items-center justify-center shrink-0 overflow-hidden ${isSkin ? 'bg-slate-700/60' : 'bg-slate-700'}`}>
                {item.imageUrl
                  ? <img src={item.imageUrl} alt={item.name} className={`w-full h-full ${isSkin ? 'object-contain p-1' : 'object-cover'}`} />
                  : <CategoryIcon category={item.category} />
                }
              </div>
              <div className="flex-1 min-w-0">
                {isSkin ? (
                  <>
                    {weapon && <p className="text-[10px] font-medium text-slate-500 uppercase tracking-wider leading-none mb-0.5 truncate">{weapon}{isStatTrak && <span className="ml-1.5 text-orange-400">· StatTrak™</span>}</p>}
                    <p className="font-semibold text-slate-200 text-sm truncate">{skinName || item.name}</p>
                    <div className="flex gap-1.5 mt-1 flex-wrap">
                      {exterior && <span className={`text-[10px] font-medium px-1.5 py-px rounded-full border ${exteriorBadge(exterior)}`}>{exterior}</span>}
                      {floatVal && <span className="text-[10px] font-mono px-1.5 py-px rounded-full bg-slate-900 text-slate-400 border border-slate-700">◆ {floatVal}</span>}
                    </div>
                  </>
                ) : (
                  <>
                    <p className="font-semibold text-slate-200 text-sm truncate">{item.name}</p>
                    <p className="text-xs text-slate-500">{ITEM_CATEGORY_LABELS[item.category]}</p>
                  </>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <CoinIcon className="w-4 h-4 text-yellow-400" />
                <span className="font-bold text-yellow-400 tabular-nums">{item.priceCoins.toLocaleString()}</span>
              </div>
            </div>
          )
        })()}

        {/* Balance */}
        <div className="space-y-1 text-sm">
          <div className="flex justify-between text-slate-400">
            <span>Balance actual</span>
            <span className="font-medium text-slate-200 tabular-nums flex items-center gap-1">{userCoins.toLocaleString()} <CoinIcon className="w-3.5 h-3.5 text-yellow-400" /></span>
          </div>
          <div className="flex justify-between text-slate-400">
            <span>Costo</span>
            <span className="font-medium text-red-400 tabular-nums flex items-center gap-1">−{item.priceCoins.toLocaleString()} <CoinIcon className="w-3.5 h-3.5 text-red-400" /></span>
          </div>
          <div className="border-t border-slate-700 my-1.5" />
          <div className="flex justify-between">
            <span className="text-slate-400">Balance después</span>
            <span className={`font-bold tabular-nums flex items-center gap-1 ${balanceAfter < 0 ? 'text-red-400' : 'text-yellow-400'}`}>
              {balanceAfter.toLocaleString()} <CoinIcon className={`w-3.5 h-3.5 ${balanceAfter < 0 ? 'text-red-400' : 'text-yellow-400'}`} />
            </span>
          </div>
        </div>

        {/* Trade URL warning for skins */}
        {needsTradeUrl && (
          <div className={`rounded-lg p-3 text-xs ${tradeUrl ? 'bg-green-500/10 border border-green-500/20 text-green-300' : 'bg-yellow-500/10 border border-yellow-500/20 text-yellow-300'}`}>
            {tradeUrl ? (
              <span>✓ Se usará tu Steam Trade URL configurada en el perfil.</span>
            ) : (
              <span>
                ⚠️ Necesitás configurar tu{' '}
                <Link to="/profile" onClick={onClose} className="underline">
                  Steam Trade URL en el perfil
                </Link>{' '}
                antes de canjear skins.
              </span>
            )}
          </div>
        )}

        {error && (
          <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg p-3">
            {error}
          </p>
        )}

        <div className="flex gap-3 pt-1">
          <button
            onClick={onConfirm}
            disabled={isPending || (needsTradeUrl && !tradeUrl)}
            className="flex-1 btn-primary text-sm disabled:opacity-50"
          >
            {isPending ? 'Procesando...' : 'Confirmar canje'}
          </button>
          <button onClick={onClose} className="btn-secondary text-sm">
            Cancelar
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Admin Panel ───────────────────────────────────────────────────────────────

function AdminPanel() {
  const queryClient = useQueryClient()
  const [orderPage, setOrderPage] = useState(1)
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('')
  const [showItemForm, setShowItemForm] = useState(false)
  const [editingItem, setEditingItem] = useState<MarketplaceItem | null>(null)
  const [cancelModal, setCancelModal] = useState<{ open: boolean; orderId: string; notes: string }>({
    open: false, orderId: '', notes: '',
  })

  const { data: ordersData } = useQuery({
    queryKey: ['marketplace-orders-admin', orderPage, orderStatusFilter],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(orderPage) })
      if (orderStatusFilter) params.set('status', orderStatusFilter)
      return api.get(`/marketplace/orders?${params}`).then(r => r.data)
    },
  })

  const invalidateItems = () => {
    queryClient.invalidateQueries({ queryKey: ['marketplace-items'] })
    queryClient.invalidateQueries({ queryKey: ['marketplace-items-admin'] })
  }

  const updateOrderMutation = useMutation({
    mutationFn: ({ id, status, adminNotes }: { id: string; status: string; adminNotes?: string }) =>
      api.put(`/marketplace/orders/${id}`, { status, adminNotes }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['marketplace-orders-admin'] })
      invalidateItems()
    },
  })

  // ── CS2 skin helpers ────────────────────────────────────────────────────────
  const EXTERIORS = ['Factory New', 'Minimal Wear', 'Field-Tested', 'Well-Worn', 'Battle-Scarred'] as const
  const EXTERIOR_RE = /\s*\((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)$/

  /** Strip existing exterior suffix then append the new one (if any). */
  function composeName(base: string, exterior: string): string {
    const stripped = base.replace(EXTERIOR_RE, '').trim()
    return exterior ? `${stripped} (${exterior})` : stripped
  }

  /** Prepend float value to description (if provided). */
  function composeDescription(floatValue: string, description: string): string {
    const f = floatValue.trim()
    const d = description.trim()
    if (!f) return d
    return d ? `Float: ${f} | ${d}` : `Float: ${f}`
  }

  /** Parse exterior from a name like "AK-47 | Foo (Field-Tested)". */
  function parseExterior(name: string): string {
    return EXTERIOR_RE.exec(name)?.[1] ?? ''
  }

  /** Parse float value from description like "Float: 0.02 | Some text". */
  function parseFloatValue(description: string): string { // eslint-disable-line @typescript-eslint/no-shadow
    const m = /^Float:\s*([\d.]+)/.exec(description ?? '')
    return m?.[1] ?? ''
  }

  /** Strip float prefix from description for editing. */
  function stripFloatPrefix(description: string): string {
    return (description ?? '').replace(/^Float:\s*[\d.]+\s*\|\s*/, '').replace(/^Float:\s*[\d.]+$/, '')
  }

  const createItemMutation = useMutation({
    mutationFn: (data: any) => api.post('/marketplace/items', data),
    onSuccess: () => {
      invalidateItems()
      setShowItemForm(false)
      setItemForm({ name: '', description: '', imageUrl: '', category: 'GIFT_CARD', priceCoins: 1000, stock: 1, exterior: '', floatValue: '' })
    },
  })

  const updateItemMutation = useMutation({
    mutationFn: ({ id, ...data }: any) => api.put(`/marketplace/items/${id}`, data),
    onSuccess: () => {
      invalidateItems()
      setEditingItem(null)
    },
  })

  const [itemForm, setItemForm] = useState({
    name: '',
    description: '',
    imageUrl: '',
    category: 'GIFT_CARD' as ItemCategory,
    priceCoins: 1000,
    stock: 1,
    exterior: '',
    floatValue: '',
  })
  const [editForm, setEditForm] = useState<Partial<MarketplaceItem & { isActive: boolean; exterior: string; floatValue: string }>>({})

  function openEdit(item: MarketplaceItem) {
    setEditingItem(item)
    setEditForm({
      name: item.name,
      category: item.category,
      description: stripFloatPrefix(item.description ?? ''),
      imageUrl: item.imageUrl ?? '',
      priceCoins: item.priceCoins,
      stock: item.stock,
      isActive: item.isActive,
      exterior: parseExterior(item.name),
      floatValue: parseFloatValue(item.description ?? ''),
    })
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-slate-200">Panel Admin — Marketplace</h2>
        <button onClick={() => setShowItemForm(v => !v)} className="btn-primary text-sm">
          {showItemForm ? 'Cerrar' : '+ Agregar item'}
        </button>
      </div>

      {/* Create item form */}
      {showItemForm && (
        <div className="card space-y-3 border-brand-500/40">
          <h3 className="font-semibold text-slate-200 text-sm">Nuevo item</h3>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="label text-xs">Categoría *</label>
              <select className="input text-sm" value={itemForm.category} onChange={e => setItemForm(f => ({ ...f, category: e.target.value as ItemCategory, exterior: '', floatValue: '' }))}>
                <option value="GIFT_CARD">Steam Gift Card</option>
                <option value="CS2_SKIN">CS2 Skin</option>
                <option value="FACEIT">FACEIT</option>
                <option value="OTHER">Otros</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="label text-xs">Precio (coins) *</label>
              <NumberInput value={itemForm.priceCoins} min={1} step={100} onChange={v => setItemForm(f => ({ ...f, priceCoins: Number(v) }))} />
            </div>
            <div className="col-span-2 space-y-1">
              <label className="label text-xs">Nombre *</label>
              <input
                className="input text-sm"
                value={itemForm.name}
                onChange={e => setItemForm(f => ({ ...f, name: e.target.value }))}
                placeholder={itemForm.category === 'CS2_SKIN' ? 'AK-47 | Redline' : itemForm.category === 'FACEIT' ? 'FACEIT Premium 1 mes' : itemForm.category === 'OTHER' ? 'Nombre del item' : 'Steam Gift Card $10'}
              />
            </div>
            {itemForm.category === 'CS2_SKIN' && (
              <>
                <div className="space-y-1">
                  <label className="label text-xs">Exterior</label>
                  <select
                    className="input text-sm"
                    value={itemForm.exterior}
                    onChange={e => setItemForm(f => ({ ...f, exterior: e.target.value }))}
                  >
                    <option value="">— Sin exterior —</option>
                    {EXTERIORS.map(ex => <option key={ex} value={ex}>{ex}</option>)}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="label text-xs">Float value</label>
                  <input
                    className="input text-sm font-mono"
                    value={itemForm.floatValue}
                    onChange={e => setItemForm(f => ({ ...f, floatValue: e.target.value }))}
                    placeholder="0.0241"
                  />
                </div>
                {(itemForm.exterior || itemForm.floatValue) && (
                  <div className="col-span-2 rounded-lg bg-slate-800/60 border border-slate-700 px-3 py-2 text-xs text-slate-400 space-y-0.5">
                    <span className="text-slate-500">Preview: </span>
                    <span className="text-slate-200 font-medium">{composeName(itemForm.name || '…', itemForm.exterior)}</span>
                    {itemForm.floatValue && <span className="ml-2 text-orange-400/80">· Float {itemForm.floatValue}</span>}
                  </div>
                )}
              </>
            )}
            <div className="space-y-1">
              <label className="label text-xs">Stock *</label>
              <NumberInput value={itemForm.stock} min={0} onChange={v => setItemForm(f => ({ ...f, stock: Number(v) }))} />
            </div>
            <div className="space-y-1">
              <label className="label text-xs">URL de imagen</label>
              <input className="input text-sm" value={itemForm.imageUrl} onChange={e => setItemForm(f => ({ ...f, imageUrl: e.target.value }))} placeholder="https://..." />
            </div>
            <div className="col-span-2 space-y-1">
              <label className="label text-xs">Descripción</label>
              <input className="input text-sm" value={itemForm.description} onChange={e => setItemForm(f => ({ ...f, description: e.target.value }))} placeholder="Descripción corta del item" />
            </div>
          </div>
          {createItemMutation.isError && (
            <p className="text-xs text-red-400">{(createItemMutation.error as any)?.response?.data?.error ?? 'Error'}</p>
          )}
          <button
            onClick={() => createItemMutation.mutate({
              name: composeName(itemForm.name, itemForm.exterior),
              description: composeDescription(itemForm.floatValue, itemForm.description),
              imageUrl: itemForm.imageUrl,
              category: itemForm.category,
              priceCoins: itemForm.priceCoins,
              stock: itemForm.stock,
            })}
            disabled={createItemMutation.isPending || !itemForm.name}
            className="btn-primary text-sm disabled:opacity-50"
          >
            {createItemMutation.isPending ? 'Creando...' : 'Crear item'}
          </button>
        </div>
      )}

      {/* Edit item modal */}
      {editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-sm space-y-4 p-6">
            <h3 className="font-semibold text-slate-200">Editar item</h3>
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="label text-xs">Categoría</label>
                <select className="input text-sm" value={editForm.category ?? ''} onChange={e => setEditForm(f => ({ ...f, category: e.target.value as ItemCategory, exterior: '', floatValue: '' }))}>
                  <option value="GIFT_CARD">Steam Gift Card</option>
                  <option value="CS2_SKIN">CS2 Skin</option>
                  <option value="FACEIT">FACEIT</option>
                  <option value="OTHER">Otros</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="label text-xs">Nombre</label>
                <input className="input text-sm" value={editForm.name ?? ''} onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))} />
              </div>
              {editForm.category === 'CS2_SKIN' && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="label text-xs">Exterior</label>
                    <select
                      className="input text-sm"
                      value={editForm.exterior ?? ''}
                      onChange={e => setEditForm(f => ({ ...f, exterior: e.target.value }))}
                    >
                      <option value="">— Sin exterior —</option>
                      {EXTERIORS.map(ex => <option key={ex} value={ex}>{ex}</option>)}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="label text-xs">Float value</label>
                    <input
                      className="input text-sm font-mono"
                      value={editForm.floatValue ?? ''}
                      onChange={e => setEditForm(f => ({ ...f, floatValue: e.target.value }))}
                      placeholder="0.0241"
                    />
                  </div>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="label text-xs">Precio (coins)</label>
                  <NumberInput value={editForm.priceCoins ?? ''} min={1} step={100} onChange={v => setEditForm(f => ({ ...f, priceCoins: Number(v) }))} />
                </div>
                <div className="space-y-1">
                  <label className="label text-xs">Stock</label>
                  <NumberInput value={editForm.stock ?? ''} min={0} onChange={v => setEditForm(f => ({ ...f, stock: Number(v) }))} />
                </div>
              </div>
              <div className="space-y-1">
                <label className="label text-xs">URL de imagen</label>
                <input className="input text-sm" value={editForm.imageUrl ?? ''} onChange={e => setEditForm(f => ({ ...f, imageUrl: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <label className="label text-xs">Descripción</label>
                <input className="input text-sm" value={editForm.description ?? ''} onChange={e => setEditForm(f => ({ ...f, description: e.target.value }))} />
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
                <input type="checkbox" checked={editForm.isActive ?? true} onChange={e => setEditForm(f => ({ ...f, isActive: e.target.checked }))} className="rounded" />
                Activo (visible en tienda)
              </label>
            </div>
            {updateItemMutation.isError && (
              <p className="text-xs text-red-400">{(updateItemMutation.error as any)?.response?.data?.error ?? 'Error'}</p>
            )}
            <div className="flex gap-3">
              <button
                onClick={() => updateItemMutation.mutate({
                  id: editingItem.id,
                  name: editForm.category === 'CS2_SKIN'
                    ? composeName(editForm.name ?? '', editForm.exterior ?? '')
                    : editForm.name,
                  description: editForm.category === 'CS2_SKIN'
                    ? composeDescription(editForm.floatValue ?? '', editForm.description ?? '')
                    : editForm.description,
                  imageUrl: editForm.imageUrl,
                  category: editForm.category,
                  priceCoins: editForm.priceCoins,
                  stock: editForm.stock,
                  isActive: editForm.isActive,
                })}
                disabled={updateItemMutation.isPending}
                className="flex-1 btn-primary text-sm disabled:opacity-50"
              >
                {updateItemMutation.isPending ? 'Guardando...' : 'Guardar'}
              </button>
              <button onClick={() => setEditingItem(null)} className="btn-secondary text-sm">Cancelar</button>
            </div>
          </div>
        </div>
      )}

      {/* Orders table */}
      <div className="card space-y-3">
        <div className="flex items-center gap-3 flex-wrap">
          <h3 className="font-semibold text-slate-200">Órdenes</h3>
          <select
            className="input text-xs py-1 w-auto"
            value={orderStatusFilter}
            onChange={e => { setOrderStatusFilter(e.target.value); setOrderPage(1) }}
          >
            <option value="">Todos los estados</option>
            <option value="PENDING">Pendientes</option>
            <option value="FULFILLED">Entregados</option>
            <option value="CANCELLED">Cancelados</option>
          </select>
        </div>

        {!ordersData?.orders?.length ? (
          <p className="text-slate-500 text-sm">No hay órdenes.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-slate-500 border-b border-slate-800">
                  <th className="text-left py-2 pr-4">Fecha</th>
                  <th className="text-left py-2 pr-4">Usuario</th>
                  <th className="text-left py-2 pr-4">Item</th>
                  <th className="text-right py-2 pr-4">Coins</th>
                  <th className="text-left py-2 pr-4">Estado</th>
                  <th className="text-left py-2 pr-4">Trade URL</th>
                  <th className="text-left py-2">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {ordersData.orders.map((order: any) => (
                  <tr key={order.id} className="text-slate-300 hover:bg-slate-800/40 transition-colors">
                    <td className="py-2.5 pr-4 text-slate-500 text-xs whitespace-nowrap">{formatDate(order.createdAt)}</td>
                    <td className="py-2.5 pr-4">
                      <div className="flex items-center gap-2">
                        {order.user?.steamAvatar && (
                          <img src={order.user.steamAvatar} className="w-5 h-5 rounded-full" alt="" />
                        )}
                        <span className="text-xs">{order.user?.steamUsername}</span>
                      </div>
                    </td>
                    <td className="py-2.5 pr-4">
                      <div>
                        <span className="text-xs font-medium">{order.item?.name}</span>
                        <span className={`ml-2 ${categoryBadge(order.item?.category)}`}>{ITEM_CATEGORY_LABELS[order.item?.category as ItemCategory]}</span>
                      </div>
                      {order.adminNotes && (
                        <p className="text-xs text-slate-500 mt-0.5">{order.adminNotes}</p>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 text-right text-yellow-400 font-mono text-xs">{order.coinsSpent.toLocaleString()}</td>
                    <td className="py-2.5 pr-4">
                      <span className={statusBadge(order.status as OrderStatus)}>{ORDER_STATUS_LABELS[order.status as OrderStatus]}</span>
                    </td>
                    <td className="py-2.5 pr-4 max-w-[160px]">
                      {order.tradeUrl ? (
                        <a
                          href={order.tradeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-brand-400 hover:text-brand-300 underline truncate block max-w-[160px]"
                          title={order.tradeUrl}
                        >
                          Ver Trade URL
                        </a>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5">
                      {order.status === 'PENDING' && (
                        <div className="flex gap-2">
                          <button
                            onClick={() => updateOrderMutation.mutate({ id: order.id, status: 'FULFILLED' })}
                            disabled={updateOrderMutation.isPending}
                            className="text-xs px-2 py-1 rounded-md bg-green-500/10 text-green-400 hover:bg-green-500/20 border border-green-500/30 transition-colors disabled:opacity-50"
                          >
                            Cumplir
                          </button>
                          <button
                            onClick={() => setCancelModal({ open: true, orderId: order.id, notes: '' })}
                            disabled={updateOrderMutation.isPending}
                            className="text-xs px-2 py-1 rounded-md bg-red-500/10 text-red-400 hover:bg-red-500/20 border border-red-500/30 transition-colors disabled:opacity-50"
                          >
                            Cancelar
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {ordersData && ordersData.pages > 1 && (
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-500 text-xs">{ordersData.total} órdenes totales</span>
            <div className="flex gap-2">
              <button onClick={() => setOrderPage(p => Math.max(1, p - 1))} disabled={orderPage === 1} className="btn-secondary text-xs py-1 px-3 disabled:opacity-40">← Ant</button>
              <span className="text-slate-400 text-xs self-center">{orderPage} / {ordersData.pages}</span>
              <button onClick={() => setOrderPage(p => Math.min(ordersData.pages, p + 1))} disabled={orderPage === ordersData.pages} className="btn-secondary text-xs py-1 px-3 disabled:opacity-40">Sig →</button>
            </div>
          </div>
        )}
      </div>

      {/* Items management table */}
      <div className="card space-y-3">
        <h3 className="font-semibold text-slate-200">Items del marketplace</h3>
        <AdminItemsTable onEdit={openEdit} />
      </div>

      {/* Cancel order prompt modal */}
      <ConfirmModal
        open={cancelModal.open}
        title="Cancelar orden"
        message="Podés dejar una nota opcional para el usuario explicando el motivo."
        variant="danger"
        confirmLabel="Cancelar orden"
        cancelLabel="Volver"
        inputLabel="Motivo de cancelación (opcional)"
        inputPlaceholder="Ej: stock agotado, datos incorrectos..."
        inputValue={cancelModal.notes}
        onInputChange={(v) => setCancelModal(m => ({ ...m, notes: v }))}
        onCancel={() => setCancelModal({ open: false, orderId: '', notes: '' })}
        onConfirm={() => {
          updateOrderMutation.mutate({
            id: cancelModal.orderId,
            status: 'CANCELLED',
            adminNotes: cancelModal.notes || undefined,
          })
          setCancelModal({ open: false, orderId: '', notes: '' })
        }}
        loading={updateOrderMutation.isPending}
      />
    </div>
  )
}

function AdminItemsTable({ onEdit }: { onEdit: (item: MarketplaceItem) => void }) {
  const queryClient = useQueryClient()
  const [deleteTarget, setDeleteTarget] = useState<MarketplaceItem | null>(null)

  const { data: items } = useQuery<MarketplaceItem[]>({
    queryKey: ['marketplace-items-admin'],
    queryFn: () => api.get('/marketplace/items').then(r => r.data),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/marketplace/items/${id}`).then(r => r.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['marketplace-items-admin'] })
      queryClient.invalidateQueries({ queryKey: ['marketplace-items'] })
      setDeleteTarget(null)
    },
  })

  if (!items?.length) return <p className="text-slate-500 text-sm">No hay items creados.</p>

  return (
    <>
      <ConfirmModal
        open={!!deleteTarget}
        title={`Eliminar "${deleteTarget?.name ?? ''}"`}
        message="¿Estás seguro? Si el artículo tiene órdenes pendientes, se desactivará en lugar de eliminarse."
        confirmLabel="Eliminar"
        variant="danger"
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        onCancel={() => setDeleteTarget(null)}
        loading={deleteMutation.isPending}
      />
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-slate-500 border-b border-slate-800">
              <th className="text-left py-2 pr-4">Nombre</th>
              <th className="text-left py-2 pr-4">Categoría</th>
              <th className="text-right py-2 pr-4">Precio</th>
              <th className="text-right py-2 pr-4">Stock</th>
              <th className="text-left py-2 pr-4">Estado</th>
              <th className="text-left py-2">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {items.map(item => (
              <tr key={item.id} className="text-slate-300 hover:bg-slate-800/40 transition-colors">
                <td className="py-2.5 pr-4 font-medium text-xs">{item.name}</td>
                <td className="py-2.5 pr-4">
                  <span className={categoryBadge(item.category)}>{ITEM_CATEGORY_LABELS[item.category]}</span>
                </td>
                <td className="py-2.5 pr-4 text-right text-yellow-400 font-mono text-xs">{item.priceCoins.toLocaleString()}</td>
                <td className={`py-2.5 pr-4 text-right font-mono text-xs ${item.stock <= 3 ? 'text-red-400' : 'text-slate-300'}`}>{item.stock}</td>
                <td className="py-2.5 pr-4">
                  <span className={`text-xs px-2 py-0.5 rounded-full border ${item.isActive ? 'bg-green-500/10 text-green-400 border-green-500/30' : 'bg-slate-700 text-slate-500 border-slate-600'}`}>
                    {item.isActive ? 'Activo' : 'Inactivo'}
                  </span>
                </td>
                <td className="py-2.5">
                  <div className="flex items-center gap-2">
                    <button onClick={() => onEdit(item)} className="text-xs px-2 py-1 rounded-md bg-slate-700 text-slate-300 hover:bg-slate-600 transition-colors">
                      Editar
                    </button>
                    <button
                      onClick={() => setDeleteTarget(item)}
                      className="text-xs px-2 py-1 rounded-md bg-red-900/30 text-red-400 border border-red-700/30 hover:bg-red-900/60 transition-colors"
                    >
                      Eliminar
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

// ── My Orders Tab ─────────────────────────────────────────────────────────────

function MyOrders() {
  const { data: orders } = useQuery<MarketplaceOrder[]>({
    queryKey: ['marketplace-orders-mine'],
    queryFn: () => api.get('/marketplace/orders/mine').then(r => r.data),
  })

  if (!orders?.length) {
    return (
      <div className="text-center py-12 text-slate-500">
        <p>No tenés órdenes todavía.</p>
        <p className="text-sm mt-1">Canjeá algo del marketplace y aparecerá acá.</p>
      </div>
    )
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-slate-500 border-b border-slate-800">
            <th className="text-left py-2 pr-4">Fecha</th>
            <th className="text-left py-2 pr-4">Item</th>
            <th className="text-right py-2 pr-4">Coins</th>
            <th className="text-left py-2 pr-4">Estado</th>
            <th className="text-left py-2">Notas</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800">
          {orders.map(order => (
            <tr key={order.id} className="text-slate-300">
              <td className="py-2.5 pr-4 text-xs text-slate-500 whitespace-nowrap">{formatDate(order.createdAt)}</td>
              <td className="py-2.5 pr-4">
                <div>
                  <span className="text-xs font-medium">{order.item?.name}</span>
                  {order.item?.category && (
                    <span className={`ml-2 ${categoryBadge(order.item.category)}`}>{ITEM_CATEGORY_LABELS[order.item.category]}</span>
                  )}
                </div>
              </td>
              <td className="py-2.5 pr-4 text-right text-yellow-400 font-mono text-xs">{order.coinsSpent.toLocaleString()}</td>
              <td className="py-2.5 pr-4">
                <span className={statusBadge(order.status)}>{ORDER_STATUS_LABELS[order.status]}</span>
              </td>
              <td className="py-2.5 text-xs text-slate-500">{order.adminNotes ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export function MarketplacePage() {
  const { user } = useAuth()
  const queryClient = useQueryClient()

  const [activeTab, setActiveTab] = useState<'all' | 'GIFT_CARD' | 'CS2_SKIN' | 'FACEIT' | 'OTHER' | 'orders'>('all')
  const [sortPrice, setSortPrice] = useState<'asc' | 'desc' | null>(null)
  const [selectedItem, setSelectedItem] = useState<MarketplaceItem | null>(null)
  const [purchaseError, setPurchaseError] = useState<string | null>(null)

  const { data: rawItems = [] } = useQuery<MarketplaceItem[]>({
    queryKey: ['marketplace-items', activeTab],
    queryFn: () => {
      const params = activeTab !== 'all' && activeTab !== 'orders'
        ? `?category=${activeTab}`
        : ''
      return api.get(`/marketplace/items${params}`).then(r => r.data)
    },
    enabled: activeTab !== 'orders',
    staleTime: 60 * 1000,
  })

  const items = sortPrice
    ? [...rawItems].sort((a, b) =>
        sortPrice === 'asc' ? a.priceCoins - b.priceCoins : b.priceCoins - a.priceCoins
      )
    : rawItems

  const purchaseMutation = useMutation({
    mutationFn: (itemId: string) => api.post('/marketplace/orders', { itemId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['me'] })
      queryClient.invalidateQueries({ queryKey: ['marketplace-orders-mine'] })
      setSelectedItem(null)
      setPurchaseError(null)
    },
    onError: (err: any) => {
      setPurchaseError(err?.response?.data?.error ?? 'Error al procesar el canje')
    },
  })

  const tabs: { key: typeof activeTab; label: string }[] = [
    { key: 'all',       label: 'Todos' },
    { key: 'GIFT_CARD', label: 'Steam' },
    { key: 'CS2_SKIN',  label: 'CS2 Skins' },
    { key: 'FACEIT',    label: 'FACEIT' },
    { key: 'OTHER',     label: 'Otros' },
    { key: 'orders',    label: 'Mis órdenes' },
  ]

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold">Marketplace</h1>
          <p className="text-slate-400 text-sm mt-0.5">Canjeá tus coins por premios reales</p>
        </div>
        {user && (
          <div className="flex items-center gap-2 bg-slate-800 px-4 py-2 rounded-xl">
            <CoinIcon className="w-5 h-5 text-yellow-400" />
            <span className="font-bold text-yellow-400 tabular-nums text-lg">
              {(user.coins ?? 0).toLocaleString()}
            </span>
          </div>
        )}
      </div>

      {!user && (
        <div className="card text-center py-8 space-y-3">
          <p className="text-slate-400">Iniciá sesión para acceder al marketplace</p>
          <SteamLoginButton className="btn-primary" />
        </div>
      )}

      {user && (
        <>
          {/* Tabs */}
          <div className="flex gap-1 border-b border-slate-800 pb-0">
            {tabs.map(tab => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`px-4 py-2.5 text-sm font-medium transition-colors rounded-t-lg -mb-px border-b-2 ${
                  activeTab === tab.key
                    ? 'text-brand-400 border-brand-500'
                    : 'text-slate-400 border-transparent hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Orders tab */}
          {activeTab === 'orders' && (
            <div className="card">
              <MyOrders />
            </div>
          )}

          {/* Items grid */}
          {activeTab !== 'orders' && (
            <>
              {/* Sort control */}
              {items.length > 0 && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500">Ordenar por precio:</span>
                  <button
                    onClick={() => setSortPrice(s => s === 'asc' ? null : 'asc')}
                    className={`text-xs px-2.5 py-1 rounded-md border transition-colors ${
                      sortPrice === 'asc'
                        ? 'bg-brand-500/15 text-brand-400 border-brand-500/40'
                        : 'text-slate-400 border-slate-700 hover:border-slate-500'
                    }`}
                  >
                    Menor primero ↑
                  </button>
                  <button
                    onClick={() => setSortPrice(s => s === 'desc' ? null : 'desc')}
                    className={`text-xs px-2.5 py-1 rounded-md border transition-colors ${
                      sortPrice === 'desc'
                        ? 'bg-brand-500/15 text-brand-400 border-brand-500/40'
                        : 'text-slate-400 border-slate-700 hover:border-slate-500'
                    }`}
                  >
                    Mayor primero ↓
                  </button>
                </div>
              )}

              {items.length === 0 ? (
                <div className="text-center py-16 text-slate-500">
                  <p>No hay items disponibles en esta categoría.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 items-stretch">
                  {items.map(item => (
                    <ItemCard
                      key={item.id}
                      item={item}
                      userCoins={user.coins}
                      onBuy={(item) => { setSelectedItem(item); setPurchaseError(null) }}
                    />
                  ))}
                </div>
              )}
            </>
          )}

          {/* Admin panel */}
          {user.isAdmin && (
            <div className="mt-8 border-t border-slate-800 pt-8">
              <AdminPanel />
            </div>
          )}
        </>
      )}

      {/* Purchase confirmation modal */}
      {selectedItem && user && (
        <PurchaseModal
          item={selectedItem}
          userCoins={user.coins ?? 0}
          tradeUrl={user.tradeUrl ?? null}
          onConfirm={() => purchaseMutation.mutate(selectedItem.id)}
          onClose={() => { setSelectedItem(null); setPurchaseError(null) }}
          isPending={purchaseMutation.isPending}
          error={purchaseError}
        />
      )}
    </div>
  )
}
