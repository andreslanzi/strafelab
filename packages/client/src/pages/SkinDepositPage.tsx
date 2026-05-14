import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import { FaCoins } from 'react-icons/fa6'

// â”€â”€â”€ Types (mirror server response) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

interface InventoryItem {
  assetId: string
  marketHashName: string
  iconUrl: string
  exterior: string | null
  type: string
  accept: boolean
  steamMarketUSD?: number | null
  steamMarketVolume?: number | null
  coinsOffer?: number
  rejectReason?: string
  fetchError?: boolean
}

interface InventoryResponse {
  items: InventoryItem[]
  exchangeRate: number
  minValueUSD: number
}

interface DepositItem {
  id: string
  marketHashName: string
  assetId: string
  iconUrl: string
  steamMarketUSD: number
  tier: string
  marginPct: number
  coinsOffer: number
}

interface SkinDeposit {
  id: string
  status: 'QUOTED' | 'AWAITING_ACCEPT' | 'HELD' | 'RELEASED' | 'REVOKED' | 'REJECTED' | 'EXPIRED' | 'CANCELLED'
  totalValueUSD: number
  totalValueARS: number
  totalCoinsOffer: number
  exchangeRate: number
  rejectionReason: string | null
  quotedAt: string
  userSentTradeAt: string | null
  tradeAcceptedAt: string | null
  releaseAt: string | null
  releasedAt: string | null
  expiresAt: string
  createdAt: string
  items: DepositItem[]
}

interface AdminTarget {
  adminTradeUrl: string | null
  adminSteamUsername: string | null
}

// â”€â”€â”€ Helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€


const STATUS_BADGE: Record<SkinDeposit['status'], { label: string; className: string }> = {
  QUOTED:          { label: 'Esperando trade', className: 'bg-orange-500/15 text-orange-400 border-orange-500/40' },
  AWAITING_ACCEPT: { label: 'Trade enviada',   className: 'bg-blue-500/15 text-blue-400 border-blue-500/40' },
  HELD:            { label: 'En hold (8d)',     className: 'bg-violet-500/15 text-violet-400 border-violet-500/40' },
  RELEASED:        { label: 'Acreditado',       className: 'bg-green-500/15 text-green-400 border-green-500/40' },
  REVOKED:         { label: 'Revocado',         className: 'bg-red-500/15 text-red-400 border-red-500/40' },
  REJECTED:        { label: 'Rechazado',        className: 'bg-red-500/15 text-red-400 border-red-500/40' },
  EXPIRED:         { label: 'Expirado',         className: 'bg-slate-500/15 text-slate-400 border-slate-500/40' },
  CANCELLED:       { label: 'Cancelado',        className: 'bg-slate-500/15 text-slate-400 border-slate-500/40' },
}

