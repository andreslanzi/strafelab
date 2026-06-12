import { useState, useMemo, useEffect } from 'react'
import { FaCoins } from 'react-icons/fa6'
import { useParams, Link, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { socket } from '../lib/socket'
import { useAuth } from '../hooks/useAuth'
import { FaceitLevelBadge } from '../components/FaceitBadge'
import { UserPopover } from '../components/UserPopover'
import { LeaderboardAdminPanel } from '../components/LeaderboardAdminPanel'
import { LeagueMatchHistory } from '../components/LeagueMatchHistory'
import { SponsorRails } from '../components/SponsorRails'
import type { LeaderboardDTO, LeaderboardEntryDTO, LeaderboardPrizeDTO } from '@drxft/shared'

// ─── Columns / sort ─────────────────────────────────────────────────────────────

type SortKey =
  | 'rank'
  | 'points'
  | 'wins'
  | 'losses'
  | 'matchesPlayed'
  | 'currentStreak'
  | 'winRate'
  | 'avgKD'
  | 'avgADR'
  | 'avgHSPct'
  | 'totalKills'

const COLUMNS: { key: SortKey; label: string; desc: string; defaultDesc: boolean }[] = [
  { key: 'points', label: 'Puntos', desc: 'Puntos acumulados', defaultDesc: true },
  { key: 'wins', label: 'V', desc: 'Victorias', defaultDesc: true },
  { key: 'losses', label: 'D', desc: 'Derrotas', defaultDesc: false },
  { key: 'matchesPlayed', label: 'PJ', desc: 'Partidas jugadas', defaultDesc: true },
  { key: 'currentStreak', label: '🔥', desc: 'Racha de victorias actual', defaultDesc: true },
  { key: 'winRate', label: 'WR%', desc: 'Winrate', defaultDesc: true },
  { key: 'avgKD', label: 'K/D', desc: 'K/D promedio', defaultDesc: true },
  { key: 'avgADR', label: 'ADR', desc: 'ADR promedio', defaultDesc: true },
  { key: 'avgHSPct', label: 'HS%', desc: 'Headshot % promedio', defaultDesc: true },
  { key: 'totalKills', label: 'Kills', desc: 'Kills totales', defaultDesc: true },
]

function getValue(e: LeaderboardEntryDTO, key: SortKey): number {
  if (key === 'rank') return e.rank
  return (e[key] as number) ?? 0
}

function formatStat(e: LeaderboardEntryDTO, key: SortKey): string {
  switch (key) {
    case 'points': return e.points.toLocaleString()
    case 'wins': return String(e.wins)
    case 'losses': return String(e.losses)
    case 'matchesPlayed': return String(e.matchesPlayed)
    case 'currentStreak': return e.currentStreak > 0 ? `🔥${e.currentStreak}` : '—'
    case 'winRate': return `${e.winRate.toFixed(0)}%`
    case 'avgKD': return e.avgKD.toFixed(2)
    case 'avgADR': return e.avgADR.toFixed(1)
    case 'avgHSPct': return `${e.avgHSPct.toFixed(1)}%`
    case 'totalKills': return e.totalKills.toLocaleString()
    default: return '—'
  }
}

// ─── Helpers ────────────────────────────────────────────────────────────────────

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  UPCOMING: { label: 'Próxima', cls: 'bg-slate-500/15 text-slate-400 border-slate-500/30' },
  ACTIVE: { label: 'En curso', cls: 'bg-green-500/15 text-green-400 border-green-500/30' },
  FINALIZED: { label: 'Finalizada', cls: 'bg-yellow-500/15 text-yellow-400 border-yellow-500/30' },
  CLOSED: { label: 'Cerrada', cls: 'bg-slate-500/15 text-slate-400 border-slate-500/30' },
}

