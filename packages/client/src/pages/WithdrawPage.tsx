import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
// useQuery is used for the withdrawal history below
import { useAuth } from '../hooks/useAuth'
import { FaCoins } from 'react-icons/fa6'
import { SteamLoginButton } from '../components/SteamLoginButton'

// Extend the user type locally to include withdrawal fields returned by /auth/me
type UserWithWithdrawal = {
  coins?: number
  withdrawalCbu?: string | null
  withdrawalAlias?: string | null
}

const WITHDRAWAL_FEE_RATE = 0.10 // 10%
const MIN_WITHDRAWAL = 5000

interface WithdrawHistory {
  id: string
  reference: string
  amountCoins: number
  amountARS: number
  feeCoins: number
  cbu: string
  alias: string | null
  holderName: string
  status: 'PENDING' | 'APPROVED' | 'REJECTED'
  createdAt: string
  completedAt: string | null
}

const STATUS_LABEL: Record<string, { label: string; color: string }> = {
  PENDING:  { label: 'Pendiente',  color: 'text-yellow-400 bg-yellow-500/10 border-yellow-500/25' },
  APPROVED: { label: 'Aprobado',   color: 'text-green-400  bg-green-500/10  border-green-500/25'  },
  REJECTED: { label: 'Rechazado',  color: 'text-red-400    bg-red-500/10    border-red-500/25'    },
}

