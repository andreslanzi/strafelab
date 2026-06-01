import React, { useState, useRef, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Navigate, Link } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { api } from '../lib/api'
import { FaCoins } from 'react-icons/fa6'
import { UserPopover } from '../components/UserPopover'
import { FiSearch, FiUser, FiTrash2 } from 'react-icons/fi'
import { FaceitLevelBadge } from '../components/FaceitBadge'

// ─── Types ────────────────────────────────────────────────────────────────────

interface BillingUser {
  id: string
  steamId?: string | null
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
  const inner = (
    <div className="flex items-center gap-2 min-w-0">
      {user.steamAvatar
        ? <img src={user.steamAvatar} alt="" className="w-7 h-7 rounded-full shrink-0" />
        : <div className="w-7 h-7 rounded-full bg-slate-700 shrink-0" />
      }
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-200 truncate hover:text-brand-400 transition-colors">{user.steamUsername}</p>
        {hasName && <p className="text-xs text-slate-500 truncate">{fullName}</p>}
        {user.email && <p className="text-xs text-slate-500 truncate">{user.email}</p>}
      </div>
    </div>
  )
  if (!user.steamId) return inner
  return (
    <UserPopover steamId={user.steamId} steamUsername={user.steamUsername} steamAvatar={user.steamAvatar}>
      <Link to={`/profile/${user.steamId}`} className="hover:opacity-80 transition-opacity" onClick={e => e.stopPropagation()}>
        {inner}
      </Link>
    </UserPopover>
  )
}

/** Clickable username that links to /profile/:steamId — falls back to plain text if no steamId */
function AdminUserLink({ steamId, steamUsername, className = '' }: { steamId?: string | null; steamUsername: string; className?: string }) {
  if (!steamId) return <span className={className}>{steamUsername}</span>
  return (
    <Link
      to={`/profile/${steamId}`}
      className={`hover:text-brand-400 transition-colors ${className}`}
      onClick={e => e.stopPropagation()}
    >
      {steamUsername}
    </Link>
  )
}

