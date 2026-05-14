import React, { useState } from 'react'
import { RoleSelector, ROLE_META, ROLE_DESCRIPTIONS } from '../components/RoleOnboardingModal'
import { useParams, useNavigate, Link } from 'react-router-dom'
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
  const navigate = useNavigate()
  const [showDepositMenu, setShowDepositMenu] = useState(false)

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

  const forceSyncMutation = useMutation({
    mutationFn: () => api.post(`/users/${profile?.steamId}/force-sync`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['profile', steamId ?? me?.steamId] }),
  })

  const tradeUrlMutation = useMutation({
    mutationFn: (tradeUrl: string | null) => api.put('/users/me', { tradeUrl }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profile'] })
      // NOTE: do NOT invalidate ['me'] here — that briefly sets user→undefined,
      // disables the profile query, and causes the roles selector to flash open.
      setTradeUrlInput(null)
    },
  })

  const [tradeUrlInput, setTradeUrlInput] = useState<string | null>(null)
  const [editingRoles, setEditingRoles] = useState(false)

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
          {/* External profile links */}
          <div className="flex items-center gap-2 mt-1.5">
            {/* Steam */}
            <a
              href={`https://steamcommunity.com/profiles/${profile.steamId}`}
              target="_blank"
              rel="noopener noreferrer"
              title="Ver perfil de Steam"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-[#1b2838] hover:bg-[#2a475e] border border-[#2a475e] text-[#c7d5e0] hover:text-white transition-colors"
            >
              {/* Steam logo SVG */}
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor">
                <path d="M11.979 0C5.678 0 .511 4.86.022 11.037l6.432 2.658c.545-.371 1.203-.59 1.912-.59.063 0 .125.004.188.006l2.861-4.142V8.91c0-2.495 2.028-4.524 4.524-4.524 2.494 0 4.524 2.029 4.524 4.524s-2.03 4.525-4.524 4.525h-.105l-4.076 2.911c0 .052.004.105.004.159 0 1.875-1.515 3.396-3.39 3.396-1.635 0-3.016-1.173-3.331-2.727L.436 15.27C1.862 20.307 6.486 24 11.979 24c6.627 0 11.999-5.373 11.999-12S18.606 0 11.979 0zM7.54 18.21l-1.473-.61c.262.543.714.999 1.314 1.25 1.297.539 2.793-.076 3.332-1.375.263-.63.264-1.319.005-1.949s-.75-1.121-1.377-1.383c-.624-.26-1.29-.249-1.878-.03l1.523.63c.956.4 1.409 1.5 1.009 2.455-.397.957-1.497 1.41-2.454 1.012H7.54zm11.415-9.303c0-1.662-1.353-3.015-3.015-3.015-1.665 0-3.015 1.353-3.015 3.015 0 1.665 1.35 3.015 3.015 3.015 1.662 0 3.015-1.35 3.015-3.015zm-5.273-.005c0-1.252 1.013-2.266 2.265-2.266 1.249 0 2.266 1.014 2.266 2.266 0 1.251-1.017 2.265-2.266 2.265-1.252 0-2.265-1.014-2.265-2.265z"/>
              </svg>
              Steam
            </a>
            {/* FACEIT */}
            {profile.faceitNickname && (
              <a
                href={`https://www.faceit.com/en/players/${profile.faceitNickname}`}
                target="_blank"
                rel="noopener noreferrer"
                title={`Ver perfil de FACEIT: ${profile.faceitNickname}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-[#ff5500]/10 hover:bg-[#ff5500]/20 border border-[#ff5500]/40 text-[#ff7733] hover:text-[#ff5500] transition-colors"
              >
                {/* FACEIT logo */}
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M21 4.134c0-.143-.17-.18-.238-.071-2.177 3.553-3.436 5.563-4.525 7.429H3.174c-.17 0-.238.215-.102.287 5.41 2.153 13.233 5.42 17.622 7.214.102.036.306-.072.306-.144V4.134z" fill="currentColor"/>
                </svg>
                {profile.faceitNickname}
              </a>
            )}
          </div>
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
          {isOwnProfile && (
          <><div className="text-2xl font-bold text-yellow-400">{profile.coins.toLocaleString()}</div>
          <div className="text-xs text-slate-500">Coins</div></>
          )}
          {isOwnProfile && (
            <div className="relative mt-1">
              <button
                onClick={() => setShowDepositMenu(v => !v)}
                className="text-xs text-brand-400 hover:text-brand-300 underline underline-offset-2 focus:outline-none"
              >
                Recargar
              </button>
              {showDepositMenu && (
                <>
                  {/* backdrop to close on outside click */}
                  <div className="fixed inset-0 z-10" onClick={() => setShowDepositMenu(false)} />
                  <div className="absolute right-0 mt-1.5 z-20 w-48 rounded-xl border border-slate-700 bg-slate-900 shadow-xl overflow-hidden">
                    <button
                      onClick={() => { setShowDepositMenu(false); navigate('/wallet/deposit-money') }}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm text-slate-200 hover:bg-slate-800 transition-colors text-left"
                    >
                      <svg className="w-4 h-4 text-green-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/>
                      </svg>
                      Depositar dinero
                    </button>
                    <div className="h-px bg-slate-700/60 mx-3" />
                    <button
                      onClick={() => { setShowDepositMenu(false); navigate('/wallet/deposit-skins') }}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm text-slate-200 hover:bg-slate-800 transition-colors text-left"
                    >
                      <svg className="w-4 h-4 text-orange-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/>
                      </svg>
                      Depositar skins
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>


      {/* FACEIT Stats */}
      <StatsCard
        profile={profile}
        levelColor={levelColor}
        isOwnProfile={isOwnProfile}
        syncMutation={syncMutation}
        syncError={syncError}
        faceitSyncStatus={faceitSyncStatus}
      />

      {/* Map Stats Dashboard */}
      {profile.faceitId && (
        <MapStatsCard steamId={profile.steamId} />
      )}

      {/* Teams + Trade URL — 2-col grid */}
      {(profile.faceitId || isOwnProfile) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {profile.faceitId && (
            <FaceitTeamsCard steamId={profile.steamId} />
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
        </div>
      )}

      {/* Trophy cabinet */}
      {profile.medals?.length > 0 && (
        <div className="card space-y-4">
          <h2 className="font-semibold text-slate-200">Vitrina de Trofeos</h2>
          <div className="flex flex-wrap gap-4">
            {profile.medals.map((medal: any) => (
              <Link
                key={medal.id}
                to={`/tournaments/${medal.tournamentId}`}
                className="relative group"
              >
                {/* Trophy frame */}
                <div className={`relative w-28 h-28 rounded-2xl flex items-center justify-center border transition-all duration-200
                  group-hover:scale-105 group-hover:shadow-[0_0_24px_rgba(234,179,8,0.25)]
                  ${medal.placement === 1
                    ? 'border-yellow-500/50 bg-gradient-to-b from-yellow-950/40 to-yellow-900/10 group-hover:border-yellow-400/70'
                    : 'border-slate-500/40 bg-slate-800/40 group-hover:border-slate-400/60'
                  }`}
                >
                  {medal.trophyImageUrl ? (
                    <img
                      src={medal.trophyImageUrl}
                      alt={medal.tournamentName}
                      className="w-20 h-20 object-contain drop-shadow-lg"
                    />
                  ) : (
                    <span className="text-5xl drop-shadow-lg">{medal.placement === 1 ? '🏆' : '🥈'}</span>
                  )}

                  {/* Placement ribbon — bottom strip */}
                  <div className={`absolute bottom-0 left-0 right-0 h-[3px] rounded-b-2xl ${
                    medal.placement === 1 ? 'bg-gradient-to-r from-yellow-600 via-yellow-400 to-yellow-600' : 'bg-slate-500'
                  }`} />
                </div>

                {/* Tooltip on hover */}
                <div className="absolute -bottom-8 left-1/2 -translate-x-1/2 whitespace-nowrap
                  bg-slate-800 border border-slate-700 text-[11px] text-slate-200 font-medium
                  px-2 py-1 rounded-md shadow-lg
                  opacity-0 group-hover:opacity-100 translate-y-1 group-hover:translate-y-0
                  transition-all duration-150 pointer-events-none z-10">
                  {medal.tournamentName}
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Admin controls — only visible to global admin viewing another user's profile */}
      {me?.isAdmin && !isOwnProfile && (
        <div className="card space-y-3">
          <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Admin</p>

          {/* Force FACEIT sync */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="font-semibold text-sm text-slate-200">Actualizar perfil FACEIT</p>
              <p className="text-xs text-slate-500 mt-0.5">
                {forceSyncMutation.isSuccess
                  ? `✓ Actualizado — estado: ${(forceSyncMutation.data as any)?.data?.status}`
                  : 'Fuerza un re-fetch de ELO, nivel, stats y hub desde FACEIT.'}
              </p>
            </div>
            <button
              onClick={() => forceSyncMutation.mutate()}
              disabled={forceSyncMutation.isPending}
              className="shrink-0 text-sm px-3 py-1.5 rounded-lg font-semibold transition-colors disabled:opacity-50 bg-brand-500/15 border border-brand-500/40 text-brand-300 hover:bg-brand-500/25"
            >
              {forceSyncMutation.isPending ? 'Sincronizando...' : '↻ Sincronizar'}
            </button>
          </div>

          {/* Organizer toggle */}
          <div className="flex items-center justify-between gap-4 pt-2 border-t border-slate-800">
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
        </div>
      )}

      {/* Roles (own profile) — bottom */}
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
    </div>
  )
}

// ── Stats card (collapsible detail) ──────────────────────────────────────────

function StatsCard({ profile, levelColor, isOwnProfile, syncMutation, syncError, faceitSyncStatus }: {
  profile: any
  levelColor: string | null
  isOwnProfile: boolean
  syncMutation: any
  syncError: string | null
  faceitSyncStatus: string | null
}) {
  return (
    <div className="card space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-semibold text-slate-200">STATS</h2>
          <p className="text-[10px] text-slate-500 mt-0.5 uppercase tracking-wider font-medium">Last 100 Matches</p>
        </div>
        <div className="flex items-center gap-3">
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
      </div>

      {!profile.faceitId ? (
        <div className="space-y-2">
          <p className="text-slate-500 text-sm">No se encontró cuenta FACEIT vinculada a este Steam.</p>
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
          {/* Core stats */}
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
            <CoreStat label="Nivel"    value={profile.faceitLevel ?? '—'} color={levelColor ?? undefined} />
            <CoreStat label="ELO"      value={profile.faceitElo?.toLocaleString() ?? '—'} color={levelColor ?? undefined} />
            <CoreStat label="Rank SA"  value={profile.faceitRanking && profile.faceitRanking > 1 ? `#${profile.faceitRanking.toLocaleString()}` : '—'} />
            <CoreStat label="Kills"    value={profile.avgKills != null ? String(Math.round(Number(profile.avgKills))) : '—'} />
            <CoreStat label="K/D"      value={profile.kd?.toFixed(2) ?? '—'} />
            <CoreStat label="Winrate"  value={profile.winRate ? `${profile.winRate}%` : '—'} />
            <CoreStat label="HS%"      value={profile.hsPercent ? `${Number(profile.hsPercent).toFixed(1)}%` : '—'} />
            <CoreStat label="ADR"      value={profile.adr?.toFixed(1) ?? '—'} />
          </div>
        </>
      )}
    </div>
  )
}

