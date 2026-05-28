import { useState, useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import { FaCoins } from 'react-icons/fa6'
import { SteamLoginButton } from '../components/SteamLoginButton'

interface BankInfo {
  id: string
  reference: string
  amountARS: number
  tournamentId: string | null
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

interface OpenTournament {
  id: string
  name: string
  entryFee: number
  confirmedCount: number
  maxPlayers: number | null
  status: string
  format: string  // SOLO | DRAFT | PREMADE
}

interface FaceitTeam {
  teamId: string
  name: string
  avatar: string | null
}

const STATUS_LABEL: Record<string, { label: string; color: string }> = {
  PENDING:  { label: 'Pendiente',  color: 'text-yellow-400 bg-yellow-500/10 border-yellow-500/25' },
  APPROVED: { label: 'Aprobado',   color: 'text-green-400  bg-green-500/10  border-green-500/25'  },
  REJECTED: { label: 'Rechazado',  color: 'text-red-400    bg-red-500/10    border-red-500/25'    },
}

export function DepositBankTransferPage() {
  const { user } = useAuth()
  const [searchParams] = useSearchParams()
  const preselectedTournamentId = searchParams.get('tournament')
  const amountParam = searchParams.get('amount') ? Number(searchParams.get('amount')) : null

  const [amountRaw, setAmountRaw]           = useState('1000')
  const [payerCbu, setPayerCbu]             = useState('')
  const [payerName, setPayerName]           = useState('')
  const [bankInfo, setBankInfo]             = useState<BankInfo | null>(null)
  const [sentConfirmed, setSentConfirmed]   = useState(false)
  const [showHistory, setShowHistory]       = useState(false)
  const [copied, setCopied]                 = useState<string | null>(null)
  const [selectedTournamentId, setSelectedTournamentId] = useState<string | null>(preselectedTournamentId)
  const [amountLocked, setAmountLocked]     = useState(false) // locked to entry fee when tournament selected
  const [selectedFaceitTeam, setSelectedFaceitTeam] = useState<FaceitTeam | null>(null)

  const amountNum   = Number(amountRaw) || 0
  const amountValid = amountNum >= 100 && amountNum <= 500000
  const payerValid  = payerCbu.trim().length >= 22 && payerName.trim().length > 0

  // Fetch open paid tournaments for the selector
  const { data: allTournaments = [] } = useQuery<OpenTournament[]>({
    queryKey: ['open-tournaments-for-transfer'],
    queryFn: () => api.get('/tournaments').then(r =>
      (r.data as any[]).filter(t =>
        t.entryFee > 0 &&
        (t.status === 'UPCOMING' || t.status === 'REGISTRATION_OPEN') &&
        !t.isRegistered
      )
    ),
    enabled: !!user,
  })

  const selectedTournament = allTournaments.find(t => t.id === selectedTournamentId) ?? null
  const isPremade = selectedTournament?.format === 'PREMADE'

  // Fetch user's FACEIT teams — only needed when a PREMADE tournament is selected
  const { data: faceitTeams = [], isLoading: loadingTeams } = useQuery<FaceitTeam[]>({
    queryKey: ['faceit-teams-for-bt', user?.steamId],
    queryFn: () => api.get(`/users/${user!.steamId}/faceit-teams`).then(r => r.data),
    enabled: !!user?.steamId && isPremade,
  })

  // When a tournament is selected from query param or dropdown, pre-fill amount and reset team.
  // If an explicit amount param was passed (e.g. shortfall from /wallet), use that instead of full fee.
  useEffect(() => {
    setSelectedFaceitTeam(null)
    if (selectedTournament) {
      setAmountRaw(String(amountParam && amountParam > 0 ? amountParam : selectedTournament.entryFee))
      setAmountLocked(true)
    } else {
      setAmountLocked(false)
    }
  }, [selectedTournament?.id])

  const { data: history = [], refetch: refetchHistory } = useQuery<HistoryItem[]>({
    queryKey: ['bank-transfer-history'],
    queryFn: () => api.get('/bank-transfers/my-history').then(r => r.data),
    enabled: showHistory,
  })

  const requestMutation = useMutation({
    mutationFn: (body: {
      amountARS: number
      tournamentId?: string
      payerCbu: string
      payerName: string
      faceitTeamId?: string
      faceitTeamName?: string
      faceitTeamAvatar?: string | null
    }) => api.post<BankInfo>('/bank-transfers/request', body).then(r => r.data),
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

  // ── Step 2: bank details ────────────────────────────────────────────────────
  if (bankInfo && !sentConfirmed) {
    const linkedTournament = allTournaments.find(t => t.id === bankInfo.tournamentId) ?? selectedTournament
    return (
      <div className="max-w-lg mx-auto px-4 py-8 space-y-6">
        <Link to="/wallet" className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-slate-200 transition-colors">
          ← Volver a mi billetera
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-slate-100">Transferencia bancaria</h1>
          <p className="text-sm text-slate-400 mt-1">Sin comisión · 1 ARS = 1 coin · Acreditación en pocas horas</p>
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border border-brand-500/25 bg-brand-950/20 px-5 py-4 space-y-1">
            <p className="text-sm font-semibold text-brand-300">Paso 2 — Realizá la transferencia</p>
            <p className="text-xs text-slate-400">
              Usá los datos de abajo para transferir desde tu banco. Incluí el código de referencia en la descripción.
            </p>
          </div>

          {/* Tournament context banner */}
          {linkedTournament && (
            <div className="rounded-xl border border-green-500/25 bg-green-950/20 px-4 py-3 flex items-center gap-3">
              <span className="text-xl shrink-0">🎮</span>
              <div>
                <p className="text-xs font-semibold text-green-300">Incluye inscripción automática</p>
                <p className="text-sm text-slate-300 font-medium">{linkedTournament.name}</p>
                {selectedFaceitTeam && (
                  <p className="text-xs text-brand-300/80 mt-0.5 flex items-center gap-1.5">
                    {selectedFaceitTeam.avatar && (
                      <img src={selectedFaceitTeam.avatar} alt="" className="w-4 h-4 rounded object-cover" />
                    )}
                    Equipo: <span className="font-semibold">{selectedFaceitTeam.name}</span>
                  </p>
                )}
                <p className="text-xs text-slate-500 mt-0.5">Al aprobar el pago, te inscribiremos automáticamente.</p>
              </div>
            </div>
          )}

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
      </div>
    )
  }

  // ── Step 3: confirmed ───────────────────────────────────────────────────────
  if (bankInfo && sentConfirmed) {
    const linkedTournament = allTournaments.find(t => t.id === bankInfo.tournamentId) ?? selectedTournament
    return (
      <div className="max-w-lg mx-auto px-4 py-8 space-y-6">
        <Link to="/wallet" className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-slate-200 transition-colors">
          ← Volver a mi billetera
        </Link>

        <div className="rounded-xl border border-green-500/30 bg-green-950/20 px-5 py-5 space-y-3 text-center">
          <p className="text-3xl">✅</p>
          <p className="text-base font-bold text-green-300">¡Aviso enviado!</p>
          {linkedTournament ? (
            <p className="text-xs text-slate-400 leading-relaxed">
              Le avisamos al equipo que realizaste la transferencia.<br />
              Al aprobarla, acreditaremos tus coins y te inscribiremos a{' '}
              <span className="text-slate-200 font-semibold">{linkedTournament.name}</span> automáticamente.
            </p>
          ) : (
            <p className="text-xs text-slate-400 leading-relaxed">
              Le avisamos al equipo que realizaste la transferencia.<br />
              Revisaremos y acreditaremos tus coins en pocas horas.
            </p>
          )}
          <p className="text-xs font-mono text-slate-500">Ref: {bankInfo.reference}</p>
        </div>

        <button
          onClick={() => { setBankInfo(null); setSentConfirmed(false); setShowHistory(true); refetchHistory() }}
          className="w-full btn-secondary py-2.5 text-sm"
        >
          Ver mis solicitudes
        </button>
      </div>
    )
  }

  // ── Step 1: form ────────────────────────────────────────────────────────────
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

      <div className="space-y-5">

        {/* ── Tournament selector ──────────────────────────────────────────── */}
        <div className="space-y-3 rounded-xl border border-slate-700 bg-slate-800/40 px-4 py-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">¿Para un torneo? <span className="font-normal normal-case text-slate-500">(opcional)</span></p>
            {selectedTournamentId && (
              <button
                onClick={() => { setSelectedTournamentId(null); setAmountRaw('1000'); setAmountLocked(false); setSelectedFaceitTeam(null) }}
                className="text-xs text-slate-500 hover:text-slate-300 transition-colors"
              >
                Quitar selección ✕
              </button>
            )}
          </div>

          {selectedTournament ? (
            /* Selected tournament card */
            <div className="rounded-xl border border-green-500/25 bg-green-950/20 px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-2xl shrink-0">🎮</span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-200 truncate">{selectedTournament.name}</p>
                  <p className="text-xs text-green-400 mt-0.5 flex items-center gap-1">
                    Fee: {selectedTournament.entryFee.toLocaleString()} <FaCoins className="w-2.5 h-2.5" /> — Al aprobar, te inscribimos automáticamente
                  </p>
                </div>
              </div>
            </div>
          ) : allTournaments.length > 0 ? (
            /* Dropdown */
            <select
              className="input w-full text-sm"
              value=""
              onChange={e => { if (e.target.value) setSelectedTournamentId(e.target.value) }}
            >
              <option value="">— Seleccionar torneo —</option>
              {allTournaments.map(t => (
                <option key={t.id} value={t.id}>
                  {t.name} · {t.entryFee.toLocaleString()} coins{t.maxPlayers ? ` · ${t.confirmedCount}/${t.maxPlayers}` : ''}
                </option>
              ))}
            </select>
          ) : (
            <p className="text-xs text-slate-400">No hay torneos de pago con inscripciones abiertas.</p>
          )}

          {!selectedTournament && (
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Vinculá un torneo para inscribirte automáticamente al momento de aprobarse el pago.
            </p>
          )}
        </div>

        {/* ── FACEIT team picker (PREMADE tournaments only) ─────────────── */}
        {isPremade && (
          <div className="space-y-3 rounded-xl border border-slate-700 bg-slate-800/40 px-4 py-4">
            <div className="flex items-center gap-2">
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Tu equipo de FACEIT</p>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-500/20 text-red-400 border border-red-500/25 font-semibold uppercase tracking-wide">
                Requerido
              </span>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Este torneo es por equipos. Seleccioná el equipo con el que querés participar.
            </p>

            {loadingTeams ? (
              <div className="space-y-2">
                {[0, 1, 2].map(i => (
                  <div key={i} className="h-12 rounded-lg bg-slate-700/40 animate-pulse" />
                ))}
              </div>
            ) : faceitTeams.length === 0 ? (
              <div className="rounded-lg border border-yellow-500/20 bg-yellow-500/5 px-4 py-3 text-xs text-yellow-300/80 leading-relaxed">
                No encontramos equipos en tu cuenta de FACEIT. Asegurate de tener una cuenta vinculada y equipos activos en CS2.
              </div>
            ) : (
              <div className="space-y-2">
                {faceitTeams.map(team => (
                  <button
                    key={team.teamId}
                    onClick={() => setSelectedFaceitTeam(prev => prev?.teamId === team.teamId ? null : team)}
                    className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl border transition-colors text-left ${
                      selectedFaceitTeam?.teamId === team.teamId
                        ? 'bg-brand-500/15 border-brand-500/50 text-brand-200'
                        : 'border-slate-700 bg-slate-800/40 text-slate-300 hover:border-slate-600 hover:bg-slate-800/70'
                    }`}
                  >
                    {team.avatar ? (
                      <img src={team.avatar} alt={team.name} className="w-8 h-8 rounded object-cover shrink-0" />
                    ) : (
                      <div className="w-8 h-8 rounded bg-slate-700 flex items-center justify-center shrink-0 text-slate-500 text-xs font-bold">
                        {team.name.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <span className="text-sm font-semibold flex-1 truncate">{team.name}</span>
                    {selectedFaceitTeam?.teamId === team.teamId && (
                      <span className="shrink-0 text-brand-400 text-base font-bold">✓</span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── Amount ──────────────────────────────────────────────────────── */}
        {selectedTournament && amountLocked ? (
          /* Locked amount — entry fee */
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Monto a transferir</p>
            <div className="rounded-xl border border-slate-700 bg-slate-800/40 px-4 py-3 flex items-center justify-between">
              <span className="text-slate-400 text-sm">
                {amountNum < selectedTournament.entryFee ? 'Monto a transferir (saldo parcial)' : 'Fee de entrada'}
              </span>
              <span className="text-xl font-black text-yellow-300 flex items-center gap-1.5">
                ${amountNum.toLocaleString()} ARS
                <FaCoins className="w-4 h-4 text-yellow-500" />
              </span>
            </div>
            <button
              onClick={() => setAmountLocked(false)}
              className="text-xs text-slate-500 hover:text-slate-300 transition-colors"
            >
              Transferir un monto mayor (el excedente queda en tu wallet)
            </button>
          </div>
        ) : (
          /* Free amount */
          <div className="space-y-2">
            {selectedTournament && (
              <p className="text-xs text-yellow-400/80 bg-yellow-500/10 border border-yellow-500/20 rounded-lg px-3 py-2">
                Mínimo ${selectedTournament.entryFee.toLocaleString()} ARS para cubrir el fee de entrada.
                El excedente queda en tu wallet.
              </p>
            )}
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Montos rápidos</p>
            <div className="grid grid-cols-4 gap-2">
              {(selectedTournament
                ? [selectedTournament.entryFee, selectedTournament.entryFee * 2, selectedTournament.entryFee * 3, selectedTournament.entryFee * 5]
                : [500, 1000, 2000, 5000]
              ).map(amt => (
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

            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-base font-medium">$</span>
              <input
                type="number"
                className={`input w-full text-base pl-8 py-3 ${!amountValid && amountRaw !== '' ? 'border-red-500/60 focus:ring-red-500' : ''}`}
                value={amountRaw}
                onChange={e => setAmountRaw(e.target.value)}
                onBlur={() => {
                  const min = selectedTournament ? selectedTournament.entryFee : 100
                  const clamped = Math.max(min, Math.min(500000, amountNum || min))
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
        )}

        {/* ── Payer identification ─────────────────────────────────────────── */}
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

        {isPremade && !selectedFaceitTeam && (
          <p className="text-[11px] text-amber-400/80 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2 text-center">
            Seleccioná tu equipo de FACEIT para continuar
          </p>
        )}

        <button
          onClick={() => requestMutation.mutate({
            amountARS: amountNum,
            tournamentId: selectedTournamentId ?? undefined,
            payerCbu: payerCbu.trim(),
            payerName: payerName.trim(),
            ...(selectedFaceitTeam ? {
              faceitTeamId:     selectedFaceitTeam.teamId,
              faceitTeamName:   selectedFaceitTeam.name,
              faceitTeamAvatar: selectedFaceitTeam.avatar,
            } : {}),
          })}
          disabled={requestMutation.isPending || !payerValid || !amountValid || (isPremade && !selectedFaceitTeam)}
          className="w-full btn-primary py-3 text-base font-semibold disabled:opacity-50"
        >
          {requestMutation.isPending
            ? 'Procesando...'
            : selectedTournament
              ? `Inscribirme a ${selectedTournament.name} — $${amountNum.toLocaleString()} ARS`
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

      {/* ── History ─────────────────────────────────────────────────────── */}
      {showHistory && (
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
                      {h.tournament && (
                        <p className="text-[11px] text-green-400/70 mt-0.5 flex items-center gap-1">
                          🎮 {h.tournament.name}
                        </p>
                      )}
                      <p className="text-[10px] text-slate-400 mt-0.5">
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
