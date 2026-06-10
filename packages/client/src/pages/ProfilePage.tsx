import React, { useState } from 'react'
import { RoleSelector, ROLE_META, ROLE_DESCRIPTIONS } from '../components/RoleOnboardingModal'
import { useParams, Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import axios from 'axios'
import { useAuth } from '../hooks/useAuth'
import { PLAYER_ROLES, ROLE_LABELS, ROLE_COLORS, type PlayerRole } from '@drxft/shared'
import { SteamLoginButton } from '../components/SteamLoginButton'
import { AiOutlineAim } from 'react-icons/ai'
import { PiStrategyBold } from 'react-icons/pi'
import { FaRunning, FaHandsHelping } from 'react-icons/fa'
import { BiSolidHide } from 'react-icons/bi'
import { FaCoins } from 'react-icons/fa6'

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

  return (
    <div className="space-y-6">
      {/* ── Hero: identity + stats merged ── */}
      {/* Admin-only: sync button above hero */}
      {me?.isAdmin && (
        <div className="flex justify-end -mb-2">
          <button
            onClick={() => forceSyncMutation.mutate()}
            disabled={forceSyncMutation.isPending}
            className="text-xs px-3 py-1.5 rounded-lg font-semibold transition-colors disabled:opacity-50 bg-brand-500/10 border border-brand-500/30 text-brand-400 hover:bg-brand-500/20"
          >
            {forceSyncMutation.isPending
              ? 'Sincronizando...'
              : forceSyncMutation.isSuccess
                ? `✓ Sincronizado`
                : '↻ Sync FACEIT'}
          </button>
        </div>
      )}

      <ProfileHero profile={profile} showCoins={isOwnProfile || !!me?.isAdmin} />

      {/* ── Trophy Cabinet ─────────────────────────────────────────── */}
      {profile.medals?.length > 0 && (
        <div className="relative overflow-hidden rounded-2xl border border-yellow-500/20"
          style={{ background: 'linear-gradient(135deg, #110d00 0%, #0a0800 50%, #040300 100%)' }}>

          {/* Atmosphere layers */}
          <div className="absolute inset-0 pointer-events-none select-none">
            <div style={{ position:'absolute', inset:0, background:'radial-gradient(ellipse 55% 120% at 8% 50%, rgba(212,175,55,0.10) 0%, transparent 60%)' }} />
            <div style={{ position:'absolute', inset:0, background:'radial-gradient(ellipse 30% 80% at 92% 50%, rgba(180,120,0,0.06) 0%, transparent 60%)' }} />
            {/* Top shimmer line */}
            <div style={{ position:'absolute', top:0, left:0, right:0, height:'1px', background:'linear-gradient(90deg, transparent 0%, rgba(212,175,55,0.25) 25%, rgba(234,179,8,0.55) 55%, rgba(212,175,55,0.25) 78%, transparent 100%)' }} />
            {/* Noise */}
            <div className="absolute inset-0 opacity-[0.025]"
              style={{ backgroundImage:'url("data:image/svg+xml,%3Csvg viewBox=\'0 0 200 200\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cfilter id=\'n\'%3E%3CfeTurbulence type=\'fractalNoise\' baseFrequency=\'0.85\' numOctaves=\'4\' stitchTiles=\'stitch\'/%3E%3C/filter%3E%3Crect width=\'100%25\' height=\'100%25\' filter=\'url(%23n)\'/%3E%3C/svg%3E")', backgroundSize:'140px' }} />
          </div>

          {/* Header */}
          <div className="relative px-6 pt-4 pb-3 flex items-center gap-3"
            style={{ borderBottom:'1px solid rgba(212,175,55,0.08)' }}>
            <span className="text-[9px] font-black uppercase tracking-[0.32em]" style={{ color:'#c9a227' }}>Vitrina de Trofeos</span>
            <span className="text-[9px] font-bold px-2 py-0.5 rounded-full"
              style={{ background:'rgba(212,175,55,0.10)', color:'rgba(212,175,55,0.55)', border:'1px solid rgba(212,175,55,0.18)' }}>
              {profile.medals.length}
            </span>
          </div>

          {/* Trophies — horizontal scroll on small screens */}
          <div className="relative px-6 py-6 flex gap-5 overflow-x-auto scrollbar-none">
            {profile.medals.map((medal: any) => {
              const isGold = medal.placement === 1
              const to = medal.source === 'LEADERBOARD' && medal.leaderboardId
                ? `/leaderboards/${medal.leaderboardId}`
                : `/tournaments/${medal.tournamentId}`
              return (
                <Link key={medal.id} to={to}
                  className="group relative flex-none flex flex-col items-center gap-2.5">

                  {/* Frame */}
                  <div className="relative w-36 h-36 rounded-2xl flex items-center justify-center border transition-all duration-300 group-hover:scale-[1.06]"
                    style={{
                      background: isGold
                        ? 'linear-gradient(160deg, rgba(212,175,55,0.14) 0%, rgba(140,90,0,0.10) 50%, rgba(0,0,0,0.35) 100%)'
                        : 'linear-gradient(160deg, rgba(71,85,105,0.18) 0%, rgba(15,23,42,0.55) 100%)',
                      borderColor: isGold ? 'rgba(212,175,55,0.45)' : 'rgba(71,85,105,0.40)',
                      boxShadow: isGold
                        ? '0 0 0 0 rgba(212,175,55,0), inset 0 1px 0 rgba(212,175,55,0.12)'
                        : 'inset 0 1px 0 rgba(255,255,255,0.04)',
                      transition: 'transform 0.3s ease, box-shadow 0.3s ease, border-color 0.3s ease',
                    }}
                    onMouseEnter={e => {
                      const el = e.currentTarget as HTMLElement
                      el.style.boxShadow = isGold
                        ? '0 0 32px rgba(212,175,55,0.35), 0 0 12px rgba(212,175,55,0.20), inset 0 1px 0 rgba(212,175,55,0.18)'
                        : '0 0 20px rgba(148,163,184,0.18), inset 0 1px 0 rgba(255,255,255,0.06)'
                      el.style.borderColor = isGold ? 'rgba(212,175,55,0.75)' : 'rgba(148,163,184,0.55)'
                    }}
                    onMouseLeave={e => {
                      const el = e.currentTarget as HTMLElement
                      el.style.boxShadow = isGold
                        ? '0 0 0 0 rgba(212,175,55,0), inset 0 1px 0 rgba(212,175,55,0.12)'
                        : 'inset 0 1px 0 rgba(255,255,255,0.04)'
                      el.style.borderColor = isGold ? 'rgba(212,175,55,0.45)' : 'rgba(71,85,105,0.40)'
                    }}
                  >
                    {/* Inner floor glow */}
                    {isGold && (
                      <div className="absolute bottom-0 left-1/2 -translate-x-1/2 pointer-events-none"
                        style={{ width:'80%', height:'30%', background:'radial-gradient(ellipse at bottom, rgba(180,120,0,0.22) 0%, transparent 70%)', filter:'blur(8px)' }} />
                    )}

                    {medal.trophyImageUrl ? (
                      <img src={medal.trophyImageUrl} alt={medal.tournamentName}
                        className="w-[116px] h-[116px] object-contain relative z-10"
                        style={{
                          filter: isGold
                            ? 'drop-shadow(0 0 18px rgba(212,175,55,0.65)) drop-shadow(0 4px 10px rgba(0,0,0,0.90))'
                            : 'drop-shadow(0 0 8px rgba(148,163,184,0.28)) drop-shadow(0 4px 8px rgba(0,0,0,0.80))',
                        }} />
                    ) : (
                      <span className="text-6xl relative z-10 select-none"
                        style={{ filter: isGold ? 'drop-shadow(0 0 12px rgba(212,175,55,0.6))' : undefined }}>
                        {isGold ? '🏆' : '🥈'}
                      </span>
                    )}

                    {/* Bottom accent stripe */}
                    <div className={`absolute bottom-0 left-0 right-0 h-[3px] rounded-b-2xl`}
                      style={{ background: isGold
                        ? 'linear-gradient(90deg, transparent 0%, rgba(212,175,55,0.5) 25%, rgba(234,179,8,0.90) 55%, rgba(212,175,55,0.5) 78%, transparent 100%)'
                        : 'linear-gradient(90deg, transparent, rgba(148,163,184,0.35) 50%, transparent)'
                      }} />

                    {/* Placement badge */}
                    <div className="absolute -top-2.5 -right-2.5 w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black z-20 shadow-lg"
                      style={{
                        background: isGold ? '#d4af37' : 'rgb(71,85,105)',
                        color: isGold ? '#1c1200' : '#e2e8f0',
                        border: isGold ? '1.5px solid rgba(255,220,100,0.7)' : '1.5px solid rgba(148,163,184,0.4)',
                        boxShadow: isGold ? '0 0 10px rgba(212,175,55,0.55)' : 'none',
                      }}>
                      {medal.placement}
                    </div>
                  </div>

                  {/* Tournament name */}
                  <span className="text-[10px] font-semibold text-center max-w-[144px] leading-snug line-clamp-2"
                    style={{ color: isGold ? 'rgba(253,230,138,0.65)' : 'rgba(148,163,184,0.55)' }}>
                    {medal.tournamentName}
                  </span>
                </Link>
              )
            })}
          </div>
        </div>
      )}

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

          {/* Steam Trade URL (own profile or admin viewing) */}
          {(isOwnProfile || me?.isAdmin) && (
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
                  {isOwnProfile && (
                    <button
                      onClick={() => setTradeUrlInput(profile.tradeUrl ?? '')}
                      className="btn-secondary text-xs py-1 px-3 shrink-0"
                    >
                      {profile.tradeUrl ? 'Editar' : 'Agregar'}
                    </button>
                  )}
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

// ── Profile hero (identity + stats merged) ───────────────────────────────────

function ProfileHero({ profile, showCoins }: { profile: any; showCoins?: boolean }) {
  const level   = profile.faceitLevel  as number | null
  const ranking = profile.faceitRanking as number | null
  const isElite = level === 10 && ranking != null && ranking > 0 && ranking <= 1000

  // Atmospheric theme based on FACEIT level
  const [r, g, b]: [number, number, number] = (() => {
    if (isElite)              return [212, 175,  55]   // gold
    if (level === 10)         return [255,  55,  55]   // red
    if (level === 9)          return [255,  70,  70]   // red
    if (level === 8)          return [255, 100,  10]   // orange
    if (level && level >= 4)  return [255, 200,   0]   // amber
    return                          [100, 116, 139]    // slate
  })()

  const badgeTextColor = (level ?? 0) >= 8 ? '#fff' : '#111'
  // Level badge always follows the real FACEIT level color (red for lvl 10, never gold)
  const badgeBg = level === 10 ? 'rgb(255,55,55)' : `rgb(${r},${g},${b})`

  return (
    <div className="relative overflow-hidden rounded-2xl" style={{ background: '#090d17' }}>
      <style>{`
        @keyframes heroBreathe {
          0%,100% { opacity: 0.55; transform: scale(1); }
          50%      { opacity: 0.80; transform: scale(1.08); }
        }
        .hero-breathe { animation: heroBreathe 7s ease-in-out infinite; }
      `}</style>

      {/* ── Background atmosphere ── */}
      <div
        className="hero-breathe absolute pointer-events-none"
        style={{
          top: '-50%', left: '-15%', width: '70%', height: '200%',
          background: `radial-gradient(ellipse, rgba(${r},${g},${b},0.09) 0%, transparent 65%)`,
        }}
      />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{ background: `radial-gradient(ellipse at 90% 0%, rgba(${r},${g},${b},0.05) 0%, transparent 55%)` }}
      />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{ background: 'linear-gradient(to bottom, transparent 55%, rgba(0,0,0,0.28) 100%)' }}
      />
      {/* Elite diagonal texture */}
      {isElite && (
        <div
          className="absolute inset-0 pointer-events-none opacity-[0.025]"
          style={{
            backgroundImage: 'repeating-linear-gradient(45deg,#d4af37 0,#d4af37 1px,transparent 0,transparent 16px)',
            backgroundSize: '16px 16px',
          }}
        />
      )}
      {/* Border + top hairline */}
      <div
        className="absolute inset-0 rounded-2xl border pointer-events-none"
        style={{ borderColor: `rgba(${r},${g},${b},0.15)` }}
      />
      <div
        className="absolute top-0 left-0 right-0 h-px pointer-events-none"
        style={{ background: `linear-gradient(90deg, transparent 0%, rgba(${r},${g},${b},0.55) 35%, rgba(${r},${g},${b},0.30) 65%, transparent 100%)` }}
      />

      {/* ── Content ── */}
      <div className="relative flex flex-col sm:flex-row gap-5 sm:gap-6 p-5 sm:p-6">

        {/* ══ LEFT: identity ══ */}
        <div className="flex items-start gap-4 flex-1 min-w-0">
          {/* Avatar with level ring + badge */}
          {profile.steamAvatar && (
            <div className="relative shrink-0">
              <img
                src={profile.steamAvatar}
                alt={profile.steamUsername}
                className="w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-full block"
                style={{
                  boxShadow: `0 0 0 2px rgba(${r},${g},${b},0.55), 0 0 0 5px rgba(${r},${g},${b},0.10), 0 8px 28px rgba(0,0,0,0.55)`,
                }}
              />
              {level && (
                <div
                  className="absolute -bottom-1 -right-1.5 w-[22px] h-[22px] rounded-full flex items-center justify-center text-[10px] font-black leading-none border-2"
                  style={{ background: badgeBg, borderColor: '#090d17', color: badgeTextColor }}
                >
                  {level}
                </div>
              )}
            </div>
          )}

          {/* Name + chips + links */}
          <div className="min-w-0 flex-1">
            <h1
              className="text-[22px] sm:text-[28px] font-black leading-none tracking-tight text-white truncate"
              style={{ textShadow: `0 2px 20px rgba(${r},${g},${b},0.22)` }}
            >
              {profile.steamUsername}
            </h1>
            {profile.faceitNickname && (
              <p className="text-[10px] text-slate-500 mt-0.5 font-medium tracking-wide">
                @{profile.faceitNickname}
              </p>
            )}

            {/* Identity chips */}
            <div className="flex items-center gap-1.5 mt-2 flex-wrap">
              {isElite && (
                <span
                  className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-[0.12em] px-2 py-0.5 rounded-full border"
                  style={{ background: 'rgba(212,175,55,0.10)', borderColor: 'rgba(212,175,55,0.35)', color: '#d4af37' }}
                >
                  ★ Top 1000
                </span>
              )}
              {level === 10 && !isElite && (
                <span
                  className="inline-flex items-center text-[9px] font-bold uppercase tracking-[0.12em] px-2 py-0.5 rounded-full border"
                  style={{ background: `rgba(${r},${g},${b},0.08)`, borderColor: `rgba(${r},${g},${b},0.28)`, color: `rgb(${r},${g},${b})` }}
                >
                  Level 10
                </span>
              )}
              {profile.primaryRole && (
                <span className={`text-[9px] px-2 py-0.5 rounded-full border font-bold uppercase tracking-wide ${ROLE_COLORS[profile.primaryRole as PlayerRole]}`}>
                  {ROLE_LABELS[profile.primaryRole as PlayerRole]}
                </span>
              )}
              {profile.secondaryRole && (
                <span className={`text-[9px] px-2 py-0.5 rounded-full border font-medium uppercase tracking-wide opacity-70 ${ROLE_COLORS[profile.secondaryRole as PlayerRole]}`}>
                  {ROLE_LABELS[profile.secondaryRole as PlayerRole]}
                </span>
              )}
              {profile.canOrganize && (
                <span className="text-[9px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border bg-brand-500/10 border-brand-500/30 text-brand-300">
                  Organizador
                </span>
              )}
              {showCoins && profile.coins != null && (
                <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border bg-amber-500/10 border-amber-500/30 text-amber-300">
                  <FaCoins className="w-2.5 h-2.5" />
                  {(profile.coins as number).toLocaleString()}
                </span>
              )}
            </div>

            {/* Platform links */}
            <div className="flex items-center gap-1.5 mt-2.5 flex-wrap">
              <a
                href={`https://steamcommunity.com/profiles/${profile.steamId}`}
                target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-[#1b2838] hover:bg-[#2a475e] border border-[#2a475e] text-[#c7d5e0] hover:text-white transition-colors"
              >
                <svg className="w-3 h-3" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M11.979 0C5.678 0 .511 4.86.022 11.037l6.432 2.658c.545-.371 1.203-.59 1.912-.59.063 0 .125.004.188.006l2.861-4.142V8.91c0-2.495 2.028-4.524 4.524-4.524 2.494 0 4.524 2.029 4.524 4.524s-2.03 4.525-4.524 4.525h-.105l-4.076 2.911c0 .052.004.105.004.159 0 1.875-1.515 3.396-3.39 3.396-1.635 0-3.016-1.173-3.331-2.727L.436 15.27C1.862 20.307 6.486 24 11.979 24c6.627 0 11.999-5.373 11.999-12S18.606 0 11.979 0zM7.54 18.21l-1.473-.61c.262.543.714.999 1.314 1.25 1.297.539 2.793-.076 3.332-1.375.263-.63.264-1.319.005-1.949s-.75-1.121-1.377-1.383c-.624-.26-1.29-.249-1.878-.03l1.523.63c.956.4 1.409 1.5 1.009 2.455-.397.957-1.497 1.41-2.454 1.012H7.54zm11.415-9.303c0-1.662-1.353-3.015-3.015-3.015-1.665 0-3.015 1.353-3.015 3.015 0 1.665 1.35 3.015 3.015 3.015 1.662 0 3.015-1.35 3.015-3.015zm-5.273-.005c0-1.252 1.013-2.266 2.265-2.266 1.249 0 2.266 1.014 2.266 2.266 0 1.251-1.017 2.265-2.266 2.265-1.252 0-2.265-1.014-2.265-2.265z"/>
                </svg>
                Steam
              </a>
              {profile.faceitNickname && (
                <a
                  href={`https://www.faceit.com/en/players/${profile.faceitNickname}`}
                  target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-[#ff5500]/10 hover:bg-[#ff5500]/20 border border-[#ff5500]/40 text-[#ff7733] hover:text-[#ff5500] transition-colors"
                >
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none">
                    <path d="M21 4.134c0-.143-.17-.18-.238-.071-2.177 3.553-3.436 5.563-4.525 7.429H3.174c-.17 0-.238.215-.102.287 5.41 2.153 13.233 5.42 17.622 7.214.102.036.306-.072.306-.144V4.134z" fill="currentColor"/>
                  </svg>
                  {profile.faceitNickname}
                </a>
              )}
            </div>
          </div>
        </div>

        {/* ══ RIGHT: competitive stats ══ */}
        <div className="flex flex-col justify-between gap-3 sm:items-end sm:shrink-0">
          {profile.faceitId ? (
            <>
              {/* ELO — dominant metric */}
              <div className="sm:text-right">
                <p
                  className="text-[9px] font-bold uppercase tracking-[0.16em] mb-0.5"
                  style={{ color: `rgba(${r},${g},${b},0.65)` }}
                >
                  ELO
                </p>
                <p
                  className="text-3xl sm:text-4xl font-black tabular-nums leading-none text-white"
                  style={{ textShadow: `0 0 24px rgba(${r},${g},${b},0.35)` }}
                >
                  {profile.faceitElo?.toLocaleString() ?? '—'}
                </p>
                {ranking != null && ranking > 0 && (
                  <p
                    className="text-[10px] font-semibold tabular-nums mt-1"
                    style={{ color: isElite ? '#d4af37' : `rgba(${r},${g},${b},0.75)` }}
                  >
                    #{ranking.toLocaleString()} SA
                  </p>
                )}
              </div>

              {/* Secondary stats strip */}
              <div
                className="flex rounded-lg overflow-hidden border"
                style={{ borderColor: 'rgba(255,255,255,0.07)', background: 'rgba(0,0,0,0.30)' }}
              >
                {[
                  { label: 'Kills',   value: profile.avgKills != null ? String(Math.round(Number(profile.avgKills))) : '—' },
                  { label: 'K/D',     value: profile.kd?.toFixed(2) ?? '—' },
                  { label: 'Winrate', value: profile.winRate ? `${profile.winRate}%` : '—' },
                  { label: 'HS%',     value: profile.hsPercent ? `${Number(profile.hsPercent).toFixed(0)}%` : '—' },
                  { label: 'ADR',     value: profile.adr?.toFixed(0) ?? '—' },
                ].map(({ label, value }, i, arr) => (
                  <div
                    key={label}
                    className="flex flex-col items-center px-3 py-2"
                    style={{ borderRight: i < arr.length - 1 ? '1px solid rgba(255,255,255,0.07)' : 'none' }}
                  >
                    <span className="text-[8px] text-slate-500 uppercase tracking-widest font-medium">{label}</span>
                    <span className="text-[13px] font-bold text-slate-200 tabular-nums leading-none mt-0.5">{value}</span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div>
              <p className="text-sm text-slate-500">Sin cuenta FACEIT vinculada.</p>
            </div>
          )}
        </div>
      </div>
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
            <span className="mx-1.5 text-slate-400">•</span>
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
        <div className="flex items-center gap-2">
          <svg className="w-3.5 h-3.5 text-slate-400 shrink-0" fill="currentColor" viewBox="0 0 16 16">
            <rect x="1" y="9" width="3" height="6" rx="0.75" />
            <rect x="6.5" y="5" width="3" height="10" rx="0.75" />
            <rect x="12" y="1" width="3" height="14" rx="0.75" />
          </svg>
          <h2 className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-200">Map Performance</h2>
          <span className="text-[9px] font-medium text-slate-500 uppercase tracking-widest">Last 100 matches</span>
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

