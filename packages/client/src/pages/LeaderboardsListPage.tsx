import { useQuery } from '@tanstack/react-query'
import { FaCoins } from 'react-icons/fa6'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import { FaceitLevelBadge } from '../components/FaceitBadge'
import type { LeaderboardDTO, LeaderboardStatus, LeaderboardEntryDTO, LeaderboardPrizeDTO } from '@drxft/shared'

// Status pill — colors tuned to read on the dark banner overlay.
const STATUS_META: Record<LeaderboardStatus, { label: string; cls: string }> = {
  UPCOMING: { label: 'Próxima', cls: 'bg-black/40 text-slate-200 border-white/20' },
  ACTIVE: { label: 'En curso', cls: 'bg-green-500/25 text-green-200 border-green-400/40' },
  FINALIZED: { label: 'Finalizada', cls: 'bg-yellow-500/25 text-yellow-200 border-yellow-400/40' },
  CLOSED: { label: 'Cerrada', cls: 'bg-black/40 text-slate-300 border-white/15' },
}

function fmtDate(s: string) {
  return new Date(s).toLocaleDateString('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

function posLabel(p: LeaderboardPrizeDTO): string {
  return p.positionStart === p.positionEnd ? `${p.positionStart}°` : `${p.positionStart}°–${p.positionEnd}°`
}

export function LeaderboardsListPage() {
  const { user } = useAuth()
  const { data, isLoading } = useQuery<LeaderboardDTO[]>({
    queryKey: ['leaderboards'],
    queryFn: () => api.get('/leaderboards').then((r) => r.data),
    enabled: !!user?.isAdmin,
  })

  // Visible solo para el admin por el momento
  if (!user?.isAdmin) return <div className="text-slate-400">Acceso denegado.</div>

  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-100">Ligas</h1>
          <p className="text-sm text-slate-400 mt-1">Ligas mensuales con puntaje propio — jugá en la queue y subí en la tabla.</p>
        </div>
        <Link to="/leaderboards/new" className="btn-primary shrink-0">
          + Nueva liga
        </Link>
      </div>

      {isLoading ? (
        <div className="space-y-8">
          {[0, 1].map((i) => (
            <div key={i} className="card p-0 overflow-hidden animate-pulse">
              <div className="h-56 bg-slate-800/40" />
              <div className="p-6 space-y-3">
                <div className="h-3 w-1/4 rounded bg-slate-800/50" />
                <div className="h-3 w-1/2 rounded bg-slate-800/40" />
                <div className="h-3 w-1/3 rounded bg-slate-800/40" />
              </div>
            </div>
          ))}
        </div>
      ) : !data || data.length === 0 ? (
        <div className="card py-20 text-center space-y-2">
          <p className="text-slate-300 text-base font-semibold">Todavía no hay ligas.</p>
          <p className="text-slate-400 text-sm">Creá la primera con el botón de arriba.</p>
        </div>
      ) : (
        <div className="space-y-8">
          {data.map((lb) => (
            <LeagueShowcase key={lb.id} lb={lb} />
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Showcase card ──────────────────────────────────────────────────────────────

function LeagueShowcase({ lb }: { lb: LeaderboardDTO }) {
  const st = STATUS_META[lb.status] ?? STATUS_META.CLOSED
  const entries = lb.topEntries ?? []
  const prizes = lb.prizes ?? []
  const hasAside = prizes.length > 0

  return (
    <Link
      to={`/leaderboards/${lb.id}`}
      className="group block card p-0 overflow-hidden transition-[transform,box-shadow,border-color] duration-200 ease-out hover:-translate-y-0.5 hover:border-brand-500/40 hover:shadow-lg hover:shadow-brand-500/5 motion-reduce:hover:translate-y-0 motion-reduce:transition-none"
    >
      {/* ── Hero ── */}
      <div className="relative h-56 sm:h-64">
        {lb.bannerImageUrl ? (
          <img
            src={lb.bannerImageUrl}
            alt=""
            className="absolute inset-0 w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04] motion-reduce:transform-none motion-reduce:transition-none"
            style={{ filter: 'brightness(0.58) saturate(0.95)' }}
            onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')}
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-brand-800 via-slate-900 to-slate-950" />
        )}
        {/* legibility overlay */}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/45 to-slate-950/10" />

        {/* status */}
        <span className={`absolute top-4 right-4 z-10 text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full border ${st.cls}`}>
          {st.label}
        </span>

        {/* trophy */}
        {lb.trophyImageUrl && (
          <div className="absolute top-4 left-4 z-10 w-16 h-16 rounded-xl bg-black/35 border border-white/15 p-1.5 flex items-center justify-center">
            <img
              src={lb.trophyImageUrl}
              alt=""
              className="w-full h-full object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.55)]"
              onError={(e) => {
                const p = (e.target as HTMLImageElement).parentElement
                if (p) p.style.display = 'none'
              }}
            />
          </div>
        )}

        {/* title block */}
        <div className="absolute bottom-0 inset-x-0 z-10 p-5 sm:p-6">
          <h2
            className="text-2xl sm:text-3xl font-black tracking-tight text-white group-hover:text-brand-100 transition-colors"
            style={{ textShadow: '0 2px 14px rgba(0,0,0,0.65)' }}
          >
            {lb.title}
          </h2>
          {lb.description && <p className="text-sm text-white/70 mt-1 line-clamp-1 max-w-2xl">{lb.description}</p>}
          <div className="flex items-center gap-2.5 mt-2 text-xs font-medium text-white/75">
            <span>{fmtDate(lb.startDate)} → {fmtDate(lb.endDate)}</span>
            <span className="w-1 h-1 rounded-full bg-white/40" />
            <span>{lb.participantCount ?? 0} jugadores</span>
          </div>
        </div>
      </div>

      {/* ── Body ── */}
      <div className={hasAside ? 'grid lg:grid-cols-[1fr_300px]' : ''}>
        {/* Top 5 */}
        <div>
          <div className="flex items-center justify-between px-5 sm:px-6 pt-4 pb-1">
            <span className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Top 5</span>
            <span className="text-[11px] font-semibold text-brand-400 opacity-0 group-hover:opacity-100 transition-opacity">
              Ver tabla completa →
            </span>
          </div>
          {entries.length > 0 ? (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-[10px] uppercase tracking-wide text-slate-500">
                  <th className="px-5 sm:px-6 py-2 font-semibold w-8">#</th>
                  <th className="py-2 font-semibold">Jugador</th>
                  <th className="py-2 font-semibold text-right">Pts</th>
                  <th className="py-2 font-semibold text-right">V-D</th>
                  <th className="px-5 sm:px-6 py-2 font-semibold text-right">K/D</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <Top5Row key={e.userId} e={e} />
                ))}
              </tbody>
            </table>
          ) : (
            <div className="px-5 sm:px-6 py-10 text-center">
              <p className="text-sm text-slate-400">Todavía no hay partidas registradas.</p>
              <p className="text-xs text-slate-500 mt-1">La tabla se completa sola cuando se juega en la queue.</p>
            </div>
          )}
        </div>

        {/* Prizes */}
        {hasAside && (
          <aside className="border-t lg:border-t-0 lg:border-l border-slate-800 p-5 sm:p-6">
            <h3 className="text-[11px] font-bold uppercase tracking-widest text-slate-400 mb-3">Premios</h3>
            <div className="space-y-2.5">
              {prizes.map((p) => (
                <div key={p.id} className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-slate-800/60 border border-slate-700 flex items-center justify-center shrink-0 overflow-hidden">
                    {p.productImageUrl ? (
                      <img
                        src={p.productImageUrl}
                        alt=""
                        className="w-full h-full object-contain"
                        onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')}
                      />
                    ) : p.coins > 0 ? (
                      <FaCoins className="text-yellow-400 text-sm" />
                    ) : (
                      <span className="text-sm">{p.positionStart === 1 ? '🥇' : '🏅'}</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-200">{posLabel(p)}</p>
                    <p className="text-[11px] text-slate-400 truncate">
                      {p.coins > 0 && (
                        <span className="text-yellow-400 font-semibold inline-flex items-center gap-0.5 align-middle">
                          <FaCoins className="text-[10px]" />
                          {p.coins.toLocaleString()}
                        </span>
                      )}
                      {p.coins > 0 && p.productName ? ' · ' : ''}
                      {p.productName}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </aside>
        )}
      </div>
    </Link>
  )
}

function Top5Row({ e }: { e: LeaderboardEntryDTO }) {
  return (
    <tr className="border-t border-slate-800/60">
      <td className="px-5 sm:px-6 py-2.5">
        <RankBadge rank={e.rank} />
      </td>
      <td className="py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          {e.user.steamAvatar ? (
            <img src={e.user.steamAvatar} alt="" className="w-7 h-7 rounded-full shrink-0" />
          ) : (
            <div className="w-7 h-7 rounded-full bg-slate-700 shrink-0" />
          )}
          <div className="min-w-0">
            <p className="font-semibold text-slate-200 truncate leading-tight">{e.user.steamUsername}</p>
            {e.user.faceitNickname && (
              <div className="flex items-center gap-1">
                {e.user.faceitLevel && <FaceitLevelBadge level={e.user.faceitLevel} size="xs" />}
                <span className="text-[10px] text-slate-500 truncate">{e.user.faceitNickname}</span>
              </div>
            )}
          </div>
        </div>
      </td>
      <td className="py-2.5 text-right font-bold text-brand-400 tabular-nums">{e.points.toLocaleString()}</td>
      <td className="py-2.5 text-right text-slate-400 tabular-nums">
        {e.wins}-{e.losses}
      </td>
      <td className={`px-5 sm:px-6 py-2.5 text-right tabular-nums ${e.avgKD >= 1.5 ? 'text-green-400' : 'text-slate-400'}`}>
        {e.avgKD.toFixed(2)}
      </td>
    </tr>
  )
}

function RankBadge({ rank }: { rank: number }) {
  if (rank === 1) return <span className="text-base leading-none">🥇</span>
  if (rank === 2) return <span className="text-base leading-none">🥈</span>
  if (rank === 3) return <span className="text-base leading-none">🥉</span>
  return <span className="text-xs font-bold text-slate-500 tabular-nums w-5 text-center inline-block">{rank}</span>
}
