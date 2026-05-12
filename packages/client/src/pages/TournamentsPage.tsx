import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { FaCoins } from 'react-icons/fa6'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import type { Tournament, TournamentStatus } from '@drxft/shared'

const TYPE_LABELS: Record<string, string> = {
  GROUP_STAGE: 'Grupos + Playoff',
  DIRECT_ELIMINATION: 'Eliminación directa',
  SWISS: 'Swiss System',
}

const TYPE_COLORS: Record<string, string> = {
  GROUP_STAGE:        'bg-blue-100   text-blue-700   dark:bg-blue-900/50   dark:text-blue-300',
  DIRECT_ELIMINATION: 'bg-orange-100 text-orange-700 dark:bg-orange-900/50 dark:text-orange-300',
  SWISS:              'bg-brand-100  text-brand-700  dark:bg-brand-900/50  dark:text-brand-300',
}

const FORMAT_LABELS: Record<string, string> = {
  DRAFT: 'Draft',
  PREMADE: 'Premade',
}

const FORMAT_COLORS: Record<string, string> = {
  DRAFT:   'bg-purple-100 text-purple-700 dark:bg-purple-900/50 dark:text-purple-300',
  PREMADE: 'bg-teal-100   text-teal-700   dark:bg-teal-900/50   dark:text-teal-300',
}

const STATUS_LABELS: Record<TournamentStatus, string> = {
  UPCOMING: 'Próximamente',
  REGISTRATION_OPEN: 'Inscripciones abiertas',
  DRAFT: 'En draft',
  ONGOING: 'En curso',
  COMPLETED: 'Finalizado',
}

const STATUS_COLORS: Record<TournamentStatus, string> = {
  UPCOMING:          'bg-slate-700 text-slate-300',
  REGISTRATION_OPEN: 'bg-green-100  text-green-700  dark:bg-green-900  dark:text-green-300',
  DRAFT:             'bg-purple-100 text-purple-700 dark:bg-purple-900 dark:text-purple-300',
  ONGOING:           'bg-blue-100   text-blue-700   dark:bg-blue-900   dark:text-blue-300',
  COMPLETED:         'bg-slate-800 text-slate-500',
}

type WinnerEntry = {
  steamUsername: string
  steamAvatar: string | null
  faceitTeamName: string | null
  faceitTeamAvatar: string | null
}

type TournamentWithCounts = Tournament & {
  confirmedCount: number
  waitlistedCount: number
  prizePool: number
  entryFee: number
  coinsRunnerUp: number
  isRegistered: boolean
  isOfficial: boolean
  winners?: WinnerEntry[]
  runnerUp?: WinnerEntry[]
  scheduledStartAt?: string | null
  checkInOpenAt?: string | null
}