export function WithdrawPage() {
  const { user: rawUser } = useAuth()
  const user = rawUser as (typeof rawUser & UserWithWithdrawal) | null

  const [amountRaw, setAmountRaw] = useState(String(MIN_WITHDRAWAL))
  const [cbu, setCbu] = useState('')
  const [alias, setAlias] = useState('')
  const [holderName, setHolderName] = useState('')
  const [showHistory, setShowHistory] = useState(false)
  const [result, setResult] = useState<{ reference: string; amountARS: number; feeCoins: number } | null>(null)

  // Pre-fill saved CBU/alias from user profile (returned by /auth/me)
  useEffect(() => {
    if (user?.withdrawalCbu) setCbu(user.withdrawalCbu)
    if (user?.withdrawalAlias) setAlias(user.withdrawalAlias)
  }, [user?.withdrawalCbu, user?.withdrawalAlias])

  const amountCoins = Number(amountRaw) || 0
  const feeCoins = Math.round(amountCoins * WITHDRAWAL_FEE_RATE)
  const amountARS = amountCoins - feeCoins
  const amountValid = amountCoins >= MIN_WITHDRAWAL && amountCoins <= (user?.coins ?? 0)
  const cbuValid = /^\d{22}$/.test(cbu.trim())
  const formValid = amountValid && cbuValid && holderName.trim().length >= 2

  const { data: history = [], refetch: refetchHistory } = useQuery<WithdrawHistory[]>({
    queryKey: ['withdrawal-history'],
    queryFn: () => api.get('/withdrawals/my-history').then(r => r.data),
    enabled: showHistory,
  })

  const requestMutation = useMutation({
    mutationFn: () =>
      api.post('/withdrawals/request', {
        amountCoins,
        cbu: cbu.trim(),
        alias: alias.trim() || undefined,
        holderName: holderName.trim(),
      }).then(r => r.data),
    onSuccess: (data) => {
      setResult(data)
      if (showHistory) refetchHistory()
    },
  })

  if (!user) {
    return (
      <div className="text-center py-20 space-y-4">
        <p className="text-slate-400">Iniciá sesión para retirar coins.</p>
        <SteamLoginButton className="btn-primary" />
      </div>
    )
  }

  // ── Confirmed step ────────────────────────────────────────────────────────────
  if (result) {
    return (
      <div className="max-w-lg mx-auto px-4 py-8 space-y-6">
        <Link to="/wallet" className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-slate-200 transition-colors">
          ← Volver a mi billetera
        </Link>
        <div className="rounded-xl border border-green-500/30 bg-green-950/20 px-5 py-6 space-y-3 text-center">
          <p className="text-4xl">✅</p>
          <p className="text-lg font-bold text-green-300">¡Solicitud enviada!</p>
          <p className="text-sm text-slate-400 leading-relaxed">
            Recibimos tu pedido de retiro. Procesaremos la transferencia a tu cuenta bancaria en las próximas horas.
          </p>
          <div className="rounded-lg bg-slate-800/60 border border-slate-700 px-4 py-3 text-left space-y-1.5 mt-2">
            <div className="flex justify-between text-sm">
              <span className="text-slate-400">Coins descontados</span>
              <span className="font-semibold text-slate-200 flex items-center gap-1">
                {amountCoins.toLocaleString()} <FaCoins className="w-3.5 h-3.5 text-yellow-500" />
              </span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-slate-400">Comisión (10%)</span>
              <span className="text-red-400 font-mono">−{result.feeCoins.toLocaleString()} coins</span>
            </div>
            <div className="flex justify-between text-base font-bold border-t border-slate-700 pt-2 mt-1">
              <span className="text-slate-200">Recibís en tu cuenta</span>
              <span className="text-green-400">${result.amountARS.toLocaleString()} ARS</span>
            </div>
          </div>
          <p className="text-xs font-mono text-slate-500 mt-2">Ref: {result.reference}</p>
        </div>
        <Link to="/wallet" className="block w-full btn-secondary py-2.5 text-sm text-center">
          Volver a mi billetera
        </Link>
      </div>
    )
  }

  // ── Form ──────────────────────────────────────────────────────────────────────
  return (
    <div className="max-w-lg mx-auto px-4 py-8 space-y-6">
      {/* Back */}
      <Link to="/wallet" className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-slate-200 transition-colors">
        ← Volver a mi billetera
      </Link>

      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-slate-100">Retiro de dinero (ARS)</h1>
        <p className="text-sm text-slate-400 mt-1">Convertí tus coins en pesos. Se aplica una comisión del 10%.</p>
      </div>

      {/* Balance */}
      <div className="card flex items-center justify-between py-3">
        <span className="text-sm text-slate-400">Tu balance actual</span>
        <span className="font-bold text-lg flex items-center gap-1.5 text-slate-100">
          {(user.coins ?? 0).toLocaleString()} <FaCoins className="w-4 h-4 text-yellow-500" />
        </span>
      </div>

      <div className="space-y-5">

        {/* ── Amount ────────────────────────────────────────────────────────── */}
        <div className="space-y-3">
          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">¿Cuánto querés retirar?</p>

          {/* Quick amounts */}
          <div className="grid grid-cols-4 gap-2">
            {[5000, 10000, 20000, 50000].map(amt => (
              <button
                key={amt}
                onClick={() => setAmountRaw(String(amt))}
                disabled={amt > (user.coins ?? 0)}
                className={`py-2.5 rounded-xl text-sm font-semibold border transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
                  amountCoins === amt
                    ? 'bg-orange-500/20 border-orange-500/50 text-orange-300'
                    : 'border-slate-700 text-slate-400 hover:border-slate-500 hover:text-slate-200'
                }`}
              >
                {(amt / 1000).toFixed(0)}k
              </button>
            ))}
          </div>

          {/* Custom input */}
          <div className="relative">
            <FaCoins className="absolute left-4 top-1/2 -translate-y-1/2 text-yellow-500 w-4 h-4" />
            <input
              type="number"
              className={`input w-full text-base pl-10 py-3 ${amountRaw !== '' && !amountValid ? 'border-red-500/60 focus:ring-red-500' : ''}`}
              value={amountRaw}
              onChange={e => setAmountRaw(e.target.value)}
              onBlur={() => {
                if (!amountRaw) return
                const clamped = Math.max(MIN_WITHDRAWAL, Math.min(user.coins ?? 0, amountCoins || MIN_WITHDRAWAL))
                setAmountRaw(String(clamped))
              }}
              placeholder={String(MIN_WITHDRAWAL)}
            />
          </div>
          {amountRaw !== '' && amountCoins < MIN_WITHDRAWAL && (
            <p className="text-xs text-red-400">Mínimo {MIN_WITHDRAWAL.toLocaleString()} coins para retirar</p>
          )}
          {amountRaw !== '' && amountCoins > (user.coins ?? 0) && (
            <p className="text-xs text-red-400">No tenés suficientes coins (tenés {(user.coins ?? 0).toLocaleString()})</p>
          )}
        </div>

        {/* ── Fee breakdown ─────────────────────────────────────────────────── */}
        {amountValid && (
          <div className="rounded-xl border border-slate-700 bg-slate-800/60 divide-y divide-slate-700">
            <div className="flex justify-between items-center px-5 py-3">
              <span className="text-sm text-slate-300">Coins a descontar</span>
              <span className="text-sm font-semibold text-slate-200 flex items-center gap-1.5">
                {amountCoins.toLocaleString()} <FaCoins className="w-3.5 h-3.5 text-yellow-500" />
              </span>
            </div>
            <div className="flex justify-between items-center px-5 py-3">
              <span className="text-sm text-slate-500">
                Comisión de retiro (10%)
                <span className="block text-xs text-slate-400 mt-0.5">Por costos operativos</span>
              </span>
              <span className="text-sm text-red-400 font-mono">−{feeCoins.toLocaleString()} coins</span>
            </div>
            <div className="flex justify-between items-center px-5 py-3.5">
              <span className="text-base font-semibold text-slate-100">Recibís en tu cuenta</span>
              <span className="text-xl font-black text-green-400">${amountARS.toLocaleString()} ARS</span>
            </div>
          </div>
        )}

        {/* ── Bank account ──────────────────────────────────────────────────── */}
        <div className="space-y-3 rounded-xl border border-slate-700 bg-slate-800/40 px-4 py-4">
          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Tu cuenta bancaria</p>
          <p className="text-xs text-slate-500 leading-relaxed">
            Ingresá los datos de la cuenta donde querés recibir la transferencia.
          </p>

          <div className="space-y-2">
            <label className="text-xs text-slate-400">CBU <span className="text-red-400">*</span></label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={22}
              className={`input w-full text-sm font-mono tracking-wider ${cbu.length > 0 && !cbuValid ? 'border-red-500/50' : ''}`}
              placeholder="0000003100012345678901"
              value={cbu}
              onChange={e => setCbu(e.target.value.replace(/\D/g, ''))}
            />
            {cbu.length > 0 && !cbuValid && (
              <p className="text-[11px] text-red-400">El CBU tiene 22 dígitos ({cbu.length}/22)</p>
            )}
          </div>

          <div className="space-y-2">
            <label className="text-xs text-slate-400">Alias <span className="text-slate-600">(opcional)</span></label>
            <input
              type="text"
              className="input w-full text-sm"
              placeholder="ejemplo.alias.mp"
              value={alias}
              onChange={e => setAlias(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs text-slate-400">Nombre del titular <span className="text-red-400">*</span></label>
            <input
              type="text"
              className="input w-full text-sm"
              placeholder="Juan Pérez"
              value={holderName}
              onChange={e => setHolderName(e.target.value)}
            />
          </div>
        </div>

        {/* Notice */}
        <div className="rounded-xl border border-orange-500/20 bg-orange-950/20 px-4 py-3">
          <p className="text-xs text-orange-300/80 leading-relaxed">
            ⚠️ Al confirmar, se descontarán <strong className="text-orange-300">{amountValid ? amountCoins.toLocaleString() : '—'} coins</strong> de tu billetera de inmediato.
            El dinero se acreditará en tu cuenta bancaria en las próximas horas hábiles.
            Si hay algún problema, los coins serán devueltos.
          </p>
        </div>

        {requestMutation.isError && (
          <p className="text-sm text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-4 py-2">
            {(requestMutation.error as any)?.response?.data?.error ?? 'Error al procesar el retiro'}
          </p>
        )}

        <button
          onClick={() => requestMutation.mutate()}
          disabled={requestMutation.isPending || !formValid}
          className="w-full py-3 text-base font-semibold rounded-xl bg-orange-600 hover:bg-orange-500 text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {requestMutation.isPending
            ? 'Procesando...'
            : amountValid
              ? `Retirar ${amountCoins.toLocaleString()} coins → $${amountARS.toLocaleString()} ARS`
              : 'Retirar coins'}
        </button>

        {/* History toggle */}
        <button
          onClick={() => { setShowHistory(s => !s); if (!showHistory) refetchHistory() }}
          className="w-full text-sm text-slate-400 hover:text-slate-200 transition-colors"
        >
          {showHistory ? '▲ Ocultar historial' : '▼ Ver mis retiros anteriores'}
        </button>
      </div>

      {/* ── History ───────────────────────────────────────────────────────────── */}
      {showHistory && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Mis retiros</p>
          {history.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-4">No tenés retiros anteriores.</p>
          ) : (
            <div className="rounded-xl border border-slate-700 divide-y divide-slate-700/50 overflow-hidden">
              {history.map(h => {
                const s = STATUS_LABEL[h.status]
                return (
                  <div key={h.id} className="flex items-center justify-between px-4 py-3 gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-mono font-bold text-slate-300">{h.reference}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {h.amountCoins.toLocaleString()} coins → ${h.amountARS.toLocaleString()} ARS
                      </p>
                      <p className="text-[10px] text-slate-600 mt-0.5">
                        {new Date(h.createdAt).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' })}
                        {' · '}
                        {new Date(h.createdAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })}
                      </p>
                    </div>
                    <span className={`shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${s.color}`}>
                      {s.label}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