function fmtDateTime(s: string) {
  return new Date(s).toLocaleString('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

function fmtRemaining(endMs: number, now: number): string {
  const ms = endMs - now
  if (ms <= 0) return 'Finalizada'
  const d = Math.floor(ms / 86400000)
  const h = Math.floor((ms % 86400000) / 3600000)
  const m = Math.floor((ms % 3600000) / 60000)
  if (d > 0) return `${d}d ${h}h restantes`
  if (h > 0) return `${h}h ${m}m restantes`
  return `${m}m restantes`
}

function posLabel(p: LeaderboardPrizeDTO): string {
  return p.positionStart === p.positionEnd ? `${p.positionStart}°` : `${p.positionStart}°–${p.positionEnd}°`
}

function useNow(intervalMs = 60000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}

// ─── Page ───────────────────────────────────────────────────────────────────────

export function LeaderboardDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { user } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const now = useNow()

  const [sortKey, setSortKey] = useState<SortKey>('rank')
  const [sortDesc, setSortDesc] = useState(false)
  const [tab, setTab] = useState<'liga' | 'reglas' | 'historial'>('liga')
  const [prizesOpen, setPrizesOpen] = useState(true)

  const { data, isLoading } = useQuery<LeaderboardDTO>({
    queryKey: ['leaderboard-detail', id],
    queryFn: () => api.get(`/leaderboards/${id}`).then((r) => r.data),
    enabled: !!id && !!user?.isAdmin,
  })

  // Live updates via socket room.
  useEffect(() => {
    if (!id) return
    if (!socket.connected) socket.connect()
    socket.emit('leaderboard:join', id)
    const handler = () => queryClient.invalidateQueries({ queryKey: ['leaderboard-detail', id] })
    socket.on('leaderboard:updated', handler)
    socket.on('leaderboard:finalized', handler)
    socket.on('leaderboard:closed', handler)
    return () => {
      socket.off('leaderboard:updated', handler)
      socket.off('leaderboard:finalized', handler)
      socket.off('leaderboard:closed', handler)
    }
  }, [id, queryClient])

  const confirmMutation = useMutation({
    mutationFn: () => api.post(`/leaderboards/${id}/confirm`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['leaderboard-detail', id] }),
  })

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/leaderboards/${id}`),
    onSuccess: () => navigate('/leaderboards'),
  })

  const entries = data?.entries ?? []
  const sorted = useMemo(() => {
    return [...entries].sort((a, b) => {
      if (sortKey === 'rank') return sortDesc ? b.rank - a.rank : a.rank - b.rank
      const va = getValue(a, sortKey)
      const vb = getValue(b, sortKey)
      if (vb !== va) return sortDesc ? vb - va : va - vb
      return a.rank - b.rank
    })
  }, [entries, sortKey, sortDesc])

  function handleSort(key: SortKey) {
    if (key === sortKey) {
      setSortDesc((d) => !d)
    } else {
      const col = COLUMNS.find((c) => c.key === key)
      setSortDesc(col?.defaultDesc ?? true)
      setSortKey(key)
    }
  }

  if (!user?.isAdmin) return <div className="text-slate-400">Acceso denegado.</div>
  if (isLoading) return <div className="card py-16 text-center text-slate-500 text-sm max-w-5xl mx-auto">Cargando...</div>
  if (!data) return <div className="card py-16 text-center text-slate-400 max-w-5xl mx-auto">Liga no encontrada.</div>

  const st = STATUS_BADGE[data.status] ?? STATUS_BADGE.CLOSED
  const isAdmin = !!user?.isAdmin

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Banner */}
      {data.bannerImageUrl && (
        <div className="relative rounded-2xl overflow-hidden border border-white/[0.06] h-44 sm:h-52">
          <img
            src={data.bannerImageUrl}
            alt=""
            className="absolute inset-0 w-full h-full object-cover"
            onError={(e) => {
              const parent = (e.target as HTMLImageElement).parentElement
              if (parent) parent.style.display = 'none'
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/70 to-transparent" />
        </div>
      )}

      {/* Header */}
      <div>
        <Link to="/leaderboards" className="text-xs text-slate-500 hover:text-slate-300 transition-colors">
          ← Ligas
        </Link>
        <div className="flex items-start justify-between gap-4 mt-2">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-slate-100">{data.title}</h1>
              <span className={`text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border ${st.cls}`}>
                {st.label}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-xs text-slate-500">
              <span>{fmtDateTime(data.startDate)} → {fmtDateTime(data.endDate)}</span>
              {data.status === 'ACTIVE' && (
                <>
                  <span>·</span>
                  <span className="text-green-400 font-medium">{fmtRemaining(new Date(data.endDate).getTime(), now)}</span>
                </>
              )}
            </div>
          </div>
          {isAdmin && data.status !== 'CLOSED' && (
            <button
              onClick={() => {
                if (confirm('¿Borrar esta liga? Se perderán sus entradas y puntos.')) deleteMutation.mutate()
              }}
              className="text-xs text-slate-500 hover:text-red-400 transition-colors shrink-0"
            >
              Borrar
            </button>
          )}
        </div>
      </div>

      {/* Status banners */}
      {data.status === 'FINALIZED' && (
        <div className="flex items-center justify-between gap-4 px-4 py-3 rounded-xl border border-yellow-500/40 bg-yellow-500/10">
          <p className="text-sm text-yellow-300">
            🏁 Ranking congelado. {isAdmin ? 'Confirmá para repartir los premios.' : 'Premios pendientes de confirmación.'}
          </p>
          {isAdmin && (
            <button
              onClick={() => confirmMutation.mutate()}
              disabled={confirmMutation.isPending}
              className="btn-primary shrink-0 text-sm"
            >
              {confirmMutation.isPending ? 'Confirmando...' : 'Confirmar y entregar premios'}
            </button>
          )}
        </div>
      )}
      {data.status === 'CLOSED' && (
        <div className="px-4 py-3 rounded-xl border border-slate-700/60 bg-slate-800/40 text-sm text-slate-300">
          ✅ Liga cerrada — los premios fueron otorgados.
        </div>
      )}
      {confirmMutation.isError && (
        <div className="px-4 py-3 rounded-xl border border-red-500/40 bg-red-500/10 text-sm text-red-400">
          {(confirmMutation.error as any)?.response?.data?.error ?? 'Error al confirmar los premios.'}
        </div>
      )}

      {/* Admin edit panel */}
      {isAdmin && <LeaderboardAdminPanel lb={data} />}

      {/* Tabs */}
      <div>
        <div className="border-b border-slate-800/60">
          <div className="flex">
            {([
              { key: 'liga', label: 'Liga' },
              { key: 'reglas', label: 'Reglas' },
              { key: 'historial', label: 'Match History' },
            ] as const).map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`relative px-4 py-3 text-[11px] font-bold uppercase tracking-[0.14em] transition-colors whitespace-nowrap ${tab === t.key ? 'text-white' : 'text-slate-500 hover:text-slate-300'}`}
              >
                {t.label}
                {tab === t.key && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-brand-400 rounded-t-sm" />}
              </button>
            ))}
          </div>
        </div>

        <div className="pt-5">
          {/* ── Tab: Liga ── */}
          {tab === 'liga' && (
            <div className="space-y-5">
              {/* Premios (colapsable) */}
              {data.prizes && data.prizes.length > 0 && (
                <div className="card p-0 overflow-hidden">
                  <button
                    onClick={() => setPrizesOpen((o) => !o)}
                    className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-white/[0.02] transition-colors"
                  >
                    <h2 className="text-sm font-bold uppercase tracking-wide text-slate-300">Premios</h2>
                    <svg
                      className={`w-4 h-4 text-slate-500 transition-transform duration-200 ${prizesOpen ? 'rotate-180' : ''}`}
                      viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
                    >
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                  </button>
                  {prizesOpen && (
                    <div className="px-5 pb-5 grid gap-3 sm:grid-cols-2">
                      {data.prizes.map((p) => (
                        <div key={p.id} className="flex items-center gap-3 rounded-xl border border-slate-700/60 bg-slate-800/40 p-3">
                          <div className="shrink-0 w-12 h-12 rounded-lg bg-slate-900/60 border border-slate-700 flex items-center justify-center overflow-hidden">
                            {p.productImageUrl ? (
                              <img
                                src={p.productImageUrl}
                                alt=""
                                className="w-full h-full object-contain"
                                onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')}
                              />
                            ) : p.coins > 0 ? (
                              <FaCoins className="text-yellow-400 text-xl" />
                            ) : (
                              <span className="text-lg">{p.positionStart === 1 ? '🥇' : '🏅'}</span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-100">{posLabel(p)}</p>
                            <div className="text-xs text-slate-400 space-y-0.5">
                              {p.coins > 0 && (
                                <p className="text-yellow-400 font-semibold flex items-center gap-1">
                                  <FaCoins className="shrink-0 text-[11px]" /> {p.coins.toLocaleString()}
                                </p>
                              )}
                              {p.productName && <p className="truncate">{p.productName}</p>}
                              {p.productDesc && <p className="text-slate-500 truncate">{p.productDesc}</p>}
                              {p.status === 'PENDING' && <p className="text-[10px] text-orange-400 font-semibold uppercase">Entrega pendiente</p>}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Ranking table */}
              <div className="card overflow-hidden p-0">
                {entries.length === 0 ? (
                  <div className="py-16 text-center space-y-2">
                    <p className="text-slate-400 text-base">Todavía no hay jugadores en la tabla.</p>
                    <p className="text-slate-400 text-sm">Los puntos se cargan automáticamente cuando se juega un partido en la queue.</p>
                  </div>
                ) : (
                  <>
                    {/* Desktop */}
                    <div className="hidden lg:block overflow-x-auto">
                      <table className="w-full text-left">
                        <thead>
                          <tr className="border-b border-slate-800">
                            <th className="px-4 py-3 text-[11px] font-semibold text-slate-500 uppercase tracking-wide w-8">#</th>
                            <th className="px-3 py-3 text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Jugador</th>
                            {COLUMNS.map((col) => (
                              <th
                                key={col.key}
                                className="px-3 py-3 text-[11px] font-semibold uppercase tracking-wide text-right cursor-pointer select-none group whitespace-nowrap"
                                title={col.desc}
                                onClick={() => handleSort(col.key)}
                              >
                                <span className={`flex items-center justify-end gap-1 transition-colors ${sortKey === col.key ? 'text-brand-400' : 'text-slate-500 group-hover:text-slate-300'}`}>
                                  {col.label}
                                  {sortKey === col.key && <span className="text-[9px] opacity-70">{sortDesc ? '↓' : '↑'}</span>}
                                </span>
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {sorted.map((e) => (
                            <EntryRow key={e.userId} entry={e} sortKey={sortKey} />
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile */}
                    <div className="lg:hidden divide-y divide-slate-800">
                      {sorted.map((e) => (
                        <EntryCard key={e.userId} entry={e} />
                      ))}
                    </div>
                  </>
                )}
              </div>

              {entries.length > 0 && (
                <p className="text-xs text-slate-400 text-center">
                  Hacé click en los encabezados para reordenar. El ranking se define por puntos y los desempates configurados.
                </p>
              )}
            </div>
          )}

          {/* ── Tab: Reglas ── */}
          {tab === 'reglas' && (
            <div className="card p-5">
              {data.description ? (
                <p className="text-sm text-slate-300 whitespace-pre-wrap break-words leading-relaxed">{data.description}</p>
              ) : (
                <p className="text-sm text-slate-500">Esta liga todavía no tiene reglas o descripción cargada.</p>
              )}
            </div>
          )}

          {/* ── Tab: Match History ── */}
          {tab === 'historial' && <LeagueMatchHistory leaderboardId={data.id} />}
        </div>
      </div>

      <SponsorRails sponsors={data.sponsors} />
    </div>
  )
}

// ─── Rank badge ─────────────────────────────────────────────────────────────────

function RankBadge({ rank }: { rank: number }) {
  if (rank === 1) return <span className="text-lg leading-none">🥇</span>
  if (rank === 2) return <span className="text-lg leading-none">🥈</span>
  if (rank === 3) return <span className="text-lg leading-none">🥉</span>
  return <span className="text-xs font-bold text-slate-500 tabular-nums w-5 text-center inline-block">{rank}</span>
}

function PlayerIdentity({ e }: { e: LeaderboardEntryDTO }) {
  const name = e.user.steamUsername
  return (
    <div className="flex items-center gap-3">
      {e.user.steamAvatar ? (
        <img src={e.user.steamAvatar} alt="" className="w-8 h-8 rounded-full shrink-0" />
      ) : (
        <div className="w-8 h-8 rounded-full bg-slate-700 shrink-0" />
      )}
      <div className="min-w-0">
        <p className="text-sm font-semibold text-slate-200 truncate hover:text-brand-400 transition-colors">{name}</p>
        {e.user.faceitNickname && (
          <div className="flex items-center gap-1 mt-0.5">
            {e.user.faceitLevel && <FaceitLevelBadge level={e.user.faceitLevel} size="xs" />}
            <span className="text-[10px] text-slate-500 truncate">{e.user.faceitNickname}</span>
          </div>
        )}
      </div>
    </div>
  )
}

function EntryRow({ entry: e, sortKey }: { entry: LeaderboardEntryDTO; sortKey: SortKey }) {
  const isTop3 = e.rank <= 3
  return (
    <tr className={`border-b border-slate-800/60 hover:bg-slate-800/30 transition-colors ${isTop3 ? 'bg-yellow-500/3' : ''}`}>
      <td className="px-4 py-3 w-10">
        <RankBadge rank={e.rank} />
      </td>
      <td className="px-3 py-3 min-w-[200px]">
        <UserPopover steamId={e.user.steamId} steamUsername={e.user.steamUsername} steamAvatar={e.user.steamAvatar}>
          <PlayerIdentity e={e} />
        </UserPopover>
      </td>
      {COLUMNS.map((col) => {
        const isActive = sortKey === col.key
        return (
          <td key={col.key} className={`px-3 py-3 text-right whitespace-nowrap ${isActive ? 'bg-brand-500/5' : ''}`}>
            <span
              className={`text-sm tabular-nums font-medium ${
                col.key === 'points'
                  ? 'text-brand-300 font-bold'
                  : isActive
                    ? 'text-brand-300 font-semibold'
                    : col.key === 'avgKD' && e.avgKD >= 1.5
                      ? 'text-green-400'
                      : 'text-slate-400'
              }`}
            >
              {formatStat(e, col.key)}
            </span>
          </td>
        )
      })}
    </tr>
  )
}

function EntryCard({ entry: e }: { entry: LeaderboardEntryDTO }) {
  return (
    <div className="px-4 py-3 flex items-start gap-3">
      <RankBadge rank={e.rank} />
      <UserPopover steamId={e.user.steamId} steamUsername={e.user.steamUsername} steamAvatar={e.user.steamAvatar} className="flex-1 min-w-0">
        <PlayerIdentity e={e} />
      </UserPopover>
      <div className="text-right shrink-0">
        <p className="text-base font-black text-brand-300 tabular-nums leading-none">{e.points.toLocaleString()}</p>
        <p className="text-[10px] text-slate-500 mt-0.5">pts</p>
      </div>
      <div className="basis-full grid grid-cols-4 gap-x-3 gap-y-1 mt-1">
        <StatPill label="V-D" value={`${e.wins}-${e.losses}`} />
        <StatPill label="🔥" value={e.currentStreak} />
        <StatPill label="K/D" value={e.avgKD.toFixed(2)} highlight={e.avgKD >= 1.5} />
        <StatPill label="Kills" value={e.totalKills} />
      </div>
    </div>
  )
}

function StatPill({ label, value, highlight }: { label: string; value: string | number; highlight?: boolean }) {
  return (
    <div className="flex items-center gap-1">
      <span className="text-[10px] text-slate-400">{label}</span>
      <span className={`text-xs font-semibold tabular-nums ${highlight ? 'text-green-400' : 'text-slate-300'}`}>{value}</span>
    </div>
  )
}
