import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import { SteamLoginButton } from '../components/SteamLoginButton'
import { FaCoins } from 'react-icons/fa6'
import { MODE_LABELS, type QueueMode } from '@drxft/shared'

// ── Types ─────────────────────────────────────────────────────────────────────

type TxType =
  | 'MATCH_ENTRY'
  | 'MATCH_WIN'
  | 'MATCH_REFUND'
  | 'MATCH_ABANDON_PENALTY'
  | 'ADMIN_ADJUSTMENT'
  | 'PAYMENT'
  | 'MARKETPLACE_PURCHASE'
  | 'MARKETPLACE_REFUND'
  | 'TOURNAMENT_ESCROW_HOLD'
  | 'TOURNAMENT_ESCROW_RELEASE'
  | 'TOURNAMENT_ENTRY_FEE'
  | 'TOURNAMENT_ENTRY_REFUND'
  | 'TOURNAMENT_PRIZE_CHAMPION'
  | 'TOURNAMENT_PRIZE_RUNNER_UP'
  | 'TOURNAMENT_PRIZE_CREATOR'
  | 'SKIN_DEPOSIT'

interface CoinTx {
  id: string
  type: TxType
  amount: number
  balance: number
  description: string
  matchId: string | null
  tournamentId: string | null
  createdAt: string
  match?: { faceitMatchId: string | null; mode: string | null } | null
}

// ── Config ────────────────────────────────────────────────────────────────────

const TX_CONFIG: Record<TxType, { label: string; icon: string; color: string; bg: string; border: string }> = {
  MATCH_WIN:             { label: 'Victoria',      icon: '🏆', color: 'text-green-600 dark:text-green-400',   bg: 'bg-green-50 dark:bg-green-900/20',   border: 'border-green-200 dark:border-green-800/40' },
  MATCH_ENTRY:           { label: 'Entrada',        icon: '🎮', color: 'text-blue-600 dark:text-blue-400',     bg: 'bg-blue-50 dark:bg-blue-900/20',     border: 'border-blue-200 dark:border-blue-800/40' },
  MATCH_REFUND:          { label: 'Reembolso',      icon: '↩️', color: 'text-sky-600 dark:text-sky-400',       bg: 'bg-sky-50 dark:bg-sky-900/20',       border: 'border-sky-200 dark:border-sky-800/40' },
  MATCH_ABANDON_PENALTY: { label: 'Abandono',       icon: '🚪', color: 'text-orange-600 dark:text-orange-400', bg: 'bg-orange-50 dark:bg-orange-900/20', border: 'border-orange-200 dark:border-orange-800/40' },
  ADMIN_ADJUSTMENT:         { label: 'Ajuste',            icon: '⚙️', color: 'text-gray-500 dark:text-slate-400',    bg: 'bg-gray-50 dark:bg-slate-800/40',    border: 'border-gray-200 dark:border-slate-700' },
  PAYMENT:                  { label: 'Compra',            icon: '💳', color: 'text-brand-600 dark:text-brand-400',   bg: 'bg-brand-50 dark:bg-brand-900/20',   border: 'border-brand-200 dark:border-brand-800/40' },
  MARKETPLACE_PURCHASE:     { label: 'Marketplace',       icon: '🛒', color: 'text-purple-600 dark:text-purple-400', bg: 'bg-purple-50 dark:bg-purple-900/20', border: 'border-purple-200 dark:border-purple-800/40' },
  MARKETPLACE_REFUND:       { label: 'Dev. Marketplace',  icon: '↩️', color: 'text-purple-500 dark:text-purple-400', bg: 'bg-purple-50 dark:bg-purple-900/20', border: 'border-purple-200 dark:border-purple-800/40' },
  // ── Tournament ──────────────────────────────────────────────────────────────
  TOURNAMENT_ESCROW_HOLD:   { label: 'Escrow torneo',     icon: '🔒', color: 'text-orange-600 dark:text-orange-400', bg: 'bg-orange-50 dark:bg-orange-900/20', border: 'border-orange-200 dark:border-orange-800/40' },
  TOURNAMENT_ESCROW_RELEASE:{ label: 'Escrow devuelto',   icon: '🔓', color: 'text-sky-600 dark:text-sky-400',      bg: 'bg-sky-50 dark:bg-sky-900/20',       border: 'border-sky-200 dark:border-sky-800/40' },
  TOURNAMENT_ENTRY_FEE:     { label: 'Entrada torneo',    icon: '🏟️', color: 'text-red-600 dark:text-red-400',      bg: 'bg-red-50 dark:bg-red-900/20',       border: 'border-red-200 dark:border-red-800/40' },
  TOURNAMENT_ENTRY_REFUND:  { label: 'Dev. torneo',       icon: '↩️', color: 'text-sky-600 dark:text-sky-400',      bg: 'bg-sky-50 dark:bg-sky-900/20',       border: 'border-sky-200 dark:border-sky-800/40' },
  TOURNAMENT_PRIZE_CHAMPION:{ label: 'Premio campeón',    icon: '🏆', color: 'text-yellow-600 dark:text-yellow-400',bg: 'bg-yellow-50 dark:bg-yellow-900/20', border: 'border-yellow-200 dark:border-yellow-800/40' },
  TOURNAMENT_PRIZE_RUNNER_UP:{ label: 'Premio subcampeón',icon: '🥈', color: 'text-slate-400 dark:text-slate-300',  bg: 'bg-slate-50 dark:bg-slate-800/40',   border: 'border-slate-200 dark:border-slate-700' },
  TOURNAMENT_PRIZE_CREATOR: { label: 'Comisión torneo',   icon: '🎯', color: 'text-brand-600 dark:text-brand-400',  bg: 'bg-brand-50 dark:bg-brand-900/20',   border: 'border-brand-200 dark:border-brand-800/40' },
  SKIN_DEPOSIT:             { label: 'Depósito skins',    icon: '💎', color: 'text-violet-600 dark:text-violet-400',bg: 'bg-violet-50 dark:bg-violet-900/20', border: 'border-violet-200 dark:border-violet-800/40' },
}