function fmtCountdown(toIso: string): string {
  const ms = new Date(toIso).getTime() - Date.now()
  if (ms <= 0) return 'expirado'
  const d = Math.floor(ms / (24 * 3600_000))
  const h = Math.floor((ms % (24 * 3600_000)) / 3600_000)
  const m = Math.floor((ms % 3600_000) / 60_000)
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${m}m`
  return `${m}m`
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleString('es-AR', {
    day: '2-digit', month: '2-digit', year: '2-digit',
    hour: '2-digit', minute: '2-digit',
  })
}

// â”€â”€â”€ Page â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export function SkinDepositPage() {
  const { user } = useAuth()
  const queryClient = useQueryClient()

  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [confirmModalOpen, setConfirmModalOpen] = useState(false)
  const [postSubmitDeposit, setPostSubmitDeposit] = useState<SkinDeposit | null>(null)
  const [sortKey, setSortKey] = useState<'price-desc' | 'price-asc' | 'name'>('price-desc')

  const {
    data: inventory,
    isFetching: loadingInventory,
    error: inventoryErrorRaw,
    refetch: loadInventory,
  } = useQuery<InventoryResponse>({
    queryKey: ['skin-inventory', user?.steamId],
    queryFn: () => api.post<InventoryResponse>('/skin-deposits/inventory').then(r => r.data),
    enabled: false,
    staleTime: 10 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
    retry: false,
  })

  const inventoryError = inventoryErrorRaw
    ? ((inventoryErrorRaw as any)?.response?.data?.error ?? 'Error cargando inventario')
    : null

  // Reset selection whenever inventory data changes (new load or reload)
  useEffect(() => {
    setSelected(new Set())
  }, [inventory])

  const { data: adminTarget } = useQuery<AdminTarget>({
    queryKey: ['skin-deposits-admin-target'],
    queryFn: () => api.get<AdminTarget>('/skin-deposits/admin-target').then(r => r.data),
    enabled: !!user,
  })

  const { data: myDeposits = [] } = useQuery<SkinDeposit[]>({
    queryKey: ['skin-deposits-mine'],
    queryFn: () => api.get<SkinDeposit[]>('/skin-deposits/mine').then(r => r.data),
    enabled: !!user,
    refetchInterval: 30_000,
  })

  const submitMutation = useMutation({
    mutationFn: (itemAssetIds: string[]) =>
      api.post<SkinDeposit>('/skin-deposits', { itemAssetIds }).then(r => r.data),
    onSuccess: (deposit) => {
      setConfirmModalOpen(false)
      setPostSubmitDeposit(deposit)
      queryClient.removeQueries({ queryKey: ['skin-inventory'] })
      queryClient.invalidateQueries({ queryKey: ['skin-deposits-mine'] })
    },
  })

  const sentMutation = useMutation({
    mutationFn: (depositId: string) => api.post(`/skin-deposits/${depositId}/sent`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['skin-deposits-mine'] }),
  })

  const cancelMutation = useMutation({
    mutationFn: (depositId: string) => api.delete(`/skin-deposits/${depositId}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['skin-deposits-mine'] }),
  })

  const totals = useMemo(() => {
    if (!inventory) return { items: 0, usd: 0, coins: 0 }
    let items = 0, usd = 0, coins = 0
    for (const it of inventory.items) {
      if (selected.has(it.assetId) && it.accept && it.steamMarketUSD != null && it.coinsOffer != null) {
        items += 1
        usd += it.steamMarketUSD
        coins += it.coinsOffer
      }
    }
    return { items, usd, coins }
  }, [inventory, selected])

  const sortedItems = useMemo(() => {
    if (!inventory) return []
    const accepted = inventory.items.filter(i => i.accept)

    const sortAccepted = (a: InventoryItem, b: InventoryItem) => {
      if (sortKey === 'price-desc') return (b.steamMarketUSD ?? 0) - (a.steamMarketUSD ?? 0)
      if (sortKey === 'price-asc')  return (a.steamMarketUSD ?? 0) - (b.steamMarketUSD ?? 0)
      if (sortKey === 'name') return a.marketHashName.localeCompare(b.marketHashName)
      return 0
    }

    return accepted.sort(sortAccepted)
  }, [inventory, sortKey])

  const rejectedCount = useMemo(() => inventory?.items.filter(i => !i.accept).length ?? 0, [inventory])

  if (!user) {
    return (
      <div className="text-center py-16 text-slate-400">
        IniciÃ¡ sesiÃ³n para depositar skins.
      </div>
    )
  }

  if (!user.tradeUrl) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-12">
        <div className="card text-center space-y-3">
          <h1 className="text-xl font-bold text-slate-100">ConfigurÃ¡ tu Trade URL primero</h1>
          <p className="text-sm text-slate-400">
            Para depositar skins necesitamos tu Steam Trade URL. La usamos para verificar la trade que envÃ­es.
          </p>
          <Link to="/profile" className="btn-primary inline-block">Ir a mi perfil â†’</Link>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-slate-100">Depositar skins de CS2</h1>
        <p className="text-sm text-slate-500 mt-1">
          CargÃ¡ coins enviando skins desde tu inventario de Steam. Aceptamos knives, gloves y skins populares â‰¥ ${inventory?.minValueUSD ?? 5} USD.
        </p>
      </div>

      {/* Hold info card */}
      <div className="card border-violet-500/20 bg-violet-500/5 space-y-1.5">
        <h2 className="font-semibold text-sm text-violet-300 flex items-center gap-1.5">
          ðŸ”’ Hold de seguridad de 8 dÃ­as
        </h2>
        <p className="text-xs text-slate-400 leading-relaxed">
          Steam permite revocar trades hasta 7 dÃ­as despuÃ©s del envÃ­o. Para protegernos, las coins quedan reservadas durante 8 dÃ­as desde que el admin acepta tu trade.
          Vencido el perÃ­odo, se acreditan automÃ¡ticamente a tu balance. Vas a ver el countdown abajo en cada depÃ³sito.
        </p>
      </div>

      {/* Load inventory */}
      {!inventory && (
        <div className="card text-center space-y-4 py-12">
          {loadingInventory ? (
            <div className="flex flex-col items-center gap-3">
              <div className="w-10 h-10 border-4 border-slate-700 border-t-brand-500 rounded-full animate-spin" />
              <p className="text-sm text-slate-400">Cargando inventario de Steamâ€¦</p>
              <p className="text-xs text-slate-400">Esto puede tardar unos segundos</p>
            </div>
          ) : (
            <>
              <p className="text-slate-400 text-sm">
                CargÃ¡ tu inventario para ver quÃ© items son elegibles y cuÃ¡ntos coins recibirÃ­as.
              </p>
              <button onClick={() => loadInventory()} className="btn-primary">
                Cargar mi inventario
              </button>
              {inventoryError && (
                <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{inventoryError}</p>
              )}
            </>
          )}
        </div>
      )}

      {/* Inventory grid */}
      {inventory && (
        <div className="space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="font-semibold text-slate-200">Tu inventario CS2</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {sortedItems.length} items elegibles
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {/* Sort controls */}
              <div className="flex items-center gap-1 bg-slate-800 rounded-lg p-1">
                {([
                  { key: 'price-desc', label: '$ â†“' },
                  { key: 'price-asc',  label: '$ â†‘' },
                  { key: 'name',       label: 'Aâ€“Z' },
                ] as const).map(opt => (
                  <button
                    key={opt.key}
                    onClick={() => setSortKey(opt.key)}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                      sortKey === opt.key
                        ? 'bg-slate-700 text-slate-100'
                        : 'text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <button onClick={() => loadInventory({ cancelRefetch: false })} disabled={loadingInventory} className="btn-ghost text-xs">
                {loadingInventory ? 'Actualizando...' : 'â†» Actualizar'}
              </button>
            </div>
          </div>

          {sortedItems.length === 0 && !inventoryError && (
            <div className="text-center text-slate-500 py-8 text-sm space-y-1">
              <p>No tenÃ©s skins elegibles para depositar.</p>
              <p className="text-xs text-slate-400">
                Solo aceptamos knives, gloves y skins de armas con valor mÃ­nimo ${inventory?.minValueUSD ?? 5} USD y que estÃ©n disponibles para tradear.
                Si tus items tienen trade hold activo no aparecerÃ¡n hasta que expire.
              </p>
            </div>
          )}

          {/* â”€â”€ Accepted items â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
          {sortedItems.filter(i => i.accept).length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {sortedItems.filter(i => i.accept).map(item => {
                const isSelected = selected.has(item.assetId)
                return (
                  <button
                    key={item.assetId}
                    type="button"
                    onClick={() => {
                      setSelected(prev => {
                        const next = new Set(prev)
                        if (next.has(item.assetId)) next.delete(item.assetId)
                        else next.add(item.assetId)
                        return next
                      })
                    }}
                    className={`relative rounded-xl border p-3 text-left transition-colors flex flex-col gap-2 ${
                      isSelected
                        ? 'border-brand-500 bg-brand-500/10'
                        : 'border-slate-700 bg-slate-800/40 hover:border-slate-600'
                    }`}
                  >
                    <div className={`absolute top-2 right-2 w-5 h-5 rounded-md border flex items-center justify-center text-xs ${
                      isSelected ? 'bg-brand-500 border-brand-500 text-white' : 'border-slate-600 bg-slate-800'
                    }`}>
                      {isSelected ? 'âœ“' : ''}
                    </div>
                    <div className="aspect-[4/3] flex items-center justify-center bg-slate-900/60 rounded-lg overflow-hidden">
                      {item.iconUrl && <img src={item.iconUrl} alt="" className="max-h-full max-w-full object-contain" />}
                    </div>
                    <div className="flex flex-col flex-1 gap-1">
                      <p className="text-xs font-semibold text-slate-200 line-clamp-2 leading-tight">{item.marketHashName}</p>
                      {item.exterior && <p className="text-[10px] text-slate-500">{item.exterior}</p>}
                      {item.coinsOffer != null && (
                        <p className="mt-auto text-sm font-bold text-brand-400 flex items-center gap-1">
                          <FaCoins className="w-3 h-3" /> {item.coinsOffer.toLocaleString()}
                        </p>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          )}

          {/* â”€â”€ Eligibility note â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
          {rejectedCount > 0 && (
            <p className="text-xs text-slate-400 text-center pt-1">
              {rejectedCount} {rejectedCount === 1 ? 'item de tu inventario no aparece' : 'items de tu inventario no aparecen'} porque no {rejectedCount === 1 ? 'cumple' : 'cumplen'} los requisitos de depÃ³sito.
              Solo aceptamos knives, gloves y skins de armas con un valor mÃ­nimo de ${inventory?.minValueUSD ?? 5} USD.
              Items como cases, stickers, graffitis, agentes y music kits no son elegibles.
            </p>
          )}

        </div>
      )}

      {/* Sticky bottom bar */}
      {inventory && totals.items > 0 && (
        <div className="sticky bottom-4 mx-auto max-w-3xl bg-slate-900/95 backdrop-blur-md border border-slate-700 rounded-2xl shadow-2xl px-4 py-3 flex items-center justify-between gap-3">
          <div className="text-sm">
            <p className="font-semibold text-slate-100">{totals.items} items seleccionados</p>
            <p className="text-xs text-slate-400">
              Steam Market ${totals.usd.toFixed(2)} USD Â· RecibirÃ¡s <span className="text-brand-400 font-semibold">{totals.coins.toLocaleString()} coins</span> (en 8 dÃ­as)
            </p>
          </div>
          <button
            onClick={() => setConfirmModalOpen(true)}
            className="btn-primary text-sm"
          >
            Confirmar depÃ³sito
          </button>
        </div>
      )}

      {/* My deposits */}
      {myDeposits.length > 0 && (
        <div className="space-y-3">
          <h2 className="font-semibold text-slate-200">Mis depÃ³sitos</h2>
          <div className="space-y-3">
            {myDeposits.map(d => (
              <DepositCard
                key={d.id}
                deposit={d}
                adminTarget={adminTarget}
                onMarkSent={() => sentMutation.mutate(d.id)}
                onCancel={() => cancelMutation.mutate(d.id)}
                sending={sentMutation.isPending}
                cancelling={cancelMutation.isPending}
              />
            ))}
          </div>
        </div>
      )}

      {/* Confirm modal */}
      {confirmModalOpen && inventory && (
        <ConfirmDepositModal
          totals={totals}
          onClose={() => setConfirmModalOpen(false)}
          onConfirm={() => submitMutation.mutate(Array.from(selected))}
          submitting={submitMutation.isPending}
          error={(submitMutation.error as any)?.response?.data?.error}
        />
      )}

      {/* Post-submit modal */}
      {postSubmitDeposit && adminTarget && (
        <PostSubmitModal
          deposit={postSubmitDeposit}
          adminTarget={adminTarget}
          onClose={() => setPostSubmitDeposit(null)}
        />
      )}
    </div>
  )
}

// â”€â”€â”€ Subcomponents â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function DepositCard({ deposit, adminTarget, onMarkSent, onCancel, sending, cancelling }: {
  deposit: SkinDeposit
  adminTarget?: AdminTarget
  onMarkSent: () => void
  onCancel: () => void
  sending: boolean
  cancelling: boolean
}) {
  const status = STATUS_BADGE[deposit.status]
  const canCancel = deposit.status === 'QUOTED' || deposit.status === 'AWAITING_ACCEPT'

  return (
    <div className={`card space-y-3 ${deposit.status === 'HELD' ? 'border-violet-500/30 bg-violet-500/5' : ''}`}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`inline-block text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border ${status.className}`}>
            {status.label}
          </span>
          <span className="text-xs text-slate-500">{fmtDate(deposit.createdAt)}</span>
        </div>
        <div className="text-right shrink-0">
          <p className={`text-lg font-bold flex items-center justify-end gap-1 ${
            deposit.status === 'HELD' ? 'text-slate-300 opacity-80' : 'text-brand-400'
          }`}>
            <FaCoins className="w-4 h-4" />
            {deposit.totalCoinsOffer.toLocaleString()}
          </p>
          <p className="text-xs text-slate-500">
            Steam Market ${deposit.totalValueUSD.toFixed(2)} USD
          </p>
        </div>
      </div>

      {/* Items thumbs */}
      <div className="flex gap-1.5 flex-wrap">
        {deposit.items.map(it => (
          <div key={it.id} className="w-12 h-12 bg-slate-800 rounded border border-slate-700 flex items-center justify-center" title={it.marketHashName}>
            {it.iconUrl ? (
              <img src={it.iconUrl} alt="" className="max-h-full max-w-full object-contain" />
            ) : null}
          </div>
        ))}
      </div>

      {/* QUOTED â€” show send instructions */}
      {deposit.status === 'QUOTED' && (
        <div className="bg-orange-500/5 border border-orange-500/20 rounded-lg p-3 space-y-2">
          <p className="text-xs font-semibold text-orange-400">
            â± Quote expira en {fmtCountdown(deposit.expiresAt)}
          </p>
          <p className="text-xs text-slate-300">
            EnviÃ¡ la trade desde tu Steam a:
          </p>
          {adminTarget?.adminTradeUrl ? (
            <a
              href={adminTarget.adminTradeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="block text-xs font-mono break-all text-brand-400 hover:underline bg-slate-900/60 rounded px-2 py-1.5"
            >
              {adminTarget.adminTradeUrl}
            </a>
          ) : (
            <p className="text-xs text-red-400">âš  Trade URL del admin no configurada â€” contactÃ¡ soporte.</p>
          )}
          {adminTarget?.adminSteamUsername && (
            <p className="text-[11px] text-slate-500">
              Cuenta Steam destino: <span className="text-slate-300 font-semibold">{adminTarget.adminSteamUsername}</span>
            </p>
          )}
          <p className="text-[11px] text-slate-500">
            IncluÃ­ estos {deposit.items.length} items exactos. Al apretar "Ya enviÃ©", esperÃ¡ que el admin acepte.
          </p>
          <div className="flex gap-2 pt-1">
            <button
              onClick={onMarkSent}
              disabled={sending}
              className="btn-primary text-xs"
            >
              {sending ? 'Marcando...' : 'Ya enviÃ© la trade'}
            </button>
            <button
              onClick={onCancel}
              disabled={cancelling}
              className="btn-ghost text-xs text-red-400"
            >
              Cancelar depÃ³sito
            </button>
          </div>
        </div>
      )}

      {/* AWAITING_ACCEPT */}
      {deposit.status === 'AWAITING_ACCEPT' && (
        <div className="bg-blue-500/5 border border-blue-500/20 rounded-lg p-3 space-y-1.5">
          <p className="text-xs text-blue-400 font-semibold">â³ Esperando que el admin acepte tu trade en Steam</p>
          <p className="text-[11px] text-slate-500">Vas a recibir una notificaciÃ³n cuando se confirme.</p>
          {canCancel && (
            <button onClick={onCancel} disabled={cancelling} className="btn-ghost text-[11px] text-red-400 mt-1">
              Cancelar (si todavÃ­a no la aceptÃ©)
            </button>
          )}
        </div>
      )}

      {/* HELD */}
      {deposit.status === 'HELD' && deposit.releaseAt && (
        <div className="bg-violet-500/5 border border-violet-500/20 rounded-lg p-3 space-y-2">
          <p className="text-xs text-violet-400 font-semibold flex items-center gap-1.5">
            ðŸ”’ En hold â€” se acreditan en {fmtCountdown(deposit.releaseAt)}
          </p>
          <div className="w-full bg-slate-800 rounded-full h-1.5 overflow-hidden">
            <div
              className="bg-violet-500 h-full transition-all"
              style={{
                width: `${Math.min(100, Math.max(0,
                  ((Date.now() - new Date(deposit.tradeAcceptedAt!).getTime()) /
                    (8 * 24 * 3600_000)) * 100
                ))}%`
              }}
            />
          </div>
          <p className="text-[11px] text-slate-500">
            AcreditaciÃ³n: {fmtDate(deposit.releaseAt)}
          </p>
        </div>
      )}

      {/* RELEASED */}
      {deposit.status === 'RELEASED' && deposit.releasedAt && (
        <p className="text-xs text-green-400">
          âœ… {deposit.totalCoinsOffer.toLocaleString()} coins acreditadas el {fmtDate(deposit.releasedAt)}
        </p>
      )}

      {/* REJECTED */}
      {deposit.status === 'REJECTED' && (
        <p className="text-xs text-red-400">
          Rechazado{deposit.rejectionReason ? `: ${deposit.rejectionReason}` : '. ContactÃ¡ soporte si tenÃ©s dudas.'}
        </p>
      )}

      {/* REVOKED */}
      {deposit.status === 'REVOKED' && (
        <p className="text-xs text-red-400">
          â›” La trade fue revocada por Steam dentro del perÃ­odo de 7 dÃ­as. Las coins no fueron acreditadas.
        </p>
      )}

      {/* EXPIRED */}
      {deposit.status === 'EXPIRED' && (
        <p className="text-xs text-slate-500">El quote expirÃ³ sin que enviaras la trade. VolvÃ© a iniciar el depÃ³sito.</p>
      )}
    </div>
  )
}

function ConfirmDepositModal({ totals, onClose, onConfirm, submitting, error }: {
  totals: { items: number; usd: number; coins: number }
  onClose: () => void
  onConfirm: () => void
  submitting: boolean
  error?: string
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }} onClick={onClose}>
      <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl max-w-md w-full p-5 space-y-4" onClick={e => e.stopPropagation()}>
        <h3 className="font-bold text-slate-100">Confirmar depÃ³sito</h3>
        <div className="space-y-2 text-sm">
          <div className="flex justify-between"><span className="text-slate-400">Items</span><span className="font-semibold">{totals.items}</span></div>
          <div className="flex justify-between"><span className="text-slate-400">Steam Market</span><span className="font-semibold">${totals.usd.toFixed(2)} USD</span></div>
          <div className="flex justify-between border-t border-slate-800 pt-2">
            <span className="text-slate-300">RecibirÃ¡s</span>
            <span className="font-bold text-brand-400 flex items-center gap-1"><FaCoins className="w-3.5 h-3.5" /> {totals.coins.toLocaleString()}</span>
          </div>
          <p className="text-[11px] text-slate-500 pt-2">
            Las coins se acreditan tras un hold de seguridad de 8 dÃ­as desde la aceptaciÃ³n de la trade. Esto te protege contra revocaciones de Steam.
          </p>
        </div>
        {error && <p className="text-xs text-red-400">{error}</p>}
        <div className="flex gap-2 pt-2">
          <button onClick={onConfirm} disabled={submitting} className="btn-primary flex-1 text-sm">
            {submitting ? 'Creando...' : 'Confirmar'}
          </button>
          <button onClick={onClose} className="btn-secondary text-sm">Cancelar</button>
        </div>
      </div>
    </div>
  )
}

