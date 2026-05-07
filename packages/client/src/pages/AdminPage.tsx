import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { api } from '../lib/api'
import { FaCoins } from 'react-icons/fa6'

// ─── Types ────────────────────────────────────────────────────────────────────

interface BillingUser {
  id: string
  steamUsername: string
  steamAvatar?: string | null
  firstName?: string | null
  lastName?: string | null
  email?: string | null
  address?: string | null
  city?: string | null
  country?: string | null
  postalCode?: string | null
  coins: number
}

interface Deposit {
  id: string
  amountARS: number
  coinsAwarded: number
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED'
  preferenceId: string
  mercadopagoId?: string | null
  createdAt: string
  completedAt?: string | null
  user: BillingUser
}

interface OrderItem {
  id: string
  name: string
  category: string
  imageUrl?: string | null
}

interface Order {
  id: string
  coinsSpent: number
  status: 'PENDING' | 'FULFILLED' | 'CANCELLED'
  tradeUrl?: string | null
  adminNotes?: string | null
  createdAt: string
  fulfilledAt?: string | null
  user: BillingUser
  item: OrderItem
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmt(dt: string | null | undefined) {
  if (!dt) return '—'
  return new Date(dt).toLocaleString('es-AR', {
    day: '2-digit', month: '2-digit', year: '2-digit',
    hour: '2-digit', minute: '2-digit',
  })
}

function statusBadge(status: string) {
  const map: Record<string, string> = {
    APPROVED: 'bg-green-500/15 text-green-400 border-green-500/30',
    FULFILLED: 'bg-green-500/15 text-green-400 border-green-500/30',
    PENDING: 'bg-yellow-500/15 text-yellow-400 border-yellow-500/30',
    REJECTED: 'bg-red-500/15 text-red-400 border-red-500/30',
    CANCELLED: 'bg-slate-500/15 text-slate-400 border-slate-500/30',
  }
  const cls = map[status] ?? 'bg-slate-500/15 text-slate-400 border-slate-500/30'
  return (
    <span className={`inline-block text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border ${cls}`}>
      {status}
    </span>
  )
}

function UserInfo({ user }: { user: BillingUser }) {
  const hasName = user.firstName || user.lastName
  const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ')
  return (
    <div className="flex items-center gap-2 min-w-0">
      {user.steamAvatar && (
        <img src={user.steamAvatar} alt="" className="w-7 h-7 rounded-full shrink-0" />
      )}
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-200 truncate">{user.steamUsername}</p>
        {hasName && <p className="text-xs text-slate-500 truncate">{fullName}</p>}
        {user.email && <p className="text-xs text-slate-500 truncate">{user.email}</p>}
      </div>
    </div>
  )
}

function BillingDetail({ user }: { user: BillingUser }) {
  const parts = [user.address, user.city, user.postalCode, user.country].filter(Boolean)
  if (!user.firstName && !user.lastName && !user.email && parts.length === 0) {
    return <p className="text-xs text-slate-600 italic">Sin datos de facturación</p>
  }
  return (
    <div className="text-xs text-slate-400 space-y-0.5">
      {(user.firstName || user.lastName) && (
        <p>{[user.firstName, user.lastName].filter(Boolean).join(' ')}</p>
      )}
      {user.email && <p>{user.email}</p>}
      {parts.length > 0 && <p>{parts.join(', ')}</p>}
    </div>
  )
}

// ─── Deposits tab ─────────────────────────────────────────────────────────────

function DepositsTab({ deposits }: { deposits: Deposit[] }) {
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('ALL')

  const filtered = deposits.filter(d => {
    if (statusFilter !== 'ALL' && d.status !== statusFilter) return false
    if (search) {
      const q = search.toLowerCase()
      return (
        d.user.steamUsername.toLowerCase().includes(q) ||
        d.user.email?.toLowerCase().includes(q) ||
        [d.user.firstName, d.user.lastName].filter(Boolean).join(' ').toLowerCase().includes(q) ||
        d.mercadopagoId?.includes(q) ||
        d.preferenceId.includes(q)
      )
    }
    return true
  })

  const totalARS = filtered.filter(d => d.status === 'APPROVED').reduce((s, d) => s + d.amountARS, 0)
  const totalCoins = filtered.filter(d => d.status === 'APPROVED').reduce((s, d) => s + d.coinsAwarded, 0)

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-wrap gap-3 items-center">
        <input
          className="input text-sm flex-1 min-w-48"
          placeholder="Buscar por usuario, email, ID..."
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <select
          className="input text-sm w-40"
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
        >
          <option value="ALL">Todos los estados</option>
          <option value="APPROVED">Aprobado</option>
          <option value="PENDING">Pendiente</option>
          <option value="REJECTED">Rechazado</option>
          <option value="CANCELLED">Cancelado</option>
        </select>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div className="card p-3 text-center">
          <p className="text-xs text-slate-500 mb-1">Transacciones</p>
          <p className="text-xl font-bold text-slate-200">{filtered.length}</p>
        </div>
        <div className="card p-3 text-center">
          <p className="text-xs text-slate-500 mb-1">Total ARS (aprobados)</p>
          <p className="text-xl font-bold text-green-400">${totalARS.toLocaleString('es-AR')}</p>
        </div>
        <div className="card p-3 text-center col-span-2 sm:col-span-1">
          <p className="text-xs text-slate-500 mb-1">Coins otorgadas</p>
          <p className="text-xl font-bold text-brand-400 flex items-center justify-center gap-1.5">
            <FaCoins className="w-4 h-4" /> {totalCoins.toLocaleString()}
          </p>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-700/50">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-800/60 text-xs text-slate-400 uppercase tracking-wider">
              <th className="px-4 py-3 text-left">Usuario</th>
              <th className="px-4 py-3 text-left">Facturación</th>
              <th className="px-4 py-3 text-right">ARS</th>
              <th className="px-4 py-3 text-right">Coins</th>
              <th className="px-4 py-3 text-center">Estado</th>
              <th className="px-4 py-3 text-left">Fecha</th>
              <th className="px-4 py-3 text-left">MP ID</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-700/40">
            {filtered.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">Sin resultados</td>
              </tr>
            )}
            {filtered.map(d => (
              <tr key={d.id} className="hover:bg-slate-800/30 transition-colors">
                <td className="px-4 py-3">
                  <UserInfo user={d.user} />
                </td>
                <td className="px-4 py-3">
                  <BillingDetail user={d.user} />
                </td>
                <td className="px-4 py-3 text-right font-semibold text-slate-200">
                  ${d.amountARS.toLocaleString('es-AR')}
                </td>
                <td className="px-4 py-3 text-right">
                  <span className="flex items-center justify-end gap-1 text-brand-400 font-semibold">
                    <FaCoins className="w-3.5 h-3.5" /> {d.coinsAwarded.toLocaleString()}
                  </span>
                </td>
                <td className="px-4 py-3 text-center">{statusBadge(d.status)}</td>
                <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">{fmt(d.createdAt)}</td>
                <td className="px-4 py-3 text-xs text-slate-500 font-mono truncate max-w-[140px]">
                  {d.mercadopagoId ?? '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ─── Orders tab ───────────────────────────────────────────────────────────────

function OrdersTab({ orders }: { orders: Order[] }) {
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('ALL')

  const filtered = orders.filter(o => {
    if (statusFilter !== 'ALL' && o.status !== statusFilter) return false
    if (search) {
      const q = search.toLowerCase()
      return (
        o.user.steamUsername.toLowerCase().includes(q) ||
        o.user.email?.toLowerCase().includes(q) ||
        [o.user.firstName, o.user.lastName].filter(Boolean).join(' ').toLowerCase().includes(q) ||
        o.item.name.toLowerCase().includes(q)
      )
    }
    return true
  })

  const totalCoins = filtered.filter(o => o.status === 'FULFILLED').reduce((s, o) => s + o.coinsSpent, 0)

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-wrap gap-3 items-center">
        <input
          className="input text-sm flex-1 min-w-48"
          placeholder="Buscar por usuario, item..."
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <select
          className="input text-sm w-40"
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
        >
          <option value="ALL">Todos los estados</option>
          <option value="PENDING">Pendiente</option>
          <option value="FULFILLED">Entregado</option>
          <option value="CANCELLED">Cancelado</option>
        </select>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-3">
        <div className="card p-3 text-center">
          <p className="text-xs text-slate-500 mb-1">Pedidos</p>
          <p className="text-xl font-bold text-slate-200">{filtered.length}</p>
        </div>
        <div className="card p-3 text-center">
          <p className="text-xs text-slate-500 mb-1">Coins canjeadas (entregados)</p>
          <p className="text-xl font-bold text-brand-400 flex items-center justify-center gap-1.5">
            <FaCoins className="w-4 h-4" /> {totalCoins.toLocaleString()}
          </p>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-700/50">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-800/60 text-xs text-slate-400 uppercase tracking-wider">
              <th className="px-4 py-3 text-left">Usuario</th>
              <th className="px-4 py-3 text-left">Facturación</th>
              <th className="px-4 py-3 text-left">Item</th>
              <th className="px-4 py-3 text-right">Coins</th>
              <th className="px-4 py-3 text-center">Estado</th>
              <th className="px-4 py-3 text-left">Trade URL</th>
              <th className="px-4 py-3 text-left">Fecha</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-700/40">
            {filtered.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">Sin resultados</td>
              </tr>
            )}
            {filtered.map(o => (
              <tr key={o.id} className="hover:bg-slate-800/30 transition-colors">
                <td className="px-4 py-3">
                  <UserInfo user={o.user} />
                </td>
                <td className="px-4 py-3">
                  <BillingDetail user={o.user} />
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    {o.item.imageUrl && (
                      <img src={o.item.imageUrl} alt="" className="w-8 h-8 object-contain rounded shrink-0" />
                    )}
                    <div>
                      <p className="font-medium text-slate-200">{o.item.name}</p>
                      <p className="text-xs text-slate-500">{o.item.category}</p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3 text-right">
                  <span className="flex items-center justify-end gap-1 text-brand-400 font-semibold">
                    <FaCoins className="w-3.5 h-3.5" /> {o.coinsSpent.toLocaleString()}
                  </span>
                </td>
                <td className="px-4 py-3 text-center">{statusBadge(o.status)}</td>
                <td className="px-4 py-3">
                  {o.tradeUrl ? (
                    <a
                      href={o.tradeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-brand-400 hover:underline font-mono truncate block max-w-[180px]"
                    >
                      {o.tradeUrl.slice(0, 40)}…
                    </a>
                  ) : (
                    <span className="text-xs text-slate-600">—</span>
                  )}
                </td>
                <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">{fmt(o.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ─── Main page ────────────────────────────────────────────────────────────────

type Tab = 'deposits' | 'orders'

export function AdminPage() {
  const { user } = useAuth()
  const [tab, setTab] = useState<Tab>('deposits')

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['admin-transactions'],
    queryFn: () => api.get<{ deposits: Deposit[]; orders: Order[] }>('/payments/admin/transactions').then(r => r.data),
    enabled: !!user?.isAdmin,
    staleTime: 30_000,
  })

  if (!user?.isAdmin) return <Navigate to="/" replace />

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'deposits', label: 'Depósitos MercadoPago', count: data?.deposits.length },
    { id: 'orders', label: 'Pedidos Marketplace', count: data?.orders.length },
  ]

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-slate-100">Panel de Transacciones</h1>
          <p className="text-sm text-slate-500 mt-0.5">Depósitos y retiros de usuarios</p>
        </div>
        <button
          onClick={() => refetch()}
          className="btn-ghost text-sm"
        >
          ↻ Actualizar
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-slate-800/50 rounded-xl p-1 w-fit">
        {tabs.map(t => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${
              tab === t.id
                ? 'bg-slate-700 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.label}
            {t.count !== undefined && (
              <span className="text-xs bg-slate-600/60 text-slate-300 px-1.5 py-0.5 rounded-full">
                {t.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Content */}
      {isLoading && (
        <div className="card text-center text-slate-500 py-12">Cargando transacciones...</div>
      )}
      {isError && (
        <div className="card text-center text-red-400 py-8">Error al cargar los datos.</div>
      )}
      {data && tab === 'deposits' && <DepositsTab deposits={data.deposits} />}
      {data && tab === 'orders' && <OrdersTab orders={data.orders} />}
    </div>
  )
}
