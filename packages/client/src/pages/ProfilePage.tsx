import React, { useState } from 'react'
import { RoleSelector, ROLE_META, ROLE_DESCRIPTIONS } from '../components/RoleOnboardingModal'
import { useParams, Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import axios from 'axios'
import { useAuth } from '../hooks/useAuth'
import { FaceitLevelBadge, FACEIT_LEVEL_COLORS } from '../components/FaceitBadge'
import { PLAYER_ROLES, ROLE_LABELS, ROLE_COLORS, type PlayerRole } from '@drxft/shared'
import { SteamLoginButton } from '../components/SteamLoginButton'
import { AiOutlineAim } from 'react-icons/ai'
import { PiStrategyBold } from 'react-icons/pi'
import { FaRunning, FaHandsHelping } from 'react-icons/fa'
import { BiSolidHide } from 'react-icons/bi'

// ── Stat categories sourced from FACEIT lifetime stats keys ──────────────────

// scale: 100 → multiply raw decimal (0–1) by 100 before displaying as %
type StatDef = { key: string; label: string; suffix?: string; decimals?: number; scale?: number }

const STAT_CATEGORIES: { title: string; stats: StatDef[] }[] = [
  {
    title: 'Entrada y Clutch',
    stats: [
      { key: 'Entry Success Rate', label: 'Entry Success Rate', suffix: '%', decimals: 1, scale: 100 },
      { key: '1v1 Win Rate', label: '1v1 Win Rate', suffix: '%', decimals: 1, scale: 100 },
      { key: '1v2 Win Rate', label: '1v2 Win Rate', suffix: '%', decimals: 1, scale: 100 },
    ],
  },
  {
    title: 'Utilidad',
    stats: [
      { key: 'Utility Dmg per Round', label: 'Utility Dmg per Round', decimals: 1 },
      { key: 'Utility Success Rate', label: 'Utility Success Rate', suffix: '%', decimals: 1, scale: 100 },
      { key: 'Utility Dmg Success Rate', label: 'Utility Dmg Success Rate', suffix: '%', decimals: 1, scale: 100 },
      { key: 'Utility Usage per Round', label: 'Utility Usage per Round', decimals: 2 },
    ],
  },
  {
    title: 'Flash',
    stats: [
      { key: 'Flash Success Rate', label: 'Flash Success Rate', suffix: '%', decimals: 1, scale: 100 },
      { key: 'Flashes per Round', label: 'Flashes per Round', decimals: 2 },
      { key: 'Enemies Flashed per Round', label: 'Enemies Flashed per Round', decimals: 2 },
    ],
  },
  {
    title: 'Sniper',
    stats: [
      { key: 'Sniper Kill Rate', label: 'Sniper Kill Rate', suffix: '%', decimals: 1, scale: 100 },
      { key: 'Sniper Kill Rate per Round', label: 'Sniper Kill Rate per Round', decimals: 2 },
    ],
  },
]

function formatStatValue(raw: string | number, def: StatDef): string {
  const num = typeof raw === 'number' ? raw : parseFloat(String(raw))
  if (isNaN(num)) return String(raw)
  const scaled = def.scale ? num * def.scale : num
  const formatted = def.decimals != null ? scaled.toFixed(def.decimals) : String(scaled)
  return def.suffix ? `${formatted}${def.suffix}` : formatted
}

// ── Role icons ────────────────────────────────────────────────────────────────

const ROLE_ICONS: Record<PlayerRole, React.ReactNode> = {
  AWPER:   <AiOutlineAim />,
  IGL:     <PiStrategyBold />,
  ENTRY:   <FaRunning />,
  LURKER:  <BiSolidHide />,
  SUPPORT: <FaHandsHelping />,
}

// ── Profile page ──────────────────────────────────────────────────────────────

export function ProfilePage() {
  const { steamId } = useParams<{ steamId?: string }>()
  const { user: me } = useAuth()
  const queryClient = useQueryClient()

  const isOwnProfile = !steamId || steamId === me?.steamId

  const { data: profile, isLoading } = useQuery({
    queryKey: ['profile', steamId ?? me?.steamId],
    queryFn: () => {
      if (isOwnProfile) return axios.get('/auth/me', { withCredentials: true }).then(r => r.data)
      return api.get(`/users/${steamId}`).then(r => r.data)
    },
    enabled: !!me || !!steamId,
  })

  const [faceitSyncStatus, setFaceitSyncStatus] = useState<'ok' | 'not_found' | 'error' | null>(null)
  const syncMutation = useMutation({
    mutationFn: () => api.post('/users/me/sync-faceit'),
    onSuccess: (res) => {
      setFaceitSyncStatus(res.data._faceitSyncStatus ?? null)
      queryClient.invalidateQueries({ queryKey: ['profile'] })
    },
    onError: () => setFaceitSyncStatus('error'),
  })

  const toggleOrganizerMutation = useMutation({
    mutationFn: (val: boolean) => api.patch(`/users/${profile?.id}/organizer`, { canOrganize: val }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profile', steamId ?? me?.steamId] })
    },
  })

  const tradeUrlMutation = useMutation({
    mutationFn: (tradeUrl: string | null) => api.put('/users/me', { tradeUrl }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profile'] })
      queryClient.invalidateQueries({ queryKey: ['me'] })
      setTradeUrlInput(null)
    },
  })

  const MP_FEE_RATE = 0.0799 // ~8%: MercadoPago 5.99% + IVA 21% sobre la comisión
  const [rechargeOpen, setRechargeOpen] = useState(false)
  const [rechargeRaw, setRechargeRaw] = useState('1000') // string so user can type freely
  const rechargeAmount = Number(rechargeRaw) || 0
  const rechargeValid = rechargeAmount >= 100 && rechargeAmount <= 50000
  const grossAmount = rechargeValid ? Math.ceil(rechargeAmount / (1 - MP_FEE_RATE)) : 0
  const feeAmount = grossAmount - rechargeAmount
  const [tradeUrlInput, setTradeUrlInput] = useState<string | null>(null)
  const [editingRoles, setEditingRoles] = useState(false)
  const [editingBilling, setEditingBilling] = useState(false)
  const [billingForm, setBillingForm] = useState<{
    firstName: string; lastName: string; email: string
    address: string; city: string; country: string; postalCode: string
  }>({ firstName: '', lastName: '', email: '', address: '', city: '', country: '', postalCode: '' })

  const billingMutation = useMutation({
    mutationFn: (data: typeof billingForm) => api.put('/users/me', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profile'] })
      queryClient.invalidateQueries({ queryKey: ['me'] })
      setEditingBilling(false)
    },
  })

  const rechargeMutation = useMutation({
    mutationFn: (amountARS: number) =>
      api.post('/payments/create-preference', { amountARS }).then(r => r.data),
    onSuccess: (data) => { window.location.href = data.initPoint },
  })

  const syncError: string | null = syncMutation.isError
    ? ((syncMutation.error as any)?.response?.data?.error ?? 'Error al actualizar')
    : null

  if (!me && !steamId) {
    return (
      <div className="text-center py-16">
        <p className="text-slate-400 mb-4">Iniciá sesión para ver tu perfil.</p>
        <SteamLoginButton className="btn-primary" />
      </div>
    )
  }

  if (isLoading) return <div className="animate-pulse card h-64" />
  if (!profile) return <div className="text-slate-400">Perfil no encontrado.</div>

  const levelColor = profile.faceitLevel ? FACEIT_LEVEL_COLORS[profile.faceitLevel] : null

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="card flex items-center gap-4 flex-wrap">
        {profile.steamAvatar && (
          <img src={profile.steamAvatar} alt={profile.steamUsername} className="w-16 h-16 rounded-full" />
        )}
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold">{profile.steamUsername}</h1>
          {profile.faceitNickname && (
            <a
              href={`https://www.faceit.com/en/players/${profile.faceitNickname}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-slate-400 text-sm hover:text-brand-400 transition-colors inline-flex items-center gap-1"
            >
              FACEIT: {profile.faceitNickname}
              <svg className="w-3 h-3 opacity-60" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
              </svg>
            </a>
          )}
          {/* Role badges (view mode) */}
          {!isOwnProfile && (profile.primaryRole || profile.secondaryRole) && (
            <div className="flex gap-2 mt-2 flex-wrap">
              {profile.primaryRole && (
                <span className={`text-xs px-2 py-0.5 rounded-full border font-medium ${ROLE_COLORS[profile.primaryRole as PlayerRole]}`}>
                  {ROLE_LABELS[profile.primaryRole as PlayerRole]}
                </span>
              )}
              {profile.secondaryRole && (
                <span className={`text-xs px-2 py-0.5 rounded-full border opacity-70 ${ROLE_COLORS[profile.secondaryRole as PlayerRole]}`}>
                  {ROLE_LABELS[profile.secondaryRole as PlayerRole]}
                </span>
              )}
            </div>
          )}

          {/* Organizer badge — visible to everyone when canOrganize is true */}
          {profile.canOrganize && (
            <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-brand-500/10 border border-brand-500/30 text-brand-300">
              <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z"/>
              </svg>
              Organizador de Torneos
            </div>
          )}
        </div>
        <div className="text-right">
          <div className="text-2xl font-bold text-yellow-400">{profile.coins.toLocaleString()}</div>
          <div className="text-xs text-slate-500">Coins</div>
          {isOwnProfile && (
            <button
              onClick={() => setRechargeOpen(true)}
              className="mt-1 text-xs text-brand-400 hover:text-brand-300 underline underline-offset-2"
            >
              Recargar
            </button>
          )}
        </div>
      </div>

      {/* Recharge modal */}
      {rechargeOpen && isOwnProfile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-sm space-y-4 p-6">
            <h2 className="text-lg font-bold text-slate-200">Recargar monedas</h2>
            <p className="text-sm text-slate-400">1 peso argentino = 1 moneda</p>

            {/* Quick amount buttons */}
            <div className="flex gap-2">
              {[500, 1000, 2000, 5000].map(amt => (
                <button
                  key={amt}
                  onClick={() => setRechargeRaw(String(amt))}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    rechargeAmount === amt
                      ? 'bg-brand-500/20 border-brand-500/50 text-brand-300'
                      : 'border-slate-700 text-slate-400 hover:border-slate-500 hover:text-slate-200'
                  }`}
                >
                  ${amt.toLocaleString()}
                </button>
              ))}
            </div>

            <div className="space-y-2">
              <label className="text-xs text-slate-400">O ingresá un monto en ARS</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 text-sm font-medium">$</span>
                <input
                  type="number"
                  className={`input w-full text-sm pl-7 ${!rechargeValid && rechargeRaw !== '' ? 'border-red-500/60 focus:ring-red-500' : ''}`}
                  value={rechargeRaw}
                  onChange={e => setRechargeRaw(e.target.value)}
                  onBlur={() => {
                    const clamped = Math.max(100, Math.min(50000, rechargeAmount || 100))
                    setRechargeRaw(String(clamped))
                  }}
                  placeholder="1000"
                />
              </div>
              <div className="flex justify-between text-xs">
                <span className={!rechargeValid && rechargeRaw !== '' ? 'text-red-400' : 'text-slate-500'}>
                  {rechargeAmount < 100 && rechargeRaw !== '' ? 'Mínimo $100 ARS' : rechargeAmount > 50000 ? 'Máximo $50.000 ARS' : 'Mínimo $100 — Máximo $50.000 ARS'}
                </span>
                {rechargeValid && (
                  <span className="text-yellow-400 font-bold">{rechargeAmount.toLocaleString()} coins</span>
                )}
              </div>
            </div>

            {/* Fee breakdown */}
            {rechargeValid && (
              <div className="rounded-xl border border-slate-700 bg-slate-800/60 text-sm divide-y divide-slate-700">
                <div className="flex justify-between items-center px-4 py-2.5">
                  <span className="text-slate-300">🪙 {rechargeAmount.toLocaleString()} coins</span>
                  <span className="text-slate-300">${rechargeAmount.toLocaleString()}</span>
                </div>
                <div className="flex justify-between items-center px-4 py-2.5 text-xs">
                  <span className="text-slate-500">
                    Cargo MercadoPago (~8%)
                    <span className="block text-slate-600">Comisión de la plataforma de pagos</span>
                  </span>
                  <span className="text-slate-500">+${feeAmount.toLocaleString()}</span>
                </div>
                <div className="flex justify-between items-center px-4 py-2.5 font-semibold">
                  <span className="text-slate-100">Total a pagar</span>
                  <span className="text-white">${grossAmount.toLocaleString()} ARS</span>
                </div>
              </div>
            )}

            {rechargeMutation.isError && (
              <p className="text-xs text-red-400">{(rechargeMutation.error as any)?.response?.data?.error ?? 'Error'}</p>
            )}
            <div className="flex gap-3 pt-1">
              <button
                onClick={() => rechargeMutation.mutate(rechargeAmount)}
                disabled={rechargeMutation.isPending || !rechargeValid}
                className="flex-1 btn-primary text-sm disabled:opacity-50"
              >
                {rechargeMutation.isPending ? 'Redirigiendo...' : `Pagar $${grossAmount.toLocaleString()} con MercadoPago`}
              </button>
              <button
                onClick={() => setRechargeOpen(false)}
                className="btn-secondary text-sm"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Role onboarding modal (re-openable from profile) */}

      {/* Roles (own profile) */}
      {isOwnProfile && (
        <div className="card space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-slate-200 text-sm uppercase tracking-wider">Tu rol</h2>
            <button
              onClick={() => setEditingRoles(e => !e)}
              className="text-xs text-brand-400 hover:text-brand-300 underline underline-offset-2 transition-colors"
            >
              {editingRoles ? 'Cancelar' : profile.primaryRole ? 'Modificar roles' : 'Configurar roles'}
            </button>
          </div>

          {/* Role grid display — all 5 roles, selected ones highlighted */}
          {!editingRoles && profile.primaryRole && (
            <div className="grid grid-cols-5 gap-2">
              {PLAYER_ROLES.map(role => {
                const isPrimary   = profile.primaryRole === role
                const isSecondary = profile.secondaryRole === role
                const isSelected  = isPrimary || isSecondary
                const meta        = ROLE_META[role]
                return (
                  <div
                    key={role}
                    className={`role-card relative overflow-hidden rounded-2xl border-2 flex flex-col justify-end text-center min-h-[160px] p-3 transition-all duration-200
                      ${isSelected
                        ? `${meta.border} ${meta.tint} ring-2 ring-offset-0`
                        : 'border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 opacity-30'
                      }`}
                    style={isSelected ? { boxShadow: `0 0 20px 2px ${meta.glow}, 0 4px 24px rgba(0,0,0,0.2)` } : undefined}
                  >
                    {meta.image && (
                      <img src={meta.image} alt="" aria-hidden className="absolute inset-0 w-full h-full object-cover object-top rounded-[14px] pointer-events-none" />
                    )}
                    <div
                      className="absolute inset-0 rounded-[14px] pointer-events-none"
                      style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.55) 45%, rgba(0,0,0,0.1) 100%)' }}
                    />
                    {isSelected && (
                      <div className={`absolute inset-0 rounded-[14px] pointer-events-none ${meta.tint}`} style={{ opacity: 0.55 }} />
                    )}
                    <div className="relative z-10 space-y-1 pb-1">
                      <p className="text-sm font-bold text-slate-200">{ROLE_LABELS[role]}</p>
                      <p className="text-[10px] text-slate-400 leading-snug">{ROLE_DESCRIPTIONS[role]}</p>
                      {isSelected && (
                        <span className={`inline-block text-[9px] font-bold px-2 py-0.5 rounded-full tracking-wider mt-1 ${meta.badge}`}>
                          {isPrimary ? 'PRIMARIO' : 'SECUNDARIO'}
                        </span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* Selector — shown when editing or no roles set yet */}
          {(editingRoles || !profile.primaryRole) && (
            <RoleSelector onSaved={() => setEditingRoles(false)} forceShowSave={editingRoles} />
          )}

          {!profile.primaryRole && (
            <p className="text-xs text-gray-500 dark:text-slate-500">
              Elegí tu rol principal y secundario. Se muestran en partidas y torneos para armar equipos balanceados.
            </p>
          )}
        </div>
      )}

      {/* Steam Trade URL (own profile) */}
      {isOwnProfile && (
        <div className="card space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-slate-200 text-sm uppercase tracking-wider">Steam Trade URL</h2>
            {profile.tradeUrl && tradeUrlInput === null && (
              <span className="text-xs text-green-400 flex items-center gap-1">
                <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12"/>
                </svg>
                Configurada
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Necesaria para recibir skins de CS2 en el marketplace.{' '}
            <a
              href="https://steamcommunity.com/id/me/tradeoffers/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className="text-brand-400 hover:text-brand-300 underline underline-offset-2"
            >
              ¿Cómo obtenerla?
            </a>
          </p>
          {tradeUrlInput === null ? (
            <div className="flex items-center gap-2">
              <span className="flex-1 text-sm text-slate-400 truncate font-mono">
                {profile.tradeUrl ?? 'No configurada'}
              </span>
              <button
                onClick={() => setTradeUrlInput(profile.tradeUrl ?? '')}
                className="btn-secondary text-xs py-1 px-3 shrink-0"
              >
                {profile.tradeUrl ? 'Editar' : 'Agregar'}
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <input
                type="url"
                className="input text-sm font-mono"
                placeholder="https://steamcommunity.com/tradeoffer/new/?partner=...&token=..."
                value={tradeUrlInput}
                onChange={e => setTradeUrlInput(e.target.value)}
              />
              {tradeUrlMutation.isError && (
                <p className="text-xs text-red-400">
                  {(tradeUrlMutation.error as any)?.response?.data?.error ?? 'Error al guardar'}
                </p>
              )}
              <div className="flex gap-2">
                <button
                  onClick={() => tradeUrlMutation.mutate(tradeUrlInput || null)}
                  disabled={tradeUrlMutation.isPending}
                  className="btn-primary text-xs py-1 px-3 disabled:opacity-50"
                >
                  {tradeUrlMutation.isPending ? 'Guardando...' : 'Guardar'}
                </button>
                <button
                  onClick={() => setTradeUrlInput(null)}
                  className="btn-secondary text-xs py-1 px-3"
                >
                  Cancelar
                </button>
                {profile.tradeUrl && (
                  <button
                    onClick={() => tradeUrlMutation.mutate(null)}
                    disabled={tradeUrlMutation.isPending}
                    className="btn-ghost text-xs py-1 px-3 text-red-400 hover:bg-red-500/10"
                  >
                    Eliminar
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Billing / personal info (own profile only) */}
      {isOwnProfile && (
        <div className="card space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-semibold text-slate-200 text-sm uppercase tracking-wider">Datos de Facturación</h2>
              <p className="text-xs text-slate-500 mt-0.5">Usados para retiros en el marketplace.</p>
            </div>
            {!editingBilling && (
              <button
                onClick={() => {
                  setBillingForm({
                    firstName: profile.firstName ?? '',
                    lastName: profile.lastName ?? '',
                    email: profile.email ?? '',
                    address: profile.address ?? '',
                    city: profile.city ?? '',
                    country: profile.country ?? '',
                    postalCode: profile.postalCode ?? '',
                  })
                  setEditingBilling(true)
                }}
                className="btn-secondary text-xs py-1 px-3 shrink-0"
              >
                {profile.firstName || profile.email ? 'Editar' : 'Agregar'}
              </button>
            )}
          </div>

          {!editingBilling ? (
            <div className="text-sm text-slate-400 space-y-0.5">
              {(profile.firstName || profile.lastName) ? (
                <p>{[profile.firstName, profile.lastName].filter(Boolean).join(' ')}</p>
              ) : null}
              {profile.email && <p>{profile.email}</p>}
              {[profile.address, profile.city, profile.postalCode, profile.country].filter(Boolean).length > 0 ? (
                <p>{[profile.address, profile.city, profile.postalCode, profile.country].filter(Boolean).join(', ')}</p>
              ) : null}
              {!profile.firstName && !profile.email && (
                <p className="text-slate-600 italic text-xs">Sin datos cargados.</p>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-500 mb-1 block">Nombre</label>
                  <input
                    className="input text-sm"
                    placeholder="Juan"
                    value={billingForm.firstName}
                    onChange={e => setBillingForm(f => ({ ...f, firstName: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500 mb-1 block">Apellido</label>
                  <input
                    className="input text-sm"
                    placeholder="Pérez"
                    value={billingForm.lastName}
                    onChange={e => setBillingForm(f => ({ ...f, lastName: e.target.value }))}
                  />
                </div>
              </div>
              <div>
                <label className="text-xs text-slate-500 mb-1 block">Email</label>
                <input
                  type="email"
                  className="input text-sm"
                  placeholder="juan@ejemplo.com"
                  value={billingForm.email}
                  onChange={e => setBillingForm(f => ({ ...f, email: e.target.value }))}
                />
              </div>
              <div>
                <label className="text-xs text-slate-500 mb-1 block">Dirección</label>
                <input
                  className="input text-sm"
                  placeholder="Av. Corrientes 1234"
                  value={billingForm.address}
                  onChange={e => setBillingForm(f => ({ ...f, address: e.target.value }))}
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-xs text-slate-500 mb-1 block">Ciudad</label>
                  <input
                    className="input text-sm"
                    placeholder="Buenos Aires"
                    value={billingForm.city}
                    onChange={e => setBillingForm(f => ({ ...f, city: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500 mb-1 block">Código postal</label>
                  <input
                    className="input text-sm"
                    placeholder="1043"
                    value={billingForm.postalCode}
                    onChange={e => setBillingForm(f => ({ ...f, postalCode: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500 mb-1 block">País</label>
                  <input
                    className="input text-sm"
                    placeholder="Argentina"
                    value={billingForm.country}
                    onChange={e => setBillingForm(f => ({ ...f, country: e.target.value }))}
                  />
                </div>
              </div>
              {billingMutation.isError && (
                <p className="text-xs text-red-400">
                  {(billingMutation.error as any)?.response?.data?.error ?? 'Error al guardar'}
                </p>
              )}
              <div className="flex gap-2">
                <button
                  onClick={() => billingMutation.mutate(billingForm)}
                  disabled={billingMutation.isPending}
                  className="btn-primary text-xs py-1 px-3 disabled:opacity-50"
                >
                  {billingMutation.isPending ? 'Guardando...' : 'Guardar'}
                </button>
                <button
                  onClick={() => setEditingBilling(false)}
                  className="btn-secondary text-xs py-1 px-3"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Platform wallet + admin link — only visible to admin on their own profile */}
      {me?.isAdmin && isOwnProfile && (
        <div className="space-y-3">
          {(profile as any).platformWalletBalance != null && (
            <div className="card flex items-center justify-between gap-4 border-yellow-500/20 bg-yellow-500/5">
              <div>
                <p className="font-semibold text-sm text-slate-200 flex items-center gap-1.5">
                  <span className="text-yellow-400">⚙️</span> Wallet de la Plataforma
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Comisiones acumuladas de torneos de pago.</p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-2xl font-bold text-yellow-400">
                  {((profile as any).platformWalletBalance as number).toLocaleString()}
                </p>
                <p className="text-xs text-slate-500">coins</p>
              </div>
            </div>
          )}
          <div className="card flex items-center justify-between gap-4 border-slate-600/40 bg-slate-800/40">
            <div>
              <p className="font-semibold text-sm text-slate-200 flex items-center gap-1.5">
                <span>📊</span> Panel de Transacciones
              </p>
              <p className="text-xs text-slate-500 mt-0.5">Depósitos y retiros de todos los usuarios.</p>
            </div>
            <Link
              to="/admin"
              className="shrink-0 btn-secondary text-xs py-1.5 px-3"
            >
              Ver panel →
            </Link>
          </div>
        </div>
      )}

      {/* Organizer toggle — only visible to global admin viewing another user's profile */}
      {me?.isAdmin && !isOwnProfile && (
        <div className="card flex items-center justify-between gap-4">
          <div>
            <p className="font-semibold text-sm text-slate-200">Organizador de torneos</p>
            <p className="text-xs text-slate-500 mt-0.5">
              {profile.canOrganize
                ? 'Este usuario puede crear y administrar sus propios torneos.'
                : 'Sin acceso de organizador.'}
            </p>
          </div>
          <button
            onClick={() => toggleOrganizerMutation.mutate(!profile.canOrganize)}
            disabled={toggleOrganizerMutation.isPending}
            className={`shrink-0 text-sm px-3 py-1.5 rounded-lg font-semibold transition-colors disabled:opacity-50 ${
              profile.canOrganize
                ? 'bg-red-900/30 border border-red-700/50 text-red-400 hover:bg-red-900/50'
                : 'btn-primary'
            }`}
          >
            {toggleOrganizerMutation.isPending
              ? '...'
              : profile.canOrganize ? 'Revocar acceso' : 'Dar acceso'}
          </button>
        </div>
      )}

      {/* FACEIT Stats */}
      <div className="card space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-slate-200">STATS</h2>
          {isOwnProfile && (
            <div className="flex flex-col items-end gap-1">
              <button
                onClick={() => syncMutation.mutate()}
                disabled={syncMutation.isPending}
                className="btn-ghost text-xs"
              >
                {syncMutation.isPending ? 'Actualizando...' : '↻ Actualizar'}
              </button>
              {syncError && (
                <p className="text-xs text-red-400">{syncError}</p>
              )}
            </div>
          )}
        </div>

        {!profile.faceitId ? (
          <div className="space-y-2">
            <p className="text-slate-500 text-sm">
              No se encontró cuenta FACEIT vinculada a este Steam.
            </p>
            {faceitSyncStatus === 'not_found' && (
              <p className="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2">
                ⚠️ No hay ninguna cuenta de FACEIT asociada a este Steam ID. Asegurate de haber vinculado tu Steam en{' '}
                <a href="https://www.faceit.com/settings/account" target="_blank" rel="noopener noreferrer" className="underline hover:text-amber-300">
                  faceit.com → Settings → Account
                </a>.
              </p>
            )}
            {faceitSyncStatus === 'error' && (
              <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
                Error al conectar con FACEIT. Intentá de nuevo en unos minutos.
              </p>
            )}
          </div>
        ) : (
          <>
            {/* Core stats — compact horizontal strip */}
            <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
              <CoreStat label="Nivel" value={profile.faceitLevel ?? '—'} color={levelColor ?? undefined} />
              <CoreStat label="ELO" value={profile.faceitElo?.toLocaleString() ?? '—'} color={levelColor ?? undefined} />
              <CoreStat label="Rank SA" value={profile.faceitRanking && profile.faceitRanking > 1 ? `#${profile.faceitRanking.toLocaleString()}` : '—'} />
              <CoreStat label="K/D" value={profile.kd?.toFixed(2) ?? '—'} />
              <CoreStat label="Victorias" value={profile.winRate ? `${profile.winRate}%` : '—'} />
              <CoreStat label="HS%" value={profile.hsPercent ? `${profile.hsPercent}%` : '—'} />
              <CoreStat label="ADR" value={profile.adr?.toFixed(1) ?? '—'} />
            </div>

            {/* Categorized lifetime stats — list layout */}
            {profile.faceitStats && (
              <div className="space-y-5 pt-3 border-t border-slate-700/60">
                {STAT_CATEGORIES.map(category => {
                  const available = category.stats.filter(
                    def => profile.faceitStats![def.key] != null
                  )
                  if (available.length === 0) return null
                  return (
                    <div key={category.title}>
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                        {category.title}
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8">
                        {available.map((def, i) => (
                          <div
                            key={def.key}
                            className={`flex justify-between items-center py-2 ${
                              i < available.length - 1 || available.length % 2 === 0
                                ? 'border-b border-slate-700/50'
                                : ''
                            }`}
                          >
                            <span className="text-sm text-slate-300">{def.label}</span>
                            <span className="text-sm font-bold tabular-nums text-slate-100">
                              {formatStatValue(profile.faceitStats![def.key], def)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Trophy cabinet */}
      {profile.medals?.length > 0 && (
        <div className="card space-y-4">
          <h2 className="font-semibold text-slate-200">Vitrina de Trofeos</h2>
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-3">
            {profile.medals.map((medal: any) => (
              <div key={medal.id} className="flex flex-col items-center gap-1.5 group">
                <div className={`relative w-16 h-16 rounded-xl flex items-center justify-center border-2 transition-transform group-hover:scale-105 ${
                  medal.placement === 1
                    ? 'border-yellow-500/60 bg-yellow-900/20'
                    : 'border-slate-500/40 bg-slate-700/30'
                }`}>
                  {medal.trophyImageUrl ? (
                    <img
                      src={medal.trophyImageUrl}
                      alt={medal.tournamentName}
                      className="w-12 h-12 object-contain"
                    />
                  ) : (
                    <span className="text-3xl">{medal.placement === 1 ? '🏆' : '🥈'}</span>
                  )}
                  {/* Placement badge */}
                  <span className={`absolute -top-1.5 -right-1.5 text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center ${
                    medal.placement === 1
                      ? 'bg-yellow-500 text-yellow-900'
                      : 'bg-slate-500 text-white'
                  }`}>
                    {medal.placement === 1 ? '1' : '2'}
                  </span>
                </div>
                <p className="text-[10px] text-slate-400 text-center leading-tight line-clamp-2 w-full px-0.5">
                  {medal.tournamentName}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// Compact stat tile used in the core stats row
function CoreStat({
  label,
  value,
  color,
}: {
  label: string
  value: string | number
  color?: string
}) {
  return (
    <div className="bg-slate-800 rounded-lg px-3 py-2.5 flex flex-col items-center justify-center text-center">
      <span className="text-xs font-medium text-slate-400 mb-1 leading-tight">{label}</span>
      <span
        className="text-lg font-bold tabular-nums leading-none text-slate-100"
        style={color ? { color } : undefined}
      >
        {value}
      </span>
    </div>
  )
}