function BillingDetail({ user }: { user: BillingUser }) {
  const parts = [user.address, user.city, user.postalCode, user.country].filter(Boolean)
  if (!user.firstName && !user.lastName && !user.email && parts.length === 0) {
    return <p className="text-xs text-slate-400 italic">Sin datos de facturación</p>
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

// ─── Shared confirm modals ────────────────────────────────────────────────────

/** Generic confirm modal — use for any irreversible admin action */
function ConfirmModal({
  icon = '⚠️',
  title,
  description,
  confirmLabel,
  confirmClass = 'bg-brand-600 hover:bg-brand-500 text-white',
  onConfirm,
  onCancel,
  isPending,
}: {
  icon?: string
  title: string
  description: React.ReactNode
  confirmLabel: string
  confirmClass?: string
  onConfirm: () => void
  onCancel: () => void
  isPending: boolean
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={onCancel}>
      <div className="bg-slate-900 border border-slate-700/60 rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-3">
          <span className="text-2xl">{icon}</span>
          <div>
            <h3 className="font-bold text-slate-100">{title}</h3>
            <p className="text-sm text-slate-400 mt-0.5">{description}</p>
          </div>
        </div>
        <div className="flex gap-2 pt-1">
          <button onClick={onCancel} className="flex-1 py-2 text-sm rounded-xl bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors">
            Cancelar
          </button>
          <button
            onClick={onConfirm}
            disabled={isPending}
            className={`flex-1 py-2 text-sm font-semibold rounded-xl transition-colors disabled:opacity-50 ${confirmClass}`}
          >
            {isPending ? 'Procesando...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Specialized modal for delete operations */
function DeleteModal({
  count,
  onConfirm,
  onCancel,
  isPending,
}: {
  count: number
  onConfirm: () => void
  onCancel: () => void
  isPending: boolean
}) {
  return (
    <ConfirmModal
      icon="🗑️"
      title="Confirmar eliminación"
      description={<>Vas a eliminar <span className="font-semibold text-red-400">{count} {count === 1 ? 'registro' : 'registros'}</span>. Esta acción no se puede deshacer.</>}
      confirmLabel={isPending ? 'Eliminando...' : `Eliminar ${count === 1 ? 'registro' : `${count} registros`}`}
      confirmClass="bg-red-700 hover:bg-red-600 text-white"
      onConfirm={onConfirm}
      onCancel={onCancel}
      isPending={isPending}
    />
  )
}

// ─── Deposits tab ─────────────────────────────────────────────────────────────

function DepositsTab({ deposits }: { deposits: Deposit[] }) {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [deleteModal, setDeleteModal] = useState<string[] | null>(null)

  const deleteMutation = useMutation({
    mutationFn: (ids: string[]) => api.delete('/payments/admin/deposits', { data: { ids } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-transactions'] })
      setSelectedIds(new Set())
      setDeleteModal(null)
    },
  })

  function toggleId(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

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

  const allFilteredIds = filtered.map(d => d.id)
  const allSelected = allFilteredIds.length > 0 && allFilteredIds.every(id => selectedIds.has(id))

  return (
    <div className="space-y-4">
      {deleteModal && (
        <DeleteModal
          count={deleteModal.length}
          onConfirm={() => deleteMutation.mutate(deleteModal)}
          onCancel={() => setDeleteModal(null)}
          isPending={deleteMutation.isPending}
        />
      )}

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
        {selectedIds.size > 0 && (
          <button
            onClick={() => setDeleteModal([...selectedIds])}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border border-red-700/50 bg-red-900/20 text-red-400 hover:bg-red-900/40 transition-colors"
          >
            <FiTrash2 className="w-3.5 h-3.5" /> Eliminar {selectedIds.size} sel.
          </button>
        )}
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
        <table className="w-full text-sm min-w-[480px]">
          <thead>
            <tr className="bg-slate-800/60 text-xs text-slate-400 uppercase tracking-wider">
              <th className="px-3 py-3 text-center">
                <input type="checkbox" className="accent-red-500 cursor-pointer" checked={allSelected} onChange={() => {
                  if (allSelected) setSelectedIds(new Set())
                  else setSelectedIds(new Set(allFilteredIds))
                }} />
              </th>
              <th className="px-4 py-3 text-left">Usuario</th>
              <th className="px-4 py-3 text-left hidden md:table-cell">Facturación</th>
              <th className="px-4 py-3 text-right">ARS</th>
              <th className="px-4 py-3 text-right">Coins</th>
              <th className="px-4 py-3 text-center">Estado</th>
              <th className="px-4 py-3 text-left hidden sm:table-cell">Fecha</th>
              <th className="px-4 py-3 text-left hidden lg:table-cell">MP ID</th>
              <th className="px-3 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-700/40">
            {filtered.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-slate-500">Sin resultados</td>
              </tr>
            )}
            {filtered.map(d => (
              <tr key={d.id} className={`hover:bg-slate-800/30 transition-colors ${selectedIds.has(d.id) ? 'bg-red-900/10' : ''}`}>
                <td className="px-3 py-3 text-center">
                  <input type="checkbox" className="accent-red-500 cursor-pointer" checked={selectedIds.has(d.id)} onChange={() => toggleId(d.id)} />
                </td>
                <td className="px-4 py-3">
                  <UserInfo user={d.user} />
                  <p className="text-[10px] text-slate-400 mt-0.5 sm:hidden">{fmt(d.createdAt)}</p>
                </td>
                <td className="px-4 py-3 hidden md:table-cell">
                  <BillingDetail user={d.user} />
                </td>
                <td className="px-4 py-3 text-right font-semibold text-slate-200 whitespace-nowrap">
                  ${d.amountARS.toLocaleString('es-AR')}
                </td>
                <td className="px-4 py-3 text-right">
                  <span className="flex items-center justify-end gap-1 text-brand-400 font-semibold">
                    <FaCoins className="w-3.5 h-3.5" /> {d.coinsAwarded.toLocaleString()}
                  </span>
                </td>
                <td className="px-4 py-3 text-center">{statusBadge(d.status)}</td>
                <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap hidden sm:table-cell">{fmt(d.createdAt)}</td>
                <td className="px-4 py-3 text-xs text-slate-500 font-mono truncate max-w-[140px] hidden lg:table-cell">
                  {d.mercadopagoId ?? '—'}
                </td>
                <td className="px-3 py-3 text-center">
                  <button onClick={() => setDeleteModal([d.id])} className="text-slate-400 hover:text-red-400 transition-colors p-1 rounded">
                    <FiTrash2 className="w-3.5 h-3.5" />
                  </button>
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
  const [actionOrder, setActionOrder] = useState<Order | null>(null)
  const [actionType, setActionType] = useState<'FULFILLED' | 'CANCELLED' | null>(null)
  const [adminNotes, setAdminNotes] = useState('')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [deleteModal, setDeleteModal] = useState<string[] | null>(null)
  const queryClient = useQueryClient()

  const deleteMutation = useMutation({
    mutationFn: (ids: string[]) => api.delete('/marketplace/admin/orders', { data: { ids } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-transactions'] })
      setSelectedIds(new Set())
      setDeleteModal(null)
    },
  })

  function toggleId(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  const updateMutation = useMutation({
    mutationFn: ({ id, status, notes }: { id: string; status: string; notes: string }) =>
      api.put(`/marketplace/orders/${id}`, { status, adminNotes: notes || undefined }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-transactions'] })
      setActionOrder(null)
      setActionType(null)
      setAdminNotes('')
    },
  })

  function openAction(order: Order, type: 'FULFILLED' | 'CANCELLED') {
    setActionOrder(order)
    setActionType(type)
    setAdminNotes('')
    updateMutation.reset()
  }

  function closeAction() {
    setActionOrder(null)
    setActionType(null)
    setAdminNotes('')
    updateMutation.reset()
  }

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

  const allFilteredIds = filtered.map(o => o.id)
  const allSelected = allFilteredIds.length > 0 && allFilteredIds.every(id => selectedIds.has(id))
  const totalCoins = filtered.filter(o => o.status === 'FULFILLED').reduce((s, o) => s + o.coinsSpent, 0)

  return (
    <div className="space-y-4">
      {deleteModal && (
        <DeleteModal
          count={deleteModal.length}
          onConfirm={() => deleteMutation.mutate(deleteModal)}
          onCancel={() => setDeleteModal(null)}
          isPending={deleteMutation.isPending}
        />
      )}

      {/* Confirm action modal */}
      {actionOrder && actionType && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm px-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-6 w-full max-w-md space-y-5">
            {/* Header */}
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className={`text-base font-semibold ${actionType === 'FULFILLED' ? 'text-green-400' : 'text-red-400'}`}>
                  {actionType === 'FULFILLED' ? '✓ Confirmar entrega' : '✕ Cancelar pedido'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {actionType === 'FULFILLED'
                    ? 'Marca el pedido como entregado. Las coins ya fueron descontadas.'
                    : 'Cancela el pedido y devuelve las coins al usuario.'}
                </p>
              </div>
              <button onClick={closeAction} className="text-slate-500 hover:text-slate-300 text-lg leading-none mt-0.5">✕</button>
            </div>

            {/* Order summary */}
            <div className="bg-slate-800/60 rounded-xl p-3 space-y-2 text-sm">
              <div className="flex items-center gap-2">
                {actionOrder.item.imageUrl && (
                  <img src={actionOrder.item.imageUrl} alt="" className="w-8 h-8 object-contain rounded shrink-0" />
                )}
                <div>
                  <p className="font-medium text-slate-200">{actionOrder.item.name}</p>
                  <p className="text-xs text-slate-500">{actionOrder.item.category}</p>
                </div>
                <span className="ml-auto flex items-center gap-1 text-brand-400 font-semibold shrink-0">
                  <FaCoins className="w-3.5 h-3.5" /> {actionOrder.coinsSpent.toLocaleString()}
                </span>
              </div>
              <div className="border-t border-slate-700 pt-2 text-xs text-slate-400 space-y-0.5">
                <p>Usuario: <AdminUserLink steamId={actionOrder.user.steamId} steamUsername={actionOrder.user.steamUsername} className="text-slate-200 font-medium" /></p>
                {actionOrder.user.email && <p>Email: <span className="text-slate-200">{actionOrder.user.email}</span></p>}
                {actionOrder.tradeUrl && (
                  <p>Trade URL: <a href={actionOrder.tradeUrl} target="_blank" rel="noopener noreferrer"
                    className="text-brand-400 hover:underline font-mono break-all">{actionOrder.tradeUrl}</a></p>
                )}
              </div>
            </div>

            {/* Admin notes */}
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400 font-medium">Nota interna (opcional)</label>
              <textarea
                className="input text-sm w-full resize-none"
                rows={2}
                placeholder={actionType === 'FULFILLED' ? 'Ej: Gift card enviada por email' : 'Ej: Item sin stock'}
                value={adminNotes}
                onChange={e => setAdminNotes(e.target.value)}
              />
            </div>

            {updateMutation.isError && (
              <p className="text-xs text-red-400 bg-red-950/50 border border-red-800 rounded-lg px-3 py-2">
                {(updateMutation.error as any)?.response?.data?.error ?? 'Error al actualizar el pedido'}
              </p>
            )}

            {/* Actions */}
            <div className="flex gap-2 pt-1">
              <button
                onClick={closeAction}
                className="flex-1 py-2 text-sm rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors"
              >
                Volver
              </button>
              <button
                onClick={() => updateMutation.mutate({ id: actionOrder.id, status: actionType, notes: adminNotes })}
                disabled={updateMutation.isPending}
                className={`flex-1 py-2 text-sm font-semibold rounded-lg transition-colors disabled:opacity-50 ${
                  actionType === 'FULFILLED'
                    ? 'bg-green-700 hover:bg-green-600 text-white'
                    : 'bg-red-700 hover:bg-red-600 text-white'
                }`}
              >
                {updateMutation.isPending
                  ? 'Procesando...'
                  : actionType === 'FULFILLED' ? '✓ Confirmar entrega' : '✕ Cancelar y reembolsar'}
              </button>
            </div>
          </div>
        </div>
      )}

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
        {selectedIds.size > 0 && (
          <button
            onClick={() => setDeleteModal([...selectedIds])}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border border-red-700/50 bg-red-900/20 text-red-400 hover:bg-red-900/40 transition-colors"
          >
            <FiTrash2 className="w-3.5 h-3.5" /> Eliminar {selectedIds.size} sel.
          </button>
        )}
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
        <table className="w-full text-sm min-w-[520px]">
          <thead>
            <tr className="bg-slate-800/60 text-xs text-slate-400 uppercase tracking-wider">
              <th className="px-3 py-3 text-center">
                <input type="checkbox" className="accent-red-500 cursor-pointer" checked={allSelected} onChange={() => {
                  if (allSelected) setSelectedIds(new Set())
                  else setSelectedIds(new Set(allFilteredIds))
                }} />
              </th>
              <th className="px-4 py-3 text-left">Usuario</th>
              <th className="px-4 py-3 text-left hidden md:table-cell">Facturación</th>
              <th className="px-4 py-3 text-left">Item</th>
              <th className="px-4 py-3 text-right">Coins</th>
              <th className="px-4 py-3 text-center">Estado</th>
              <th className="px-4 py-3 text-left hidden lg:table-cell">Trade URL</th>
              <th className="px-4 py-3 text-left hidden sm:table-cell">Fecha</th>
              <th className="px-4 py-3 text-center">Acción</th>
              <th className="px-3 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-700/40">
            {filtered.length === 0 && (
              <tr>
                <td colSpan={10} className="px-4 py-8 text-center text-slate-500">Sin resultados</td>
              </tr>
            )}
            {filtered.map(o => (
              <tr key={o.id} className={`hover:bg-slate-800/30 transition-colors ${selectedIds.has(o.id) ? 'bg-red-900/10' : ''}`}>
                <td className="px-3 py-3 text-center">
                  <input type="checkbox" className="accent-red-500 cursor-pointer" checked={selectedIds.has(o.id)} onChange={() => toggleId(o.id)} />
                </td>
                <td className="px-4 py-3">
                  <UserInfo user={o.user} />
                  <p className="text-[10px] text-slate-400 mt-0.5 sm:hidden">{fmt(o.createdAt)}</p>
                </td>
                <td className="px-4 py-3 hidden md:table-cell">
                  <BillingDetail user={o.user} />
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    {o.item.imageUrl && (
                      <img src={o.item.imageUrl} alt="" className="w-8 h-8 object-contain rounded shrink-0" />
                    )}
                    <div>
                      <p className="font-medium text-slate-200 text-xs sm:text-sm">{o.item.name}</p>
                      <p className="text-xs text-slate-500">{o.item.category}</p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3 text-right">
                  <span className="flex items-center justify-end gap-1 text-brand-400 font-semibold">
                    <FaCoins className="w-3.5 h-3.5" /> {o.coinsSpent.toLocaleString()}
                  </span>
                </td>
                <td className="px-4 py-3 text-center">
                  {statusBadge(o.status)}
                  {o.adminNotes && (
                    <p className="text-[10px] text-slate-500 mt-0.5 max-w-[120px] mx-auto truncate" title={o.adminNotes}>
                      {o.adminNotes}
                    </p>
                  )}
                </td>
                <td className="px-4 py-3 hidden lg:table-cell">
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
                    <span className="text-xs text-slate-400">—</span>
                  )}
                </td>
                <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap hidden sm:table-cell">
                  {fmt(o.createdAt)}
                  {o.fulfilledAt && (
                    <p className="text-green-500/70 mt-0.5">↳ {fmt(o.fulfilledAt)}</p>
                  )}
                </td>
                <td className="px-4 py-3 text-center">
                  {o.status === 'PENDING' ? (
                    <div className="flex flex-col gap-1.5 items-center">
                      <button
                        onClick={() => openAction(o, 'FULFILLED')}
                        className="text-[11px] font-semibold px-3 py-1.5 rounded-lg bg-green-700/30 text-green-400 border border-green-700/50 hover:bg-green-700/60 transition-colors whitespace-nowrap w-full"
                      >
                        ✓ Entregar
                      </button>
                      <button
                        onClick={() => openAction(o, 'CANCELLED')}
                        className="text-[11px] font-semibold px-3 py-1.5 rounded-lg bg-red-700/20 text-red-400 border border-red-700/40 hover:bg-red-700/50 transition-colors whitespace-nowrap w-full"
                      >
                        ✕ Cancelar
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs text-slate-400">—</span>
                  )}
                </td>
                <td className="px-3 py-3 text-center">
                  <button onClick={() => setDeleteModal([o.id])} className="text-slate-400 hover:text-red-400 transition-colors p-1 rounded">
                    <FiTrash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ─── Withdrawals tab ──────────────────────────────────────────────────────────

interface WithdrawalUser {
  id: string
  steamId?: string | null
  steamUsername: string
  steamAvatar?: string | null
  faceitNickname?: string | null
  email?: string | null
}

interface WithdrawalRow {
  id: string
  reference: string
  amountCoins: number
  amountARS: number
  feeCoins: number
  cbu: string
  alias: string | null
  holderName: string
  status: 'PENDING' | 'APPROVED' | 'REJECTED'
  adminNotes: string | null
  createdAt: string
  completedAt: string | null
  user: WithdrawalUser
}

function WithdrawalsTab() {
  const queryClient = useQueryClient()
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [actionModal, setActionModal] = useState<{ row: WithdrawalRow; type: 'approve' | 'reject' } | null>(null)
  const [deleteModal, setDeleteModal] = useState<string[] | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  const { data: withdrawals = [], isLoading, isError, error } = useQuery<WithdrawalRow[]>({
    queryKey: ['admin-withdrawals'],
    queryFn: () => api.get('/withdrawals/admin/all').then(r => r.data),
    staleTime: 30_000,
    retry: 1,
  })

  const approveMutation = useMutation({
    mutationFn: (id: string) => api.post(`/withdrawals/admin/${id}/approve`),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['admin-withdrawals'] }); setActionModal(null) },
  })

  const rejectMutation = useMutation({
    mutationFn: (id: string) => api.post(`/withdrawals/admin/${id}/reject`),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['admin-withdrawals'] }); setActionModal(null) },
  })

  const deleteMutation = useMutation({
    mutationFn: (ids: string[]) => api.delete('/withdrawals/admin', { data: { ids } }),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['admin-withdrawals'] }); setSelectedIds(new Set()); setDeleteModal(null) },
  })

  function toggleId(id: string) {
    setSelectedIds(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  }

  const filtered = withdrawals.filter(w => statusFilter === 'ALL' || w.status === statusFilter)
  const allFilteredIds = filtered.map(w => w.id)
  const allSelected = allFilteredIds.length > 0 && allFilteredIds.every(id => selectedIds.has(id))

  const totalPendingARS = filtered.filter(w => w.status === 'PENDING').reduce((s, w) => s + w.amountARS, 0)
  const totalApprovedARS = filtered.filter(w => w.status === 'APPROVED').reduce((s, w) => s + w.amountARS, 0)

  return (
    <div className="space-y-4">
      {/* Action modal */}
      {actionModal && (
        <ConfirmModal
          icon={actionModal.type === 'approve' ? '✅' : '❌'}
          title={actionModal.type === 'approve' ? 'Aprobar retiro' : 'Rechazar retiro'}
          description={
            actionModal.type === 'approve'
              ? <>Confirmás que ya transferiste <strong className="text-green-400">${actionModal.row.amountARS.toLocaleString()} ARS</strong> al CBU <span className="font-mono text-slate-300">{actionModal.row.cbu}</span> ({actionModal.row.holderName})</>
              : <>Se rechazará el retiro y se devolverán <strong className="text-yellow-400">{actionModal.row.amountCoins.toLocaleString()} coins</strong> al usuario.</>
          }
          confirmLabel={actionModal.type === 'approve' ? '✓ Confirmar transferencia' : '✕ Rechazar y devolver coins'}
          confirmClass={actionModal.type === 'approve' ? 'bg-green-700 hover:bg-green-600 text-white' : 'bg-red-700 hover:bg-red-600 text-white'}
          onConfirm={() => actionModal.type === 'approve' ? approveMutation.mutate(actionModal.row.id) : rejectMutation.mutate(actionModal.row.id)}
          onCancel={() => setActionModal(null)}
          isPending={approveMutation.isPending || rejectMutation.isPending}
        />
      )}
      {deleteModal && (
        <DeleteModal
          count={deleteModal.length}
          onConfirm={() => deleteMutation.mutate(deleteModal)}
          onCancel={() => setDeleteModal(null)}
          isPending={deleteMutation.isPending}
        />
      )}

      {/* Filters + bulk */}
      <div className="flex flex-wrap gap-3 items-center">
        <select className="input text-sm w-44" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
          <option value="ALL">Todos los estados</option>
          <option value="PENDING">Pendiente</option>
          <option value="APPROVED">Aprobado</option>
          <option value="REJECTED">Rechazado</option>
        </select>
        {selectedIds.size > 0 && (
          <button
            onClick={() => setDeleteModal([...selectedIds])}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border border-red-700/50 bg-red-900/20 text-red-400 hover:bg-red-900/40 transition-colors"
          >
            <FiTrash2 className="w-3.5 h-3.5" /> Eliminar {selectedIds.size} sel.
          </button>
        )}
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-3">
        <div className="card p-3 text-center">
          <p className="text-xs text-slate-500 mb-1">Pendientes (a transferir)</p>
          <p className="text-xl font-bold text-yellow-400">${totalPendingARS.toLocaleString()} ARS</p>
        </div>
        <div className="card p-3 text-center">
          <p className="text-xs text-slate-500 mb-1">Aprobados (transferidos)</p>
          <p className="text-xl font-bold text-green-400">${totalApprovedARS.toLocaleString()} ARS</p>
        </div>
      </div>

      {/* Table */}
      {isLoading ? (
        <div className="card text-center text-slate-500 py-8">Cargando retiros...</div>
      ) : isError ? (
        <div className="card text-center py-8 space-y-2">
          <p className="text-red-400 font-semibold">Error al cargar los retiros</p>
          <p className="text-xs text-slate-500 font-mono">
            {(error as any)?.response?.data?.error ?? (error as any)?.message ?? 'Error desconocido'}
          </p>
          <p className="text-xs text-slate-400">
            Probablemente la migración de base de datos no se corrió en producción.<br />
            Corré: <span className="font-mono text-slate-400">npx prisma migrate deploy</span>
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-700/50">
          <table className="w-full text-sm min-w-[640px]">
            <thead>
              <tr className="bg-slate-800/60 text-xs text-slate-400 uppercase tracking-wider">
                <th className="px-3 py-3 text-center">
                  <input type="checkbox" className="accent-red-500 cursor-pointer" checked={allSelected}
                    onChange={() => allSelected ? setSelectedIds(new Set()) : setSelectedIds(new Set(allFilteredIds))} />
                </th>
                <th className="px-4 py-3 text-left">Ref.</th>
                <th className="px-4 py-3 text-left">Usuario</th>
                <th className="px-4 py-3 text-left">CBU / Alias</th>
                <th className="px-4 py-3 text-right">Coins</th>
                <th className="px-4 py-3 text-right">ARS neto</th>
                <th className="px-4 py-3 text-center">Estado</th>
                <th className="px-4 py-3 text-left hidden sm:table-cell">Fecha</th>
                <th className="px-4 py-3 text-center">Acción</th>
                <th className="px-3 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/40">
              {filtered.length === 0 && (
                <tr><td colSpan={10} className="px-4 py-8 text-center text-slate-500">Sin resultados</td></tr>
              )}
              {filtered.map(w => (
                <tr key={w.id} className={`hover:bg-slate-800/30 transition-colors ${selectedIds.has(w.id) ? 'bg-red-900/10' : ''}`}>
                  <td className="px-3 py-3 text-center">
                    <input type="checkbox" className="accent-red-500 cursor-pointer" checked={selectedIds.has(w.id)} onChange={() => toggleId(w.id)} />
                  </td>
                  <td className="px-4 py-3 font-mono text-xs font-bold text-slate-300">{w.reference}</td>
                  <td className="px-4 py-3">
                    <UserInfo user={w.user as BillingUser} />
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-mono text-xs text-slate-300 select-all">{w.cbu}</p>
                    {w.alias && <p className="text-xs text-slate-500 mt-0.5">{w.alias}</p>}
                    <p className="text-xs text-slate-500 mt-0.5">{w.holderName}</p>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className="flex items-center justify-end gap-1 text-slate-300 font-semibold text-xs">
                      <FaCoins className="w-3 h-3 text-yellow-500" /> {w.amountCoins.toLocaleString()}
                    </span>
                    <p className="text-[10px] text-slate-400 text-right mt-0.5">−{w.feeCoins.toLocaleString()} fee</p>
                  </td>
                  <td className="px-4 py-3 text-right font-bold text-green-400 text-sm">${w.amountARS.toLocaleString()}</td>
                  <td className="px-4 py-3 text-center">{statusBadge(w.status)}</td>
                  <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap hidden sm:table-cell">
                    {fmt(w.createdAt)}
                    {w.completedAt && <p className="text-green-500/70 mt-0.5">↳ {fmt(w.completedAt)}</p>}
                  </td>
                  <td className="px-4 py-3 text-center">
                    {w.status === 'PENDING' ? (
                      <div className="flex flex-col gap-1.5 items-center">
                        <button
                          onClick={() => setActionModal({ row: w, type: 'approve' })}
                          className="text-[11px] font-semibold px-3 py-1.5 rounded-lg bg-green-700/30 text-green-400 border border-green-700/50 hover:bg-green-700/60 transition-colors whitespace-nowrap w-full"
                        >
                          ✓ Transferido
                        </button>
                        <button
                          onClick={() => setActionModal({ row: w, type: 'reject' })}
                          className="text-[11px] font-semibold px-3 py-1.5 rounded-lg bg-red-700/20 text-red-400 border border-red-700/40 hover:bg-red-700/50 transition-colors whitespace-nowrap w-full"
                        >
                          ✕ Rechazar
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-center">
                    <button onClick={() => setDeleteModal([w.id])} className="text-slate-400 hover:text-red-400 transition-colors p-1 rounded">
                      <FiTrash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ─── Métricas tab ─────────────────────────────────────────────────────────────

function MetricasTab() {
  const { data, isLoading } = useQuery<{ total: number; today: number; last7d: number; last30d: number }>({
    queryKey: ['admin-metrics'],
    queryFn: () => api.get('/users/admin/metrics').then(r => r.data),
    staleTime: 60_000,
  })

  const metrics = [
    {
      label: 'Total usuarios',
      value: data?.total,
      icon: '👥',
      sub: 'registrados en la plataforma',
      color: 'text-brand-400',
      bg: 'border-brand-500/20 bg-brand-500/5',
    },
    {
      label: 'Nuevos hoy',
      value: data?.today,
      icon: '🆕',
      sub: 'desde las 00:00 hs',
      color: 'text-green-400',
      bg: 'border-green-500/20 bg-green-500/5',
    },
    {
      label: 'Últimos 7 días',
      value: data?.last7d,
      icon: '📅',
      sub: 'nuevos usuarios',
      color: 'text-yellow-400',
      bg: 'border-yellow-500/20 bg-yellow-500/5',
    },
    {
      label: 'Últimos 30 días',
      value: data?.last30d,
      icon: '📆',
      sub: 'nuevos usuarios',
      color: 'text-orange-400',
      bg: 'border-orange-500/20 bg-orange-500/5',
    },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-bold text-slate-200">Usuarios</h2>
        <p className="text-xs text-slate-500 mt-0.5">Crecimiento de la base de usuarios</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {metrics.map(m => (
          <div key={m.label} className={`rounded-xl border p-5 space-y-3 ${m.bg}`}>
            <div className="flex items-center justify-between">
              <span className="text-xl">{m.icon}</span>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{m.label}</span>
            </div>
            {isLoading ? (
              <div className="h-8 w-16 rounded bg-slate-700 animate-pulse" />
            ) : (
              <p className={`text-4xl font-black tabular-nums ${m.color}`}>
                {m.value?.toLocaleString() ?? '—'}
              </p>
            )}
            <p className="text-[11px] text-slate-500">{m.sub}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── Administrativas tab ──────────────────────────────────────────────────────

interface UserSearchResult {
  id: string
  steamId: string | null
  steamUsername: string
  steamAvatar: string | null
  faceitNickname: string | null
  faceitLevel: number | null
  faceitElo: number | null
  canOrganize: boolean
  createdAt: string
}

function UserSearchBox() {
  const [query, setQuery] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  // Debounce: wait 300ms after last keystroke before firing the query
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(query.trim()), 300)
    return () => clearTimeout(t)
  }, [query])

  const { data: results = [], isFetching } = useQuery<UserSearchResult[]>({
    queryKey: ['admin-user-search', debouncedQ],
    queryFn: () => api.get(`/users/admin/search?q=${encodeURIComponent(debouncedQ)}`).then(r => r.data),
    enabled: debouncedQ.length >= 2,
    staleTime: 10_000,
  })

  const showResults = debouncedQ.length >= 2

  return (
    <div className="card space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-slate-200">Buscar usuario</h3>
        <p className="text-xs text-slate-500 mt-0.5">
          Buscá por nombre de Steam, nickname de FACEIT o Steam ID para ir al perfil del usuario.
        </p>
      </div>

      {/* Search input */}
      <div className="relative">
        <FiSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Steam username, FACEIT nick, Steam ID…"
          className="w-full pl-8 pr-4 py-2 text-sm bg-slate-800 border border-slate-700 rounded-lg text-slate-200 placeholder-slate-500 focus:outline-none focus:border-brand-500 transition-colors"
        />
        {isFetching && (
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500 animate-pulse">
            buscando…
          </span>
        )}
      </div>

      {/* Results */}
      {showResults && (
        <div className="space-y-1">
          {results.length === 0 && !isFetching && (
            <p className="text-xs text-slate-500 py-2 text-center">No se encontraron usuarios.</p>
          )}
          {results.map(u => (
            <Link
              key={u.id}
              to={u.steamId ? `/profile/${u.steamId}` : '#'}
              className="flex items-center gap-3 px-3 py-2.5 rounded-lg bg-slate-800/60 hover:bg-slate-700/60 border border-slate-700/50 hover:border-slate-600 transition-all group"
            >
              {/* Avatar */}
              {u.steamAvatar
                ? <img src={u.steamAvatar} alt={u.steamUsername} className="w-8 h-8 rounded-full shrink-0 object-cover" />
                : <div className="w-8 h-8 rounded-full bg-slate-700 shrink-0 flex items-center justify-center"><FiUser size={14} className="text-slate-500" /></div>
              }
              {/* Names */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-medium text-slate-200 group-hover:text-white transition-colors truncate">
                    {u.steamUsername}
                  </span>
                  {u.faceitNickname && (
                    <span className="text-xs text-slate-400 truncate">{u.faceitNickname}</span>
                  )}
                  {u.canOrganize && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-brand-500/20 text-brand-400 border border-brand-500/30 font-medium">
                      org
                    </span>
                  )}
                </div>
                {u.steamId && (
                  <p className="text-[11px] text-slate-400 mt-0.5 font-mono truncate">{u.steamId}</p>
                )}
              </div>
              {/* FACEIT level + ELO */}
              {u.faceitLevel && (
                <div className="shrink-0 flex items-center gap-1.5">
                  <FaceitLevelBadge level={u.faceitLevel} size="xs" />
                  {u.faceitElo && <span className="text-xs text-slate-400 tabular-nums">{u.faceitElo}</span>}
                </div>
              )}
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

function AdministrativasTab() {
  const [syncState, setSyncState] = useState<'idle' | 'pending' | 'done' | 'error'>('idle')
  const [syncResult, setSyncResult] = useState<{ queued: number } | null>(null)
  const [showSyncConfirm, setShowSyncConfirm] = useState(false)

  async function handleSyncAll() {
    setShowSyncConfirm(false)
    setSyncState('pending')
    try {
      const { data } = await api.post<{ ok: boolean; queued: number }>('/users/sync-all')
      setSyncResult(data)
      setSyncState('done')
    } catch {
      setSyncState('error')
    }
  }

  return (
    <div className="space-y-6">
      {showSyncConfirm && (
        <ConfirmModal
          icon="↻"
          title="Sincronizar todos los perfiles"
          description="Vas a lanzar un sync masivo de FACEIT para todos los usuarios vinculados. El proceso corre en background y puede tardar varios minutos."
          confirmLabel="↻ Iniciar sync"
          confirmClass="bg-brand-600 hover:bg-brand-500 text-white"
          onConfirm={handleSyncAll}
          onCancel={() => setShowSyncConfirm(false)}
          isPending={syncState === 'pending'}
        />
      )}

      {/* User search */}
      <UserSearchBox />

      {/* Sync all profiles */}
      <div className="card space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-200">Sincronizar perfiles FACEIT</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Actualiza elo, nivel, stats e información de todos los usuarios que tienen FACEIT vinculado.
            El proceso corre en background; la respuesta es inmediata.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => setShowSyncConfirm(true)}
            disabled={syncState === 'pending'}
            className="btn-primary text-sm disabled:opacity-60"
          >
            {syncState === 'pending' ? '⏳ Sincronizando...' : '↻ Sync all usuarios'}
          </button>
          {syncState === 'done' && syncResult && (
            <span className="text-xs text-green-400 font-medium">
              ✓ Sync iniciado para {syncResult.queued} usuarios
            </span>
          )}
          {syncState === 'error' && (
            <span className="text-xs text-red-400 font-medium">Error al iniciar sync</span>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Main page ────────────────────────────────────────────────────────────────

type Section = 'admin' | 'finanzas' | 'metricas'
type FinanzasTab = 'bank-transfers' | 'withdrawals' | 'deposits' | 'orders' | 'skin-active' | 'skin-history' | 'skin-inventory' | 'coin-usage'

export function AdminPage() {
  const { user, isLoading: authLoading } = useAuth()
  const [section, setSection] = useState<Section>('finanzas')
  const [finanzasTab, setFinanzasTab] = useState<FinanzasTab>('bank-transfers')
  const [exporting, setExporting] = useState(false)
  const [exportingTournament, setExportingTournament] = useState(false)
  const [selectedTournamentId, setSelectedTournamentId] = useState<string>('')
  const [tournamentDropdownOpen, setTournamentDropdownOpen] = useState(false)
  const [tournamentSearch, setTournamentSearch] = useState('')

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['admin-transactions'],
    queryFn: () => api.get<{ deposits: Deposit[]; orders: Order[] }>('/payments/admin/transactions').then(r => r.data),
    enabled: !!user?.isAdmin,
    staleTime: 30_000,
  })

  const { data: skinActive = [] } = useQuery<any[]>({
    queryKey: ['admin-skin-deposits-active'],
    queryFn: () => api.get('/skin-deposits/admin').then(r => r.data),
    enabled: !!user?.isAdmin,
    refetchInterval: 30_000,
  })

  const { data: platformStats } = useQuery<{ mpCoinsIssued: number; btCoinsIssued: number; platformBalance: number }>({
    queryKey: ['admin-platform-stats'],
    queryFn: () => api.get('/payments/admin/platform-stats').then(r => r.data),
    enabled: !!user?.isAdmin,
    staleTime: 60_000,
  })

  const { data: allTournaments = [] } = useQuery<{ id: string; name: string; status: string; createdAt: string }[]>({
    queryKey: ['admin-tournaments-list'],
    queryFn: () => api.get('/tournaments').then(r => r.data),
    enabled: !!user?.isAdmin,
    staleTime: 60_000,
  })

  if (authLoading) return null
  if (!user?.isAdmin) return <Navigate to="/" replace />

  const actionableSkinCount = skinActive.length

  const finanzasTabs: { id: FinanzasTab; label: string; count?: number }[] = [
    { id: 'bank-transfers', label: 'Transferencias bancarias' },
    { id: 'withdrawals', label: 'Retiros de dinero' },
    { id: 'deposits', label: 'Depósitos MercadoPago', count: data?.deposits.length },
    { id: 'orders', label: 'Pedidos Marketplace', count: data?.orders.length },
    { id: 'skin-active', label: 'Skin deposits — Activos', count: actionableSkinCount },
    { id: 'skin-history', label: 'Skin deposits — Histórico' },
    { id: 'skin-inventory', label: 'Skin Inventory & P&L' },
    { id: 'coin-usage', label: 'Uso de coins' },
  ]

  const platformWalletBalance: number | null = (user as any)?.platformWalletBalance ?? null
  const totalCoinsInPlatform = (platformStats?.platformBalance ?? 0)
    + (platformStats?.mpCoinsIssued ?? 0)
    + (platformStats?.btCoinsIssued ?? 0)

  const sections: { id: Section; label: string }[] = [
    { id: 'finanzas', label: 'Finanzas' },
    { id: 'metricas', label: 'Métricas' },
    { id: 'admin', label: 'Administrativas' },
  ]

  // ── CSV export ──────────────────────────────────────────────────────────────
  function esc(v: unknown): string {
    const s = v == null ? '' : String(v)
    return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s
  }

  async function handleExportCSV() {
    setExporting(true)
    try {
      const [allBT, allCoinTx] = await Promise.all([
        api.get('/bank-transfers/admin/all').then(r => r.data as any[]),
        api.get('/payments/admin/coin-usage').then(r => r.data as any[]),
      ])
      const deposits: any[] = data?.deposits ?? []
      const orders:   any[] = data?.orders   ?? []

      const sections: string[] = []

      // ── Transferencias bancarias
      const btLines = ['Fecha,Referencia,Usuario,Email,Monto ARS,Coins,Propósito,Estado,Torneo,CBU pagador,Nombre pagador,Notas admin']
      for (const t of allBT) {
        btLines.push([
          esc(fmt(t.createdAt)), esc(t.reference), esc(t.user?.steamUsername),
          esc(t.user?.email), esc(t.amountARS), esc(t.coinsAwarded),
          esc(t.purpose), esc(t.status), esc(t.tournament?.name ?? ''),
          esc(t.payerCbu ?? ''), esc(t.payerName ?? ''), esc(t.adminNotes ?? ''),
        ].join(','))
      }
      sections[sections.length - 1] = '=== TRANSFERENCIAS BANCARIAS ==='
      sections.push(btLines.join('\n'))

      // ── Depósitos MercadoPago
      sections.push('\n=== DEPÓSITOS MERCADOPAGO ===')
      const mpLines = ['Fecha,Usuario,Email,Monto ARS,Coins,Estado,Completado']
      for (const d of deposits) {
        mpLines.push([
          esc(fmt(d.createdAt)), esc(d.user?.steamUsername), esc(d.user?.email),
          esc(d.amountARS), esc(d.coinsAwarded), esc(d.status), esc(fmt(d.completedAt)),
        ].join(','))
      }
      sections.push(mpLines.join('\n'))

      // ── Pedidos Marketplace
      sections.push('\n=== PEDIDOS MARKETPLACE ===')
      const orderLines = ['Fecha,Usuario,Email,Item,Categoría,Coins gastados,Estado,Completado']
      for (const o of orders) {
        orderLines.push([
          esc(fmt(o.createdAt)), esc(o.user?.steamUsername), esc(o.user?.email),
          esc(o.item?.name), esc(o.item?.category), esc(o.coinsSpent),
          esc(o.status), esc(fmt(o.fulfilledAt)),
        ].join(','))
      }
      sections.push(orderLines.join('\n'))

      // ── Uso de coins
      sections.push('\n=== USO DE COINS ===')
      const coinLines = ['Fecha,Usuario,Tipo,Descripción,Coins,Balance,Torneo']
      for (const tx of allCoinTx) {
        coinLines.push([
          esc(fmt(tx.createdAt)), esc(tx.user?.steamUsername), esc(tx.type),
          esc(tx.description), esc(tx.amount), esc(tx.balance),
          esc(tx.tournament?.name ?? ''),
        ].join(','))
      }
      sections.push(coinLines.join('\n'))

      const csv = sections.join('\n')
      const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' })
      const url  = URL.createObjectURL(blob)
      const a    = document.createElement('a')
      const date = new Date().toISOString().slice(0, 10)
      a.href     = url
      a.download = `strafelab-finanzas-${date}.csv`
      a.click()
      URL.revokeObjectURL(url)
    } finally {
      setExporting(false)
    }
  }

  // ── Tournament export ────────────────────────────────────────────────────────
  async function handleExportTournamentCSV() {
    if (!selectedTournamentId) return
    setExportingTournament(true)
    try {
      const [tournament, matches, allBT, allCoinTx] = await Promise.all([
        api.get(`/tournaments/${selectedTournamentId}`).then(r => r.data),
        api.get(`/matches?tournamentId=${selectedTournamentId}`).then(r => r.data as any[]),
        api.get('/bank-transfers/admin/all').then(r => r.data as any[]),
        api.get('/payments/admin/coin-usage').then(r => r.data as any[]),
      ])

      const registrations: any[] = tournament.registrations ?? []
      const tournamentBT  = allBT.filter((t: any) => t.tournamentId === selectedTournamentId)
      const tournamentCoin = allCoinTx.filter((t: any) => t.tournamentId === selectedTournamentId)
      const tName = tournament.name ?? selectedTournamentId
      const sections: string[] = []

      // ── Info del torneo
      sections.push('=== TORNEO ===')
      sections.push(['Campo', 'Valor'].join(','))
      sections.push(['Nombre',    esc(tName)].join(','))
      sections.push(['Status',    esc(tournament.status)].join(','))
      sections.push(['Formato',   esc(tournament.format)].join(','))
      sections.push(['Tipo',      esc(tournament.type)].join(','))
      sections.push(['Entry fee', esc(tournament.entryFee ?? 0)].join(','))
      sections.push(['Prize pool',esc(tournament.prizePool ?? 0)].join(','))
      sections.push(['Inscriptos confirmados', esc(tournament.confirmedCount ?? registrations.filter((r: any) => r.status === 'CONFIRMED').length)].join(','))
      sections.push(['Inicio programado', esc(fmt(tournament.scheduledStartAt))].join(','))

      // ── Inscripciones
      sections.push('\n=== INSCRIPCIONES ===')
      const regHeader = ['#', 'Usuario Steam', 'Nick FACEIT', 'Email', 'Status', 'Check-in', 'Inscripto el', 'KD', 'Win Rate', 'Equipo FACEIT']
      sections.push(regHeader.join(','))
      registrations.forEach((r: any, i: number) => {
        sections.push([
          i + 1,
          esc(r.user?.steamUsername),
          esc(r.user?.faceitNickname ?? ''),
          esc(r.user?.email ?? ''),
          esc(r.status),
          r.checkedIn ? 'Sí' : 'No',
          esc(fmt(r.registeredAt)),
          esc(r.user?.kd ?? ''),
          esc(r.user?.winRate != null ? `${r.user.winRate}%` : ''),
          esc(r.faceitTeamName ?? ''),
        ].join(','))
      })

      // ── Matches
      sections.push('\n=== PARTIDAS ===')
      const matchHeader = ['Fase', 'Orden', 'Equipo 1', 'Equipo 2', 'Ganador', 'Status', 'Formato', 'Score', 'Completado', 'FACEIT Room ID']
      sections.push(matchHeader.join(','))
      for (const m of (matches as any[])) {
        const maps = m.mapResults ?? []
        const mapsWon1 = maps.filter((r: any) => r.rounds1 > r.rounds2).length
        const mapsWon2 = maps.filter((r: any) => r.rounds2 > r.rounds1).length
        const score = m.format === 'BO1'
          ? (maps[0] ? `${maps[0].rounds1}–${maps[0].rounds2}` : '-')
          : (maps.length ? `${mapsWon1}–${mapsWon2}` : '-')
        const team1 = m.team1 ? (m.team1.name ?? `Team ${m.team1.teamNumber}`) : 'TBD'
        const team2 = m.team2 ? (m.team2.name ?? `Team ${m.team2.teamNumber}`) : 'TBD'
        const winner = m.winnerId === m.team1Id ? team1 : m.winnerId === m.team2Id ? team2 : ''
        sections.push([
          esc(m.phase), esc(m.matchOrder),
          esc(team1), esc(team2), esc(winner),
          esc(m.status), esc(m.format), esc(score),
          esc(fmt(m.completedAt)), esc(m.faceitMatchId ?? ''),
        ].join(','))
      }

      // ── Transferencias bancarias del torneo
      if (tournamentBT.length > 0) {
        sections.push('\n=== TRANSFERENCIAS BANCARIAS ===')
        sections.push(['Fecha', 'Referencia', 'Usuario', 'Monto ARS', 'Coins', 'Propósito', 'Estado', 'CBU pagador', 'Nombre pagador', 'Notas'].join(','))
        for (const t of tournamentBT) {
          sections.push([
            esc(fmt(t.createdAt)), esc(t.reference), esc(t.user?.steamUsername),
            esc(t.amountARS), esc(t.coinsAwarded), esc(t.purpose), esc(t.status),
            esc(t.payerCbu ?? ''), esc(t.payerName ?? ''), esc(t.adminNotes ?? ''),
          ].join(','))
        }
      }

      // ── Movimientos de coins del torneo
      if (tournamentCoin.length > 0) {
        sections.push('\n=== MOVIMIENTOS DE COINS ===')
        sections.push(['Fecha', 'Usuario', 'Tipo', 'Descripción', 'Coins', 'Balance'].join(','))
        for (const tx of tournamentCoin) {
          sections.push([
            esc(fmt(tx.createdAt)), esc(tx.user?.steamUsername),
            esc(tx.type), esc(tx.description), esc(tx.amount), esc(tx.balance),
          ].join(','))
        }
      }

      const csv = sections.join('\n')
      const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' })
      const url  = URL.createObjectURL(blob)
      const a    = document.createElement('a')
      const slug = tName.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').slice(0, 40)
      const date = new Date().toISOString().slice(0, 10)
      a.href     = url
      a.download = `torneo-${slug}-${date}.csv`
      a.click()
      URL.revokeObjectURL(url)
    } finally {
      setExportingTournament(false)
    }
  }

  const selectedTournament = allTournaments.find(t => t.id === selectedTournamentId)
  const filteredTournaments = allTournaments
    .filter(t => !tournamentSearch || t.name.toLowerCase().includes(tournamentSearch.toLowerCase()))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())


  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-4 py-4 sm:py-8 space-y-4 sm:space-y-6">
      {/* Header */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-100">Admin</h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5 hidden sm:block">Herramientas y configuración de la plataforma</p>
          </div>
          <div className="flex items-center gap-2">
            {section === 'finanzas' && (
              <>
                <button
                  onClick={handleExportCSV}
                  disabled={exporting}
                  className="flex items-center gap-1.5 text-xs sm:text-sm font-medium px-3 py-2 rounded-xl border border-emerald-600/40 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 hover:border-emerald-500/60 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {exporting
                    ? <><span className="w-3 h-3 border-2 border-emerald-400/40 border-t-emerald-400 rounded-full animate-spin shrink-0" /><span className="hidden sm:inline">Exportando...</span></>
                    : <>↓ <span className="hidden sm:inline">Exportar </span>CSV</>}
                </button>
                <button onClick={() => refetch()} className="btn-ghost text-xs sm:text-sm px-2.5">
                  ↻
                </button>
              </>
            )}
          </div>
        </div>
        {/* Platform wallet — compact strip */}
        {platformStats != null && (
          <div className="flex items-center gap-3 px-3 py-2 rounded-xl border border-yellow-500/20 bg-yellow-500/5 flex-wrap">
            <span className="text-yellow-400 text-sm">⚙️</span>
            <span className="text-[11px] text-slate-500">Wallet</span>
            <span className="text-sm font-bold text-yellow-400 tabular-nums">{totalCoinsInPlatform.toLocaleString()} coins</span>
            <span className="hidden sm:flex items-center gap-2 text-[10px] text-slate-500">
              <span>MP: <span className="text-slate-400">{platformStats.mpCoinsIssued.toLocaleString()}</span></span>
              <span className="text-slate-700">·</span>
              <span>BT: <span className="text-slate-400">{platformStats.btCoinsIssued.toLocaleString()}</span></span>
              <span className="text-slate-700">·</span>
              <span>Plataforma: <span className="text-slate-400">{platformStats.platformBalance.toLocaleString()}</span></span>
            </span>
          </div>
        )}

        {/* Tournament export strip */}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-slate-500 shrink-0">Exportar torneo:</span>

          {/* Dropdown selector */}
          <div className="relative">
            <button
              type="button"
              onClick={() => { setTournamentDropdownOpen(v => !v); setTournamentSearch('') }}
              className="flex items-center gap-2 text-xs px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:border-slate-600 text-slate-300 hover:text-white transition-colors min-w-[180px] max-w-[260px]"
            >
              <span className="truncate flex-1 text-left">
                {selectedTournament ? selectedTournament.name : 'Seleccionar torneo…'}
              </span>
              <svg className={`w-3.5 h-3.5 shrink-0 text-slate-500 transition-transform ${tournamentDropdownOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
              </svg>
            </button>
            {tournamentDropdownOpen && (
              <div className="absolute top-full left-0 mt-1 w-72 rounded-xl border border-slate-700 bg-slate-900 shadow-xl z-50 overflow-hidden">
                <div className="p-2 border-b border-slate-700/60">
                  <input
                    autoFocus
                    type="text"
                    placeholder="Buscar torneo…"
                    value={tournamentSearch}
                    onChange={e => setTournamentSearch(e.target.value)}
                    className="w-full text-xs bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-200 placeholder-slate-500 focus:outline-none focus:border-brand-500"
                  />
                </div>
                <div className="max-h-56 overflow-y-auto">
                  {filteredTournaments.length === 0 && (
                    <p className="text-xs text-slate-500 px-3 py-3">Sin resultados</p>
                  )}
                  {filteredTournaments.map(t => {
                    const statusColor: Record<string, string> = {
                      COMPLETED: 'text-yellow-400',
                      ONGOING: 'text-green-400',
                      REGISTRATION_OPEN: 'text-blue-400',
                      UPCOMING: 'text-slate-400',
                    }
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => { setSelectedTournamentId(t.id); setTournamentDropdownOpen(false) }}
                        className={`w-full text-left px-3 py-2 text-xs hover:bg-slate-800 transition-colors flex items-center justify-between gap-2 ${selectedTournamentId === t.id ? 'bg-slate-800/80 text-white' : 'text-slate-300'}`}
                      >
                        <span className="truncate">{t.name}</span>
                        <span className={`shrink-0 font-medium ${statusColor[t.status] ?? 'text-slate-500'}`}>{t.status}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Export button */}
          <button
            onClick={handleExportTournamentCSV}
            disabled={!selectedTournamentId || exportingTournament}
            className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-brand-600/40 bg-brand-500/10 text-brand-400 hover:bg-brand-500/20 hover:border-brand-500/60 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {exportingTournament
              ? <><span className="w-3 h-3 border-2 border-brand-400/40 border-t-brand-400 rounded-full animate-spin shrink-0" />Exportando...</>
              : <>↓ CSV</>}
          </button>

          {selectedTournament && (
            <span className="text-[10px] text-slate-500">
              inscripciones · partidas · transferencias · coins
            </span>
          )}
        </div>
      </div>

      {/* Top-level section tabs */}
      <div className="flex gap-0 border-b border-slate-700">
        {sections.map(s => (
          <button
            key={s.id}
            onClick={() => setSection(s.id)}
            className={`px-5 py-2.5 text-sm font-medium transition-colors ${
              section === s.id
                ? 'text-brand-400 border-b-2 border-brand-500'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* ── Administrativas ─────────────────────────────────────────────────── */}
      {section === 'admin' && <AdministrativasTab />}

      {/* ── Métricas ────────────────────────────────────────────────────────── */}
      {section === 'metricas' && <MetricasTab />}

      {/* ── Finanzas ────────────────────────────────────────────────────────── */}
      {section === 'finanzas' && (
        <div className="space-y-4">
          {/* Sub-tabs — select on mobile, pills on sm+ */}
          <select
            className="sm:hidden input text-sm w-full"
            value={finanzasTab}
            onChange={e => setFinanzasTab(e.target.value as FinanzasTab)}
          >
            {finanzasTabs.map(t => (
              <option key={t.id} value={t.id}>
                {t.label}{t.count !== undefined ? ` (${t.count})` : ''}
              </option>
            ))}
          </select>
          <div className="hidden sm:flex gap-1 bg-slate-800/50 rounded-xl p-1 w-fit flex-wrap">
            {finanzasTabs.map(t => (
              <button
                key={t.id}
                onClick={() => setFinanzasTab(t.id)}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${
                  finanzasTab === t.id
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
          {finanzasTab === 'bank-transfers' && <BankTransfersTab />}
          {finanzasTab === 'withdrawals' && <WithdrawalsTab />}
          {data && finanzasTab === 'deposits' && <DepositsTab deposits={data.deposits} />}
          {data && finanzasTab === 'orders' && <OrdersTab orders={data.orders} />}
          {finanzasTab === 'skin-active' && <SkinActiveTab deposits={skinActive} />}
          {finanzasTab === 'skin-history' && <SkinHistoryTab />}
          {finanzasTab === 'skin-inventory' && <SkinInventoryTab />}
          {finanzasTab === 'coin-usage' && <CoinUsageTab />}
        </div>
      )}
    </div>
  )
}

// ─── Skin deposits — types ────────────────────────────────────────────────────

interface SkinUser { id: string; steamId: string; steamUsername: string; steamAvatar: string | null; tradeUrl?: string | null }
interface SkinItem {
  id: string
  marketHashName: string
  iconUrl: string
  steamMarketUSD: number
  tier: string
  marginPct: number
  coinsOffer: number
}
interface SkinDepositRow {
  id: string
  status: string
  totalValueUSD: number
  totalValueARS: number
  totalCoinsOffer: number
  exchangeRate: number
  rejectionReason: string | null
  createdAt: string
  quotedAt: string
  userSentTradeAt: string | null
  tradeAcceptedAt: string | null
  releaseAt: string | null
  releasedAt: string | null
  expiresAt: string
  liveTotalUSD?: number | null
  deltaPct?: number | null
  user: SkinUser
  items: SkinItem[]
}

const SKIN_STATUS_BADGE: Record<string, { label: string; className: string }> = {
  QUOTED:          { label: 'QUOTED',       className: 'bg-orange-500/15 text-orange-400 border-orange-500/40' },
  AWAITING_ACCEPT: { label: 'AWAITING',     className: 'bg-blue-500/15 text-blue-400 border-blue-500/40' },
  HELD:            { label: 'HELD',         className: 'bg-violet-500/15 text-violet-400 border-violet-500/40' },
  RELEASED:        { label: 'RELEASED',     className: 'bg-green-500/15 text-green-400 border-green-500/40' },
  REVOKED:         { label: 'REVOKED',      className: 'bg-red-500/15 text-red-400 border-red-500/40' },
  REJECTED:        { label: 'REJECTED',     className: 'bg-red-500/15 text-red-400 border-red-500/40' },
  EXPIRED:         { label: 'EXPIRED',      className: 'bg-slate-500/15 text-slate-400 border-slate-500/40' },
  CANCELLED:       { label: 'CANCELLED',    className: 'bg-slate-500/15 text-slate-400 border-slate-500/40' },
}

function skinStatusBadge(status: string) {
  const m = SKIN_STATUS_BADGE[status] ?? SKIN_STATUS_BADGE.QUOTED
  return <span className={`inline-block text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border ${m.className}`}>{m.label}</span>
}

function skinAge(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime()
  const h = Math.floor(ms / 3600_000)
  const m = Math.floor((ms % 3600_000) / 60_000)
  if (h > 24) return `${Math.floor(h / 24)}d`
  if (h > 0) return `${h}h ${m}m`
  return `${m}m`
}

function skinCountdown(toIso: string): string {
  const ms = new Date(toIso).getTime() - Date.now()
  if (ms <= 0) return 'vencido'
  const d = Math.floor(ms / (24 * 3600_000))
  const h = Math.floor((ms % (24 * 3600_000)) / 3600_000)
  return d > 0 ? `${d}d ${h}h` : `${h}h`
}

// ─── Skin Active tab ──────────────────────────────────────────────────────────

function SkinActiveTab({ deposits }: { deposits: SkinDepositRow[] }) {
  const queryClient = useQueryClient()
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [rejectionReason, setRejectionReason] = useState('')
  const [confirmAcceptId, setConfirmAcceptId] = useState<string | null>(null)

  const actionMutation = useMutation({
    mutationFn: ({ id, action, rejectionReason: reason }: { id: string; action: string; rejectionReason?: string }) =>
      api.patch(`/skin-deposits/${id}/admin`, { action, rejectionReason: reason }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-skin-deposits-active'] })
      setRejectingId(null)
      setRejectionReason('')
      setConfirmAcceptId(null)
    },
  })

  if (deposits.length === 0) {
    return <div className="card text-center text-slate-500 py-12">No hay depósitos accionables actualmente.</div>
  }

  const confirmDeposit = deposits.find(d => d.id === confirmAcceptId)

  return (
    <div className="space-y-3">
      {confirmAcceptId && confirmDeposit && (
        <ConfirmModal
          icon="✅"
          title="Confirmar aceptación de trade"
          description={
            <>
              ¿Confirmás que aceptaste la trade de <span className="font-semibold text-slate-200">{confirmDeposit.user.steamUsername}</span> en Steam?
              {' '}Se acreditarán <span className="font-semibold text-brand-400">{confirmDeposit.totalCoinsOffer.toLocaleString()} coins</span> al usuario
              {confirmDeposit.status === 'AWAITING_ACCEPT' ? ' (con hold si aplica)' : ''}.
            </>
          }
          confirmLabel="✅ Confirmar"
          confirmClass="bg-green-700 hover:bg-green-600 text-white"
          onConfirm={() => actionMutation.mutate({ id: confirmAcceptId, action: 'MARK_TRADE_ACCEPTED' })}
          onCancel={() => setConfirmAcceptId(null)}
          isPending={actionMutation.isPending}
        />
      )}

      {deposits.map(d => (
        <div key={d.id} className="card space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3">
              <Link to={`/profile/${d.user.steamId}`} className="flex items-center gap-3 hover:opacity-80 transition-opacity">
                {d.user.steamAvatar && <img src={d.user.steamAvatar} alt="" className="w-9 h-9 rounded-full" />}
                <div>
                  <p className="text-sm font-semibold text-slate-100">{d.user.steamUsername}</p>
                  <p className="text-xs text-slate-500">Edad: {skinAge(d.createdAt)}</p>
                </div>
              </Link>
              {skinStatusBadge(d.status)}
            </div>
            <div className="text-right">
              <p className="text-sm font-bold text-slate-200">${d.totalValueUSD.toFixed(2)} USD</p>
              <p className="text-xs text-brand-400 font-semibold flex items-center gap-1 justify-end">
                <FaCoins className="w-3 h-3" /> {d.totalCoinsOffer.toLocaleString()}
              </p>
            </div>
          </div>

          {/* Items thumbs */}
          <div className="flex gap-1.5 flex-wrap">
            {d.items.map(it => (
              <div key={it.id} className="w-12 h-12 bg-slate-800 rounded border border-slate-700 flex items-center justify-center" title={it.marketHashName}>
                {it.iconUrl ? <img src={it.iconUrl} alt="" className="max-h-full max-w-full object-contain" /> : null}
              </div>
            ))}
          </div>

          {/* Live re-pricing alert */}
          {d.status === 'AWAITING_ACCEPT' && d.deltaPct != null && (
            <div className={`text-xs rounded-lg px-3 py-2 border ${
              d.deltaPct < -5
                ? 'bg-red-500/10 border-red-500/30 text-red-400'
                : d.deltaPct < -1
                  ? 'bg-yellow-500/10 border-yellow-500/30 text-yellow-400'
                  : 'bg-green-500/10 border-green-500/30 text-green-400'
            }`}>
              Re-pricing live: ${d.liveTotalUSD?.toFixed(2)} USD ({d.deltaPct >= 0 ? '+' : ''}{d.deltaPct.toFixed(1)}%)
              {d.deltaPct < -5 && ' — ⚠ El precio bajó más del 5%, considerá rechazar.'}
            </div>
          )}

          {/* HELD countdown */}
          {d.status === 'HELD' && d.releaseAt && (
            <div className="text-xs bg-violet-500/10 border border-violet-500/30 rounded-lg px-3 py-2 text-violet-400">
              🔒 Hold activo — coins se acreditan en {skinCountdown(d.releaseAt)} ({new Date(d.releaseAt).toLocaleString('es-AR')})
            </div>
          )}

          {/* Actions */}
          <div className="flex gap-2 flex-wrap">
            {d.status === 'AWAITING_ACCEPT' && (
              <>
                <button
                  onClick={() => setConfirmAcceptId(d.id)}
                  disabled={actionMutation.isPending}
                  className="btn-primary text-xs"
                >
                  ✅ Acepté la trade en Steam
                </button>
                <button
                  onClick={() => setRejectingId(d.id)}
                  disabled={actionMutation.isPending}
                  className="btn-ghost text-xs text-red-400"
                >
                  Rechazar (cancelé en Steam)
                </button>
                {d.user.tradeUrl && (
                  <a href={d.user.tradeUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary text-xs">
                    Ver Trade URL del user
                  </a>
                )}
              </>
            )}
            {d.status === 'HELD' && (
              <button
                onClick={() => setRejectingId(d.id)}
                disabled={actionMutation.isPending}
                className="btn-ghost text-xs text-red-400"
              >
                Marcar revocada por Steam
              </button>
            )}
          </div>

          {/* Reject modal inline */}
          {rejectingId === d.id && (
            <div className="space-y-2 pt-2 border-t border-slate-800">
              <textarea
                value={rejectionReason}
                onChange={e => setRejectionReason(e.target.value)}
                placeholder="Razón del rechazo / revocación (visible para el user)"
                className="input text-xs w-full"
                rows={2}
              />
              <div className="flex gap-2">
                <button
                  onClick={() => actionMutation.mutate({
                    id: d.id,
                    action: d.status === 'HELD' ? 'MARK_REVOKED' : 'REJECT',
                    rejectionReason,
                  })}
                  disabled={actionMutation.isPending}
                  className="btn-primary text-xs bg-red-600 hover:bg-red-700"
                >
                  Confirmar
                </button>
                <button
                  onClick={() => { setRejectingId(null); setRejectionReason('') }}
                  className="btn-secondary text-xs"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

// ─── Skin History tab ─────────────────────────────────────────────────────────

interface HistoryResponse {
  deposits: SkinDepositRow[]
  total: number
  kpis: {
    depositsCreated: number
    releasedCount: number
    conversionPct: number
    totalCoinsPaid: number
    totalCostBasisARS: number
    totalSteamMarketUSD: number
    realizedPnLUSD: number
    realizedPnLARS: number
    unrealizedInventoryUSD: number
    rejectedCount: number
    expiredCount: number
    revokedCount: number
    cancelledCount: number
    rejectionRatePct: number
    revokeRatePct: number
  }
}

function SkinHistoryTab() {
  const queryClient = useQueryClient()
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [search, setSearch] = useState('')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [deleteModal, setDeleteModal] = useState<string[] | null>(null)

  const deleteMutation = useMutation({
    mutationFn: (ids: string[]) => api.delete('/skin-deposits/admin/history', { data: { ids } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-skin-history'] })
      setSelectedIds(new Set())
      setDeleteModal(null)
    },
  })

  function toggleId(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  const { data, isLoading } = useQuery<HistoryResponse>({
    queryKey: ['admin-skin-history', statusFilter],
    queryFn: () => {
      const params = new URLSearchParams()
      if (statusFilter !== 'ALL') params.set('status', statusFilter)
      params.set('limit', '200')
      return api.get(`/skin-deposits/admin/history?${params.toString()}`).then(r => r.data)
    },
    staleTime: 30_000,
  })

  const filtered = (data?.deposits ?? []).filter(d => {
    if (!search) return true
    const q = search.toLowerCase()
    return d.user.steamUsername.toLowerCase().includes(q) || d.id.includes(q)
  })

  const allFilteredIds = filtered.map(d => d.id)
  const allSelected = allFilteredIds.length > 0 && allFilteredIds.every(id => selectedIds.has(id))

  return (
    <div className="space-y-4">
      {deleteModal && (
        <DeleteModal
          count={deleteModal.length}
          onConfirm={() => deleteMutation.mutate(deleteModal)}
          onCancel={() => setDeleteModal(null)}
          isPending={deleteMutation.isPending}
        />
      )}

      {/* KPIs */}
      {data && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <KpiCard label="Total deposits" value={data.kpis.depositsCreated.toString()} />
          <KpiCard label="Conversion → RELEASED" value={`${data.kpis.conversionPct.toFixed(1)}%`} subtitle={`${data.kpis.releasedCount} liberados`} />
          <KpiCard label="Coins pagadas" value={data.kpis.totalCoinsPaid.toLocaleString()} icon={<FaCoins className="w-3 h-3" />} />
          <KpiCard label="Steam Market $ acumulado" value={`$${data.kpis.totalSteamMarketUSD.toFixed(2)}`} subtitle="USD recibido" />
          <KpiCard label="P&L realizado" value={`$${data.kpis.realizedPnLUSD.toFixed(2)} USD`} subtitle={`$${data.kpis.realizedPnLARS.toFixed(0)} ARS`} className={data.kpis.realizedPnLUSD >= 0 ? 'text-green-400' : 'text-red-400'} />
          <KpiCard label="Inventario unrealized" value={`$${data.kpis.unrealizedInventoryUSD.toFixed(2)} USD`} subtitle="A liquidar" />
          <KpiCard label="% Rejected" value={`${data.kpis.rejectionRatePct.toFixed(1)}%`} subtitle={`${data.kpis.rejectedCount} rejected`} />
          <KpiCard label="% Revoked" value={`${data.kpis.revokeRatePct.toFixed(1)}%`} subtitle={`${data.kpis.revokedCount} revocados`} />
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap gap-3 items-center">
        <input className="input text-sm flex-1 min-w-48" placeholder="Buscar por usuario o ID..." value={search} onChange={e => setSearch(e.target.value)} />
        <select className="input text-sm w-44" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
          <option value="ALL">Todos</option>
          <option value="QUOTED">Quoted</option>
          <option value="AWAITING_ACCEPT">Awaiting accept</option>
          <option value="HELD">Held</option>
          <option value="RELEASED">Released</option>
          <option value="REJECTED">Rejected</option>
          <option value="REVOKED">Revoked</option>
          <option value="EXPIRED">Expired</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
        {selectedIds.size > 0 && (
          <button
            onClick={() => setDeleteModal([...selectedIds])}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border border-red-700/50 bg-red-900/20 text-red-400 hover:bg-red-900/40 transition-colors"
          >
            <FiTrash2 className="w-3.5 h-3.5" /> Eliminar {selectedIds.size} sel.
          </button>
        )}
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-700/50">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-800/60 text-xs text-slate-400 uppercase tracking-wider">
              <th className="px-3 py-2 text-center">
                <input type="checkbox" className="accent-red-500 cursor-pointer" checked={allSelected} onChange={() => {
                  if (allSelected) setSelectedIds(new Set())
                  else setSelectedIds(new Set(allFilteredIds))
                }} />
              </th>
              <th className="px-3 py-2 text-left">Fecha</th>
              <th className="px-3 py-2 text-left">User</th>
              <th className="px-3 py-2 text-center">Items</th>
              <th className="px-3 py-2 text-right">Steam $</th>
              <th className="px-3 py-2 text-right">Coins</th>
              <th className="px-3 py-2 text-right">ARS equiv</th>
              <th className="px-3 py-2 text-center">Status</th>
              <th className="px-3 py-2 text-left">Notas</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-700/40">
            {isLoading && <tr><td colSpan={10} className="px-3 py-8 text-center text-slate-500">Cargando...</td></tr>}
            {!isLoading && filtered.length === 0 && <tr><td colSpan={10} className="px-3 py-8 text-center text-slate-500">Sin resultados</td></tr>}
            {filtered.map(d => (
              <tr key={d.id} className={`hover:bg-slate-800/30 ${selectedIds.has(d.id) ? 'bg-red-900/10' : ''}`}>
                <td className="px-3 py-2 text-center">
                  <input type="checkbox" className="accent-red-500 cursor-pointer" checked={selectedIds.has(d.id)} onChange={() => toggleId(d.id)} />
                </td>
                <td className="px-3 py-2 text-xs text-slate-400 whitespace-nowrap">
                  {new Date(d.createdAt).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })}
                </td>
                <td className="px-3 py-2">
                  <Link to={`/profile/${d.user.steamId}`} className="flex items-center gap-2 hover:opacity-80 transition-opacity">
                    {d.user.steamAvatar && <img src={d.user.steamAvatar} alt="" className="w-6 h-6 rounded-full shrink-0" />}
                    <span className="text-xs text-slate-200 truncate max-w-32">{d.user.steamUsername}</span>
                  </Link>
                </td>
                <td className="px-3 py-2 text-center text-xs text-slate-400">{d.items.length}</td>
                <td className="px-3 py-2 text-right text-sm text-slate-200">${d.totalValueUSD.toFixed(2)}</td>
                <td className="px-3 py-2 text-right text-sm text-brand-400 font-semibold flex items-center justify-end gap-1">
                  <FaCoins className="w-3 h-3" /> {d.totalCoinsOffer.toLocaleString()}
                </td>
                <td className="px-3 py-2 text-right text-xs text-slate-400">${d.totalValueARS.toLocaleString('es-AR')}</td>
                <td className="px-3 py-2 text-center">{skinStatusBadge(d.status)}</td>
                <td className="px-3 py-2 text-xs text-slate-500 truncate max-w-[200px]">
                  {d.rejectionReason ?? (d.releasedAt ? `Liberado ${new Date(d.releasedAt).toLocaleDateString('es-AR')}` : '—')}
                </td>
                <td className="px-3 py-2 text-center">
                  <button onClick={() => setDeleteModal([d.id])} className="text-slate-400 hover:text-red-400 transition-colors p-1 rounded">
                    <FiTrash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function KpiCard({ label, value, subtitle, icon, className = '' }: { label: string; value: string; subtitle?: string; icon?: React.ReactNode; className?: string }) {
  return (
    <div className="card p-3 text-center">
      <p className="text-[11px] text-slate-500 mb-1 uppercase tracking-wide font-medium">{label}</p>
      <p className={`text-lg font-bold flex items-center justify-center gap-1 ${className || 'text-slate-200'}`}>
        {icon} {value}
      </p>
      {subtitle && <p className="text-[10px] text-slate-500 mt-0.5">{subtitle}</p>}
    </div>
  )
}

// ─── Skin Inventory tab ───────────────────────────────────────────────────────

interface InventoryRow {
  id: string
  marketHashName: string
  costBasisCoins: number
  costBasisARS: number
  steamMarketUSDAtAcquisition: number
  acquiredAt: string
  liquidated: boolean
  liquidationPlatform: string | null
  liquidationUSD: number | null
  liquidatedAt: string | null
  acquiredFrom: { id: string; steamId: string; steamUsername: string; steamAvatar: string | null }
  deposit: { id: string; exchangeRate: number } | null
}

interface InventoryResponse {
  inventory: InventoryRow[]
  kpis: {
    total: number
    liquidatedCount: number
    pendingCount: number
    costBasisARS: number
    liquidatedUSD: number
    unrealizedUSD: number
  }
}

function SkinInventoryTab() {
  const queryClient = useQueryClient()
  const [liquidatingId, setLiquidatingId] = useState<string | null>(null)
  const [liquidationPlatform, setLiquidationPlatform] = useState('Skinport')
  const [liquidationUSD, setLiquidationUSD] = useState('')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [deleteModal, setDeleteModal] = useState<string[] | null>(null)

  const deleteMutation = useMutation({
    mutationFn: (ids: string[]) => api.delete('/skin-deposits/admin/inventory', { data: { ids } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-skin-inventory'] })
      setSelectedIds(new Set())
      setDeleteModal(null)
    },
  })

  function toggleId(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  const { data } = useQuery<InventoryResponse>({
    queryKey: ['admin-skin-inventory'],
    queryFn: () => api.get('/skin-deposits/admin/inventory').then(r => r.data),
    staleTime: 30_000,
  })

  const liquidateMutation = useMutation({
    mutationFn: ({ id, platform, usd }: { id: string; platform: string; usd: number }) =>
      api.patch(`/skin-deposits/admin/inventory/${id}`, { liquidationPlatform: platform, liquidationUSD: usd }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-skin-inventory'] })
      queryClient.invalidateQueries({ queryKey: ['admin-skin-history'] })
      setLiquidatingId(null)
      setLiquidationUSD('')
    },
  })

  const allInventoryIds = (data?.inventory ?? []).map(r => r.id)
  const allSelected = allInventoryIds.length > 0 && allInventoryIds.every(id => selectedIds.has(id))

  return (
    <div className="space-y-4">
      {deleteModal && (
        <DeleteModal
          count={deleteModal.length}
          onConfirm={() => deleteMutation.mutate(deleteModal)}
          onCancel={() => setDeleteModal(null)}
          isPending={deleteMutation.isPending}
        />
      )}

      {selectedIds.size > 0 && (
        <div className="flex justify-end">
          <button
            onClick={() => setDeleteModal([...selectedIds])}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border border-red-700/50 bg-red-900/20 text-red-400 hover:bg-red-900/40 transition-colors"
          >
            <FiTrash2 className="w-3.5 h-3.5" /> Eliminar {selectedIds.size} sel.
          </button>
        </div>
      )}

      {data && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <KpiCard label="Items en stock" value={data.kpis.pendingCount.toString()} />
          <KpiCard label="Items liquidados" value={data.kpis.liquidatedCount.toString()} />
          <KpiCard label="Cost basis ARS" value={`$${data.kpis.costBasisARS.toLocaleString('es-AR')}`} />
          <KpiCard label="Liquidados USD" value={`$${data.kpis.liquidatedUSD.toFixed(2)}`} subtitle={`+ unrealized $${data.kpis.unrealizedUSD.toFixed(2)}`} />
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-700/50">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-800/60 text-xs text-slate-400 uppercase tracking-wider">
              <th className="px-3 py-2 text-center">
                <input type="checkbox" className="accent-red-500 cursor-pointer" checked={allSelected} onChange={() => {
                  if (allSelected) setSelectedIds(new Set())
                  else setSelectedIds(new Set(allInventoryIds))
                }} />
              </th>
              <th className="px-3 py-2 text-left">Adquirido</th>
              <th className="px-3 py-2 text-left">Item</th>
              <th className="px-3 py-2 text-left">De</th>
              <th className="px-3 py-2 text-right">Cost basis</th>
              <th className="px-3 py-2 text-right">Steam $ adq.</th>
              <th className="px-3 py-2 text-center">Status</th>
              <th className="px-3 py-2 text-right">Liquidación</th>
              <th className="px-3 py-2 text-center">Acción</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-700/40">
            {(data?.inventory ?? []).length === 0 && <tr><td colSpan={10} className="px-3 py-8 text-center text-slate-500">Sin inventario</td></tr>}
            {(data?.inventory ?? []).map(row => (
              <tr key={row.id} className={`hover:bg-slate-800/30 ${selectedIds.has(row.id) ? 'bg-red-900/10' : ''}`}>
                <td className="px-3 py-2 text-center">
                  <input type="checkbox" className="accent-red-500 cursor-pointer" checked={selectedIds.has(row.id)} onChange={() => toggleId(row.id)} />
                </td>
                <td className="px-3 py-2 text-xs text-slate-400 whitespace-nowrap">
                  {new Date(row.acquiredAt).toLocaleDateString('es-AR')}
                </td>
                <td className="px-3 py-2 text-xs text-slate-200">{row.marketHashName}</td>
                <td className="px-3 py-2">
                  <Link to={`/profile/${row.acquiredFrom.steamId}`} className="flex items-center gap-1.5 hover:opacity-80 transition-opacity">
                    {row.acquiredFrom.steamAvatar && <img src={row.acquiredFrom.steamAvatar} alt="" className="w-5 h-5 rounded-full shrink-0" />}
                    <span className="text-xs text-slate-400">{row.acquiredFrom.steamUsername}</span>
                  </Link>
                </td>
                <td className="px-3 py-2 text-right text-xs text-slate-300">${row.costBasisARS.toLocaleString('es-AR')}</td>
                <td className="px-3 py-2 text-right text-xs text-slate-300">${row.steamMarketUSDAtAcquisition.toFixed(2)}</td>
                <td className="px-3 py-2 text-center">
                  {row.liquidated ? (
                    <span className="text-[10px] text-green-400 font-semibold uppercase">Liquidado</span>
                  ) : (
                    <span className="text-[10px] text-slate-400 font-semibold uppercase">En stock</span>
                  )}
                </td>
                <td className="px-3 py-2 text-right text-xs">
                  {row.liquidated ? (
                    <span className="text-green-400">${row.liquidationUSD?.toFixed(2)} USD <span className="text-slate-500">({row.liquidationPlatform})</span></span>
                  ) : <span className="text-slate-400">—</span>}
                </td>
                <td className="px-3 py-2 text-center">
                  {!row.liquidated && (
                    <button onClick={() => setLiquidatingId(row.id)} className="btn-ghost text-[11px]">
                      Marcar liquidado
                    </button>
                  )}
                </td>
                <td className="px-3 py-2 text-center">
                  <button onClick={() => setDeleteModal([row.id])} className="text-slate-400 hover:text-red-400 transition-colors p-1 rounded">
                    <FiTrash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Liquidate modal */}
      {liquidatingId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }} onClick={() => setLiquidatingId(null)}>
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl max-w-md w-full p-5 space-y-3" onClick={e => e.stopPropagation()}>
            <h3 className="font-bold text-slate-100">Marcar como liquidado</h3>
            <div>
              <label className="text-xs text-slate-400 mb-1 block">Plataforma</label>
              <select value={liquidationPlatform} onChange={e => setLiquidationPlatform(e.target.value)} className="input text-sm">
                <option>Skinport</option>
                <option>Buff163</option>
                <option>Steam Market</option>
                <option>CSFloat</option>
                <option>DMarket</option>
                <option>Internal redepósito</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-slate-400 mb-1 block">Precio recibido (USD, neto de fees)</label>
              <input type="number" step="0.01" min="0" value={liquidationUSD} onChange={e => setLiquidationUSD(e.target.value)} className="input text-sm" />
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => liquidateMutation.mutate({ id: liquidatingId, platform: liquidationPlatform, usd: parseFloat(liquidationUSD) || 0 })}
                disabled={liquidateMutation.isPending || !liquidationUSD}
                className="btn-primary text-sm flex-1"
              >
                {liquidateMutation.isPending ? 'Guardando...' : 'Confirmar'}
              </button>
              <button onClick={() => setLiquidatingId(null)} className="btn-secondary text-sm">Cancelar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Bank Transfers Tab ───────────────────────────────────────────────────────

interface BankTransferRow {
  id: string
  reference: string
  amountARS: number
  coinsAwarded: number
  purpose: 'COINS' | 'TOURNAMENT_ENTRY'
  status: 'PENDING' | 'APPROVED' | 'REJECTED'
  payerCbu: string | null
  payerName: string | null
  adminNotes: string | null
  createdAt: string
  completedAt: string | null
  user: { id: string; steamId: string; steamUsername: string; steamAvatar: string | null; email: string | null }
  tournament: { id: string; name: string; entryFee: number } | null
}

function BankTransfersTab() {
  const queryClient = useQueryClient()
  const [statusFilter, setStatusFilter] = useState<string>('PENDING')
  const [actionModal, setActionModal] = useState<{ bt: BankTransferRow; action: 'approve' | 'reject' } | null>(null)
  const [notes, setNotes] = useState('')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [deleteModal, setDeleteModal] = useState<string[] | null>(null)

  const deleteMutation = useMutation({
    mutationFn: (ids: string[]) => api.delete('/bank-transfers/admin', { data: { ids } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-bank-transfers'] })
      setSelectedIds(new Set())
      setDeleteModal(null)
    },
  })

  function toggleId(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  const { data: transfers = [], isLoading, refetch } = useQuery<BankTransferRow[]>({
    queryKey: ['admin-bank-transfers', statusFilter],
    queryFn: () => api.get(`/bank-transfers/admin/all?status=${statusFilter}`).then(r => r.data),
    staleTime: 15_000,
  })

  const actionMutation = useMutation({
    mutationFn: ({ id, action, adminNotes }: { id: string; action: 'approve' | 'reject'; adminNotes?: string }) =>
      api.post(`/bank-transfers/admin/${id}/${action}`, { adminNotes }).then(r => r.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-bank-transfers'] })
      setActionModal(null)
      setNotes('')
      refetch()
    },
  })

  const pending = transfers.filter(t => t.status === 'PENDING').length
  const allFilteredIds = transfers.map(t => t.id)
  const allSelected = allFilteredIds.length > 0 && allFilteredIds.every(id => selectedIds.has(id))

  return (
    <div className="space-y-4">
      {deleteModal && (
        <DeleteModal
          count={deleteModal.length}
          onConfirm={() => deleteMutation.mutate(deleteModal)}
          onCancel={() => setDeleteModal(null)}
          isPending={deleteMutation.isPending}
        />
      )}

      {/* KPIs */}
      <div className="grid grid-cols-3 gap-3">
        <div className="card py-3 text-center space-y-0.5">
          <p className="text-[11px] text-slate-500 uppercase tracking-wide">Pendientes</p>
          <p className="text-2xl font-black text-yellow-400 tabular-nums">{pending}</p>
        </div>
        <div className="card py-3 text-center space-y-0.5">
          <p className="text-[11px] text-slate-500 uppercase tracking-wide">Aprobadas</p>
          <p className="text-2xl font-black text-green-400 tabular-nums">
            {transfers.filter(t => t.status === 'APPROVED').length}
          </p>
        </div>
        <div className="card py-3 text-center space-y-0.5">
          <p className="text-[11px] text-slate-500 uppercase tracking-wide">ARS aprobados</p>
          <p className="text-2xl font-black text-slate-100 tabular-nums">
            ${transfers.filter(t => t.status === 'APPROVED').reduce((s, t) => s + t.amountARS, 0).toLocaleString()}
          </p>
        </div>
      </div>

      {/* Filter */}
      <div className="flex flex-wrap gap-2 items-center">
        <div className="flex gap-1 bg-slate-800/50 rounded-xl p-1">
          {['PENDING', 'APPROVED', 'REJECTED'].map(s => (
            <button
              key={s}
              onClick={() => { setStatusFilter(s); setSelectedIds(new Set()) }}
              className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                statusFilter === s ? 'bg-slate-700 text-slate-100' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {s === 'PENDING' ? 'Pendientes' : s === 'APPROVED' ? 'Aprobadas' : 'Rechazadas'}
            </button>
          ))}
        </div>
        {selectedIds.size > 0 && (
          <button
            onClick={() => setDeleteModal([...selectedIds])}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border border-red-700/50 bg-red-900/20 text-red-400 hover:bg-red-900/40 transition-colors"
          >
            <FiTrash2 className="w-3.5 h-3.5" /> Eliminar {selectedIds.size} sel.
          </button>
        )}
      </div>

      {isLoading && <div className="card text-center text-slate-500 py-8">Cargando...</div>}

      {!isLoading && transfers.length === 0 && (
        <div className="card text-center text-slate-500 py-8">No hay transferencias {statusFilter === 'PENDING' ? 'pendientes' : 'en esta categoría'}.</div>
      )}

      {transfers.length > 0 && (
        <>
          {/* Mobile: card list */}
          <div className="sm:hidden space-y-2">
            {transfers.map(bt => (
              <div key={bt.id} className="rounded-xl border border-slate-700/60 bg-slate-900 p-3 space-y-2.5">
                {/* Top row: user + status */}
                <div className="flex items-center justify-between gap-2">
                  <Link to={`/profile/${bt.user.steamId}`} className="flex items-center gap-2 min-w-0">
                    {bt.user.steamAvatar && <img src={bt.user.steamAvatar} className="w-7 h-7 rounded-full shrink-0" alt="" />}
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-200 truncate">{bt.user.steamUsername}</p>
                      <p className="font-mono text-[10px] text-slate-400">{bt.reference}</p>
                    </div>
                  </Link>
                  <div className="shrink-0">
                    {bt.status === 'PENDING' && <span className="text-xs text-yellow-400 bg-yellow-500/10 border border-yellow-500/20 px-2 py-0.5 rounded-full">Pendiente</span>}
                    {bt.status === 'APPROVED' && <span className="text-xs text-green-400 bg-green-500/10 border border-green-500/20 px-2 py-0.5 rounded-full">Aprobada</span>}
                    {bt.status === 'REJECTED' && <span className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 px-2 py-0.5 rounded-full">Rechazada</span>}
                  </div>
                </div>

                {/* Mid row: amount + type + date */}
                <div className="flex items-center gap-3 text-sm flex-wrap">
                  <span className="font-bold text-slate-200 tabular-nums">${bt.amountARS.toLocaleString()} ARS</span>
                  <span className="text-xs text-slate-500">{bt.coinsAwarded.toLocaleString()} coins</span>
                  <span className="ml-auto text-xs text-slate-500">
                    {new Date(bt.createdAt).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' })}
                  </span>
                </div>

                {/* Payer info */}
                {(bt.payerName || bt.payerCbu) && (
                  <div className="text-xs text-slate-400 bg-slate-800/50 rounded-lg px-2.5 py-1.5">
                    {bt.payerName && <span className="font-medium text-slate-300">{bt.payerName}</span>}
                    {bt.payerCbu && <span className="font-mono text-brand-400 ml-2">{bt.payerCbu}</span>}
                  </div>
                )}

                {/* Action buttons for PENDING */}
                {statusFilter === 'PENDING' && bt.status === 'PENDING' && (
                  <div className="flex gap-2 pt-0.5">
                    <button
                      onClick={() => { setActionModal({ bt, action: 'approve' }); setNotes('') }}
                      className="flex-1 text-sm font-semibold py-2 rounded-xl bg-green-500/15 border border-green-500/30 text-green-400 hover:bg-green-500/25 transition-colors"
                    >
                      ✓ Aprobar
                    </button>
                    <button
                      onClick={() => { setActionModal({ bt, action: 'reject' }); setNotes('') }}
                      className="flex-1 text-sm font-semibold py-2 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 hover:bg-red-500/20 transition-colors"
                    >
                      ✗ Rechazar
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Desktop: table */}
          <div className="hidden sm:block rounded-xl border border-slate-700/60 overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-700/60 bg-slate-800/40">
                  <th className="px-3 py-2.5 text-center">
                    <input type="checkbox" className="accent-red-500 cursor-pointer" checked={allSelected} onChange={() => {
                      if (allSelected) setSelectedIds(new Set())
                      else setSelectedIds(new Set(allFilteredIds))
                    }} />
                  </th>
                  <th className="text-left px-4 py-2.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Fecha</th>
                  <th className="text-left px-4 py-2.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Usuario</th>
                  <th className="text-left px-4 py-2.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Cuenta pagadora</th>
                  <th className="text-left px-4 py-2.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Monto</th>
                  <th className="text-left px-4 py-2.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Tipo</th>
                  <th className="text-left px-4 py-2.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Estado</th>
                  {statusFilter === 'PENDING' && (
                    <th className="text-left px-4 py-2.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Acción</th>
                  )}
                  <th className="px-3 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700/40">
                {transfers.map(bt => (
                  <tr key={bt.id} className={`hover:bg-slate-800/30 transition-colors ${selectedIds.has(bt.id) ? 'bg-red-900/10' : ''}`}>
                    <td className="px-3 py-3 text-center">
                      <input type="checkbox" className="accent-red-500 cursor-pointer" checked={selectedIds.has(bt.id)} onChange={() => toggleId(bt.id)} />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-400 whitespace-nowrap">
                      {new Date(bt.createdAt).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' })}
                      <br />
                      <span className="text-slate-400">{new Date(bt.createdAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</span>
                    </td>
                    <td className="px-4 py-3">
                      <Link to={`/profile/${bt.user.steamId}`} className="flex items-center gap-2 group w-fit">
                        {bt.user.steamAvatar && (
                          <img src={bt.user.steamAvatar} className="w-6 h-6 rounded-full" alt="" />
                        )}
                        <div>
                          <p className="text-sm font-semibold text-slate-200 group-hover:text-brand-400 transition-colors">{bt.user.steamUsername}</p>
                          {bt.user.email && <p className="text-[10px] text-slate-500">{bt.user.email}</p>}
                          <span className="font-mono text-[10px] text-slate-400">{bt.reference}</span>
                        </div>
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      {bt.payerName
                        ? <p className="text-sm font-semibold text-slate-200">{bt.payerName}</p>
                        : <p className="text-xs text-slate-400 italic">sin datos</p>
                      }
                      {bt.payerCbu && (
                        <p className="text-xs font-mono text-brand-400 mt-0.5">{bt.payerCbu}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-200 tabular-nums whitespace-nowrap">
                      ${bt.amountARS.toLocaleString()} ARS
                      <br />
                      <span className="text-xs text-slate-500">{bt.coinsAwarded.toLocaleString()} coins</span>
                    </td>
                    <td className="px-4 py-3">
                      {bt.purpose === 'COINS' ? (
                        <span className="text-xs text-brand-400 bg-brand-500/10 border border-brand-500/20 px-2 py-0.5 rounded-full">
                          Coins
                        </span>
                      ) : (
                        <div>
                          <span className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full">
                            Torneo
                          </span>
                          {bt.tournament && (
                            <p className="text-[10px] text-slate-500 mt-0.5 max-w-[120px] truncate">{bt.tournament.name}</p>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {bt.status === 'PENDING' && (
                        <span className="text-xs text-yellow-400 bg-yellow-500/10 border border-yellow-500/20 px-2 py-0.5 rounded-full">Pendiente</span>
                      )}
                      {bt.status === 'APPROVED' && (
                        <span className="text-xs text-green-400 bg-green-500/10 border border-green-500/20 px-2 py-0.5 rounded-full">Aprobada</span>
                      )}
                      {bt.status === 'REJECTED' && (
                        <div>
                          <span className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 px-2 py-0.5 rounded-full">Rechazada</span>
                          {bt.adminNotes && <p className="text-[10px] text-slate-500 mt-0.5">{bt.adminNotes}</p>}
                        </div>
                      )}
                    </td>
                    {statusFilter === 'PENDING' && (
                      <td className="px-4 py-3">
                        <div className="flex gap-1.5">
                          <button
                            onClick={() => { setActionModal({ bt, action: 'approve' }); setNotes('') }}
                            className="text-xs px-2.5 py-1 rounded-lg bg-green-500/15 border border-green-500/30 text-green-400 hover:bg-green-500/25 transition-colors font-semibold"
                          >
                            ✓ Aprobar
                          </button>
                          <button
                            onClick={() => { setActionModal({ bt, action: 'reject' }); setNotes('') }}
                            className="text-xs px-2.5 py-1 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 hover:bg-red-500/20 transition-colors font-semibold"
                          >
                            ✗
                          </button>
                        </div>
                      </td>
                    )}
                    <td className="px-3 py-3 text-center">
                      <button onClick={() => setDeleteModal([bt.id])} className="text-slate-400 hover:text-red-400 transition-colors p-1 rounded">
                        <FiTrash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Action modal */}
      {actionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          onClick={() => setActionModal(null)}>
          <div className="bg-slate-900 border border-slate-700/60 rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4"
            onClick={e => e.stopPropagation()}>
            <h3 className="font-bold text-slate-100 text-lg">
              {actionModal.action === 'approve' ? '✓ Confirmar aprobación' : '✗ Confirmar rechazo'}
            </h3>

            <div className="rounded-xl bg-slate-800/50 px-4 py-3 space-y-1 text-sm">
              <p className="text-slate-400">Usuario: <AdminUserLink steamId={actionModal.bt.user.steamId} steamUsername={actionModal.bt.user.steamUsername} className="text-slate-200 font-semibold" /></p>
              <p className="text-slate-400">Ref: <span className="font-mono text-yellow-400 font-bold">{actionModal.bt.reference}</span></p>
              <p className="text-slate-400">Monto: <span className="text-slate-200 font-semibold">${actionModal.bt.amountARS.toLocaleString()} ARS</span></p>
              {actionModal.bt.payerName && <p className="text-slate-400">Pagador: <span className="text-slate-200 font-semibold">{actionModal.bt.payerName}</span></p>}
              {actionModal.bt.payerCbu && <p className="text-slate-400">CBU/alias: <span className="font-mono text-brand-400">{actionModal.bt.payerCbu}</span></p>}
              {actionModal.bt.purpose === 'TOURNAMENT_ENTRY' && actionModal.bt.tournament && (
                <p className="text-slate-400">Torneo: <span className="text-slate-200">{actionModal.bt.tournament.name}</span></p>
              )}
            </div>

            {actionModal.action === 'approve' && (
              <p className="text-xs text-slate-500">
                {actionModal.bt.purpose === 'COINS'
                  ? `Se acreditarán ${actionModal.bt.coinsAwarded.toLocaleString()} coins al usuario.`
                  : `El usuario quedará inscripto en el torneo.`}
              </p>
            )}

            <textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Notas opcionales..."
              className="input w-full text-sm resize-none"
              rows={2}
            />

            {actionMutation.isError && (
              <p className="text-xs text-red-400">{(actionMutation.error as any)?.response?.data?.error ?? 'Error al procesar'}</p>
            )}

            <div className="flex gap-2">
              <button onClick={() => setActionModal(null)} className="flex-1 btn-secondary py-2 text-sm">
                Cancelar
              </button>
              <button
                onClick={() => actionMutation.mutate({ id: actionModal.bt.id, action: actionModal.action, adminNotes: notes || undefined })}
                disabled={actionMutation.isPending}
                className={`flex-1 py-2 text-sm font-semibold rounded-xl transition-colors disabled:opacity-50 ${
                  actionModal.action === 'approve'
                    ? 'bg-green-500/20 border border-green-500/40 text-green-300 hover:bg-green-500/30'
                    : 'bg-red-500/15 border border-red-500/30 text-red-300 hover:bg-red-500/25'
                }`}
              >
                {actionMutation.isPending ? 'Procesando...' : actionModal.action === 'approve' ? 'Aprobar' : 'Rechazar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Coin Usage Tab ───────────────────────────────────────────────────────────

const TX_TYPE_LABELS: Record<string, { label: string; color: string }> = {
  MATCH_ENTRY:                { label: 'Quick Play — entrada',    color: 'text-orange-400'  },
  MATCH_WIN:                  { label: 'Quick Play — premio',     color: 'text-green-400'   },
  MATCH_REFUND:               { label: 'Quick Play — reembolso',  color: 'text-blue-400'    },
  MATCH_ABANDON_PENALTY:      { label: 'Penalidad abandono',      color: 'text-red-400'     },
  ADMIN_ADJUSTMENT:           { label: 'Ajuste admin',            color: 'text-purple-400'  },
  PAYMENT:                    { label: 'Depósito MercadoPago',    color: 'text-emerald-400' },
  MARKETPLACE_PURCHASE:       { label: 'Compra marketplace',      color: 'text-orange-400'  },
  MARKETPLACE_REFUND:         { label: 'Reembolso marketplace',   color: 'text-blue-400'    },
  TOURNAMENT_ESCROW_HOLD:     { label: 'Torneo — reserva',        color: 'text-yellow-500'  },
  TOURNAMENT_ESCROW_RELEASE:  { label: 'Torneo — liberación',     color: 'text-yellow-400'  },
  TOURNAMENT_ENTRY_FEE:       { label: 'Inscripción torneo',      color: 'text-orange-400'  },
  TOURNAMENT_ENTRY_REFUND:    { label: 'Reembolso torneo',        color: 'text-blue-400'    },
  TOURNAMENT_PRIZE_CHAMPION:  { label: 'Premio — campeón',        color: 'text-yellow-400'  },
  TOURNAMENT_PRIZE_RUNNER_UP: { label: 'Premio — subcampeón',     color: 'text-yellow-300'  },
  TOURNAMENT_PRIZE_CREATOR:   { label: 'Premio — organizador',    color: 'text-brand-400'   },
  SKIN_DEPOSIT:               { label: 'Depósito de skin',        color: 'text-emerald-400' },
}

interface CoinTx {
  id: string
  type: string
  amount: number
  balance: number
  description: string
  createdAt: string
  user: { id: string; steamId: string | null; steamUsername: string; steamAvatar: string | null }
  tournament: { id: string; name: string } | null
}

function CoinUsageTab() {
  const queryClient = useQueryClient()
  const [typeFilter, setTypeFilter] = useState<string>('ALL')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [deleteModal, setDeleteModal] = useState<string[] | null>(null)

  const deleteMutation = useMutation({
    mutationFn: (ids: string[]) => api.delete('/payments/admin/coin-usage', { data: { ids } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-coin-usage'] })
      setSelectedIds(new Set())
      setDeleteModal(null)
    },
  })

  function toggleId(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  const { data: txs = [], isLoading } = useQuery<CoinTx[]>({
    queryKey: ['admin-coin-usage', typeFilter],
    queryFn: () =>
      api.get(`/payments/admin/coin-usage${typeFilter !== 'ALL' ? `?type=${typeFilter}` : ''}`).then(r => r.data),
    staleTime: 30_000,
  })

  const typeOptions = [
    { value: 'ALL',                       label: 'Todos' },
    { value: 'TOURNAMENT_ENTRY_FEE',      label: 'Inscripción torneo' },
    { value: 'MATCH_ENTRY',               label: 'Quick Play — entrada' },
    { value: 'MATCH_WIN',                 label: 'Quick Play — premio' },
    { value: 'MARKETPLACE_PURCHASE',      label: 'Compra marketplace' },
    { value: 'PAYMENT',                   label: 'Depósito MercadoPago' },
    { value: 'SKIN_DEPOSIT',              label: 'Depósito de skin' },
    { value: 'TOURNAMENT_PRIZE_CHAMPION', label: 'Premio campeón' },
    { value: 'ADMIN_ADJUSTMENT',          label: 'Ajuste admin' },
  ]

  const summary = txs.reduce<Record<string, number>>((acc, tx) => {
    acc[tx.type] = (acc[tx.type] ?? 0) + 1
    return acc
  }, {})

  const totalSpent  = txs.filter(t => t.amount < 0).reduce((s, t) => s + Math.abs(t.amount), 0)
  const totalEarned = txs.filter(t => t.amount > 0).reduce((s, t) => s + t.amount, 0)
  const allTxIds = txs.map(t => t.id)
  const allSelected = allTxIds.length > 0 && allTxIds.every(id => selectedIds.has(id))

  return (
    <div className="space-y-4">
      {deleteModal && (
        <DeleteModal
          count={deleteModal.length}
          onConfirm={() => deleteMutation.mutate(deleteModal)}
          onCancel={() => setDeleteModal(null)}
          isPending={deleteMutation.isPending}
        />
      )}
      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-800/50 bg-slate-900/30 px-4 py-3 text-center">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-500 mb-1">Transacciones</p>
          <p className="text-xl font-bold text-slate-100">{txs.length.toLocaleString()}</p>
        </div>
        <div className="rounded-xl border border-slate-800/50 bg-slate-900/30 px-4 py-3 text-center">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-500 mb-1">Coins gastados</p>
          <p className="text-xl font-bold text-red-400">−{totalSpent.toLocaleString()}</p>
        </div>
        <div className="rounded-xl border border-slate-800/50 bg-slate-900/30 px-4 py-3 text-center">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-500 mb-1">Coins ganados</p>
          <p className="text-xl font-bold text-green-400">+{totalEarned.toLocaleString()}</p>
        </div>
        <div className="rounded-xl border border-slate-800/50 bg-slate-900/30 px-4 py-3 text-center">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-500 mb-1">Tipos distintos</p>
          <p className="text-xl font-bold text-slate-100">{Object.keys(summary).length}</p>
        </div>
      </div>

      {/* Breakdown chips — click to filter */}
      {typeFilter === 'ALL' && Object.keys(summary).length > 0 && (
        <div className="flex flex-wrap gap-2">
          {Object.entries(summary)
            .sort(([, a], [, b]) => b - a)
            .map(([type, count]) => {
              const meta = TX_TYPE_LABELS[type]
              return (
                <button
                  key={type}
                  onClick={() => setTypeFilter(type)}
                  className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-3 py-1.5 rounded-full border border-slate-700/60 bg-slate-800/40 hover:border-slate-600 transition-colors ${meta?.color ?? 'text-slate-400'}`}
                >
                  {meta?.label ?? type}
                  <span className="bg-slate-700/60 text-slate-300 text-[10px] px-1.5 py-0.5 rounded-full">{count}</span>
                </button>
              )
            })}
        </div>
      )}

      {/* Filter row */}
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-xs text-slate-500 shrink-0">Filtrar:</span>
        {typeOptions.map(o => (
          <button
            key={o.value}
            onClick={() => { setTypeFilter(o.value); setSelectedIds(new Set()) }}
            className={`text-xs px-3 py-1.5 rounded-lg border transition-colors ${
              typeFilter === o.value
                ? 'bg-slate-700 border-slate-500 text-slate-100'
                : 'border-slate-700/50 text-slate-500 hover:text-slate-300 hover:border-slate-600'
            }`}
          >
            {o.label}
          </button>
        ))}
        {selectedIds.size > 0 && (
          <button
            onClick={() => setDeleteModal([...selectedIds])}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl border border-red-700/50 bg-red-900/20 text-red-400 hover:bg-red-900/40 transition-colors ml-auto"
          >
            <FiTrash2 className="w-3.5 h-3.5" /> Eliminar {selectedIds.size} sel.
          </button>
        )}
      </div>

      {/* Table */}
      {isLoading ? (
        <div className="text-center py-12 text-slate-500">Cargando...</div>
      ) : txs.length === 0 ? (
        <div className="rounded-xl border border-slate-800/40 bg-slate-900/20 text-center py-10 text-slate-500 text-sm">
          No hay transacciones para este filtro.
        </div>
      ) : (
        <div className="rounded-xl border border-slate-800/40 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-800/60 bg-slate-900/40">
                  <th className="px-3 py-2.5 text-center">
                    <input type="checkbox" className="accent-red-500 cursor-pointer" checked={allSelected} onChange={() => {
                      if (allSelected) setSelectedIds(new Set())
                      else setSelectedIds(new Set(allTxIds))
                    }} />
                  </th>
                  <th className="text-left text-[10px] font-semibold uppercase tracking-widest text-slate-500 px-4 py-2.5">Fecha</th>
                  <th className="text-left text-[10px] font-semibold uppercase tracking-widest text-slate-500 px-4 py-2.5">Usuario</th>
                  <th className="text-left text-[10px] font-semibold uppercase tracking-widest text-slate-500 px-4 py-2.5">Tipo</th>
                  <th className="text-left text-[10px] font-semibold uppercase tracking-widest text-slate-500 px-4 py-2.5">Descripción</th>
                  <th className="text-right text-[10px] font-semibold uppercase tracking-widest text-slate-500 px-4 py-2.5">Coins</th>
                  <th className="text-right text-[10px] font-semibold uppercase tracking-widest text-slate-500 px-4 py-2.5">Balance</th>
                  <th className="px-3 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {txs.map((tx, i) => {
                  const meta = TX_TYPE_LABELS[tx.type]
                  const isPositive = tx.amount > 0
                  return (
                    <tr key={tx.id} className={`border-b border-slate-800/30 hover:bg-slate-800/20 transition-colors ${selectedIds.has(tx.id) ? 'bg-red-900/10' : i % 2 !== 0 ? 'bg-slate-900/10' : ''}`}>
                      <td className="px-3 py-2.5 text-center">
                        <input type="checkbox" className="accent-red-500 cursor-pointer" checked={selectedIds.has(tx.id)} onChange={() => toggleId(tx.id)} />
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-500 whitespace-nowrap">{fmt(tx.createdAt)}</td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2 min-w-0">
                          {tx.user.steamAvatar && (
                            <img src={tx.user.steamAvatar} alt="" className="w-6 h-6 rounded-full shrink-0 object-cover" />
                          )}
                          <AdminUserLink steamId={tx.user.steamId} steamUsername={tx.user.steamUsername} className="text-xs text-slate-300 truncate max-w-[120px]" />
                        </div>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span className={`text-xs font-semibold ${meta?.color ?? 'text-slate-400'}`}>
                          {meta?.label ?? tx.type}
                        </span>
                        {tx.tournament && (
                          <p className="text-[10px] text-slate-400 mt-0.5 truncate max-w-[140px]">{tx.tournament.name}</p>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-500 max-w-[200px]">
                        <span className="truncate block">{tx.description}</span>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <span className={`text-sm font-bold tabular-nums ${isPositive ? 'text-green-400' : 'text-red-400'}`}>
                          {isPositive ? '+' : ''}{tx.amount.toLocaleString()}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <span className="text-xs text-slate-500 tabular-nums">{tx.balance.toLocaleString()}</span>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <button onClick={() => setDeleteModal([tx.id])} className="text-slate-400 hover:text-red-400 transition-colors p-1 rounded">
                          <FiTrash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2 border-t border-slate-800/40 bg-slate-900/20 text-right text-[10px] text-slate-400">
            Mostrando {txs.length} transacciones (máx. 500)
          </div>
        </div>
      )}
    </div>
  )
}
