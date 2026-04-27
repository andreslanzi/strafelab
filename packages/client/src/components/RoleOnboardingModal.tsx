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

const ROLE_COLORS_BG: Record<PlayerRole, string> = {
  IGL:     'border-purple-400/50 text-purple-600 dark:text-purple-300 bg-purple-50 dark:bg-purple-900/30 ring-purple-400/30',
  AWPER:   'border-blue-400/50 text-blue-600 dark:text-blue-300 bg-blue-50 dark:bg-blue-900/30 ring-blue-400/30',
  ENTRY:   'border-red-400/50 text-red-600 dark:text-red-300 bg-red-50 dark:bg-red-900/30 ring-red-400/30',
  LURKER:  'border-slate-400/50 text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-700/40 ring-slate-400/30',
  SUPPORT: 'border-green-400/50 text-green-600 dark:text-green-300 bg-green-50 dark:bg-green-900/30 ring-green-400/30',
}

const ROLE_ICON_BG: Record<PlayerRole, string> = {
  IGL:     'bg-purple-100 dark:bg-purple-900/50 text-purple-500 dark:text-purple-400',
  AWPER:   'bg-blue-100 dark:bg-blue-900/50 text-blue-500 dark:text-blue-400',
  ENTRY:   'bg-red-100 dark:bg-red-900/50 text-red-500 dark:text-red-400',
  LURKER:  'bg-slate-100 dark:bg-slate-700/70 text-slate-500 dark:text-slate-400',
  SUPPORT: 'bg-green-100 dark:bg-green-900/50 text-green-500 dark:text-green-400',
}

// ── Component ─────────────────────────────────────────────────────────────────

export function RoleOnboardingModal({ onClose }: { onClose?: () => void } = {}) {
  const queryClient = useQueryClient()
  const [primary, setPrimary] = useState<PlayerRole | null>(null)
  const [secondary, setSecondary] = useState<PlayerRole | null>(null)

  const saveMutation = useMutation({
    mutationFn: () => api.put('/users/me', { primaryRole: primary, secondaryRole: secondary }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['me'] })
      queryClient.invalidateQueries({ queryKey: ['profile'] })
      onClose?.()
    },
  })

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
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
              <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-slate-200 text-2xl leading-none shrink-0">×</button>
            )}
          </div>

          {/* Role cards grid */}
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            {PLAYER_ROLES.map(role => {
              const isPrimary = primary === role
              const isSecondary = secondary === role

              const handleClick = () => {
                if (isPrimary) {
                  setPrimary(null)
                } else if (isSecondary) {
                  setSecondary(null)
                  setPrimary(role)
                } else if (!primary) {
                  setPrimary(role)
                } else if (!secondary) {
                  setSecondary(role)
                } else {
                  // Both taken — replace primary
                  setPrimary(role)
                }
              }

              return (
                <button
                  key={role}
                  type="button"
                  onClick={handleClick}
                  className={`flex flex-col items-center text-center gap-2 p-4 rounded-xl border-2 transition-all duration-150 cursor-pointer
                    ${isPrimary
                      ? `${ROLE_COLORS_BG[role]} ring-2`
                      : isSecondary
                        ? 'border-gray-300 dark:border-slate-600 bg-gray-50 dark:bg-slate-800/40 ring-1 ring-gray-300/50 dark:ring-slate-500/30'
                        : 'border-gray-200 dark:border-slate-700 hover:border-gray-300 dark:hover:border-slate-500 bg-white dark:bg-transparent'
                    }`}
                >
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center text-xl ${
                    isPrimary ? ROLE_ICON_BG[role] : 'bg-gray-100 dark:bg-slate-800 text-gray-400 dark:text-slate-500'
                  }`}>
                    {ROLE_ICONS[role]}
                  </div>
                  <div>
                    <p className={`text-sm font-bold ${isPrimary ? '' : 'text-gray-700 dark:text-slate-300'}`}>
                      {ROLE_LABELS[role]}
                    </p>
                    <p className="text-[11px] text-gray-400 dark:text-slate-500 leading-tight mt-0.5">
                      {ROLE_DESCRIPTIONS[role]}
                    </p>
                  </div>
                  {(isPrimary || isSecondary) && (
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      isPrimary
                        ? 'bg-gray-900/10 dark:bg-white/10'
                        : 'bg-gray-200 dark:bg-slate-700 text-gray-500 dark:text-slate-400'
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
              <span className="font-semibold text-gray-700 dark:text-slate-300">Primario:</span>
              {primary
                ? <span className="flex items-center gap-1.5 font-bold text-gray-900 dark:text-slate-100">
                    <span className="text-base">{ROLE_ICONS[primary]}</span> {ROLE_LABELS[primary]}
                  </span>
                : <span className="italic opacity-60">sin seleccionar — obligatorio</span>
              }
            </div>
            <div className="flex items-center gap-2 flex-1">
              <span className="font-semibold text-gray-700 dark:text-slate-300">Secundario:</span>
              {secondary
                ? <span className="flex items-center gap-1.5 font-bold text-gray-900 dark:text-slate-100">
                    <span className="text-base">{ROLE_ICONS[secondary]}</span> {ROLE_LABELS[secondary]}
                  </span>
                : <span className="italic opacity-40">sin seleccionar — opcional</span>
              }
            </div>
          </div>

          <p className="text-xs text-gray-400 dark:text-slate-500">
            Primer click → rol primario · Segundo click en otro rol → secundario · Click en el mismo → deseleccionar.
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
