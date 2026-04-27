import React, { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { PLAYER_ROLES, ROLE_LABELS, type PlayerRole } from '@drxft/shared'
import { AiOutlineAim } from 'react-icons/ai'
import { PiStrategyBold } from 'react-icons/pi'
import { FaRunning, FaHandsHelping } from 'react-icons/fa'
import { BiSolidHide } from 'react-icons/bi'

// ── Role metadata ─────────────────────────────────────────────────────────────

const ROLE_ICONS: Record<PlayerRole, React.ReactNode> = {
  AWPER:   <AiOutlineAim />,
  IGL:     <PiStrategyBold />,
  ENTRY:   <FaRunning />,
  LURKER:  <BiSolidHide />,
  SUPPORT: <FaHandsHelping />,
}

const ROLE_DESCRIPTIONS: Record<PlayerRole, string> = {
  IGL:     'Líder táctico. Da las órdenes y toma decisiones en tiempo real.',
  AWPER:   'Especialista en sniper. Domina posiciones clave y rompe economías.',
  ENTRY:   'Abre sitios. El primero en entrar — agresivo y arriesgado.',
  LURKER:  'Opera solo. Corta rotaciones y presiona desde flancos inesperados.',
  SUPPORT: 'Asistente del equipo. Flashes, smokes y apoyo constante.',
}

// Per-role color tokens used for glow, border and tint
const ROLE_META: Record<PlayerRole, {
  glow: string        // box-shadow color (rgba)
  border: string      // selected border class
  tint: string        // selected bg tint class
  iconBg: string      // icon circle bg class
  badge: string       // primary badge class
  // Path to optional background image — put files in /public/images/roles/
  image: string | null
}> = {
  IGL:     { glow: 'rgba(168,85,247,0.55)',  border: 'border-purple-400', tint: 'bg-purple-50 dark:bg-purple-950/50',  iconBg: 'bg-purple-100 dark:bg-purple-900/60 text-purple-500 dark:text-purple-400', badge: 'bg-purple-500/20 text-purple-700 dark:text-purple-300', image: '/images/roles/igl.jpg' },
  AWPER:   { glow: 'rgba(59,130,246,0.55)',  border: 'border-blue-400',   tint: 'bg-blue-50 dark:bg-blue-950/50',      iconBg: 'bg-blue-100 dark:bg-blue-900/60 text-blue-500 dark:text-blue-400',       badge: 'bg-blue-500/20 text-blue-700 dark:text-blue-300',     image: '/images/roles/awper.jpg' },
  ENTRY:   { glow: 'rgba(239,68,68,0.55)',   border: 'border-red-400',    tint: 'bg-red-50 dark:bg-red-950/50',        iconBg: 'bg-red-100 dark:bg-red-900/60 text-red-500 dark:text-red-400',           badge: 'bg-red-500/20 text-red-700 dark:text-red-300',        image: '/images/roles/entry.jpg' },
  LURKER:  { glow: 'rgba(100,116,139,0.55)', border: 'border-slate-400',  tint: 'bg-slate-100 dark:bg-slate-800/60',   iconBg: 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400',       badge: 'bg-slate-500/20 text-slate-700 dark:text-slate-300',  image: '/images/roles/lurker.jpg' },
  SUPPORT: { glow: 'rgba(34,197,94,0.55)',   border: 'border-green-400',  tint: 'bg-green-50 dark:bg-green-950/50',    iconBg: 'bg-green-100 dark:bg-green-900/60 text-green-500 dark:text-green-400',    badge: 'bg-green-500/20 text-green-700 dark:text-green-300',  image: '/images/roles/support.jpg' },
}

// ── Component ─────────────────────────────────────────────────────────────────

export function RoleOnboardingModal({ onClose }: { onClose?: () => void } = {}) {
  const queryClient = useQueryClient()
  const [primary, setPrimary]     = useState<PlayerRole | null>(null)
  const [secondary, setSecondary] = useState<PlayerRole | null>(null)

  const saveMutation = useMutation({
    mutationFn: () => api.put('/users/me', { primaryRole: primary, secondaryRole: secondary }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['me'] })
      queryClient.invalidateQueries({ queryKey: ['profile'] })
      onClose?.()
    },
  })

  const handleClick = (role: PlayerRole) => {
    const isPrimary   = primary === role
    const isSecondary = secondary === role
    if (isPrimary)        { setPrimary(null) }
    else if (isSecondary) { setSecondary(null); setPrimary(role) }
    else if (!primary)    { setPrimary(role) }
    else if (!secondary)  { setSecondary(role) }
    else                  { setPrimary(role) }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto">
        <div className="p-6 space-y-6">

          {/* Header */}
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-gray-900 dark:text-slate-100">¿Cuál es tu rol?</h2>
              <p className="text-sm text-gray-500 dark:text-slate-400 mt-1">
                Elegí tu rol principal para armar equipos balanceados. Podés cambiarlo cuando quieras desde tu perfil.
              </p>
            </div>
            {onClose && (
              <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-slate-200 text-2xl leading-none shrink-0 transition-colors">×</button>
            )}
          </div>

          {/* Role cards */}
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            {PLAYER_ROLES.map(role => {
              const isPrimary   = primary === role
              const isSecondary = secondary === role
              const meta        = ROLE_META[role]

              return (
                <button
                  key={role}
                  type="button"
                  onClick={() => handleClick(role)}
                  className={`role-card flex flex-col items-center text-center gap-3 p-4 rounded-2xl border-2 cursor-pointer select-none
                    ${isPrimary
                      ? `${meta.border} ${meta.tint} ring-2 ring-offset-0`
                      : isSecondary
                        ? 'border-gray-300 dark:border-slate-600 bg-gray-50 dark:bg-slate-800/50 ring-1 ring-gray-300/40 dark:ring-slate-500/30'
                        : 'border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 hover:border-gray-300 dark:hover:border-slate-500'
                    }`}
                  style={isPrimary ? { boxShadow: `0 0 18px 2px ${meta.glow}, 0 4px 24px rgba(0,0,0,0.15)` } : undefined}
                >
                  {/* Background image (optional) */}
                  {meta.image && (
                    <div
                      className="absolute inset-0 rounded-2xl bg-cover bg-center opacity-10 pointer-events-none"
                      style={{ backgroundImage: `url(${meta.image})` }}
                    />
                  )}

                  {/* Glow halo (visible on hover via CSS animation) */}
                  <div
                    className="role-glow absolute inset-0 rounded-2xl pointer-events-none opacity-0"
                    style={{ boxShadow: `inset 0 0 24px 4px ${meta.glow}` }}
                  />

                  {/* Image or icon fallback */}
                  {meta.image ? (
                    <div className="role-icon relative z-10 w-full h-28 rounded-xl overflow-hidden">
                      <img
                        src={meta.image}
                        alt={ROLE_LABELS[role]}
                        className="w-full h-full object-cover object-top transition-transform duration-300 group-hover:scale-105"
                      />
                      {isPrimary && (
                        <div className="absolute inset-0 rounded-xl ring-2 ring-inset" style={{ boxShadow: `inset 0 0 0 2px ${meta.glow}` }} />
                      )}
                    </div>
                  ) : (
                    <div className={`role-icon relative z-10 w-12 h-12 rounded-full flex items-center justify-center text-2xl transition-all duration-200 ${
                      isPrimary ? meta.iconBg : 'bg-gray-100 dark:bg-slate-800 text-gray-400 dark:text-slate-500'
                    }`}>
                      {ROLE_ICONS[role]}
                    </div>
                  )}

                  {/* Text */}
                  <div className="relative z-10 space-y-1">
                    <p className={`text-sm font-bold ${isPrimary ? '' : 'text-gray-700 dark:text-slate-300'}`}>
                      {ROLE_LABELS[role]}
                    </p>
                    <p className="text-[11px] text-gray-400 dark:text-slate-500 leading-snug">
                      {ROLE_DESCRIPTIONS[role]}
                    </p>
                  </div>

                  {/* Badge */}
                  {(isPrimary || isSecondary) && (
                    <span className={`relative z-10 text-[9px] font-bold px-2 py-0.5 rounded-full tracking-wider ${
                      isPrimary ? meta.badge : 'bg-gray-200 dark:bg-slate-700 text-gray-500 dark:text-slate-400'
                    }`}>
                      {isPrimary ? 'PRIMARIO' : 'SECUNDARIO'}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          {/* Selection summary */}
          <div className="flex flex-col sm:flex-row gap-3 text-sm text-gray-500 dark:text-slate-400 bg-gray-50 dark:bg-slate-800/40 rounded-xl px-4 py-3">
            <div className="flex items-center gap-2 flex-1">
              <span className="font-semibold text-gray-700 dark:text-slate-300 shrink-0">Primario:</span>
              {primary
                ? <span className="flex items-center gap-1.5 font-bold text-gray-900 dark:text-slate-100">
                    <span>{ROLE_ICONS[primary]}</span>{ROLE_LABELS[primary]}
                  </span>
                : <span className="italic opacity-50">sin seleccionar — obligatorio</span>
              }
            </div>
            <div className="flex items-center gap-2 flex-1">
              <span className="font-semibold text-gray-700 dark:text-slate-300 shrink-0">Secundario:</span>
              {secondary
                ? <span className="flex items-center gap-1.5 font-bold text-gray-900 dark:text-slate-100">
                    <span>{ROLE_ICONS[secondary]}</span>{ROLE_LABELS[secondary]}
                  </span>
                : <span className="italic opacity-40">sin seleccionar — opcional</span>
              }
            </div>
          </div>

          <p className="text-xs text-gray-400 dark:text-slate-500">
            1° click → primario · 2° click en otro → secundario · mismo click → deseleccionar.
          </p>

          {saveMutation.isError && (
            <p className="text-xs text-red-500">{(saveMutation.error as any)?.response?.data?.error ?? 'Error al guardar'}</p>
          )}

          <button
            onClick={() => saveMutation.mutate()}
            disabled={!primary || saveMutation.isPending}
            className="btn-primary w-full py-3 text-base disabled:opacity-50"
          >
            {saveMutation.isPending ? 'Guardando...' : 'Confirmar roles'}
          </button>
        </div>
      </div>
    </div>
  )
}
