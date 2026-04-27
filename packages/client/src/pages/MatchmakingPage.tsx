import { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import { socket } from '../lib/socket'
import {
  TIER_LABELS, TIER_COLORS, MODE_LABELS, ACCEPT_TIMEOUT_MS,
  type QueueMode, type MatchmakingTier, type MatchmakingParticipant,
  ROLE_LABELS, ROLE_COLORS, type PlayerRole,
} from '@drxft/shared'
import { FaceitLevelBadge } from '../components/FaceitBadge'
import { getTierFromLevel } from '../lib/matchmaking'
import { SteamLoginButton } from '../components/SteamLoginButton'
import { FaceitTeamPicker } from '../components/FaceitTeamPicker'

// ── Types ─────────────────────────────────────────────────────────────────────

type QueueStatus =
  | { inQueue: false; activeMatch: null }
  | { inQueue: false; activeMatch: any }
  | { inQueue: true; position: number; total: number; mode: QueueMode; tier: MatchmakingTier }

// ── Role badge ────────────────────────────────────────────────────────────────

function RoleBadge({ role }: { role: string | null }) {
  if (!role) return null
  return (
    <span className={`text-[10px] px-1.5 py-0 rounded-full border font-medium ${ROLE_COLORS[role as PlayerRole]}`}>
      {ROLE_LABELS[role as PlayerRole] ?? role}
    </span>
  )
}

// ── Player row in team display ────────────────────────────────────────────────

function ParticipantRow({ p, isCaptain }: { p: MatchmakingParticipant; isCaptain: boolean }) {
  return (
    <div className={`flex items-center gap-2 px-3 py-2 rounded-lg ${isCaptain ? 'bg-brand-900/40 border border-brand-700/40' : 'bg-slate-800/60'}`}>
      {p.user.steamAvatar
        ? <img src={p.user.steamAvatar} className="w-7 h-7 rounded-full shrink-0" alt="" />
        : <div className="w-7 h-7 rounded-full bg-slate-700 shrink-0" />
      }
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-slate-100 truncate">
          {isCaptain && <span className="text-brand-400 text-xs mr-1">C</span>}
          {p.user.steamUsername}
        </p>
        {p.user.faceitNickname && <p className="text-xs text-slate-500 truncate">{p.user.faceitNickname}</p>}
        <RoleBadge role={p.user.primaryRole} />
      </div>
      {p.user.faceitLevel && (
        <FaceitLevelBadge level={p.user.faceitLevel} elo={p.user.faceitElo} size="sm" />
      )}
      {p.accepted !== undefined && (
        <span className={`text-xs font-bold ${p.accepted ? 'text-green-400' : 'text-slate-600'}`}>
          {p.accepted ? '✓' : '…'}
        </span>
      )}
    </div>
  )
}

// ── Match Found Modal ─────────────────────────────────────────────────────────

function MatchFoundModal({
  matchId,
  team1,
  team2,
  prizePool,
  entryFee,
  acceptedCount,
  totalCount,
  onAccept,
  onDecline,
  isPending,
}: {
  matchId: string
  team1: MatchmakingParticipant[]
  team2: MatchmakingParticipant[]
  prizePool: number
  entryFee: number
  acceptedCount: number
  totalCount: number
  onAccept: () => void
  onDecline: () => void
  isPending: boolean
}) {
  const [timeLeft, setTimeLeft] = useState(Math.floor(ACCEPT_TIMEOUT_MS / 1000))

  useEffect(() => {
    const interval = setInterval(() => {
      setTimeLeft(t => {
        if (t <= 1) { clearInterval(interval); return 0 }
        return t - 1
      })
    }, 1000)
    return () => clearInterval(interval)
  }, [])

  const teamElo = (team: MatchmakingParticipant[]) =>
    team.length > 0 ? Math.round(team.reduce((s, p) => s + (p.user.faceitElo ?? 0), 0) / team.length) : 0

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="bg-slate-900 border border-brand-700 rounded-2xl shadow-2xl w-full space-y-4 p-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold text-brand-400">Partida encontrada</h2>
          <div className="text-center">
            <div className={`text-2xl font-bold tabular-nums ${timeLeft <= 10 ? 'text-red-400' : 'text-slate-200'}`}>
              {timeLeft}s
            </div>
            <div className="text-xs text-slate-500">para aceptar</div>
          </div>
        </div>

        {/* Prize */}
        <div className="flex gap-4 text-center bg-slate-800 rounded-lg px-4 py-2">
          <div>
            <div className="text-xs text-slate-500">Entrada</div>
            <div className="text-yellow-400 font-bold">{entryFee.toLocaleString()} coins</div>
          </div>
          <div className="flex-1">
            <div className="text-xs text-slate-500">Premio total</div>
            <div className="text-green-400 font-bold text-lg">{prizePool.toLocaleString()} coins</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Aceptaron</div>
            <div className="text-slate-200 font-bold">{acceptedCount}/{totalCount}</div>
          </div>
        </div>

        {/* Teams */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-400 px-1">
              <span className="font-semibold uppercase tracking-wider">Equipo 1</span>
              <span className="text-slate-500">ELO avg {teamElo(team1).toLocaleString()}</span>
            </div>
            {team1.map((p, i) => <ParticipantRow key={p.userId} p={p} isCaptain={i === 0} />)}
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-400 px-1">
              <span className="font-semibold uppercase tracking-wider">Equipo 2</span>
              <span className="text-slate-500">ELO avg {teamElo(team2).toLocaleString()}</span>
            </div>
            {team2.map((p, i) => <ParticipantRow key={p.userId} p={p} isCaptain={i === 0} />)}
          </div>
        </div>

        {/* Actions */}
        <div className="flex gap-3 pt-2">
          <button
            onClick={onAccept}
            disabled={isPending || timeLeft === 0}
            className="flex-1 btn-primary text-base py-3 disabled:opacity-50"
          >
            {isPending ? 'Aceptando...' : 'Aceptar'}
          </button>
          <button
            onClick={onDecline}
            disabled={isPending}
            className="px-6 btn-secondary border-red-700 text-red-400 hover:bg-red-900/20"
          >
            Rechazar
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Active match view ─────────────────────────────────────────────────────────

const FACEIT_QUEUE_URLS: Record<string, string> = {
  SOLO_1V1: 'https://www.faceit.com/en/club/b13db4cd-aeae-44d4-a2ec-5a873066a3cd/queue/301e2793-a607-41c4-8d5f-1f7a94497e88/chat',
  SOLO_5V5: 'https://www.faceit.com/en/club/b13db4cd-aeae-44d4-a2ec-5a873066a3cd/queue/71b5a63d-5897-49e9-a08e-d800ac97fcb3/chat',
  PREMADE_5V5: 'https://www.faceit.com/en/club/b13db4cd-aeae-44d4-a2ec-5a873066a3cd/queue/b54265a1-ba70-47e5-a56f-8bbf9f37939c/chat',
}

function ActiveMatchView({ match, userId, onAbandon, isAbandoning }: { match: any; userId: string; onAbandon: () => void; isAbandoning: boolean }) {
  const [confirmAbandon, setConfirmAbandon] = useState(false)
  const [reportCount, setReportCount] = useState(0)
  const [iReported, setIReported] = useState(false)
  const [isReporting, setIsReporting] = useState(false)
  const [dispute, setDispute] = useState(false)

  const team1 = match.participants.filter((p: any) => p.team === 1)
  const team2 = match.participants.filter((p: any) => p.team === 2)

  const myTeam: 1 | 2 | null = match.participants.find((p: any) => p.userId === userId)?.team ?? null
  const opposingTeamSize = myTeam ? match.participants.filter((p: any) => p.team !== myTeam).length : 0
  const perOpponent = opposingTeamSize > 0 ? Math.floor(match.prizePool / opposingTeamSize) : 0
  const totalPlayers = match.participants.length
  const faceitUrl = FACEIT_QUEUE_URLS[match.mode]

  useEffect(() => {
    socket.on('matchmaking:result_reported', ({ matchId, reportCount: rc }: { matchId: string; reportCount: number; totalTeams: number }) => {
      if (matchId === match.id) setReportCount(rc)
    })
    socket.on('matchmaking:dispute', ({ matchId }: { matchId: string }) => {
      if (matchId === match.id) setDispute(true)
    })
    return () => {
      socket.off('matchmaking:result_reported')
      socket.off('matchmaking:dispute')
    }
  }, [match.id])

  const handleReportResult = async (result: 'WIN' | 'LOSS') => {
    setIsReporting(true)
    try {
      await api.post(`/matchmaking/matches/${match.id}/request-finish`, { result })
      setIReported(true)
    } catch {
      // ignore
    } finally {
      setIsReporting(false)
    }
  }

  return (
    <div className="card space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-slate-200">Partido en curso</h2>
        <span className={`text-xs px-2 py-0.5 rounded-full border ${
          match.status === 'WAITING_ACCEPT'
            ? 'text-yellow-400 border-yellow-500/30 bg-yellow-500/10'
            : 'text-green-400 border-green-500/30 bg-green-500/10'
        }`}>
          {match.status === 'WAITING_ACCEPT' ? 'Esperando aceptación' : 'En juego'}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider px-1">Equipo 1</p>
          {team1.map((p: any, i: number) => <ParticipantRow key={p.userId} p={p} isCaptain={i === 0} />)}
        </div>
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider px-1">Equipo 2</p>
          {team2.map((p: any, i: number) => <ParticipantRow key={p.userId} p={p} isCaptain={i === 0} />)}
        </div>
      </div>

      <div className="border-t border-slate-700 pt-3 space-y-3">
        <div className="text-center">
          <p className="text-sm text-slate-400">Jugá en el HUB de FACEIT. El resultado se importará automáticamente.</p>
          <p className="text-xs text-slate-600 mt-1">Premio: <span className="text-green-400 font-bold">{match.prizePool?.toLocaleString()} coins</span></p>
        </div>

        {faceitUrl && (
          <a
            href={faceitUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary text-sm w-full text-center block"
          >
            Ir al HUB de FACEIT
          </a>
        )}
      </div>

      {match.status === 'IN_PROGRESS' && (
        <div className="border-t border-slate-700 pt-3 space-y-2">
          {/* Result report buttons */}
          {dispute ? (
            <div className="rounded-lg border border-yellow-700 bg-yellow-900/10 px-3 py-2 text-xs text-center space-y-1">
              <p className="text-yellow-400 font-semibold">⚠️ Resultados en disputa</p>
              <p className="text-slate-400">Ambos equipos reportaron victorias. Un admin revisará la partida.</p>
            </div>
          ) : !iReported ? (
            <div className="space-y-1.5">
              <p className="text-xs text-center text-slate-400">¿Cómo terminó la partida?</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => handleReportResult('WIN')}
                  disabled={isReporting}
                  className="btn-secondary text-sm border-green-700 text-green-400 hover:bg-green-900/20 disabled:opacity-50"
                >
                  🏆 Ganamos
                </button>
                <button
                  onClick={() => handleReportResult('LOSS')}
                  disabled={isReporting}
                  className="btn-secondary text-sm border-red-800 text-red-400 hover:bg-red-900/20 disabled:opacity-50"
                >
                  😔 Perdimos
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-green-800 bg-green-900/10 px-3 py-2 text-xs text-center">
              <p className="text-green-400 font-medium">Resultado reportado — esperando al rival...</p>
              <p className="text-slate-500 mt-0.5">{reportCount}/2 equipos reportaron</p>
            </div>
          )}

          {/* Abandon */}
          {!confirmAbandon ? (
            <button
              onClick={() => setConfirmAbandon(true)}
              className="btn-secondary text-sm w-full border-red-800 text-red-400 hover:bg-red-900/20"
            >
              Abandonar partida
            </button>
          ) : (
            <div className="space-y-3">
              <div className="rounded-lg border border-red-800 bg-red-900/10 p-3 space-y-1.5 text-xs">
                <p className="font-semibold text-red-400">¿Seguro que querés abandonar?</p>
                <p className="text-slate-400">
                  Si abandonás, el partido se cancela y el equipo rival recibe el pozo completo:
                  <span className="text-yellow-400 font-bold"> {perOpponent.toLocaleString()} coins</span> por jugador.
                </p>
                <p className="text-slate-500">
                  Tus <span className="text-slate-300 font-medium">{match.entryFee?.toLocaleString()} coins</span> de entrada no serán reembolsadas.
                </p>
              </div>
              <div className="flex gap-2">
                <button onClick={() => setConfirmAbandon(false)} className="flex-1 btn-secondary text-sm">
                  Volver
                </button>
                <button
                  onClick={onAbandon}
                  disabled={isAbandoning}
                  className="flex-1 btn-secondary text-sm border-red-700 text-red-400 hover:bg-red-900/20 disabled:opacity-50"
                >
                  {isAbandoning ? 'Abandonando...' : 'Sí, abandonar'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── History ───────────────────────────────────────────────────────────────────

function MatchHistory({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false)
  const { data: history = [] } = useQuery({
    queryKey: ['matchmaking-history'],
    queryFn: () => api.get('/matchmaking/matches/history').then(r => r.data),
    enabled: open,
  })

  return (
    <div className="card space-y-2">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between text-left"
      >
        <h2 className="font-semibold text-slate-200 text-sm uppercase tracking-wider">Historial</h2>
        <span className="text-slate-500 text-xs">{open ? '▲' : '▼'}</span>
      </button>
      {open && (
        history.length === 0 ? (
          <p className="text-center py-4 text-slate-500 text-sm">No hay partidas registradas aún.</p>
        ) : (
          <div className="space-y-2">
            {history.map((m: any) => {
              const myTeam = m.participants.find((p: any) => p.userId === userId)?.team
              const isWinner = m.winnerTeam === myTeam
              const prizePerWinner = myTeam ? Math.floor(m.prizePool / (m.participants.length / 2)) : 0
              return (
                <div key={m.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-800 text-sm">
                  <div>
                    <span className="text-slate-300">{MODE_LABELS[m.mode as QueueMode]}</span>
                    <span className={`ml-2 text-xs px-1.5 py-0 rounded-full border ${TIER_COLORS[m.tier as MatchmakingTier]}`}>
                      {m.tier}
                    </span>
                  </div>
                  <div className="text-right">
                    {m.status === 'COMPLETED' ? (
                      <span className={isWinner ? 'text-green-400 font-bold' : 'text-red-400'}>
                        {isWinner ? `+${prizePerWinner.toLocaleString()}` : `-${m.entryFee.toLocaleString()}`} coins
                      </span>
                    ) : (
                      <span className="text-slate-500">Cancelada</span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )
      )}
    </div>
  )
}

// ── Coin History ──────────────────────────────────────────────────────────────

const TX_LABELS: Record<string, string> = {
  MATCH_ENTRY: 'Entrada a partida',
  MATCH_WIN: 'Victoria',
  MATCH_REFUND: 'Reembolso',
  MATCH_ABANDON_PENALTY: 'Penalización por abandono',
  ADMIN_ADJUSTMENT: 'Ajuste manual',
  PAYMENT: 'Compra de coins',
}

function CoinHistory() {
  const [open, setOpen] = useState(false)
  const { data: txs = [], isLoading } = useQuery({
    queryKey: ['coin-history'],
    queryFn: () => api.get('/matchmaking/coins/history').then(r => r.data),
    enabled: open,
  })

  return (
    <div className="card space-y-3">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between text-left"
      >
        <h2 className="font-semibold text-slate-200 text-sm uppercase tracking-wider">Balance de monedas</h2>
        <span className="text-slate-500 text-xs">{open ? '▲' : '▼'}</span>
      </button>
      {open && (isLoading ? (
        <p className="text-slate-500 text-sm text-center py-4">Cargando...</p>
      ) : txs.length === 0 ? (
        <p className="text-slate-500 text-sm text-center py-4">Sin movimientos registrados aún.</p>
      ) : (
        <div className="space-y-1">
          {txs.map((tx: any) => {
            const isPositive = tx.amount > 0
            const date = new Date(tx.createdAt)
            const dateStr = date.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' })
            const timeStr = date.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
            return (
              <div key={tx.id} className="flex items-center justify-between px-3 py-2.5 rounded-lg bg-slate-800/60 gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-slate-200 truncate">{tx.description || TX_LABELS[tx.type] || tx.type}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{dateStr} · {timeStr}</p>
                </div>
                <div className="text-right shrink-0 space-y-0.5">
                  <p className={`text-sm font-bold tabular-nums ${isPositive ? 'text-green-400' : 'text-red-400'}`}>
                    {isPositive ? '+' : ''}{tx.amount.toLocaleString()}
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums">{tx.balance.toLocaleString()} coins</p>
                </div>
                {tx.match?.faceitMatchId && (
                  <a
                    href={`https://www.faceit.com/en/cs2/room/${tx.match.faceitMatchId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 text-slate-400 hover:text-orange-400 transition-colors"
                    title="Ver partida en FACEIT"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
                    </svg>
                  </a>
                )}
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

// ── Admin Test Panel ──────────────────────────────────────────────────────────

function AdminTestPanel() {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<QueueMode>('SOLO_1V1')
  const [selected, setSelected] = useState<string[]>([])
  const [autoAccept, setAutoAccept] = useState(false)
  const [vsBot, setVsBot] = useState(false)
  const [result, setResult] = useState<string | null>(null)

  const expectedCount = mode === 'SOLO_1V1' ? 2 : 10
  const needed = vsBot ? 1 : expectedCount

  // Load all users with faceit IDs from the debug endpoint
  const { data: debugData, isLoading } = useQuery<{
    activeMatches: any[]
    usersWithFaceitId: { id: string; steamUsername: string; faceitId: string | null; faceitNickname: string | null }[]
  }>({
    queryKey: ['admin-debug'],
    queryFn: () => api.get('/matchmaking/admin/debug').then(r => r.data),
    enabled: open,
    refetchInterval: open ? 5000 : false,
  })

  const users = debugData?.usersWithFaceitId ?? []
  const activeMatches = debugData?.activeMatches ?? []

  const forceMatchMutation = useMutation({
    mutationFn: () => api.post('/matchmaking/admin/force-match', { mode, userIds: selected, autoAccept, vsBot }),
    onSuccess: (res) => {
      const d = res.data
      setResult(`✅ Partida creada: ${d.matchId.slice(-6)} | ${d.team1.join(', ')} vs ${d.team2.join(', ')}`)
      setSelected([])
      queryClient.invalidateQueries({ queryKey: ['admin-debug'] })
    },
    onError: (e: any) => setResult(`❌ ${e.response?.data?.error ?? 'Error'}`),
  })

  const resolveMutation = useMutation({
    mutationFn: ({ matchId, winnerTeam }: { matchId: string; winnerTeam: 1 | 2 }) =>
      api.post('/matchmaking/admin/resolve', { matchId, winnerTeam }),
    onSuccess: (res) => {
      setResult(`✅ Partida resuelta — ganó equipo ${res.data.winnerTeam ?? ''}`)
      queryClient.invalidateQueries({ queryKey: ['admin-debug'] })
      queryClient.invalidateQueries({ queryKey: ['matchmaking-status'] })
    },
    onError: (e: any) => setResult(`❌ ${e.response?.data?.error ?? 'Error'}`),
  })

  const toggleUser = (id: string) => {
    setSelected(prev =>
      prev.includes(id)
        ? prev.filter(x => x !== id)
        : prev.length < needed ? [...prev, id] : prev
    )
  }

  return (
    <div className="card border-yellow-700/40 bg-yellow-900/5">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between text-left"
      >
        <span className="text-sm font-semibold text-yellow-400">🛠 Panel de Testing (Admin)</span>
        <span className="text-slate-500 text-xs">{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div className="mt-4 space-y-5">
          {/* ─── Force match section ─────────────────────────────────── */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Forzar Partida</h3>

            {/* Mode selector */}
            <div className="flex gap-2 flex-wrap">
              {(['SOLO_1V1', 'SOLO_5V5', 'PREMADE_5V5'] as QueueMode[]).map(m => (
                <button
                  key={m}
                  onClick={() => { setMode(m); setSelected([]) }}
                  className={`px-3 py-1 rounded text-xs font-semibold border transition-colors ${
                    mode === m
                      ? 'border-yellow-500 bg-yellow-900/30 text-yellow-300'
                      : 'border-slate-700 text-slate-400 hover:border-slate-500'
                  }`}
                >
                  {MODE_LABELS[m]}
                </button>
              ))}
            </div>
            <div className="flex gap-4 flex-wrap">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoAccept}
                  onChange={e => setAutoAccept(e.target.checked)}
                  className="accent-yellow-400"
                />
                <span className="text-xs text-slate-400">Auto-aceptar (IN_PROGRESS)</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={vsBot}
                  onChange={e => { setVsBot(e.target.checked); setSelected([]) }}
                  className="accent-yellow-400"
                />
                <span className="text-xs text-slate-400">
                  🤖 vs Bot {mode !== 'SOLO_1V1' ? `(selecciono 1, se rellena con ${expectedCount - 1} bots)` : '(solo selecciono yo)'}
                </span>
              </label>
            </div>

            {/* User picker */}
            <div className="space-y-1 text-xs">
              <p className="text-slate-500">
                {vsBot
                  ? `Seleccioná vos mismo (1/1) — los ${expectedCount - 1} slots restantes se asignan automático:`
                  : `Seleccioná ${needed} jugadores (${selected.length}/${needed}):`}
              </p>
              {isLoading && <p className="text-slate-600 py-2 text-center">Cargando usuarios...</p>}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 max-h-48 overflow-y-auto pr-1">
                {users.map(u => {
                  const isSelected = selected.includes(u.id)
                  const isDisabled = !isSelected && selected.length >= needed
                  return (
                    <label
                      key={u.id}
                      className={`flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer transition-colors select-none ${
                        isSelected
                          ? 'bg-yellow-900/30 border border-yellow-700/40'
                          : isDisabled
                          ? 'opacity-40 cursor-not-allowed bg-slate-800/40'
                          : 'bg-slate-800/40 hover:bg-slate-800 border border-transparent'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        disabled={isDisabled}
                        onChange={() => toggleUser(u.id)}
                        className="accent-yellow-400 shrink-0"
                      />
                      <span className="truncate text-slate-200">{u.steamUsername}</span>
                      <span className="text-slate-500 truncate ml-auto shrink-0">{u.faceitNickname ?? '—'}</span>
                    </label>
                  )
                })}
                {!isLoading && users.length === 0 && (
                  <p className="text-slate-600 col-span-2 py-2 text-center">No hay usuarios con FACEIT vinculado</p>
                )}
              </div>
            </div>

            <button
              onClick={() => { setResult(null); forceMatchMutation.mutate() }}
              disabled={selected.length !== needed || forceMatchMutation.isPending}
              className="btn-primary text-sm w-full disabled:opacity-50"
            >
              {forceMatchMutation.isPending
                ? 'Creando...'
                : `⚡ Forzar Partida (${selected.length}/${needed})`}
            </button>
          </div>

          {/* ─── Active matches section ──────────────────────────────── */}
          {activeMatches.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                Partidas Activas ({activeMatches.length})
              </h3>
              <div className="space-y-2">
                {activeMatches.map((m: any) => (
                  <div key={m.id} className="bg-slate-800/60 rounded-lg px-3 py-2 space-y-2">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="space-y-0.5">
                        <p className="text-xs font-semibold text-slate-200">
                          {MODE_LABELS[m.mode as QueueMode] ?? m.mode}
                          <span className="text-slate-500 font-normal ml-2">#{m.id.slice(-6)}</span>
                        </p>
                        <p className="text-[10px] text-slate-500">
                          {m.status} · {new Date(m.createdAt).toLocaleTimeString('es-AR')}
                        </p>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          onClick={() => resolveMutation.mutate({ matchId: m.id, winnerTeam: 1 })}
                          disabled={resolveMutation.isPending}
                          className="text-[10px] px-2 py-1 rounded bg-blue-900/40 border border-blue-700/40 text-blue-300 hover:bg-blue-900/60 disabled:opacity-50"
                        >
                          Equipo 1 gana
                        </button>
                        <button
                          onClick={() => resolveMutation.mutate({ matchId: m.id, winnerTeam: 2 })}
                          disabled={resolveMutation.isPending}
                          className="text-[10px] px-2 py-1 rounded bg-purple-900/40 border border-purple-700/40 text-purple-300 hover:bg-purple-900/60 disabled:opacity-50"
                        >
                          Equipo 2 gana
                        </button>
                      </div>
                    </div>
                    {/* Participants */}
                    <div className="flex gap-3 text-[10px] text-slate-400 flex-wrap">
                      {[1, 2].map(team => (
                        <div key={team} className="space-y-0.5">
                          <p className="font-semibold text-slate-300">Equipo {team}</p>
                          {m.participants
                            .filter((p: any) => p.team === team)
                            .map((p: any) => (
                              <p key={p.id}>{p.user.steamUsername}</p>
                            ))}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Result message */}
          {result && (
            <p className={`text-xs px-3 py-2 rounded ${
              result.startsWith('✅')
                ? 'bg-green-900/20 border border-green-800/40 text-green-400'
                : 'bg-red-900/20 border border-red-800/40 text-red-400'
            }`}>
              {result}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export function MatchmakingPage() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [selectedMode, setSelectedMode] = useState<QueueMode>('SOLO_5V5')
  const [faceitTeamId, setFaceitTeamId] = useState('')
  const [matchFound, setMatchFound] = useState<any | null>(null)
  const [acceptedCount, setAcceptedCount] = useState(0)
  const [accepted, setAccepted] = useState(false)
  const [queueError, setQueueError] = useState<string | null>(null)
  const [cancelledMsg, setCancelledMsg] = useState<{ text: string; type: 'info' | 'warn' } | null>(null)

  const { data: faceitTeams = [], isLoading: loadingTeams } = useQuery<{ teamId: string; name: string; avatar: string | null }[]>({
    queryKey: ['faceit-teams'],
    queryFn: () => api.get('/faceit/my-teams').then(r => r.data),
    enabled: !!user && selectedMode === 'PREMADE_5V5',
    retry: false,
  })

  const tier = user?.faceitLevel ? getTierFromLevel(user.faceitLevel) : null

  const { data: status, refetch: refetchStatus } = useQuery<QueueStatus>({
    queryKey: ['matchmaking-status'],
    queryFn: () => api.get('/matchmaking/queue/status').then(r => r.data),
    refetchInterval: 5000,
    enabled: !!user,
  })

  const joinMutation = useMutation({
    mutationFn: ({ mode, teamId }: { mode: QueueMode; teamId?: string }) =>
      api.post('/matchmaking/queue/join', { mode, faceitTeamId: teamId || undefined }),
    onSuccess: () => { setQueueError(null); setCancelledMsg(null); refetchStatus() },
    onError: (e: any) => setQueueError(e.response?.data?.error ?? 'Error al entrar en queue'),
  })

  const leaveMutation = useMutation({
    mutationFn: () => api.delete('/matchmaking/queue/leave'),
    onSuccess: () => refetchStatus(),
  })

  const acceptMutation = useMutation({
    mutationFn: (matchId: string) => api.post(`/matchmaking/matches/${matchId}/accept`),
    onSuccess: () => setAccepted(true),
  })

  const declineMutation = useMutation({
    mutationFn: (matchId: string) => api.post(`/matchmaking/matches/${matchId}/decline`),
    onSuccess: () => { setMatchFound(null); refetchStatus() },
  })

  const abandonMutation = useMutation({
    mutationFn: (matchId: string) => api.post(`/matchmaking/matches/${matchId}/abandon`),
    onSuccess: () => {
      refetchStatus()
      queryClient.invalidateQueries({ queryKey: ['me'] })
      queryClient.invalidateQueries({ queryKey: ['coin-history'] })
    },
  })

  // Socket events
  useEffect(() => {
    if (!socket.connected) socket.connect()

    socket.on('matchmaking:match_found', (payload) => {
      setMatchFound(payload)
      setAcceptedCount(0)
      setAccepted(false)
      refetchStatus()
    })
    socket.on('matchmaking:accept_update', ({ accepted: n }) => {
      setAcceptedCount(n)
    })
    socket.on('matchmaking:match_start', () => {
      setMatchFound(null)
      refetchStatus()
      queryClient.invalidateQueries({ queryKey: ['matchmaking-status'] })
      // Force immediate refetch so the deducted entry fee is reflected right away
      queryClient.refetchQueries({ queryKey: ['me'] })
    })
    socket.on('matchmaking:match_cancelled', ({ reason, requeued }: { reason: string; requeued?: boolean }) => {
      setMatchFound(null)
      setAccepted(false)
      refetchStatus()
      if (reason === 'timeout') {
        if (requeued) {
          setCancelledMsg({ text: 'Tiempo agotado — volviste a la queue automáticamente.', type: 'info' })
        } else {
          setCancelledMsg({ text: 'No aceptaste a tiempo. Volvé a buscar partida cuando quieras.', type: 'warn' })
        }
      } else if (reason === 'player_declined') {
        if (requeued) {
          setCancelledMsg({ text: 'Un jugador rechazó la partida — volviste a la queue automáticamente.', type: 'info' })
        } else {
          setCancelledMsg({ text: 'La partida fue rechazada por otro jugador.', type: 'warn' })
        }
      }
    })
    socket.on('matchmaking:match_completed', () => {
      queryClient.invalidateQueries({ queryKey: ['matchmaking-status'] })
      queryClient.invalidateQueries({ queryKey: ['matchmaking-history'] })
      queryClient.invalidateQueries({ queryKey: ['profile'] })
      queryClient.invalidateQueries({ queryKey: ['me'] })
      queryClient.invalidateQueries({ queryKey: ['coin-history'] })
    })
    return () => {
      socket.off('matchmaking:match_found')
      socket.off('matchmaking:accept_update')
      socket.off('matchmaking:match_start')
      socket.off('matchmaking:match_cancelled')
      socket.off('matchmaking:match_completed')
      socket.off('matchmaking:result_reported')
      socket.off('matchmaking:dispute')
    }
  }, [queryClient, refetchStatus])

  if (!user) {
    return (
      <div className="text-center py-16">
        <p className="text-slate-400 mb-4">Iniciá sesión para acceder al matchmaking.</p>
        <SteamLoginButton className="btn-primary" />
      </div>
    )
  }

  const inQueue = status?.inQueue
  const activeMatch = !inQueue && status && 'activeMatch' in status ? status.activeMatch : null
  const totalInMatch = matchFound ? matchFound.team1.length + matchFound.team2.length : 0

  const modes: { mode: QueueMode; players: string; desc: string; faceitUrl: string }[] = [
    { mode: 'SOLO_1V1', players: '1v1', desc: 'Duelo individual', faceitUrl: 'https://www.faceit.com/en/club/b13db4cd-aeae-44d4-a2ec-5a873066a3cd/queue/301e2793-a607-41c4-8d5f-1f7a94497e88/chat' },
    { mode: 'SOLO_5V5', players: '5v5', desc: 'Mix balanceado por ELO', faceitUrl: 'https://www.faceit.com/en/club/b13db4cd-aeae-44d4-a2ec-5a873066a3cd/queue/71b5a63d-5897-49e9-a08e-d800ac97fcb3/chat' },
    { mode: 'PREMADE_5V5', players: '5v5', desc: 'Tu equipo de FACEIT', faceitUrl: 'https://www.faceit.com/en/club/b13db4cd-aeae-44d4-a2ec-5a873066a3cd/queue/b54265a1-ba70-47e5-a56f-8bbf9f37939c/chat' },
  ]

  return (
    <div className="space-y-5">
      {/* Match found modal */}
      {matchFound && !accepted && (
        <MatchFoundModal
          matchId={matchFound.matchId}
          team1={matchFound.team1}
          team2={matchFound.team2}
          prizePool={matchFound.prizePool}
          entryFee={matchFound.entryFee}
          acceptedCount={acceptedCount}
          totalCount={totalInMatch}
          onAccept={() => acceptMutation.mutate(matchFound.matchId)}
          onDecline={() => declineMutation.mutate(matchFound.matchId)}
          isPending={acceptMutation.isPending || declineMutation.isPending}
        />
      )}

      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold">Matchmaking</h1>
        <p className="text-slate-400 text-sm mt-1">Jugá partidas pagadas contra jugadores de tu nivel.</p>
      </div>

      {/* Cancelled match notice */}
      {cancelledMsg && (
        <div className={`flex items-start justify-between gap-3 px-4 py-3 rounded-xl border text-sm ${
          cancelledMsg.type === 'info'
            ? 'border-brand-500/40 bg-brand-50 dark:bg-brand-950/30 text-brand-700 dark:text-brand-300'
            : 'border-yellow-400/40 bg-yellow-50 dark:bg-yellow-900/20 text-yellow-700 dark:text-yellow-400'
        }`}>
          <span>{cancelledMsg.text}</span>
          <button onClick={() => setCancelledMsg(null)} className="shrink-0 opacity-60 hover:opacity-100 text-lg leading-none">×</button>
        </div>
      )}

      {/* Active match */}
      {activeMatch && (
        <ActiveMatchView
          match={activeMatch}
          userId={user.id}
          onAbandon={() => abandonMutation.mutate(activeMatch.id)}
          isAbandoning={abandonMutation.isPending}
        />
      )}

      {/* Queue status */}
      {inQueue && status && 'position' in status && (
        <div className="card space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-semibold text-slate-200">En queue — {MODE_LABELS[status.mode]}</p>
              <p className="text-sm text-slate-400">
                Posición <span className="text-slate-200 font-bold">#{status.position}</span> de {status.total} jugadores
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
              <span className="text-xs text-green-400">Buscando</span>
            </div>
          </div>
          <a
            href={modes.find(m => m.mode === status.mode)?.faceitUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary text-sm w-full text-center"
          >
            Ir a la queue en FACEIT ↗
          </a>
          <button
            onClick={() => leaveMutation.mutate()}
            disabled={leaveMutation.isPending}
            className="btn-secondary text-sm w-full border-red-800 text-red-400 hover:bg-red-900/20"
          >
            Salir de la queue
          </button>
        </div>
      )}

      {/* Mode selector (only when not in queue and no active match) */}
      {!inQueue && !activeMatch && (
        <div className="space-y-3">
          <h2 className="font-semibold text-slate-200">Elegí el modo</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {modes.map(({ mode, players, desc, faceitUrl }) => {
              const isSelected = selectedMode === mode
              return (
                <button
                  key={mode}
                  onClick={() => { setSelectedMode(mode); setFaceitTeamId('') }}
                  className={`card text-left transition-all duration-150 cursor-pointer relative ${
                    isSelected
                      ? 'border-brand-500 bg-brand-50 dark:bg-brand-950/60 ring-2 ring-brand-500/30 dark:shadow-lg dark:shadow-brand-950/40'
                      : 'border-slate-700 hover:border-slate-500 hover:bg-slate-800/40'
                  }`}
                >
                  {isSelected && (
                    <span className="absolute top-3 right-3 flex items-center justify-center w-4 h-4 rounded-full bg-brand-500 text-white text-[9px] font-bold">
                      ✓
                    </span>
                  )}
                  <div className={`text-lg font-bold ${isSelected ? 'text-brand-400' : 'text-slate-100'}`}>
                    {players}
                  </div>
                  <div className={`text-sm ${isSelected ? 'text-slate-200' : 'text-slate-300'}`}>
                    {MODE_LABELS[mode]}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">{desc}</div>
                  <div className="mt-2 text-xs">
                    <span className="text-yellow-400 font-bold">1.000 coins</span>
                    <span className="text-slate-500"> entrada</span>
                  </div>
                  <a
                    href={faceitUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={e => e.stopPropagation()}
                    className="mt-2 flex items-center gap-1 text-xs text-orange-400 hover:text-orange-300"
                  >
                    <span>Ir a la queue en FACEIT</span>
                    <span>↗</span>
                  </a>
                </button>
              )
            })}
          </div>

          {/* PREMADE: team selector */}
          {selectedMode === 'PREMADE_5V5' && (
            <div className="card border-slate-600 bg-slate-800/40 space-y-3">
              <p className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                Equipo de FACEIT
              </p>
              <FaceitTeamPicker
                teams={faceitTeams}
                loading={loadingTeams}
                selectedTeamId={faceitTeamId}
                onSelect={(id) => setFaceitTeamId(id)}
              />
            </div>
          )}

          {queueError && (
            <div className="card border-red-800 bg-red-900/10 text-red-400 text-sm py-3">
              {queueError}
            </div>
          )}

          <button
            onClick={() => joinMutation.mutate({
              mode: selectedMode,
              teamId: selectedMode === 'PREMADE_5V5' ? faceitTeamId : undefined,
            })}
            disabled={
              joinMutation.isPending ||
              (user.coins ?? 0) < 1000 ||
              (selectedMode === 'PREMADE_5V5' && !faceitTeamId)
            }
            className="btn-primary w-full text-base py-3 disabled:opacity-50"
          >
            {joinMutation.isPending ? 'Entrando...' : `Buscar partida — ${MODE_LABELS[selectedMode]}`}
          </button>
        </div>
      )}

      {/* Secondary info strip: tier + requirements */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-slate-700 bg-slate-800/30 flex-1">
          <span className="text-xs text-slate-500 uppercase tracking-wider shrink-0">Tu nivel</span>
          {selectedMode === 'SOLO_1V1' ? (
            <span className="text-slate-400 text-xs">Abierto a todos</span>
          ) : tier ? (
            <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${TIER_COLORS[tier]}`}>
              {TIER_LABELS[tier]}
            </span>
          ) : (
            <span className="text-slate-500 text-xs">Sin datos FACEIT</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 rounded-xl border border-slate-700 bg-slate-800/30 flex-[2] text-xs text-slate-500">
          <span className="font-semibold text-slate-400 shrink-0">Requisitos:</span>
          <span>FACEIT <span className="text-slate-300">250+ partidas</span></span>
          <span>Steam <span className="text-slate-300">+3 años</span></span>
          <span>Mínimo <span className="text-yellow-600 dark:text-yellow-400 font-bold">1.000 coins</span></span>
        </div>
      </div>

      {/* History */}
      {user && <MatchHistory userId={user.id} />}

      {/* Coin balance history */}
      {user && <CoinHistory />}

      {/* Admin test panel */}
      {user?.isAdmin && <AdminTestPanel />}
    </div>
  )
}
