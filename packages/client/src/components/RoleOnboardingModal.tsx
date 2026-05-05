import React, { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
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

export const ROLE_DESCRIPTIONS: Record<PlayerRole, string> = {
  IGL:     'Líder táctico. Da las órdenes y toma decisiones en tiempo real.',
  AWPER:   'Especialista en sniper. Domina posiciones clave y rompe economías.',
  ENTRY:   'Abre sitios. El primero en entrar — agresivo y arriesgado.',
  LURKER:  'Opera solo. Corta rotaciones y presiona desde flancos inesperados.',
  SUPPORT: 'Asistente del equipo. Flashes, smokes y apoyo constante.',
}

export const ROLE_META: Record<PlayerRole, {
  glow: string
  border: string
  tint: string
  iconBg: string
  badge: string
  image: string | null
}> = {
  IGL:     { glow: 'rgba(168,85,247,0.55)',  border: 'border-purple-400', tint: 'bg-purple-50 dark:bg-purple-950/50',  iconBg: 'bg-purple-100 dark:bg-purple-900/60 text-purple-500 dark:text-purple-400', badge: 'bg-purple-500/20 text-purple-700 dark:text-purple-300', image: '/images/roles/igl.jpg' },
  AWPER:   { glow: 'rgba(59,130,246,0.55)',  border: 'border-blue-400',   tint: 'bg-blue-50 dark:bg-blue-950/50',      iconBg: 'bg-blue-100 dark:bg-blue-900/60 text-blue-500 dark:text-blue-400',       badge: 'bg-blue-500/20 text-blue-700 dark:text-blue-300',     image: '/images/roles/awper.jpg' },
  ENTRY:   { glow: 'rgba(239,68,68,0.55)',   border: 'border-red-400',    tint: 'bg-red-50 dark:bg-red-950/50',        iconBg: 'bg-red-100 dark:bg-red-900/60 text-red-500 dark:text-red-400',           badge: 'bg-red-500/20 text-red-700 dark:text-red-300',        image: '/images/roles/entry.jpg' },
  LURKER:  { glow: 'rgba(234,179,8,0.55)',   border: 'border-yellow-400', tint: 'bg-yellow-50 dark:bg-yellow-950/50',   iconBg: 'bg-yellow-100 dark:bg-yellow-900/60 text-yellow-500 dark:text-yellow-400', badge: 'bg-yellow-500/20 text-yellow-700 dark:text-yellow-300', image: '/images/roles/lurker.jpg' },
  SUPPORT: { glow: 'rgba(34,197,94,0.55)',   border: 'border-green-400',  tint: 'bg-green-50 dark:bg-green-950/50',    iconBg: 'bg-green-100 dark:bg-green-900/60 text-green-500 dark:text-green-400',    badge: 'bg-green-500/20 text-green-700 dark:text-green-300',  image: '/images/roles/support.jpg' },
}

// ── Shared RoleSelector ───────────────────────────────────────────────────────
// Reusable role-card grid + save button. Used inline in ProfilePage and inside
// the first-time onboarding modal.

export function RoleSelector({ onSaved, forceShowSave }: { onSaved?: () => void; forceShowSave?: boolean }) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [primary, setPrimary]     = useState<PlayerRole | null>((user?.primaryRole as PlayerRole) ?? null)
  const [secondary, setSecondary] = useState<PlayerRole | null>((user?.secondaryRole as PlayerRole) ?? null)

  const saveMutation = useMutation({
    mutationFn: () => api.put('/users/me', { primaryRole: primary, secondaryRole: secondary }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['me'] })
      queryClient.invalidateQueries({ queryKey: ['profile'] })
      onSaved?.()
    },
  })

  const handleClick = (role: PlayerRole) => {
    const isPrimaryRole   = primary === role
    const isSecondaryRole = secondary === role
    if (isPrimaryRole)        { setPrimary(null) }
    else if (isSecondaryRole) { setSecondary(null); setPrimary(role) }
    else if (!primary)        { setPrimary(role) }
    else if (!secondary)      { setSecondary(role) }
    else                      { setPrimary(role) }
  }

  const hasChanges =
    primary !== ((user?.primaryRole as PlayerRole) ?? null) ||
    secondary !== ((user?.secondaryRole as PlayerRole) ?? null)

  return (
    <div className="space-y-4">
      {/* Selection hint */}
      <div className="flex items-center gap-3 text-xs text-gray-500 dark:text-slate-400">
        <span className="flex items-center gap-1">
          <span className="inline-block w-2.5 h-2.5 rounded-full bg-brand-500" />
          1er click → <strong className="text-gray-700 dark:text-slate-300">Primario</strong>
        </span>
        <span className="text-gray-300 dark:text-slate-600">·</span>
        <span className="flex items-center gap-1">
          <span className="inline-block w-2.5 h-2.5 rounded-full bg-brand-300/60" />
          2do click → <strong className="text-gray-700 dark:text-slate-300">Secundario</strong>
        </span>
        <span className="text-gray-300 dark:text-slate-600">·</span>
        <span>Click en uno seleccionado para deseleccionarlo</span>
      </div>
      {/* Cards grid */}
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
        {PLAYER_ROLES.map(role => {
          const isSelected = primary === role || secondary === role
          const isPrimaryRole = primary === role
          const meta = ROLE_META[role]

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
              {meta.image && (
                <img
                  src={meta.image}
                  alt=""
                  aria-hidden
                  className="role-bg-image absolute inset-0 w-full h-full object-cover object-top rounded-[14px] pointer-events-none"
                />
              )}
              <div
                className="role-bg-overlay absolute inset-0 rounded-[14px] pointer-events-none"
                style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.55) 45%, rgba(0,0,0,0.1) 100%)' }}
              />
              {isSelected && (
                <div className={`role-selected-tint absolute inset-0 rounded-[14px] pointer-events-none ${meta.tint}`} style={{ opacity: 0.6 }} />
              )}
              <div
                className="role-glow absolute inset-0 rounded-[14px] pointer-events-none opacity-0"
                style={{ boxShadow: `inset 0 0 28px 6px ${meta.glow}` }}
              />
              <div className="relative z-10 space-y-1 pb-1">
                <p className="role-label text-sm font-bold text-gray-800 dark:text-slate-200 transition-colors duration-300">
                  {ROLE_LABELS[role]}
                </p>
                <p className="role-desc text-[10px] text-gray-400 dark:text-slate-500 leading-snug transition-colors duration-300">
                  {ROLE_DESCRIPTIONS[role]}
                </p>
                {isSelected && (
                  <span className={`inline-block text-[9px] font-bold px-2 py-0.5 rounded-full tracking-wider mt-1 ${meta.badge}`}>
                    {isPrimaryRole ? 'PRIMARIO' : 'SECUNDARIO'}
                  </span>
                )}
              </div>
            </button>
          )
        })}
      </div>

      {saveMutation.isError && (
        <p className="text-xs text-red-500">{(saveMutation.error as any)?.response?.data?.error ?? 'Error al guardar'}</p>
      )}

      {saveMutation.isSuccess && !hasChanges && (
        <p className="text-xs text-green-500">✓ Roles guardados</p>
      )}

      {(hasChanges || forceShowSave) && (
        <button
          onClick={() => saveMutation.mutate()}
          disabled={!primary || saveMutation.isPending}
          className="btn-primary w-full py-3 text-base disabled:opacity-50"
        >
          {saveMutation.isPending ? 'Guardando...' : 'Confirmar roles'}
        </button>
      )}
    </div>
  )
}

// ── First-time onboarding modal (wraps RoleSelector) ─────────────────────────

export function RoleOnboardingModal({ onClose }: { onClose?: () => void } = {}) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto">
        <div className="p-6 space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-gray-900 dark:text-slate-100">¿Cuál es tu rol?</h2>
              <p className="text-sm text-gray-500 dark:text-slate-400 mt-1">
                Elegí <span className="font-semibold text-gray-700 dark:text-slate-300">hasta 2 roles</span>: el primero que clickeás es tu <span className="font-semibold text-gray-700 dark:text-slate-300">rol primario</span>, el segundo tu <span className="font-semibold text-gray-700 dark:text-slate-300">secundario</span>. Ayuda a armar equipos balanceados. Podés cambiarlo cuando quieras desde tu perfil.
              </p>
            </div>
            {onClose && (
              <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-slate-200 text-2xl leading-none shrink-0 transition-colors">×</button>
            )}
          </div>
          <RoleSelector onSaved={onClose} forceShowSave />
        </div>
      </div>
    </div>
  )
}
