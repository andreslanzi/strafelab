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

const FORMAT_LABELS: Record<string, string> = {
  DRAFT: 'Draft',
  PREMADE: 'Premade',
}

const STATUS_LABELS: Record<TournamentStatus, string> = {
  UPCOMING: 'Próximamente',
  REGISTRATION_OPEN: 'Inscripciones abiertas',
  DRAFT: 'En draft',
  ONGOING: 'En curso',
  COMPLETED: 'Finalizado',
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

/** Returns "2d 14h" / "5h 30m" / "45m" from a future date string. Null if past or null. */
function getCountdown(dateStr: string | null | undefined): string | null {
  if (!dateStr) return null
  const diff = new Date(dateStr).getTime() - Date.now()
  if (diff <= 0) return null
  const totalMinutes = Math.floor(diff / 60_000)
  const days = Math.floor(totalMinutes / 1440)
  const hours = Math.floor((totalMinutes % 1440) / 60)
  const mins = totalMinutes % 60
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${mins}m`
  return `${mins}m`
}

export function TournamentsPage() {
  const { user } = useAuth()
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming')

  const { data: tournaments = [], isLoading } = useQuery<TournamentWithCounts[]>({
    queryKey: ['tournaments', tab],
    queryFn: () => api.get(`/tournaments?tab=${tab}`).then(r => r.data),
    refetchInterval: tab === 'upcoming' ? 30_000 : false,
    refetchIntervalInBackground: false,
  })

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

      {isLoading ? (
        <div className="flex flex-col gap-3">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="rounded-xl border border-slate-700/60 bg-slate-900/60 animate-pulse h-[88px]" />
          ))}
        </div>
      ) : tournaments.length === 0 ? (
        <div className="text-center py-16 text-slate-500">
          {tab === 'upcoming' ? 'No hay torneos próximos.' : 'No hay torneos finalizados.'}
        </div>
      ) : (
        <div className="space-y-8">

          {myActive.length > 0 && (
            <section>
              <div className="flex items-center gap-2 mb-3">
                <span className="block w-0.5 h-4 rounded-full bg-brand-500 shrink-0" />
                <h2 className="text-[10px] font-black uppercase tracking-[0.2em] text-brand-400">
                  Mis torneos ({myActive.length})
                </h2>
                <span className="ml-1 w-2 h-2 rounded-full bg-brand-400 animate-pulse" />
              </div>
              <div className="flex flex-col gap-3">
                {myActive.map(t => (
                  <TournamentCard key={t.id} tournament={t} highlight />
                ))}
              </div>
            </section>
          )}

          {rest.length > 0 && (
            <section>
              {myActive.length > 0 && (
                <div className="flex items-center gap-2 mb-3">
                  <span className="block w-0.5 h-4 rounded-full bg-slate-600 shrink-0" />
                  <h2 className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">
                    {tab === 'upcoming' ? `Otros torneos (${rest.length})` : `Historial (${rest.length})`}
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

function TournamentCard({ tournament: t, highlight = false }: { tournament: TournamentWithCounts; highlight?: boolean }) {
  const isCompleted = t.status === 'COMPLETED'
  const isPaid      = t.entryFee > 0
  const isFull      = t.maxPlayers !== null && t.confirmedCount >= t.maxPlayers
  const spotsLeft   = t.maxPlayers !== null ? t.maxPlayers - t.confirmedCount : null
  const fillPct     = t.maxPlayers !== null && t.maxPlayers > 0
    ? Math.min(100, Math.round((t.confirmedCount / t.maxPlayers) * 100))
    : null

  const startDate  = t.scheduledStartAt ?? t.startedAt ?? null
  const startLabel = startDate
    ? new Date(startDate).toLocaleString('es-AR', {
        timeZone: 'America/Argentina/Buenos_Aires',
        day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
      })
    : t.registrationDeadline
      ? `Cierre: ${new Date(t.registrationDeadline).toLocaleString('es-AR', {
          timeZone: 'America/Argentina/Buenos_Aires',
          day: 'numeric', month: 'short',
        })}`
      : null

  const totalPrize = isPaid
    ? t.prizePool
    : (t.coinsWinner + (t.coinsRunnerUp ?? 0))

  const faceitReq = (t.minFaceitLevel !== null || t.maxFaceitLevel !== null)
    ? `Lv ${t.minFaceitLevel ?? 1}–${t.maxFaceitLevel ?? 10}`
    : null

  const countdown = !isCompleted ? getCountdown(startDate) : null

  // Card container classes
  const containerBase = `group relative flex flex-row items-stretch rounded-xl border overflow-hidden transition-all duration-200 hover:scale-[1.003]`

  const containerVariant = t.isOfficial
    ? `border-yellow-500/30 hover:border-yellow-400/50 shadow-[0_0_24px_rgba(234,179,8,0.05)]`
    : highlight
      ? `border-brand-500/50 hover:border-brand-400/70 shadow-[0_0_24px_rgba(6,182,212,0.08)] hover:shadow-[0_0_36px_rgba(6,182,212,0.15)]`
      : `border-slate-700/50 hover:border-brand-500/35 hover:shadow-[0_2px_20px_rgba(6,182,212,0.07)]`

  // Background tint by status
  const bgTint =
    t.status === 'REGISTRATION_OPEN' ? 'bg-emerald-950/15' :
    t.status === 'DRAFT'             ? 'bg-violet-950/15'  :
    t.status === 'ONGOING'           ? 'bg-blue-950/15'    :
    'bg-slate-900/70'

  // Left stripe color by status
  const stripeColor =
    t.status === 'REGISTRATION_OPEN' ? 'bg-emerald-500' :
    t.status === 'ONGOING'           ? 'bg-blue-500'    :
    t.status === 'DRAFT'             ? 'bg-violet-500'  :
    t.status === 'UPCOMING'          ? 'bg-slate-500'   :
    'bg-slate-700'

  // Status badge style
  const statusBadgeClass =
    t.status === 'REGISTRATION_OPEN' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35' :
    t.status === 'ONGOING'           ? 'bg-blue-500/20 text-blue-300 border border-blue-500/35'          :
    t.status === 'DRAFT'             ? 'bg-violet-500/20 text-violet-300 border border-violet-500/35'    :
    t.status === 'UPCOMING'          ? 'bg-slate-700/60 text-slate-300 border border-slate-600/40'       :
    'bg-slate-800/60 text-slate-500 border border-slate-700/40'

  // Format badge
  const formatBadgeClass =
    t.format === 'DRAFT'   ? 'bg-purple-500/10 text-purple-300/80 border-purple-500/20' :
    t.format === 'PREMADE' ? 'bg-teal-500/10 text-teal-300/80 border-teal-500/20'       :
    'bg-slate-700/40 text-slate-400/80 border-slate-600/25'

  // Type badge
  const typeBadgeClass =
    t.type === 'GROUP_STAGE'        ? 'bg-blue-500/10 text-blue-300/80 border-blue-500/20'       :
    t.type === 'DIRECT_ELIMINATION' ? 'bg-orange-500/10 text-orange-300/80 border-orange-500/20' :
    'bg-brand-500/10 text-brand-300/80 border-brand-500/20'

  // Cupos bar fill color
  const barColor = isFull
    ? 'bg-red-500'
    : fillPct !== null && fillPct > 75
      ? 'bg-orange-500'
      : 'bg-gradient-to-r from-brand-600 to-brand-400'

  return (
    <Link
      to={`/tournaments/${t.id}`}
      className={`${containerBase} ${containerVariant} ${bgTint}`}
    >
      {/* Top accent line */}
      {(t.isOfficial || highlight) && (
        <div
          className={`absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent to-transparent ${
            t.isOfficial ? 'via-yellow-400/50' : 'via-brand-400/40'
          }`}
        />
      )}

      {/* Left stripe — 3px */}
      <div className={`w-[3px] shrink-0 ${stripeColor}`} />

      {/* Body */}
      <div className="flex-1 flex flex-col gap-2 px-3.5 py-3 min-w-0 sm:px-4">

        {/* Row 1: badges + ghost CTA */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 min-w-0">
            {/* Status badge — primary, rounded-full, filled */}
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${statusBadgeClass}`}>
              {STATUS_LABELS[t.status]}
            </span>

            {/* Official badge */}
            {t.isOfficial && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-yellow-400/15 text-yellow-300 border border-yellow-400/35">
                ⭐ Oficial
              </span>
            )}

            {/* Inscripto badge */}
            {t.isRegistered && !isCompleted && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-brand-500/20 text-brand-300 border border-brand-400/40">
                ✓ Inscripto
              </span>
            )}

            {/* Format badge — secondary, rounded (not pill) */}
            <span className={`text-[10px] font-medium px-2 py-0.5 rounded border ${formatBadgeClass}`}>
              {FORMAT_LABELS[t.format] ?? t.format}
            </span>

            {/* Type badge — secondary */}
            <span className={`text-[10px] font-medium px-2 py-0.5 rounded border ${typeBadgeClass}`}>
              {TYPE_LABELS[t.type] ?? t.type}
            </span>

            {/* FACEIT badge */}
            {faceitReq && (
              <span className="text-[10px] font-medium px-2 py-0.5 rounded border bg-orange-950/30 text-orange-400/80 border-orange-500/20">
                FACEIT {faceitReq}
              </span>
            )}
          </div>

          {/* Ghost CTA — desktop only */}
          <span className={`hidden sm:inline-flex shrink-0 items-center gap-1 border border-slate-600/50 text-slate-400 bg-transparent rounded-lg px-3 py-1.5 text-xs font-bold
            group-hover:border-brand-400/60 group-hover:text-brand-300 group-hover:bg-brand-500/10 transition-all duration-200 self-center`}
          >
            Ver
            <svg className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
          </span>
        </div>

        {/* Row 2: title + countdown */}
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-sm font-bold text-slate-100 truncate flex-1 min-w-0">
            {t.name}
          </h2>
          {countdown && (
            <span className="shrink-0 flex items-center gap-1 text-[10px] font-bold text-brand-400 bg-brand-500/10 border border-brand-500/20 rounded-full px-2 py-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-brand-400 animate-pulse shrink-0" />
              en {countdown}
            </span>
          )}
        </div>

        {/* Row 3: stats (non-completed) */}
        {!isCompleted && (
          <div className="flex items-center gap-2 flex-wrap">
            {/* CUPOS stat with progress bar */}
            <div className="flex flex-col items-start rounded-md bg-slate-800/50 border border-slate-700/40 px-2.5 py-1.5">
              <span className="text-[9px] text-slate-500 uppercase tracking-widest font-semibold leading-none mb-1">
                Cupos
              </span>
              <span className={`text-sm font-black leading-none tabular-nums ${
                isFull ? 'text-red-400' : spotsLeft !== null && spotsLeft <= 5 ? 'text-orange-400' : 'text-slate-100'
              }`}>
                {t.maxPlayers !== null ? `${t.confirmedCount}/${t.maxPlayers}` : String(t.confirmedCount)}
              </span>
              {fillPct !== null && (
                <div className="h-1 rounded-full bg-slate-700/60 mt-1.5 overflow-hidden w-full min-w-[48px]">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                    style={{ width: `${fillPct}%` }}
                  />
                </div>
              )}
            </div>

            {/* ENTRADA stat */}
            <div className="flex flex-col items-start rounded-md bg-slate-800/50 border border-slate-700/40 px-2.5 py-1.5">
              <span className="text-[9px] text-slate-500 uppercase tracking-widest font-semibold leading-none mb-1">
                Entrada
              </span>
              {isPaid ? (
                <span className="text-sm font-black leading-none tabular-nums text-slate-100 flex items-center gap-0.5">
                  <FaCoins className="w-2.5 h-2.5 text-yellow-400" />
                  {t.entryFee.toLocaleString()}
                </span>
              ) : (
                <span className="text-sm font-black leading-none tabular-nums text-green-400">
                  Gratis
                </span>
              )}
            </div>

            {/* PREMIOS stat — only if > 0 */}
            {totalPrize > 0 && (
              <div className="flex flex-col items-start rounded-md bg-slate-800/50 border border-slate-700/40 px-2.5 py-1.5">
                <span className="text-[9px] text-slate-500 uppercase tracking-widest font-semibold leading-none mb-1">
                  Premios
                </span>
                <span className="text-sm font-black leading-none tabular-nums text-yellow-400 flex items-center gap-0.5">
                  <FaCoins className="w-2.5 h-2.5" />
                  {totalPrize.toLocaleString()}
                </span>
              </div>
            )}

            {/* FECHA stat — only if startLabel exists */}
            {startLabel && (
              <div className="flex flex-col items-start rounded-md bg-slate-800/50 border border-slate-700/40 px-2.5 py-1.5">
                <span className="text-[9px] text-slate-500 uppercase tracking-widest font-semibold leading-none mb-1">
                  Fecha
                </span>
                <span className="text-sm font-black leading-none tabular-nums text-slate-200">
                  {startLabel}
                </span>
              </div>
            )}

            {/* Mobile CTA */}
            <span className={`sm:hidden ml-auto self-center shrink-0 inline-flex items-center gap-1 border border-slate-600/50 text-slate-400 bg-transparent rounded-lg px-3 py-1.5 text-xs font-bold transition-all duration-200`}>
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
