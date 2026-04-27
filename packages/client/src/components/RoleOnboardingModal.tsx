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
              const isSelected = primary === role || secondary === role
              const isPrimary  = primary === role
              const meta       = ROLE_META[role]

              return (
                <button
                  key={role}
                  type="button"
                  onClick={() => handleClick(role)}
                  className={`role-card flex flex-col justify-end text-center rounded-2xl border-2 cursor-pointer select-none min-h-[200px] p-3
                    ${isSelected ? 'role-selected' : ''}
                    ${isSelected
                      ? `${meta.border} ${meta.tint} ring-2 ring-offset-0`
                      : 'border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 hover:border-gray-300 dark:hover:border-slate-500'
                    }`}
                  style={isSelected ? { boxShadow: `0 0 20px 2px ${meta.glow}, 0 4px 24px rgba(0,0,0,0.2)` } : undefined}
                >
                  {/* Full-bleed background image — fades in on hover */}
                  {meta.image && (
                    <img
                      src={meta.image}
                      alt=""
                      aria-hidden
                      className="role-bg-image absolute inset-0 w-full h-full object-cover object-top rounded-[14px] pointer-events-none"
                    />
                  )}

                  {/* Dark gradient overlay — fades in with image */}
                  <div
                    className="role-bg-overlay absolute inset-0 rounded-[14px] pointer-events-none"
                    style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.55) 45%, rgba(0,0,0,0.1) 100%)' }}
                  />

                  {/* Selected color tint (hidden when image is showing) */}
                  {isSelected && (
                    <div className={`role-selected-tint absolute inset-0 rounded-[14px] pointer-events-none ${meta.tint}`} style={{ opacity: 0.6 }} />
                  )}

                  {/* Glow halo */}
                  <div
                    className="role-glow absolute inset-0 rounded-[14px] pointer-events-none opacity-0"
                    style={{ boxShadow: `inset 0 0 28px 6px ${meta.glow}` }}
                  />

                  {/* Content — pinned to bottom */}
                  <div className="relative z-10 space-y-1 pb-1">
                    <p className="role-label text-sm font-bold text-gray-800 dark:text-slate-200 transition-colors duration-300">
                      {ROLE_LABELS[role]}
                    </p>
                    <p className="role-desc text-[10px] text-gray-400 dark:text-slate-500 leading-snug transition-colors duration-300">
                      {ROLE_DESCRIPTIONS[role]}
                    </p>
                    {isSelected && (
                      <span className={`inline-block text-[9px] font-bold px-2 py-0.5 rounded-full tracking-wider mt-1 ${meta.badge}`}>
                        {isPrimary ? 'PRIMARIO' : 'SECUNDARIO'}
                      </span>
                    )}
                  </div>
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
