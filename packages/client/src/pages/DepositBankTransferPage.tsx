import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import { FaCoins } from 'react-icons/fa6'
import { SteamLoginButton } from '../components/SteamLoginButton'

interface BankInfo {
  id: string
  reference: string
  amountARS: number
  cbu: string
  alias: string
  holder: string
}

interface HistoryItem {
  id: string
  reference: string
  amountARS: number
  coinsAwarded: number
  purpose: 'COINS' | 'TOURNAMENT_ENTRY'
  status: 'PENDING' | 'APPROVED' | 'REJECTED'
  createdAt: string
  completedAt: string | null
  tournament: { id: string; name: string } | null
}

const STATUS_LABEL: Record<string, { label: string; color: string }> = {
  PENDING:  { label: 'Pendiente',  color: 'text-yellow-400 bg-yellow-500/10 border-yellow-500/25' },
  APPROVED: { label: 'Aprobado',   color: 'text-green-400  bg-green-500/10  border-green-500/25'  },
  REJECTED: { label: 'Rechazado',  color: 'text-red-400    bg-red-500/10    border-red-500/25'    },
}

export function DepositBankTransferPage() {
  const { user } = useAuth()

  const [amountRaw, setAmountRaw]     = useState('1000')
  const [payerCbu, setPayerCbu]       = useState('')
  const [payerName, setPayerName]     = useState('')
  const [bankInfo, setBankInfo]       = useState<BankInfo | null>(null)
  const [sentConfirmed, setSentConfirmed] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [copied, setCopied]           = useState<string | null>(null)

  const amountNum   = Number(amountRaw) || 0
  const amountValid = amountNum >= 100 && amountNum <= 500000
  const payerValid  = payerCbu.trim().length >= 22 && payerName.trim().length > 0

  const { data: history = [], refetch: refetchHistory } = useQuery<HistoryItem[]>({
    queryKey: ['bank-transfer-history'],
    queryFn: () => api.get('/bank-transfers/my-history').then(r => r.data),
    enabled: showHistory,
  })

  const requestMutation = useMutation({
    mutationFn: (body: { amountARS: number; purpose: 'COINS'; payerCbu: string; payerName: string }) =>
      api.post<BankInfo>('/bank-transfers/request', body).then(r => r.data),
    onSuccess: (data) => {
      setBankInfo(data)
      if (showHistory) refetchHistory()
    },
  })

  const confirmSentMutation = useMutation({
    mutationFn: (id: string) => api.post(`/bank-transfers/${id}/confirm-sent`),
    onSuccess: () => setSentConfirmed(true),
  })

  const copy = (text: string, key: string) => {
    navigator.clipboard.writeText(text)
    setCopied(key)
    setTimeout(() => setCopied(null), 2000)
  }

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
      {/* Back */}
      <Link to="/wallet" className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-slate-200 transition-colors">
        ← Volver a mi billetera
      </Link>

      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-slate-100">Transferencia bancaria</h1>
        <p className="text-sm text-slate-400 mt-1">Sin comisión · 1 ARS = 1 coin · Acreditación en pocas horas</p>
      </div>

      {/* Balance */}
      <div className="card flex items-center justify-between py-3">
        <span className="text-sm text-slate-400">Tu balance actual</span>
        <span className="font-bold text-lg flex items-center gap-1.5 text-slate-100">
          {(user.coins ?? 0).toLocaleString()} <FaCoins className="w-4 h-4 text-yellow-500" />
        </span>
      </div>

      {/* ── Step 2: bank details ────────────────────────────────────────── */}
      {bankInfo && !sentConfirmed ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-brand-500/25 bg-brand-950/20 px-5 py-4 space-y-1">
            <p className="text-sm font-semibold text-brand-300">Paso 2 — Realizá la transferencia</p>
            <p className="text-xs text-slate-400">
              Usá los datos de abajo para transferir desde tu banco. Incluí el código de referencia en la descripción.
            </p>
          </div>

          {/* Bank details */}
          <div className="rounded-xl border border-slate-700 bg-slate-800/60 divide-y divide-slate-700">
            {[
              { label: 'Titular',      value: bankInfo.holder,                               key: 'holder' },
              { label: 'CBU',          value: bankInfo.cbu,                                  key: 'cbu'    },
              { label: 'Alias',        value: bankInfo.alias,                                key: 'alias'  },
              { label: 'Monto exacto', value: `$${bankInfo.amountARS.toLocaleString()} ARS`, key: 'amount' },
            ].map(({ label, value, key }) => (
              <div key={key} className="flex items-center justify-between px-5 py-3 gap-3">
                <span className="text-xs text-slate-500 shrink-0">{label}</span>
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-sm text-slate-200 font-medium truncate">{value}</span>
                  <button
                    onClick={() => copy(value.replace('$', '').replace(' ARS', '').replace(/\./g, ''), key)}
                    className="shrink-0 text-[10px] px-2 py-0.5 rounded border border-slate-600 text-slate-400 hover:text-slate-200 hover:border-slate-500 transition-colors"
                  >
                    {copied === key ? '✓' : 'Copiar'}
                  </button>
                </div>
              </div>
            ))}

            {/* Reference — highlighted */}
            <div className="px-5 py-4 bg-slate-700/30 flex items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-1">Código de referencia</p>
                <p className="text-xl font-black tracking-widest text-yellow-400">{bankInfo.reference}</p>
                <p className="text-[11px] text-slate-500 mt-1">Incluilo en la descripción de la transferencia de ser posible</p>
              </div>
              <button
                onClick={() => copy(bankInfo.reference, 'ref')}
                className="shrink-0 px-3 py-1.5 rounded-lg border border-yellow-500/30 text-yellow-400 text-xs font-semibold hover:bg-yellow-500/10 transition-colors"
              >
                {copied === 'ref' ? '✓ Copiado' : 'Copiar'}
              </button>
            </div>
          </div>

          {/* Step 3 CTA */}
          <div className="rounded-xl border border-slate-700/60 bg-slate-800/40 px-5 py-4 space-y-3">
            <p className="text-sm font-semibold text-slate-200">¿Ya enviaste la transferencia?</p>
            <p className="text-xs text-slate-400 leading-relaxed">
              Una vez que la realizaste, avisanos para que la revisemos y acreditemos tus coins.
            </p>
            {confirmSentMutation.isError && (
              <p className="text-xs text-red-400">
                {(confirmSentMutation.error as any)?.response?.data?.error ?? 'Error al confirmar. Intentá de nuevo.'}
              </p>
            )}
            <button
              onClick={() => confirmSentMutation.mutate(bankInfo.id)}
              disabled={confirmSentMutation.isPending}
              className="w-full btn-primary py-3 text-sm font-semibold disabled:opacity-50"
            >
              {confirmSentMutation.isPending ? 'Enviando aviso...' : '✓ Ya transferí, avisar al equipo'}
            </button>
          </div>
        </div>

      {/* ── Step 3: confirmed ────────────────────────────────────────────── */}
      ) : bankInfo && sentConfirmed ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-green-500/30 bg-green-950/20 px-5 py-5 space-y-3 text-center">
            <p className="text-3xl">✅</p>
            <p className="text-base font-bold text-green-300">¡Aviso enviado!</p>
            <p className="text-xs text-slate-400 leading-relaxed">
              Le avisamos al equipo que realizaste la transferencia.<br />
              Revisaremos y acreditaremos tus coins en pocas horas.
            </p>
            <p className="text-xs font-mono text-slate-500">Ref: {bankInfo.reference}</p>
          </div>

          <button
            onClick={() => { setBankInfo(null); setSentConfirmed(false); setShowHistory(true); refetchHistory() }}
            className="w-full btn-secondary py-2.5 text-sm"
          >
            Ver mis solicitudes
          </button>
        </div>

      ) : (
        /* ── Form ──────────────────────────────────────────────────────── */
        <div className="space-y-5">

          {/* Quick amounts */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Montos rápidos</p>
            <div className="grid grid-cols-4 gap-2">
              {[500, 1000, 2000, 5000].map(amt => (
                <button
                  key={amt}
                  onClick={() => setAmountRaw(String(amt))}
                  className={`py-2.5 rounded-xl text-sm font-semibold border transition-colors ${
                    amountNum === amt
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
            <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">O ingresá un monto</label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-base font-medium">$</span>
              <input
                type="number"
                className={`input w-full text-base pl-8 py-3 ${!amountValid && amountRaw !== '' ? 'border-red-500/60 focus:ring-red-500' : ''}`}
                value={amountRaw}
                onChange={e => setAmountRaw(e.target.value)}
                onBlur={() => {
                  const clamped = Math.max(100, Math.min(500000, amountNum || 100))
                  setAmountRaw(String(clamped))
                }}
                placeholder="1000"
              />
            </div>
            <div className="flex justify-between text-xs">
              <span className={!amountValid && amountRaw !== '' ? 'text-red-400' : 'text-slate-500'}>
                {amountNum < 100 && amountRaw !== '' ? 'Mínimo $100 ARS' : amountNum > 500000 ? 'Máximo $500.000 ARS' : 'Mínimo $100 — Máximo $500.000 ARS'}
              </span>
              {amountValid && (
                <span className="text-yellow-400 font-semibold">🪙 {amountNum.toLocaleString()} coins</span>
              )}
            </div>
          </div>

          {/* Payer identification */}
          <div className="space-y-3 rounded-xl border border-slate-700 bg-slate-800/40 px-4 py-4">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Tu cuenta bancaria</p>
            <p className="text-xs text-slate-500 leading-relaxed">
              Ingresá tu CBU y nombre del titular para que podamos identificar el pago.
            </p>

            <div className="space-y-2">
              <label className="text-xs text-slate-400">CBU</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={22}
                className={`input w-full text-sm font-mono tracking-wider ${
                  payerCbu.length > 0 && payerCbu.trim().length < 22 ? 'border-red-500/50' : ''
                }`}
                placeholder="0000003100012345678901"
                value={payerCbu}
                onChange={e => setPayerCbu(e.target.value.replace(/\D/g, ''))}
              />
              {payerCbu.length > 0 && payerCbu.trim().length < 22 && (
                <p className="text-[11px] text-red-400">El CBU tiene 22 dígitos ({payerCbu.length}/22)</p>
              )}
            </div>

            <div className="space-y-2">
              <label className="text-xs text-slate-400">Nombre del titular</label>
              <input
                type="text"
                className="input w-full text-sm"
                placeholder="Juan Pérez"
                value={payerName}
                onChange={e => setPayerName(e.target.value)}
              />
            </div>
          </div>

          {requestMutation.isError && (
            <p className="text-sm text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-4 py-2">
              {(requestMutation.error as any)?.response?.data?.error ?? 'Error al procesar la solicitud'}
            </p>
          )}

          <button
            onClick={() => requestMutation.mutate({
              amountARS: amountNum,
              purpose: 'COINS',
              payerCbu: payerCbu.trim(),
              payerName: payerName.trim(),
            })}
            disabled={requestMutation.isPending || !payerValid || !amountValid}
            className="w-full btn-primary py-3 text-base font-semibold disabled:opacity-50"
          >
            {requestMutation.isPending
              ? 'Procesando...'
              : `Solicitar transferencia por $${amountNum.toLocaleString()} ARS`}
          </button>

          {/* History toggle */}
          <button
            onClick={() => { setShowHistory(s => !s); if (!showHistory) refetchHistory() }}
            className="w-full text-sm text-slate-400 hover:text-slate-200 transition-colors"
          >
            {showHistory ? '▲ Ocultar solicitudes' : '▼ Ver mis solicitudes anteriores'}
          </button>
        </div>
      )}

      {/* ── History ─────────────────────────────────────────────────────── */}
      {showHistory && !bankInfo && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Mis solicitudes</p>
          {history.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-4">No tenés solicitudes anteriores.</p>
          ) : (
            <div className="rounded-xl border border-slate-700 divide-y divide-slate-700/50 overflow-hidden">
              {history.map(h => {
                const s = STATUS_LABEL[h.status]
                return (
                  <div key={h.id} className="flex items-center justify-between px-4 py-3 gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-mono font-bold text-slate-300">{h.reference}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        ${h.amountARS.toLocaleString()} ARS · {h.coinsAwarded.toLocaleString()} coins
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
