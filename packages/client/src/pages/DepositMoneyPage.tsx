import { useState, useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import { FaCoins } from 'react-icons/fa6'
import { SteamLoginButton } from '../components/SteamLoginButton'

const MP_FEE_RATE = 0.0799 // ~8%: MercadoPago 5.99% + IVA 21% sobre la comisión

export function DepositMoneyPage() {
  const { user } = useAuth()
  const [searchParams] = useSearchParams()
  const tournamentParam = searchParams.get('tournament')
  const amountParam = searchParams.get('amount') ? Number(searchParams.get('amount')) : null
  const [rechargeRaw, setRechargeRaw] = useState('1000')

  // Fetch linked tournament if coming from registration intent
  const { data: linkedTournament } = useQuery<{ id: string; name: string; entryFee: number } | null>({
    queryKey: ['mp-linked-tournament', tournamentParam],
    queryFn: () => tournamentParam
      ? api.get(`/tournaments/${tournamentParam}`).then(r => ({
          id: r.data.id,
          name: r.data.name,
          entryFee: r.data.entryFee,
        }))
      : Promise.resolve(null),
    enabled: !!tournamentParam,
  })

  // Pre-fill amount when tournament is linked.
  // If an explicit amount param was passed (e.g. shortfall from /wallet), use that instead of full fee.
  useEffect(() => {
    if (linkedTournament?.entryFee) {
      setRechargeRaw(String(amountParam && amountParam > 0 ? amountParam : linkedTournament.entryFee))
    }
  }, [linkedTournament?.entryFee])

  const rechargeAmount = Number(rechargeRaw) || 0
  const rechargeValid = rechargeAmount >= 100 && rechargeAmount <= 50000
  const grossAmount = rechargeValid ? Math.ceil(rechargeAmount / (1 - MP_FEE_RATE)) : 0
  const feeAmount = grossAmount - rechargeAmount

  const rechargeMutation = useMutation({
    mutationFn: (amountARS: number) =>
      api.post('/payments/create-preference', {
        amountARS,
        tournamentId: linkedTournament?.id ?? undefined,
      }).then(r => r.data),
    onSuccess: (data) => { window.location.href = data.initPoint },
  })

  if (!user) {
    return (
      <div className="text-center py-20 space-y-4">
        <p className="text-slate-400">Iniciá sesión para recargar coins.</p>
        <SteamLoginButton className="btn-primary" />
      </div>
    )
  }

  return (
    <div className="max-w-lg mx-auto px-4 py-8 space-y-6">
      {/* Back link */}
      <Link to="/wallet" className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-slate-200 transition-colors">
        ← Volver a mi billetera
      </Link>

      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-slate-100">Recargar coins con MercadoPago</h1>
        <p className="text-sm text-slate-400 mt-1">1 peso argentino = 1 coin</p>
      </div>

      {/* Balance context */}
      <div className="card flex items-center justify-between py-3">
        <span className="text-sm text-slate-400">Tu balance actual</span>
        <span className="font-bold text-lg flex items-center gap-1.5 text-slate-100">
          {(user.coins ?? 0).toLocaleString()} <FaCoins className="w-4 h-4 text-yellow-500" />
        </span>
      </div>

      {/* Tournament registration intent banner */}
      {linkedTournament && (
        <div className="rounded-xl border border-green-500/25 bg-green-950/20 px-4 py-3 flex items-center gap-3">
          <span className="text-xl shrink-0">🎮</span>
          <div>
            <p className="text-xs font-semibold text-green-300">Incluye inscripción automática</p>
            <p className="text-sm text-slate-300 font-medium">{linkedTournament.name}</p>
            <p className="text-xs text-slate-500 mt-0.5">
              Al aprobarse el pago, acreditaremos{' '}
              <span className="text-yellow-400 font-semibold">{linkedTournament.entryFee.toLocaleString()} coins</span>
              {' '}y te inscribiremos automáticamente.
            </p>
          </div>
        </div>
      )}

      {/* Quick amounts */}
      <div className="space-y-2">
        <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Montos rápidos</p>
        <div className="grid grid-cols-4 gap-2">
          {[500, 1000, 2000, 5000].map(amt => (
            <button
              key={amt}
              onClick={() => setRechargeRaw(String(amt))}
              className={`py-2.5 rounded-xl text-sm font-semibold border transition-colors ${
                rechargeAmount === amt
                  ? 'bg-brand-500/20 border-brand-500/50 text-brand-300'
                  : 'border-slate-700 text-slate-400 hover:border-slate-500 hover:text-slate-200'
              }`}
            >
              ${amt.toLocaleString()}
            </button>
          ))}
        </div>
      </div>

      {/* Custom amount */}
      <div className="space-y-2">
        <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">O ingresá un monto personalizado</label>
        <div className="relative">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-base font-medium">$</span>
          <input
            type="number"
            className={`input w-full text-base pl-8 py-3 ${!rechargeValid && rechargeRaw !== '' ? 'border-red-500/60 focus:ring-red-500' : ''}`}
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
            <span className="text-yellow-400 font-semibold">🪙 {rechargeAmount.toLocaleString()} coins</span>
          )}
        </div>
      </div>

      {/* Fee breakdown */}
      {rechargeValid && (
        <div className="rounded-xl border border-slate-700 bg-slate-800/60 divide-y divide-slate-700">
          <div className="flex justify-between items-center px-5 py-3">
            <span className="text-sm text-slate-300">🪙 {rechargeAmount.toLocaleString()} coins</span>
            <span className="text-sm text-slate-300">${rechargeAmount.toLocaleString()}</span>
          </div>
          <div className="flex justify-between items-center px-5 py-3">
            <span className="text-sm text-slate-500">
              Cargo MercadoPago (~8%)
              <span className="block text-xs text-slate-400 mt-0.5">Comisión de la plataforma de pagos</span>
            </span>
            <span className="text-sm text-slate-500">+${feeAmount.toLocaleString()}</span>
          </div>
          <div className="flex justify-between items-center px-5 py-3.5">
            <span className="text-base font-semibold text-slate-100">Total a pagar</span>
            <span className="text-base font-bold text-white">${grossAmount.toLocaleString()} ARS</span>
          </div>
        </div>
      )}

      {rechargeMutation.isError && (
        <p className="text-sm text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-4 py-2">
          {(rechargeMutation.error as any)?.response?.data?.error ?? 'Error al procesar el pago'}
        </p>
      )}

      <button
        onClick={() => rechargeMutation.mutate(rechargeAmount)}
        disabled={rechargeMutation.isPending || !rechargeValid}
        className="w-full btn-primary py-3 text-base font-semibold disabled:opacity-50"
      >
        {rechargeMutation.isPending ? 'Redirigiendo...' : `Pagar $${grossAmount.toLocaleString()} ARS con MercadoPago`}
      </button>
    </div>
  )
}
