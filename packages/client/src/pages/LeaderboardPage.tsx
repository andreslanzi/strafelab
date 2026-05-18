import { useState, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import { FaceitLevelBadge, FACEIT_LEVEL_COLORS } from '../components/FaceitBadge'
import { UserPopover } from '../components/UserPopover'

// ─── Types ────────────────────────────────────────────────────────────────────

interface PlayerEntry {
  userId: string
  steamId: string | null
  steamUsername: string
  steamAvatar: string | null
  faceitNickname: string | null
  faceitLevel: number | null
  matchesPlayed: number
  tournamentsPlayed: number
  totalKills: number
  totalDeaths: number
  totalAssists: number
  totalHeadshots: number
  avgKD: number
  avgHSPct: number
  avgADR: number
  wins: number
  podiums: number
}

interface OfficialTournament {
  id: string
  name: string
  completedAt: string | null
  format: string
}

interface LeaderboardData {
  players: PlayerEntry[]
  officialTournaments: OfficialTournament[]
}

// ─── Sort config ──────────────────────────────────────────────────────────────

type SortKey =
  | 'rank'
  | 'tournamentsPlayed'
  | 'matchesPlayed'
  | 'totalKills'
  | 'totalDeaths'
  | 'totalAssists'
  | 'avgKD'
  | 'avgHSPct'
  | 'avgADR'
  | 'wins'
  | 'podiums'

const COLUMNS: { key: SortKey; label: string; desc?: string; defaultDesc: boolean }[] = [
  { key: 'rank',              label: '#',          desc: 'Posición',                      defaultDesc: false },
  { key: 'tournamentsPlayed', label: 'Torneos',    desc: 'Torneos oficiales jugados',      defaultDesc: true  },
  { key: 'matchesPlayed',     label: 'Partidas',   desc: 'Partidas jugadas',               defaultDesc: true  },
  { key: 'totalKills',        label: 'Kills',      desc: 'Kills totales',                  defaultDesc: true  },
  { key: 'totalDeaths',       label: 'Deaths',     desc: 'Deaths totales',                 defaultDesc: false },
  { key: 'totalAssists',      label: 'Assists',    desc: 'Assists totales',                defaultDesc: true  },
  { key: 'avgKD',             label: 'K/D',        desc: 'K/D promedio',                   defaultDesc: true  },
  { key: 'avgHSPct',          label: 'HS%',        desc: 'Headshot % promedio',            defaultDesc: true  },
  { key: 'avgADR',            label: 'ADR',        desc: 'Average Damage per Round prom.', defaultDesc: true  },
  { key: 'wins',              label: '🏆 Títulos', desc: 'Torneos ganados',                defaultDesc: true  },
  { key: 'podiums',           label: '🥈 Podios',  desc: 'Top 2 en torneos',               defaultDesc: true  },
]

function getValue(p: PlayerEntry, key: SortKey, rank: number): number {
  if (key === 'rank')              return rank
  if (key === 'tournamentsPlayed') return p.tournamentsPlayed
  if (key === 'matchesPlayed')     return p.matchesPlayed
  if (key === 'totalKills')        return p.totalKills
  if (key === 'totalDeaths')       return p.totalDeaths
  if (key === 'totalAssists')      return p.totalAssists
  if (key === 'avgKD')             return p.avgKD
  if (key === 'avgHSPct')          return p.avgHSPct
  if (key === 'avgADR')            return p.avgADR
  if (key === 'wins')              return p.wins
  if (key === 'podiums')           return p.podiums
  return 0
}

// ─── Format tab config ────────────────────────────────────────────────────────

type FormatTab = 'DRAFT' | 'PREMADE' | 'SOLO'

const FORMAT_TABS: { key: FormatTab; label: string; desc: string }[] = [
  { key: 'DRAFT',   label: 'Draft',   desc: 'Torneos con draft de jugadores' },
  { key: 'PREMADE', label: 'Premade', desc: 'Torneos con equipos armados' },
  { key: 'SOLO',    label: '1v1',     desc: 'Torneos individuales 1v1' },
]

// ─── Single-format leaderboard table ─────────────────────────────────────────

function FormatLeaderboard({ format }: { format: FormatTab }) {
  const [sortKey, setSortKey] = useState<SortKey>('totalKills')
  const [sortDesc, setSortDesc] = useState(true)

  const { data, isLoading } = useQuery<LeaderboardData>({
    queryKey: ['leaderboard', format],
    queryFn: () => api.get(`/leaderboard?format=${format}`).then(r => r.data),
    staleTime: 2 * 60_000,
  })

  const rankedByKills = useMemo(() => {
    if (!data) return []
    return [...data.players].sort((a, b) => b.totalKills - a.totalKills)
  }, [data])

  const rankMap = useMemo(() => {
    const m = new Map<string, number>()
    rankedByKills.forEach((p, i) => m.set(p.userId, i + 1))
    return m
  }, [rankedByKills])

  const sorted = useMemo(() => {
    if (!data) return []
    return [...data.players].sort((a, b) => {
      const ra = rankMap.get(a.userId) ?? 999
      const rb = rankMap.get(b.userId) ?? 999
      const va = getValue(a, sortKey, ra)
      const vb = getValue(b, sortKey, rb)
      return sortDesc ? vb - va : va - vb
    })
  }, [data, sortKey, sortDesc, rankMap])

  function handleSort(key: SortKey) {
    if (key === sortKey) {
      setSortDesc(d => !d)
    } else {
      const col = COLUMNS.find(c => c.key === key)
      setSortDesc(col?.defaultDesc ?? true)
      setSortKey(key)
    }
  }

  return (
    <div className="space-y-6">
      {/* Tournament pills */}
      {data && data.officialTournaments.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-slate-500 uppercase tracking-wider font-medium">Basado en:</span>
          {data.officialTournaments.map(t => (
            <Link
              key={t.id}
              to={`/tournaments/${t.id}`}
              className="text-xs px-2.5 py-1 rounded-full bg-yellow-500/10 border border-yellow-500/30 text-yellow-400 hover:bg-yellow-500/20 transition-colors"
            >
              {t.name}
            </Link>
          ))}
        </div>
      )}

      {/* KPI strip */}
      {data && data.players.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <KpiCard label="Jugadores" value={data.players.length} />
          <KpiCard label="Torneos oficiales" value={data.officialTournaments.length} />
          <KpiCard label="Kills totales" value={data.players.reduce((s, p) => s + p.totalKills, 0).toLocaleString()} />
          <KpiCard label="Partidas totales" value={data.players.length > 0 ? Math.max(...data.players.map(p => p.matchesPlayed), 0) : 0} />
        </div>
      )}

      {/* Main table */}
      <div className="card overflow-hidden p-0">
        {isLoading ? (
          <div className="py-16 text-center text-slate-500 text-sm">Cargando leaderboard...</div>
        ) : !data || data.players.length === 0 ? (
          <div className="py-16 text-center space-y-2">
            <p className="text-slate-400 text-base">Todavía no hay datos disponibles.</p>
            <p className="text-slate-400 text-sm">Los stats se llenarán automáticamente cuando finalice el primer torneo oficial de este formato.</p>
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-800">
                    <th className="px-4 py-3 text-[11px] font-semibold text-slate-500 uppercase tracking-wide w-8">#</th>
                    <th className="px-3 py-3 text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Jugador</th>
                    {COLUMNS.filter(c => c.key !== 'rank').map(col => (
                      <th
                        key={col.key}
                        className="px-3 py-3 text-[11px] font-semibold uppercase tracking-wide text-right cursor-pointer select-none group whitespace-nowrap"
                        title={col.desc}
                        onClick={() => handleSort(col.key)}
                      >
                        <span className={`flex items-center justify-end gap-1 transition-colors ${
                          sortKey === col.key ? 'text-brand-400' : 'text-slate-500 group-hover:text-slate-300'
                        }`}>
                          {col.label}
                          {sortKey === col.key && (
                            <span className="text-[9px] opacity-70">{sortDesc ? '↓' : '↑'}</span>
                          )}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((player, idx) => {
                    const rank = rankMap.get(player.userId) ?? idx + 1
                    return (
                      <PlayerRow
                        key={player.userId}
                        player={player}
                        rank={rank}
                        displayRank={idx + 1}
                        sortKey={sortKey}
                      />
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="lg:hidden divide-y divide-slate-800">
              {sorted.map((player, idx) => {
                const rank = rankMap.get(player.userId) ?? idx + 1
                return <PlayerCard key={player.userId} player={player} rank={rank} displayRank={idx + 1} />
              })}
            </div>
          </>
        )}
      </div>

      {data && data.players.length > 0 && (
        <p className="text-xs text-slate-400 text-center">
          Hacé click en los encabezados de columna para ordenar. El # de ranking está basado en kills totales.
        </p>
      )}
    </div>
  )
}

// ─── Shared leaderboard content (used in TournamentsPage tab + standalone route) ──

export function LeaderboardContent() {
  const [activeTab, setActiveTab] = useState<FormatTab>('DRAFT')

  return (
    <div className="space-y-6">
      {/* Format tabs */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-800/60 border border-slate-700/50 w-fit">
        {FORMAT_TABS.map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            title={tab.desc}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
              activeTab === tab.key
                ? 'bg-brand-500 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-700/50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <FormatLeaderboard key={activeTab} format={activeTab} />
    </div>
  )
}

// ─── Standalone page (route /leaderboard kept for direct linking) ──────────────

export function LeaderboardPage() {
  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div>
        <h1 className="text-2xl font-bold text-slate-100">Leaderboards Oficiales</h1>
        <p className="text-sm text-slate-400 mt-1">Estadísticas acumuladas por formato — torneos oficiales de la plataforma.</p>
      </div>
      <LeaderboardContent />
    </div>
  )
}

// ─── Desktop row ──────────────────────────────────────────────────────────────

function PlayerRow({ player: p, rank, displayRank, sortKey }: {
  player: PlayerEntry
  rank: number
  displayRank: number
  sortKey: SortKey
}) {
  const isTop3 = rank <= 3
  const levelColor = p.faceitLevel ? FACEIT_LEVEL_COLORS[p.faceitLevel] : undefined

  return (
    <tr className={`border-b border-slate-800/60 hover:bg-slate-800/30 transition-colors ${isTop3 ? 'bg-yellow-500/3' : ''}`}>
      {/* Rank */}
      <td className="px-4 py-3 w-10">
        <RankBadge rank={rank} />
      </td>

      {/* Player */}
      <td className="px-3 py-3 min-w-[200px]">
        {p.steamId ? (
          <UserPopover steamId={p.steamId} steamUsername={p.steamUsername} steamAvatar={p.steamAvatar}>
            <div className="flex items-center gap-3">
              {p.steamAvatar
                ? <img src={p.steamAvatar} alt="" className="w-8 h-8 rounded-full shrink-0" />
                : <div className="w-8 h-8 rounded-full bg-slate-700 shrink-0" />
              }
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-200 truncate hover:text-brand-400 transition-colors">{p.steamUsername}</p>
                {p.faceitNickname && (
                  <div className="flex items-center gap-1 mt-0.5">
                    {p.faceitLevel && <FaceitLevelBadge level={p.faceitLevel} size="xs" />}
                    <span className="text-[10px] text-slate-500 truncate">{p.faceitNickname}</span>
                  </div>
                )}
              </div>
            </div>
          </UserPopover>
        ) : (
          <div className="flex items-center gap-3">
            {p.steamAvatar
              ? <img src={p.steamAvatar} alt="" className="w-8 h-8 rounded-full shrink-0" />
              : <div className="w-8 h-8 rounded-full bg-slate-700 shrink-0" />
            }
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-200 truncate">{p.steamUsername}</p>
              {p.faceitNickname && (
                <div className="flex items-center gap-1 mt-0.5">
                  {p.faceitLevel && <FaceitLevelBadge level={p.faceitLevel} size="xs" />}
                  <span className="text-[10px] text-slate-500 truncate">{p.faceitNickname}</span>
                </div>
              )}
            </div>
          </div>
        )}
      </td>

      {/* Stats */}
      {([ 'tournamentsPlayed', 'matchesPlayed', 'totalKills', 'totalDeaths', 'totalAssists', 'avgKD', 'avgHSPct', 'avgADR', 'wins', 'podiums' ] as SortKey[]).map(key => {
        const isActive = sortKey === key
        const val = formatStat(p, key)
        return (
          <td key={key} className={`px-3 py-3 text-right whitespace-nowrap ${isActive ? 'bg-brand-500/5' : ''}`}>
            <span className={`text-sm tabular-nums font-medium ${
              isActive ? 'text-brand-300 font-semibold' :
              key === 'wins' && p.wins > 0 ? 'text-yellow-400 font-semibold' :
              key === 'podiums' && p.podiums > 0 ? 'text-slate-300' :
              key === 'avgKD' && p.avgKD >= 1.5 ? 'text-green-400' :
              key === 'avgKD' && p.avgKD < 0.8 ? 'text-red-400/70' :
              'text-slate-400'
            }`}>
              {val}
            </span>
          </td>
        )
      })}
    </tr>
  )
}

// ─── Mobile card ──────────────────────────────────────────────────────────────

function PlayerCard({ player: p, rank, displayRank }: { player: PlayerEntry; rank: number; displayRank: number }) {
  const identity = (
    <div className="flex items-start gap-3 flex-1 min-w-0">
      {p.steamAvatar
        ? <img src={p.steamAvatar} alt="" className="w-9 h-9 rounded-full shrink-0 mt-0.5" />
        : <div className="w-9 h-9 rounded-full bg-slate-700 shrink-0 mt-0.5" />
      }
      <div className="min-w-0">
        <p className="text-sm font-semibold text-slate-200 hover:text-brand-400 transition-colors">{p.steamUsername}</p>
        {p.faceitNickname && (
          <p className="text-[11px] text-slate-500">{p.faceitNickname} · Lvl {p.faceitLevel}</p>
        )}
      </div>
    </div>
  )
  return (
    <div className="px-4 py-3 flex items-start gap-3">
      <RankBadge rank={rank} />
      {p.steamId
        ? <UserPopover steamId={p.steamId} steamUsername={p.steamUsername} steamAvatar={p.steamAvatar} className="flex-1 min-w-0">{identity}</UserPopover>
        : identity
      }
      <div className="flex-1 min-w-0">
        <div className="mt-2 grid grid-cols-3 gap-x-4 gap-y-1">
          <StatPill label="K" value={p.totalKills} />
          <StatPill label="K/D" value={p.avgKD.toFixed(2)} highlight={p.avgKD >= 1.5} />
          <StatPill label="HS%" value={`${p.avgHSPct.toFixed(1)}%`} />
          <StatPill label="ADR" value={p.avgADR.toFixed(1)} />
          <StatPill label="🏆" value={p.wins} />
          <StatPill label="Torneos" value={p.tournamentsPlayed} />
        </div>
      </div>
    </div>
  )
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatStat(p: PlayerEntry, key: SortKey): string {
  switch (key) {
    case 'tournamentsPlayed': return String(p.tournamentsPlayed)
    case 'matchesPlayed':     return String(p.matchesPlayed)
    case 'totalKills':        return p.totalKills.toLocaleString()
    case 'totalDeaths':       return p.totalDeaths.toLocaleString()
    case 'totalAssists':      return p.totalAssists.toLocaleString()
    case 'avgKD':             return p.avgKD.toFixed(2)
    case 'avgHSPct':          return `${p.avgHSPct.toFixed(1)}%`
    case 'avgADR':            return p.avgADR.toFixed(1)
    case 'wins':              return p.wins > 0 ? `🏆 ${p.wins}` : '—'
    case 'podiums':           return p.podiums > 0 ? String(p.podiums) : '—'
    default:                  return '—'
  }
}

function RankBadge({ rank }: { rank: number }) {
  if (rank === 1) return <span className="text-lg leading-none">🥇</span>
  if (rank === 2) return <span className="text-lg leading-none">🥈</span>
  if (rank === 3) return <span className="text-lg leading-none">🥉</span>
  return (
    <span className="text-xs font-bold text-slate-500 tabular-nums w-5 text-center inline-block">
      {rank}
    </span>
  )
}

function KpiCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="card text-center py-4 space-y-1">
      <p className="text-[11px] text-slate-500 uppercase tracking-wide font-medium">{label}</p>
      <p className="text-xl font-black tabular-nums text-slate-100">{value}</p>
    </div>
  )
}

function StatPill({ label, value, highlight }: { label: string; value: string | number; highlight?: boolean }) {
  return (
    <div className="flex items-center gap-1">
      <span className="text-[10px] text-slate-400">{label}</span>
      <span className={`text-xs font-semibold tabular-nums ${highlight ? 'text-green-400' : 'text-slate-300'}`}>
        {value}
      </span>
    </div>
  )
}