const MATCH_TYPES: TxType[] = ['MATCH_WIN', 'MATCH_ENTRY', 'MATCH_REFUND', 'MATCH_ABANDON_PENALTY']
const TOURNAMENT_TYPES: TxType[] = [
  'TOURNAMENT_ESCROW_HOLD', 'TOURNAMENT_ESCROW_RELEASE',
  'TOURNAMENT_ENTRY_FEE', 'TOURNAMENT_ENTRY_REFUND',
  'TOURNAMENT_PRIZE_CHAMPION', 'TOURNAMENT_PRIZE_RUNNER_UP', 'TOURNAMENT_PRIZE_CREATOR',
]

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatDate(iso: string) {
  const d = new Date(iso)
  return d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' })
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
}

// ── Single row ────────────────────────────────────────────────────────────────

function TxRow({ tx }: { tx: CoinTx }) {
  const cfg = TX_CONFIG[tx.type] ?? TX_CONFIG.ADMIN_ADJUSTMENT
  const isMatch  = MATCH_TYPES.includes(tx.type)
  const modeLabel = tx.match?.mode ? (MODE_LABELS[tx.match.mode as QueueMode] ?? tx.match.mode) : null
  const faceitUrl = tx.match?.faceitMatchId
    ? `https://www.faceit.com/en/cs2/room/${tx.match.faceitMatchId}`
    : null

  return (
    <tr className="border-b border-gray-100 dark:border-slate-800 hover:bg-gray-50/60 dark:hover:bg-slate-800/30 transition-colors group">
      {/* Date */}
      <td className="px-4 py-3 whitespace-nowrap">
        <p className="text-xs font-medium text-gray-700 dark:text-slate-300">{formatDate(tx.createdAt)}</p>
        <p className="text-[11px] text-gray-400 dark:text-slate-500">{formatTime(tx.createdAt)}</p>
      </td>

      {/* Type badge */}
      <td className="px-3 py-3 whitespace-nowrap">
        <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full border ${cfg.bg} ${cfg.color} ${cfg.border}`}>
          <span className="text-xs leading-none">{cfg.icon}</span>
          {cfg.label}
        </span>
      </td>

      {/* Description + context */}
      <td className="px-3 py-3 min-w-0 max-w-[280px]">
        <div className="flex items-start gap-2 flex-wrap">
          <span className="text-sm text-gray-700 dark:text-slate-300 break-words leading-snug">
            {tx.description}
          </span>
          {isMatch && modeLabel && (
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 shrink-0">
              {modeLabel}
            </span>
          )}
          {faceitUrl && (
            <a
              href={faceitUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400 border border-orange-200 dark:border-orange-700/40 hover:bg-orange-100 dark:hover:bg-orange-900/40 transition-colors"
              title="Ver partida en FACEIT"
              onClick={e => e.stopPropagation()}
            >
              FACEIT
              <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
              </svg>
            </a>
          )}
        </div>
      </td>

      {/* Amount */}
      <td className="px-3 py-3 whitespace-nowrap text-right">
        <span className={`text-sm font-bold tabular-nums ${tx.amount > 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500 dark:text-red-400'}`}>
          {tx.amount > 0 ? '+' : ''}{tx.amount.toLocaleString()}
        </span>
      </td>

      {/* Balance after */}
      <td className="px-4 py-3 whitespace-nowrap text-right">
        <span className="text-xs tabular-nums text-gray-500 dark:text-slate-400 flex items-center justify-end gap-1">
          {tx.balance.toLocaleString()}
          <FaCoins className="w-3 h-3 text-yellow-500 shrink-0" />
        </span>
      </td>
    </tr>
  )
}

// ── Mobile card ───────────────────────────────────────────────────────────────

function TxCard({ tx }: { tx: CoinTx }) {
  const cfg = TX_CONFIG[tx.type] ?? TX_CONFIG.ADMIN_ADJUSTMENT
  const isMatch  = MATCH_TYPES.includes(tx.type)
  const modeLabel = tx.match?.mode ? (MODE_LABELS[tx.match.mode as QueueMode] ?? tx.match.mode) : null
  const faceitUrl = tx.match?.faceitMatchId
    ? `https://www.faceit.com/en/cs2/room/${tx.match.faceitMatchId}`
    : null

  return (
    <div className="flex items-start gap-3 px-4 py-3 border-b border-gray-100 dark:border-slate-800 last:border-0">
      {/* Icon */}
      <span className={`mt-0.5 text-base w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${cfg.bg} ${cfg.border} border`}>
        {cfg.icon}
      </span>

      {/* Main */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
          <span className={`text-[11px] font-bold ${cfg.color}`}>{cfg.label}</span>
          {isMatch && modeLabel && (
            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
              {modeLabel}
            </span>
          )}
        </div>
        <p className="text-xs text-gray-600 dark:text-slate-400 break-words leading-snug">{tx.description}</p>
        <div className="flex items-center gap-2 mt-1">
          <p className="text-[11px] text-gray-400 dark:text-slate-500">
            {formatDate(tx.createdAt)} {formatTime(tx.createdAt)}
          </p>
          {faceitUrl && (
            <a
              href={faceitUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[10px] font-semibold text-orange-500 dark:text-orange-400 hover:underline"
            >
              Ver en FACEIT ↗
            </a>
          )}
        </div>
      </div>

      {/* Amount + balance */}
      <div className="text-right shrink-0">
        <p className={`text-sm font-bold tabular-nums ${tx.amount > 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500 dark:text-red-400'}`}>
          {tx.amount > 0 ? '+' : ''}{tx.amount.toLocaleString()}
        </p>
        <p className="text-[11px] text-gray-400 dark:text-slate-500 tabular-nums flex items-center justify-end gap-0.5 mt-0.5">
          {tx.balance.toLocaleString()} <FaCoins className="w-2.5 h-2.5 text-yellow-500" />
        </p>
      </div>
    </div>
  )
}

// ── Filters ───────────────────────────────────────────────────────────────────

type Filter = 'all' | 'matches' | 'tournaments' | 'payments' | 'marketplace'

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all',         label: 'Todo' },
  { key: 'matches',     label: 'Partidas' },
  { key: 'tournaments', label: 'Torneos' },
  { key: 'payments',    label: 'Compras' },
  { key: 'marketplace', label: 'Marketplace' },
]

function applyFilter(txs: CoinTx[], f: Filter): CoinTx[] {
  if (f === 'all')         return txs
  if (f === 'matches')     return txs.filter(tx => MATCH_TYPES.includes(tx.type))
  if (f === 'tournaments') return txs.filter(tx => TOURNAMENT_TYPES.includes(tx.type))
  if (f === 'payments')    return txs.filter(tx => tx.type === 'PAYMENT')
  if (f === 'marketplace') return txs.filter(tx => tx.type === 'MARKETPLACE_PURCHASE' || tx.type === 'MARKETPLACE_REFUND')
  return txs
}

// ── Page ──────────────────────────────────────────────────────────────────────

export function WalletPage() {
  const { user } = useAuth()
  const [searchParams] = useSearchParams()
  const tournamentParam = searchParams.get('tournament')
  const [filter, setFilter] = useState<Filter>('all')
  const [historyOpen, setHistoryOpen] = useState(false)

  // Fetch tournament details when coming from a registration intent
  const { data: linkedTournament } = useQuery<{ id: string; name: string; entryFee: number } | null>({
    queryKey: ['wallet-linked-tournament', tournamentParam],
    queryFn: () => tournamentParam
      ? api.get(`/tournaments/${tournamentParam}`).then(r => ({
          id: r.data.id,
          name: r.data.name,
          entryFee: r.data.entryFee,
        }))
      : Promise.resolve(null),
    enabled: !!tournamentParam,
  })

  const { data: txs = [], isLoading } = useQuery<CoinTx[]>({
    queryKey: ['coin-history'],
    queryFn: () => api.get('/matchmaking/coins/history').then(r => r.data),
    enabled: !!user,
  })

  const { data: pending } = useQuery<{ deposits: { id: string; totalCoinsOffer: number; releaseAt: string; tradeAcceptedAt: string }[]; totalHeldCoins: number }>({
    queryKey: ['skin-deposits-pending'],
    queryFn: () => api.get('/skin-deposits/mine/pending').then(r => r.data),
    enabled: !!user,
    refetchInterval: 60_000,
  })

  if (!user) {
    return (
      <div className="text-center py-20 space-y-4">
        <p className="text-gray-500 dark:text-slate-400">Iniciá sesión para ver tu historial.</p>
        <SteamLoginButton className="btn-primary" />
      </div>
    )
  }

  const filtered = applyFilter(txs, filter)

  // Coins needed to register for the linked tournament (difference, not full fee)
  const neededCoins = linkedTournament
    ? Math.max(0, linkedTournament.entryFee - (user.coins ?? 0))
    : 0
  const depositLinkBase = (path: string) =>
    tournamentParam
      ? `${path}?tournament=${tournamentParam}&amount=${neededCoins}`
      : path

  // Stats
  const totalWon  = txs.filter(t => t.type === 'MATCH_WIN').reduce((s, t) => s + t.amount, 0)
  const totalLost = txs.filter(t => t.type === 'MATCH_ENTRY').reduce((s, t) => s + Math.abs(t.amount), 0)
  const totalPaid = txs.filter(t => t.type === 'PAYMENT').reduce((s, t) => s + t.amount, 0)
  const matchCount = new Set(txs.filter(t => t.matchId).map(t => t.matchId)).size

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-slate-100">Mi billetera</h1>
        <p className="text-gray-500 dark:text-slate-400 text-sm mt-1">
          Balance, depósitos y movimientos de coins.
        </p>
      </div>

      {/* Balance + deposit options */}
      <div className="space-y-3">
        {/* Balance row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="card text-center py-4 space-y-1">
            <p className="text-[11px] text-gray-500 dark:text-slate-500 uppercase tracking-wide font-medium">Balance actual</p>
            <p className="text-xl font-black tabular-nums text-gray-900 dark:text-slate-100 flex items-center justify-center gap-1.5">
              {(user.coins ?? 0).toLocaleString()} <FaCoins className="w-4 h-4 text-yellow-500" />
            </p>
          </div>
          <div className="card text-center py-4 space-y-1">
            <p className="text-[11px] text-gray-500 dark:text-slate-500 uppercase tracking-wide font-medium">Ganado (partidas)</p>
            <p className="text-xl font-black tabular-nums text-green-600 dark:text-green-400">+{totalWon.toLocaleString()}</p>
          </div>
          <div className="card text-center py-4 space-y-1">
            <p className="text-[11px] text-gray-500 dark:text-slate-500 uppercase tracking-wide font-medium">Invertido (entradas)</p>
            <p className="text-xl font-black tabular-nums text-red-500 dark:text-red-400">-{totalLost.toLocaleString()}</p>
          </div>
          <div className="card text-center py-4 space-y-1">
            <p className="text-[11px] text-gray-500 dark:text-slate-500 uppercase tracking-wide font-medium">Coins comprados</p>
            <p className="text-xl font-black tabular-nums text-brand-600 dark:text-brand-400">+{totalPaid.toLocaleString()}</p>
          </div>
        </div>

        {/* Tournament registration intent banner */}
        {linkedTournament && (() => {
          const userCoins   = user.coins ?? 0
          const hasShortfall = neededCoins < linkedTournament.entryFee && neededCoins > 0
          return (
            <div className="rounded-2xl border border-brand-500/30 bg-brand-950/30 px-5 py-4 flex items-start gap-4">
              <span className="text-2xl shrink-0 mt-0.5">🎮</span>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold uppercase tracking-widest text-brand-400 mb-1">Inscripción pendiente</p>
                <p className="text-sm font-semibold text-slate-100 truncate">{linkedTournament.name}</p>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  {hasShortfall ? (
                    <>
                      Te faltan{' '}
                      <strong className="text-yellow-300">{neededCoins.toLocaleString()} coins</strong>{' '}
                      para inscribirte{' '}
                      <span className="text-slate-500">(tenés {userCoins.toLocaleString()} · fee {linkedTournament.entryFee.toLocaleString()})</span>.
                      {' '}Elegí un método de recarga y te inscribimos automáticamente.
                    </>
                  ) : (
                    <>
                      Elegí un método de pago. Al acreditarse{' '}
                      <strong className="text-yellow-300">{neededCoins.toLocaleString()} coins</strong>,
                      te inscribiremos automáticamente.
                    </>
                  )}
                </p>
              </div>
            </div>
          )
        })()}

        {/* Deposit options */}
        <div>
          <p className="text-xs font-semibold text-gray-400 dark:text-slate-500 uppercase tracking-wider mb-3">Cargar coins</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

            {/* Transferencia bancaria — primero, sin comisión */}
            <Link
              to={depositLinkBase('/wallet/deposit-bank-transfer')}
              className="relative overflow-hidden rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-emerald-950/60 to-slate-900 hover:border-emerald-400/50 hover:from-emerald-900/40 transition-all duration-200 group shadow-lg hover:shadow-emerald-500/10 p-5 flex flex-col gap-4"
            >
              <div className="flex items-center justify-between">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center text-2xl shadow-inner">
                  🏦
                </div>
                <span className="text-emerald-400/60 group-hover:text-emerald-400 transition-colors text-lg font-light">→</span>
              </div>

              <div>
                <p className="font-bold text-base text-slate-100 group-hover:text-emerald-200 transition-colors mb-1">
                  Transferencia bancaria
                </p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Pagá por CBU o alias directamente desde tu banco.
                </p>
              </div>

              <div className="flex items-center gap-2 pt-1 border-t border-slate-700/50">
                <span className="text-[11px] font-semibold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-full px-2.5 py-0.5">
                  Sin comisión · 1 ARS = 1 coin
                </span>
                <span className="text-[11px] text-slate-500">Suele acreditarse en pocas horas</span>
              </div>
            </Link>

            {/* CS2 Skins */}
            <Link
              to="/wallet/deposit-skins"
              className="relative overflow-hidden rounded-2xl border border-violet-500/25 bg-gradient-to-br from-violet-950/60 to-slate-900 hover:border-violet-400/50 hover:from-violet-900/40 transition-all duration-200 group shadow-lg hover:shadow-violet-500/10 p-5 flex flex-col gap-4"
            >
              {/* Decorative glow */}
              <div className="pointer-events-none absolute -top-8 -right-8 w-32 h-32 rounded-full bg-violet-500/10 blur-2xl group-hover:bg-violet-500/20 transition-all" />

              <div className="flex items-center justify-between">
                <div className="w-12 h-12 rounded-2xl bg-violet-500/15 border border-violet-500/25 flex items-center justify-center text-2xl shadow-inner">
                  💎
                </div>
                <span className="text-violet-400/60 group-hover:text-violet-400 transition-colors text-lg font-light">→</span>
              </div>

              <div>
                <p className="font-bold text-base text-slate-100 group-hover:text-violet-200 transition-colors mb-1">
                  Skins de CS2
                </p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Convertí tus skins en coins al instante.
                </p>
              </div>

              <div className="flex items-center gap-2 pt-1 border-t border-slate-700/50">
                <span className="text-[11px] text-slate-500">Hold 8 días</span>
              </div>
            </Link>

            {/* MercadoPago — último, con aclaración de comisión */}
            <Link
              to={depositLinkBase('/wallet/deposit-money')}
              className="relative overflow-hidden rounded-2xl border border-brand-500/25 bg-gradient-to-br from-brand-950/60 to-slate-900 hover:border-brand-400/50 hover:from-brand-900/50 transition-all duration-200 group shadow-lg hover:shadow-brand-500/10 p-5 flex flex-col gap-4"
            >
              {/* Decorative depth corner */}
              <div className="pointer-events-none absolute inset-0 rounded-2xl" style={{ boxShadow: 'inset 0 0.5px 0 rgba(255,255,255,0.06)' }} />

              <div className="flex items-center justify-between">
                <div className="w-12 h-12 rounded-2xl bg-brand-500/15 border border-brand-500/25 flex items-center justify-center text-2xl shadow-inner">
                  💳
                </div>
                <span className="text-brand-400/60 group-hover:text-brand-400 transition-colors text-lg font-light">→</span>
              </div>

              <div>
                <p className="font-bold text-base text-slate-100 group-hover:text-brand-200 transition-colors mb-1">
                  MercadoPago
                </p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Tarjeta de crédito/débito o billetera virtual. Acreditación inmediata.
                </p>
              </div>

              <div className="flex flex-col gap-1.5 pt-1 border-t border-slate-700/50">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold text-brand-400 bg-brand-500/10 border border-brand-500/20 rounded-full px-2.5 py-0.5">
                    1 ARS neto = 1 coin
                  </span>
                </div>
                <p className="text-[11px] text-amber-400/60 leading-snug">
                  ⚠️ MercadoPago aplica ~8% de comisión · Ej: 1.000 coins → ~$1.087 ARS
                </p>
              </div>
            </Link>

          </div>
        </div>

        {/* Withdraw section */}
        <div>
          <p className="text-xs font-semibold text-gray-400 dark:text-slate-500 uppercase tracking-wider mb-3">Retirar coins</p>
          <Link
            to="/withdraw"
            className="relative overflow-hidden rounded-2xl border border-orange-500/25 bg-gradient-to-br from-orange-950/60 to-slate-900 hover:border-orange-400/50 hover:from-orange-900/40 transition-all duration-200 group shadow-lg hover:shadow-orange-500/10 p-5 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between">
              <div className="w-12 h-12 rounded-2xl bg-orange-500/15 border border-orange-500/25 flex items-center justify-center text-2xl shadow-inner">
                💸
              </div>
              <span className="text-orange-400/60 group-hover:text-orange-400 transition-colors text-lg font-light">→</span>
            </div>
            <div>
              <p className="font-bold text-base text-slate-100 group-hover:text-orange-200 transition-colors mb-1">
                Retiro de Dinero (ARS)
              </p>
              <p className="text-xs text-slate-400 leading-relaxed">
                Convertí tus coins en pesos y recibilos en tu cuenta bancaria.
              </p>
            </div>
            <div className="flex items-center gap-2 pt-1 border-t border-slate-700/50">
              <span className="text-[11px] font-semibold text-orange-400 bg-orange-500/10 border border-orange-500/20 rounded-full px-2.5 py-0.5">
                10% comisión · Mín. 5.000 coins
              </span>
              <span className="text-[11px] text-slate-500">Acreditación en horas hábiles</span>
            </div>
          </Link>
        </div>
      </div>

      {/* Coins en proceso (skin deposits in HELD) */}
      {pending && pending.totalHeldCoins > 0 && (
        <div className="card border-violet-500/20 bg-violet-500/5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold text-sm text-violet-300 flex items-center gap-1.5">
              🔒 Coins en proceso
            </p>
            <p className="text-lg font-bold text-violet-300 flex items-center gap-1">
              <FaCoins className="w-4 h-4" /> {pending.totalHeldCoins.toLocaleString()}
            </p>
          </div>
          <div className="space-y-1">
            {pending.deposits.slice(0, 3).map(d => {
              const accepted = new Date(d.tradeAcceptedAt).getTime()
              const release = new Date(d.releaseAt).getTime()
              const total = release - accepted
              const elapsed = Date.now() - accepted
              const pct = Math.min(100, Math.max(0, (elapsed / total) * 100))
              const remainingMs = release - Date.now()
              const remDays = Math.max(0, Math.floor(remainingMs / (24 * 3600_000)))
              const remHours = Math.max(0, Math.floor((remainingMs % (24 * 3600_000)) / 3600_000))
              return (
                <div key={d.id} className="text-xs space-y-0.5">
                  <div className="flex justify-between">
                    <span className="text-slate-300">+{d.totalCoinsOffer.toLocaleString()}</span>
                    <span className="text-slate-500">en {remDays}d {remHours}h</span>
                  </div>
                  <div className="w-full bg-slate-800 rounded-full h-1 overflow-hidden">
                    <div className="bg-violet-500 h-full transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              )
            })}
            {pending.deposits.length > 3 && (
              <p className="text-[10px] text-slate-500">+{pending.deposits.length - 3} más</p>
            )}
          </div>
        </div>
      )}

      {/* History — collapsible */}
      <div className="space-y-3">
        <button
          onClick={() => setHistoryOpen(o => !o)}
          className="w-full flex items-center justify-between px-4 py-3 rounded-xl border border-slate-700/60 bg-slate-900/60 hover:border-slate-600 hover:bg-slate-800/60 transition-all duration-150 group"
        >
          <div className="flex items-center gap-2.5">
            <span className="w-2 h-2 rounded-full bg-brand-400/70 inline-block shrink-0" />
            <p className="text-sm font-semibold text-slate-200 uppercase tracking-wider">Historial de movimientos</p>
            {!isLoading && txs.length > 0 && (
              <span className="text-[10px] font-bold text-brand-400 bg-brand-500/10 border border-brand-500/25 rounded-full px-2 py-0.5 tabular-nums">
                {txs.length}{txs.length >= 50 ? '+' : ''}
              </span>
            )}
          </div>
          <span className={`text-slate-400 group-hover:text-slate-200 transition-all duration-200 text-sm ${historyOpen ? 'rotate-180' : ''}`}>
            ▼
          </span>
        </button>

        {historyOpen && (
          <>
            {/* Filter tabs */}
            <div className="flex items-center gap-1 p-1 rounded-xl bg-gray-100 dark:bg-slate-800 w-fit">
              {FILTERS.map(f => (
                <button
                  key={f.key}
                  onClick={() => setFilter(f.key)}
                  className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                    filter === f.key
                      ? 'bg-white dark:bg-slate-700 text-gray-900 dark:text-slate-100 shadow-sm'
                      : 'text-gray-500 dark:text-slate-400 hover:text-gray-700 dark:hover:text-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {/* Table */}
            <div className="card overflow-hidden p-0">
              {isLoading ? (
                <div className="py-16 text-center text-gray-400 dark:text-slate-500 text-sm">Cargando historial...</div>
              ) : filtered.length === 0 ? (
                <div className="py-16 text-center text-gray-400 dark:text-slate-500 text-sm">
                  {filter === 'all' ? 'No hay movimientos registrados aún.' : 'No hay movimientos de este tipo.'}
                </div>
              ) : (
                <>
                  {/* Desktop table */}
                  <div className="hidden sm:block overflow-x-auto">
                    <table className="w-full text-left">
                      <thead>
                        <tr className="border-b border-gray-100 dark:border-slate-800">
                          <th className="px-4 py-2.5 text-[11px] font-semibold text-gray-400 dark:text-slate-500 uppercase tracking-wide">Fecha</th>
                          <th className="px-3 py-2.5 text-[11px] font-semibold text-gray-400 dark:text-slate-500 uppercase tracking-wide">Tipo</th>
                          <th className="px-3 py-2.5 text-[11px] font-semibold text-gray-400 dark:text-slate-500 uppercase tracking-wide">Descripción</th>
                          <th className="px-3 py-2.5 text-[11px] font-semibold text-gray-400 dark:text-slate-500 uppercase tracking-wide text-right">Coins</th>
                          <th className="px-4 py-2.5 text-[11px] font-semibold text-gray-400 dark:text-slate-500 uppercase tracking-wide text-right">Balance</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filtered.map(tx => <TxRow key={tx.id} tx={tx} />)}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile card list */}
                  <div className="sm:hidden divide-y divide-gray-100 dark:divide-slate-800">
                    {filtered.map(tx => <TxCard key={tx.id} tx={tx} />)}
                  </div>
                </>
              )}
            </div>

            {txs.length >= 50 && (
              <p className="text-center text-xs text-gray-500 dark:text-slate-500">
                Mostrando los últimos 50 movimientos.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  )
}