// ── FACEIT Teams card ─────────────────────────────────────────────────────────

function FaceitTeamsCard({ steamId }: { steamId: string }) {
  const [showAll, setShowAll] = useState(false)

  const { data: teams = [], isLoading } = useQuery<{ teamId: string; name: string; avatar: string | null }[]>({
    queryKey: ['faceit-teams', steamId],
    queryFn: () => api.get(`/users/${steamId}/faceit-teams`).then(r => r.data),
    staleTime: 5 * 60 * 1000,
  })

  const LIMIT = 6
  const visible = showAll ? teams : teams.slice(0, LIMIT)
  const hasMore = teams.length > LIMIT

  if (isLoading) return (
    <div className="card animate-pulse h-24" />
  )

  if (teams.length === 0) return null

  return (
    <div className="card space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h2 className="font-semibold text-slate-200 text-sm uppercase tracking-wider">Equipos FACEIT</h2>
          <span className="text-[10px] font-bold bg-orange-500/15 border border-orange-500/30 text-orange-400 px-1.5 py-0.5 rounded-full">CS2</span>
        </div>
        <span className="text-xs text-slate-500">{teams.length} equipo{teams.length !== 1 ? 's' : ''}</span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
        {visible.map(team => (
          <a
            key={team.teamId}
            href={`https://www.faceit.com/en/teams/${team.teamId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 p-2 rounded-lg border border-slate-700/50 bg-slate-800/40 hover:border-orange-500/30 hover:bg-orange-500/5 transition-all group"
          >
            {team.avatar
              ? <img src={team.avatar} alt={team.name} className="w-7 h-7 rounded-md object-cover shrink-0 ring-1 ring-slate-600/40 group-hover:ring-orange-500/30 transition-all" />
              : <div className="w-7 h-7 rounded-md bg-slate-700 shrink-0 flex items-center justify-center text-[10px] font-black text-slate-400">
                  {team.name.slice(0, 2).toUpperCase()}
                </div>
            }
            <p className="text-xs font-semibold text-slate-200 truncate flex-1 group-hover:text-orange-200 transition-colors">{team.name}</p>
            <svg className="w-3 h-3 text-slate-400 group-hover:text-orange-400 shrink-0 transition-colors" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
              <polyline points="15 3 21 3 21 9"/>
              <line x1="10" y1="14" x2="21" y2="3"/>
            </svg>
          </a>
        ))}
      </div>
      {hasMore && (
        <button
          onClick={() => setShowAll(v => !v)}
          className="text-xs text-slate-500 hover:text-slate-300 transition-colors w-full text-center pt-0.5"
        >
          {showAll ? 'Ver menos ↑' : `Ver ${teams.length - LIMIT} más ↓`}
        </button>
      )}
    </div>
  )
}

// ── Map Stats Dashboard ───────────────────────────────────────────────────────

interface MapStat {
  map: string; matches: number; wins: number; losses: number; winRate: number
  avgKills: number; avgKd: number; avgHs: number; avgAdr: number
}

const MAP_DISPLAY: Record<string, string> = {
  mirage: 'Mirage', dust2: 'Dust 2', inferno: 'Inferno', nuke: 'Nuke',
  ancient: 'Ancient', anubis: 'Anubis', vertigo: 'Vertigo', overpass: 'Overpass',
  train: 'Train', cache: 'Cache', cobblestone: 'Cobblestone',
}

// Only maps that have a background image in public/maps/
const ACTIVE_MAPS = new Set(['mirage', 'dust2', 'inferno', 'nuke', 'ancient', 'anubis', 'vertigo', 'overpass', 'train', 'cache'])

// Per-map accent: [r, g, b] used for gradient tints + bar color
const MAP_ACCENT: Record<string, [number, number, number]> = {
  mirage:      [251, 191,  36],  // amber
  dust2:       [234, 179,   8],  // yellow
  inferno:     [249, 115,  22],  // orange
  nuke:        [ 59, 130, 246],  // blue
  ancient:     [ 16, 185, 129],  // emerald
  anubis:      [139,  92, 246],  // violet
  vertigo:     [ 6,  182, 212],  // cyan
  overpass:    [ 34, 197,  94],  // green
  train:       [148, 163, 184],  // slate
  cache:       [132, 204,  22],  // lime
  cobblestone: [180, 131,  70],  // stone
}

function wrTextColor(wr: number) {
  if (wr >= 60) return '#4ade80'
  if (wr >= 50) return '#00b4ff'
  if (wr >= 40) return '#facc15'
  return '#f87171'
}

// Returns a color class comparing a stat value against the cross-map average
function statColor(val: number, avg: number): string {
  if (avg === 0) return 'text-slate-200'
  const ratio = val / avg
  if (ratio >= 1.08) return 'text-emerald-400'
  if (ratio <= 0.92) return 'text-red-400'
  return 'text-slate-200'
}

// ── Map card (always fully expanded) ─────────────────────────────────────────

function MapCard({ m, isBestWr, isMostPlayed, isBestKd, avgKills, avgKd, avgHs, avgAdr }: {
  m: MapStat
  isBestWr: boolean
  isMostPlayed: boolean
  isBestKd: boolean
  avgKills: number
  avgKd: number
  avgHs: number
  avgAdr: number
}) {
  const accent = MAP_ACCENT[m.map] ?? [100, 116, 139]
  const [r, g, b] = accent
  const displayName = MAP_DISPLAY[m.map] ?? m.map.charAt(0).toUpperCase() + m.map.slice(1)

  const badges = [
    isBestWr     && { label: 'Top WR',     color: 'text-emerald-400/70 border-emerald-500/25' },
    isMostPlayed && { label: 'Most Played', color: 'text-sky-400/70 border-sky-500/25' },
    isBestKd     && { label: 'Best K/D',   color: 'text-violet-400/70 border-violet-500/25' },
  ].filter(Boolean) as { label: string; color: string }[]

  return (
    <div
      className="relative rounded-xl border overflow-hidden transition-all duration-300 hover:-translate-y-0.5"
      style={{
        borderColor: `rgba(${r},${g},${b},0.14)`,
        background: '#0b0f1a',
        boxShadow: '0 1px 8px rgba(0,0,0,0.45)',
      }}
      onMouseEnter={e => (e.currentTarget.style.boxShadow = `0 6px 22px rgba(0,0,0,0.55), 0 0 0 1px rgba(${r},${g},${b},0.10)`)}
      onMouseLeave={e => (e.currentTarget.style.boxShadow = '0 1px 8px rgba(0,0,0,0.45)')}
    >
      {/* Map background — more visible */}
      <div
        className="absolute inset-0 bg-cover bg-center scale-105"
        style={{ backgroundImage: `url(/maps/${m.map}.jpeg)`, opacity: 0.22, filter: 'blur(1px) saturate(0.6)' }}
      />
      <div
        className="absolute inset-0"
        style={{ background: `linear-gradient(160deg, rgba(${r},${g},${b},0.06) 0%, rgba(11,15,26,0.83) 50%)` }}
      />
      <div
        className="absolute top-0 left-0 right-0 h-px"
        style={{ background: `linear-gradient(90deg, transparent 5%, rgba(${r},${g},${b},0.30) 50%, transparent 95%)` }}
      />

      <div className="relative p-4 flex flex-col gap-3">
        {/* Map name + badges | WR% */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.10em] text-white leading-none">{displayName}</p>
            {badges.length > 0 && (
              <div className="flex items-center gap-1 mt-1.5 flex-wrap">
                {badges.map(b => (
                  <span key={b.label} className={`text-[8px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded border ${b.color}`}>
                    {b.label}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="shrink-0 text-right leading-none">
            <p className="text-[8px] text-slate-400 uppercase tracking-widest font-medium mb-1">WR</p>
            <p className="text-[18px] font-black tabular-nums text-white leading-none">{m.winRate}%</p>
          </div>
        </div>

        {/* Progress bar + W/L */}
        <div className="space-y-1.5">
          <div className="h-[3px] rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.08)' }}>
            <div
              className="h-full rounded-full transition-all duration-700 ease-out"
              style={{
                width: `${m.winRate}%`,
                background: `linear-gradient(90deg, rgba(${r},${g},${b},0.55) 0%, rgba(${r},${g},${b},0.90) 100%)`,
                boxShadow: `0 0 4px rgba(${r},${g},${b},0.25)`,
              }}
            />
          </div>
          <p className="text-center text-[10px] font-medium tabular-nums">
            <span className="text-emerald-400/70">{m.wins}W</span>
            <span className="mx-1.5 text-slate-600">•</span>
            <span className="text-red-400/60">{m.losses}L</span>
          </p>
        </div>

        {/* Stats — colored relative to cross-map averages */}
        <div className="grid grid-cols-4 border-t" style={{ borderColor: 'rgba(255,255,255,0.07)' }}>
          {[
            { label: 'Kills', value: Math.round(m.avgKills).toString(), color: statColor(m.avgKills, avgKills) },
            { label: 'K/D',   value: m.avgKd.toFixed(2),                color: statColor(m.avgKd,    avgKd)    },
            { label: 'HS%',   value: `${m.avgHs.toFixed(0)}%`,          color: statColor(m.avgHs,    avgHs)    },
            { label: 'ADR',   value: m.avgAdr.toFixed(0),               color: statColor(m.avgAdr,   avgAdr)   },
          ].map(({ label, value, color }, i, arr) => (
            <div
              key={label}
              className={`flex flex-col items-center py-2.5 gap-1 ${i < arr.length - 1 ? 'border-r' : ''}`}
              style={{ borderColor: 'rgba(255,255,255,0.07)' }}
            >
              <span className="text-[8px] text-slate-400 uppercase tracking-widest font-medium">{label}</span>
              <span className={`text-[13px] font-bold tabular-nums leading-none ${color}`}>{value}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

// ── Section wrapper ───────────────────────────────────────────────────────────

function MapStatsCard({ steamId }: { steamId: string }) {
  const [open, setOpen] = useState(true)

  const { data: maps = [], isLoading } = useQuery<MapStat[]>({
    queryKey: ['map-stats', steamId],
    queryFn: () => api.get(`/users/${steamId}/map-stats`).then(r => r.data),
    staleTime: 10 * 60 * 1000,
    enabled: open,
  })

  // Only show active maps (those with background images)
  const activeMaps = maps.filter(m => ACTIVE_MAPS.has(m.map))

  const bestWr     = activeMaps.length     ? [...activeMaps].sort((a, b) => b.winRate - a.winRate)[0] : null
  const worstWr    = activeMaps.length > 2 ? [...activeMaps].sort((a, b) => a.winRate - b.winRate)[0] : null
  const mostPlayed = activeMaps.length     ? [...activeMaps].sort((a, b) => b.matches  - a.matches)[0] : null
  const bestKd     = activeMaps.length     ? [...activeMaps].sort((a, b) => b.avgKd    - a.avgKd)[0]   : null
  const avgWr      = activeMaps.length     ? Math.round(activeMaps.reduce((s, m) => s + m.winRate, 0) / activeMaps.length) : null

  // Cross-map averages used to color-code individual stat cells
  const n = activeMaps.length || 1
  const avgKills = activeMaps.reduce((s, m) => s + m.avgKills, 0) / n
  const avgKd    = activeMaps.reduce((s, m) => s + m.avgKd,    0) / n
  const avgHs    = activeMaps.reduce((s, m) => s + m.avgHs,    0) / n
  const avgAdr   = activeMaps.reduce((s, m) => s + m.avgAdr,   0) / n

  return (
    <div className="card overflow-hidden">
      {/* ── Section header ── */}
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between gap-4 text-left group"
      >
        <div className="flex items-center gap-3 min-w-0 flex-1 flex-wrap">
          <div className="flex items-center gap-2 shrink-0">
            <svg className="w-3.5 h-3.5 text-slate-400 shrink-0" fill="currentColor" viewBox="0 0 16 16">
              <rect x="1" y="9" width="3" height="6" rx="0.75" />
              <rect x="6.5" y="5" width="3" height="10" rx="0.75" />
              <rect x="12" y="1" width="3" height="14" rx="0.75" />
            </svg>
            <h2 className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-200">Map Performance</h2>
            <span className="text-[9px] font-medium text-slate-500 uppercase tracking-widest">Last 100 matches</span>
          </div>
          {/* Inline summary — always visible */}
          {activeMaps.length > 0 && (
            <div className="flex items-center gap-2.5 text-[9px] font-medium">
              {bestWr && (
                <span className="flex items-center gap-1">
                  <span className="text-slate-600">Best</span>
                  <span className="text-emerald-400/80 tabular-nums">{MAP_DISPLAY[bestWr.map] ?? bestWr.map} {bestWr.winRate}%</span>
                </span>
              )}
              {worstWr && (
                <>
                  <span className="text-slate-700">·</span>
                  <span className="flex items-center gap-1">
                    <span className="text-slate-600">Worst</span>
                    <span className="text-red-400/70 tabular-nums">{MAP_DISPLAY[worstWr.map] ?? worstWr.map} {worstWr.winRate}%</span>
                  </span>
                </>
              )}
              {avgWr !== null && (
                <>
                  <span className="text-slate-700">·</span>
                  <span className="flex items-center gap-1">
                    <span className="text-slate-600">Avg WR</span>
                    <span className={`tabular-nums ${avgWr >= 50 ? 'text-slate-300' : 'text-slate-400'}`}>{avgWr}%</span>
                  </span>
                </>
              )}
            </div>
          )}
        </div>
        <svg
          className={`w-3.5 h-3.5 text-slate-500 group-hover:text-slate-300 transition-all duration-300 shrink-0 mt-0.5 ${open ? 'rotate-180' : ''}`}
          fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {/* ── Expanded grid ── */}
      {open && (
        <div className="mt-3 pt-3 border-t border-slate-800/60 space-y-3">
          {isLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {[...Array(6)].map((_, i) => (
                <div key={i} className="h-24 rounded-xl bg-slate-800/40 animate-pulse" />
              ))}
            </div>
          ) : activeMaps.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-6">Sin datos de mapas disponibles.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {activeMaps.map(m => (
                <MapCard
                  key={m.map}
                  m={m}
                  isBestWr={bestWr?.map === m.map}
                  isMostPlayed={mostPlayed?.map === m.map && activeMaps.length > 1}
                  isBestKd={bestKd?.map === m.map && activeMaps.length > 1}
                  avgKills={avgKills}
                  avgKd={avgKd}
                  avgHs={avgHs}
                  avgAdr={avgAdr}
                />
              ))}
            </div>
          )}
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