export function TournamentsPage() {
  const { user } = useAuth()
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming')

  const { data: tournaments = [], isLoading } = useQuery<TournamentWithCounts[]>({
    queryKey: ['tournaments', tab],
    queryFn: () => api.get(`/tournaments?tab=${tab}`).then(r => r.data),
    // Refresh every 30 s while the tab is visible so prize pool stays live
    refetchInterval: tab === 'upcoming' ? 30_000 : false,
    refetchIntervalInBackground: false,
  })

  // Split: user's active tournaments vs everything else (only relevant on upcoming tab)
  const myActive = tab === 'upcoming' ? tournaments.filter(t => t.isRegistered) : []
  const rest      = tab === 'upcoming' ? tournaments.filter(t => !t.isRegistered) : tournaments

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Torneos</h1>
        <div className="flex items-center gap-2">
          {(user?.isAdmin || user?.canOrganize) && (
            <Link to="/tournaments/new" className="btn-primary text-sm px-3 py-1.5">
              + Torneo
            </Link>
          )}
          <Link to="/tournaments/leaderboard" className="btn-secondary text-sm px-3 py-1.5">
            Leaderboards
          </Link>
          <div className="flex rounded-lg overflow-hidden border border-slate-700">
            {([
              { key: 'upcoming', label: 'Próximos' },
              { key: 'past',     label: 'Historial' },
            ] as const).map(({ key, label }) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`px-3 py-2 text-sm transition-colors ${
                  tab === key ? 'bg-brand-600 text-white' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── Tournaments tabs ──────────────────────────────────────────────────── */}
      {isLoading ? (
        <div className="flex flex-col gap-3">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="rounded-xl border border-slate-700/60 bg-slate-900/60 animate-pulse h-24" />
          ))}
        </div>
      ) : tournaments.length === 0 ? (
        <div className="text-center py-16 text-slate-500">
          {tab === 'upcoming' ? 'No hay torneos próximos.' : 'No hay torneos finalizados.'}
        </div>
      ) : (
        <div className="space-y-8">

          {/* ── Mis torneos activos ──────────────────────────────────────── */}
          {myActive.length > 0 && (
            <section>
              <div className="flex items-center gap-2 mb-3">
                <span className="block w-0.5 h-4 rounded-full bg-brand-500 shrink-0" />
                <h2 className="text-xs font-bold uppercase tracking-widest text-brand-400">Mis torneos</h2>
                <span className="ml-1 w-2 h-2 rounded-full bg-brand-400 animate-pulse" />
              </div>
              <div className="flex flex-col gap-3">
                {myActive.map(t => (
                  <TournamentCard key={t.id} tournament={t} highlight />
                ))}
              </div>
            </section>
          )}

          {/* ── Todos los torneos / historial ────────────────────────────── */}
          {rest.length > 0 && (
            <section>
              {myActive.length > 0 && (
                <div className="flex items-center gap-2 mb-3">
                  <span className="block w-0.5 h-4 rounded-full bg-slate-600 shrink-0" />
                  <h2 className="text-xs font-bold uppercase tracking-widest text-slate-500">
                    {tab === 'upcoming' ? 'Otros torneos' : 'Historial'}
                  </h2>
                </div>
              )}
              <div className="flex flex-col gap-3">
                {rest.map(t => (
                  <TournamentCard key={t.id} tournament={t} />
                ))}
              </div>
            </section>
          )}

        </div>
      )}
    </div>
  )
}

function PlayerAvatarList({ players, label, isPremade, compact = false }: { players: WinnerEntry[]; label: string; isPremade?: boolean; compact?: boolean }) {
  // For PREMADE: show team avatar + name from first player's team info
  if (isPremade && players.length > 0 && players[0].faceitTeamName) {
    const captain = players[0]
    if (compact) {
      return (
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] text-slate-500">{label}</span>
          {captain.faceitTeamAvatar
            ? <img src={captain.faceitTeamAvatar} alt={captain.faceitTeamName ?? ''} className="w-5 h-5 rounded object-cover" />
            : <div className="w-5 h-5 rounded bg-slate-700 flex items-center justify-center text-[9px] font-black text-slate-400">
                {(captain.faceitTeamName ?? '?').slice(0, 2).toUpperCase()}
              </div>
          }
          <span className="text-xs font-semibold text-slate-200 truncate">{captain.faceitTeamName}</span>
        </div>
      )
    }
    return (
      <div className="mt-3 pt-3 border-t border-slate-700/50">
        <p className="text-[10px] text-slate-500 uppercase tracking-wide mb-1.5">{label}</p>
        <div className="flex items-center gap-2">
          {captain.faceitTeamAvatar
            ? <img src={captain.faceitTeamAvatar} alt={captain.faceitTeamName ?? ''} className="w-7 h-7 rounded-md object-cover shrink-0" />
            : <div className="w-7 h-7 rounded-md bg-slate-700 shrink-0 flex items-center justify-center text-[10px] font-black text-slate-400">
                {(captain.faceitTeamName ?? '?').slice(0, 2).toUpperCase()}
              </div>
          }
          <span className="text-sm font-semibold text-slate-100 truncate">{captain.faceitTeamName}</span>
        </div>
      </div>
    )
  }

  // Default: individual players
  if (compact) {
    return (
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="text-[10px] text-slate-500">{label}</span>
        {players.slice(0, 5).map(p => (
          <div key={p.steamUsername} className="flex items-center gap-1 bg-slate-800/80 rounded px-1.5 py-0.5">
            {p.steamAvatar && <img src={p.steamAvatar} alt="" className="w-3.5 h-3.5 rounded-full" />}
            <span className="text-[10px] text-slate-300">{p.steamUsername}</span>
          </div>
        ))}
        {players.length > 5 && <span className="text-[10px] text-slate-500">+{players.length - 5}</span>}
      </div>
    )
  }

  return (
    <div className="mt-3 pt-3 border-t border-slate-700/50">
      <p className="text-[10px] text-slate-500 uppercase tracking-wide mb-1.5">{label}</p>
      <div className="flex flex-wrap gap-1">
        {players.map(p => (
          <div key={p.steamUsername} className="flex items-center gap-1 bg-slate-800 rounded px-1.5 py-0.5">
            {p.steamAvatar && (
              <img src={p.steamAvatar} alt="" className="w-4 h-4 rounded-full" />
            )}
            <span className="text-[11px] text-slate-200">{p.steamUsername}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function PrizeRow({ tournament: t, isCompleted }: { tournament: TournamentWithCounts; isCompleted: boolean }) {
  const isPaid = t.entryFee > 0
  const isOpen = t.status === 'REGISTRATION_OPEN'

  // Paid tournament: prize pool grows with registrations
  if (isPaid) {
    const pool = t.prizePool
    const maxPool = t.maxPlayers !== null ? t.entryFee * t.maxPlayers : null
    const fillPct = maxPool !== null && maxPool > 0 ? Math.min(100, Math.round((pool / maxPool) * 100)) : null

    return (
      <div className="pt-1 space-y-1.5">
        <div className="flex justify-between items-center">
          <span className="text-slate-400">Prize pool</span>
          <span className="text-yellow-400 font-bold flex items-center gap-1 text-sm">
            {pool.toLocaleString()} <FaCoins className="w-3.5 h-3.5 shrink-0" />
          </span>
        </div>
        {/* Progress bar — only shown when there's a known max */}
        {fillPct !== null && (
          <div className="h-1.5 rounded-full bg-slate-700/60 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-yellow-500 to-yellow-300 transition-all duration-500"
              style={{ width: `${fillPct}%` }}
            />
          </div>
        )}
        {isOpen && !isCompleted && (
          <p className="text-[10px] text-yellow-500/80 flex items-center gap-1">
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-yellow-400 animate-pulse shrink-0" />
            {maxPool !== null
              ? `Crece con cada inscripción · máx. ${maxPool.toLocaleString()}`
              : 'Crece con cada inscripción'}
          </p>
        )}
      </div>
    )
  }

  // Free tournament: fixed prize shown simply
  const prize = t.coinsWinner
  if (prize === 0) return null
  return (
    <div className="flex justify-between items-center">
      <span>Premio</span>
      <span className="text-yellow-400 font-medium flex items-center gap-1">
        {prize.toLocaleString()} <FaCoins className="w-3.5 h-3.5 shrink-0" />
      </span>
    </div>
  )
}

function TournamentCard({ tournament: t, highlight = false }: { tournament: TournamentWithCounts; highlight?: boolean }) {
  const isCompleted = t.status === 'COMPLETED'
  const spotsLeft   = t.maxPlayers !== null ? t.maxPlayers - t.confirmedCount : null
  const isPaid      = t.entryFee > 0
  const isFull      = spotsLeft === 0

  // Date helpers
  const startDate = t.scheduledStartAt ?? t.startedAt ?? null
  const startLabel = startDate
    ? new Date(startDate).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
    : t.registrationDeadline
      ? `Cierre: ${new Date(t.registrationDeadline).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: 'numeric', month: 'short' })}`
      : null

  const totalPrize = isPaid
    ? t.prizePool
    : (t.coinsWinner + (t.coinsRunnerUp ?? 0))

  const faceitReq = (t.minFaceitLevel !== null || t.maxFaceitLevel !== null)
    ? `Lv ${t.minFaceitLevel ?? 1}–${t.maxFaceitLevel ?? 10}`
    : null

  const accentColor =
    t.status === 'REGISTRATION_OPEN' ? 'bg-green-500' :
    t.status === 'ONGOING'           ? 'bg-blue-500'  :
    t.status === 'DRAFT'             ? 'bg-purple-500' :
    t.status === 'UPCOMING'          ? 'bg-slate-600'  : 'bg-slate-700'

  const formatBadge = `text-[10px] font-semibold px-2 py-0.5 rounded-full border`

  return (
    <Link
      to={`/tournaments/${t.id}`}
      className={`group relative flex flex-row items-stretch rounded-xl border overflow-hidden transition-all duration-200
        ${highlight
          ? 'border-brand-500/60 bg-gradient-to-r from-brand-950/60 to-slate-900/80 shadow-[0_0_28px_rgba(0,180,255,0.1)] hover:shadow-[0_0_40px_rgba(0,180,255,0.2)] hover:border-brand-400/80'
          : 'border-slate-700/60 bg-slate-900/60 hover:border-brand-500/50 hover:bg-slate-800/60'
        }`}
    >
      {highlight && <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-transparent via-brand-400 to-transparent" />}

      {/* Left status accent bar */}
      <div className={`w-1 shrink-0 ${accentColor}`} />

      {/* ── Body ── */}
      <div className="flex-1 flex flex-col gap-2.5 px-4 py-3 min-w-0">

        {/* Row 1: badges + name + CTA (desktop only CTA) */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0 space-y-1.5">
            {/* Badges row — all inline, never stack */}
            <div className="flex flex-wrap items-center gap-1">
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${STATUS_COLORS[t.status]}`}>
                {STATUS_LABELS[t.status]}
              </span>
              {t.isOfficial && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-yellow-500/15 border border-yellow-500/30 text-yellow-400">
                  Oficial
                </span>
              )}
              {t.isRegistered && !isCompleted && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-brand-500/15 border border-brand-500/30 text-brand-300">
                  ✓ Inscripto
                </span>
              )}
              <span className={`${formatBadge} ${
                t.format === 'DRAFT'   ? 'bg-purple-500/10 text-purple-300 border-purple-500/30' :
                t.format === 'PREMADE' ? 'bg-teal-500/10 text-teal-300 border-teal-500/30' :
                                         'bg-slate-700/50 text-slate-300 border-slate-600/30'
              }`}>
                {FORMAT_LABELS[t.format] ?? t.format}
              </span>
              <span className={`${formatBadge} ${
                t.type === 'GROUP_STAGE'        ? 'bg-blue-500/10 text-blue-300 border-blue-500/30' :
                t.type === 'DIRECT_ELIMINATION' ? 'bg-orange-500/10 text-orange-300 border-orange-500/30' :
                                                  'bg-brand-500/10 text-brand-300 border-brand-500/30'
              }`}>
                {TYPE_LABELS[t.type] ?? t.type}
              </span>
              {faceitReq && (
                <span className={`${formatBadge} bg-slate-700/50 text-slate-400 border-slate-600/30`}>
                  FACEIT {faceitReq}
                </span>
              )}
            </div>

            {/* Name */}
            <h2 className={`text-base font-bold leading-snug ${highlight ? 'text-brand-100' : 'text-slate-100'}`}>
              {t.name}
            </h2>
          </div>

          {/* CTA — visible on sm+ inline, hidden on mobile (shown below) */}
          <span className={`hidden sm:inline-flex shrink-0 items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-bold transition-all duration-150 self-center
            ${highlight
              ? 'bg-brand-500 text-white group-hover:bg-brand-400'
              : 'bg-slate-700/80 text-slate-200 border border-slate-600/60 group-hover:bg-brand-500 group-hover:text-white group-hover:border-brand-500'
            }`}
          >
            Ver
            <svg className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
          </span>
        </div>

        {/* Row 2: stats + mobile CTA */}
        {!isCompleted && (
          <div className="flex items-center gap-2 flex-wrap">
            {/* Stat pill helper */}
            {[
              {
                label: 'Cupos',
                value: t.maxPlayers !== null ? `${t.confirmedCount}/${t.maxPlayers}` : String(t.confirmedCount),
                color: isFull ? 'text-red-400' : spotsLeft !== null && spotsLeft <= 5 ? 'text-orange-400' : 'text-slate-100',
              },
              {
                label: 'Entrada',
                value: isPaid ? null : 'Gratis',
                paidValue: isPaid ? t.entryFee : null,
                color: isPaid ? 'text-slate-100' : 'text-green-400',
              },
              ...(totalPrize > 0 ? [{
                label: 'Premios',
                value: null,
                paidValue: totalPrize,
                color: 'text-yellow-400',
              }] : []),
              ...(startLabel ? [{
                label: 'Fecha',
                value: startLabel,
                color: 'text-slate-200',
              }] : []),
            ].map(stat => (
              <div key={stat.label} className="flex flex-col items-start rounded-md bg-slate-800/70 border border-slate-700/50 px-2.5 pt-1.5 pb-2">
                <span className="text-[9px] text-slate-500 uppercase tracking-widest font-semibold leading-none">{stat.label}</span>
                <span className={`text-sm font-black leading-none mt-1.5 flex items-center gap-0.5 tabular-nums ${stat.color}`}>
                  {stat.paidValue != null
                    ? <><FaCoins className={`w-2.5 h-2.5 ${stat.label === 'Premios' ? 'text-yellow-400' : 'text-yellow-400'}`} />{stat.paidValue.toLocaleString()}</>
                    : stat.value
                  }
                </span>
              </div>
            ))}

            {/* Mobile CTA — only on xs */}
            <span className={`sm:hidden ml-auto shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-bold transition-all duration-150
              ${highlight
                ? 'bg-brand-500 text-white'
                : 'bg-slate-700/80 text-slate-200 border border-slate-600/60'
              }`}
            >
              Ver
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </span>
          </div>
        )}

        {/* Completed: winners */}
        {isCompleted && t.winners && t.winners.length > 0 && (
          <PlayerAvatarList players={t.winners} label="🏆 Campeones" isPremade={t.format === 'PREMADE'} compact />
        )}
        {isCompleted && t.runnerUp && t.runnerUp.length > 0 && (
          <PlayerAvatarList players={t.runnerUp} label="🥈 Sub" isPremade={t.format === 'PREMADE'} compact />
        )}
      </div>
    </Link>
  )
}