function PostSubmitModal({ deposit, adminTarget, onClose }: {
  deposit: SkinDeposit
  adminTarget: AdminTarget
  onClose: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }} onClick={onClose}>
      <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl max-w-md w-full p-5 space-y-4" onClick={e => e.stopPropagation()}>
        <h3 className="font-bold text-slate-100">DepÃ³sito creado âœ“</h3>
        <div className="space-y-2 text-sm">
          <p className="text-slate-300">
            Tu quote estÃ¡ vÃ¡lido por <strong>1 hora</strong>. Ahora tenÃ©s que enviar la trade en Steam con los items seleccionados.
          </p>
          {adminTarget.adminTradeUrl && (
            <a
              href={adminTarget.adminTradeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary text-xs w-full text-center inline-block"
            >
              Abrir Trade URL del admin â†’
            </a>
          )}
        </div>
        <div className="space-y-1.5 text-xs text-slate-400">
          <p className="font-semibold text-slate-300">PrÃ³ximos pasos:</p>
          <ol className="list-decimal list-inside space-y-1">
            <li>EnviÃ¡ la trade desde tu Steam con los {deposit.items.length} items.</li>
            <li>VolvÃ© acÃ¡ y apretÃ¡ "Ya enviÃ© la trade" en tu depÃ³sito.</li>
            <li>El admin la acepta en Steam â†’ arranca hold de 8 dÃ­as.</li>
            <li>Tras 8 dÃ­as, las coins se acreditan automÃ¡ticamente.</li>
          </ol>
        </div>
        <button onClick={onClose} className="btn-secondary text-sm w-full">Entendido</button>
      </div>
    </div>
  )
}
