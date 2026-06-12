import { useState } from 'react'
import { useQuery, keepPreviousData } from '@tanstack/react-query'
import { api } from '../lib/api'
import type { LeagueMatchDTO, LeagueMatchesResponse, LeagueMatchTeamDTO } from '@drxft/shared'

const MAP_IMAGES: Record<string, string> = {
  Mirage: '/maps/mirage.jpeg',
  Inferno: '/maps/inferno.jpeg',
  Nuke: '/maps/nuke.jpeg',
  Ancient: '/maps/ancient.jpeg',
  Anubis: '/maps/anubis.jpeg',
  Dust2: '/maps/dust2.jpeg',
  Vertigo: '/maps/vertigo.jpeg',
  Overpass: '/maps/overpass.jpeg',
  Train: '/maps/train.jpeg',
}

function fmtDate(s: string | null): string {
  if (!s) return ''
  return new Date(s).toLocaleString('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

function teamLabel(t: LeagueMatchTeamDTO): string {
  const n = (t.name ?? '').trim()
  if (n && !/^team_/i.test(n)) return n
  return t.players[0]?.nickname ?? 'Equipo'
}

export function LeagueMatchHistory({ leaderboardId }: { leaderboardId: string }) {
  const [page, setPage] = useState(1)
  const { data, isLoading, isFetching } = useQuery<LeagueMatchesResponse>({
    queryKey: ['league-matches', leaderboardId, page],
    queryFn: () => api.get(`/leaderboards/${leaderboardId}/matches?page=${page}`).then((r) => r.data),
    placeholderData: keepPreviousData,
  })

  if (isLoading) return <div className="card py-12 text-center text-slate-500 text-sm">Cargando partidos...</div>
  if (!data || data.matches.length === 0) {
    return (
      <div className="card py-14 text-center space-y-1.5">
        <p className="text-slate-300 text-sm font-semibold">Todavía no hay partidos.</p>
        <p className="text-slate-500 text-xs">Los partidos jugados en la queue aparecen acá automáticamente al finalizar.</p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {data.matches.map((m) => (
        <MatchCard key={m.faceitMatchId} m={m} />
      ))}
      <Pagination page={data.page} totalPages={data.totalPages} onChange={setPage} busy={isFetching} />
    </div>
  )
}

function MatchCard({ m }: { m: LeagueMatchDTO }) {
  const t1 = m.teams[0]
  const t2 = m.teams[1]
  if (!t1 || !t2) return null
  const w1 = m.maps.filter((x) => x.rounds1 > x.rounds2).length
  const w2 = m.maps.filter((x) => x.rounds2 > x.rounds1).length
  const single = m.maps.length === 1
  const score = single ? `${m.maps[0].rounds1} – ${m.maps[0].rounds2}` : `${w1} – ${w2}`
  const mapName = m.maps[0]?.mapName ?? null
  const bg = mapName ? MAP_IMAGES[mapName] : undefined

  return (
    <div className="card p-0 overflow-hidden">
      {/* Map header */}
      <div className="relative h-11 flex items-center justify-between px-4">
        {bg && <img src={bg} alt="" className="absolute inset-0 w-full h-full object-cover" style={{ filter: 'brightness(0.4)' }} />}
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/85 via-slate-950/55 to-slate-950/40" />
        <span className="relative text-[11px] font-bold uppercase tracking-wider text-slate-200">
          {single ? mapName ?? 'Mapa' : `${m.maps.length} mapas`}
        </span>
        <span className="relative text-[10px] text-slate-400">{fmtDate(m.finishedAt)}</span>
      </div>

      {/* Teams + score */}
      <div className="flex items-stretch">
        <TeamSide team={t1} won={m.winner === 0} align="left" />
        <div className="shrink-0 flex flex-col items-center justify-center px-3">
          <div className="text-lg font-black tabular-nums text-slate-100 leading-none">{score}</div>
          {!single && <div className="text-[9px] text-slate-500 uppercase tracking-wide mt-0.5">mapas</div>}
        </div>
        <TeamSide team={t2} won={m.winner === 1} align="right" />
      </div>

      {/* Per-map breakdown (multi-map only) */}
      {!single && (
        <div className="border-t border-slate-800/60 divide-y divide-slate-800/40">
          {m.maps.map((mp, i) => (
            <div key={i} className="flex items-center justify-between px-4 py-1.5 text-xs">
              <span className="text-slate-400">{mp.mapName ?? `Mapa ${i + 1}`}</span>
              <span className="tabular-nums text-slate-300">
                {mp.rounds1} – {mp.rounds2}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function TeamSide({ team, won, align }: { team: LeagueMatchTeamDTO; won: boolean; align: 'left' | 'right' }) {
  return (
    <div className={`flex-1 min-w-0 flex items-center gap-2.5 px-4 py-3 ${align === 'right' ? 'flex-row-reverse text-right' : ''}`}>
      <div className={`flex ${align === 'right' ? 'flex-row-reverse' : ''} -space-x-1.5 shrink-0`}>
        {team.players.slice(0, 5).map((p, i) =>
          p.avatar ? (
            <img
              key={i}
              src={p.avatar}
              alt=""
              title={p.nickname}
              className="w-7 h-7 rounded-full border-2 border-slate-900 object-cover bg-slate-700"
              onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')}
            />
          ) : (
            <div key={i} className="w-7 h-7 rounded-full border-2 border-slate-900 bg-slate-700" title={p.nickname} />
          ),
        )}
      </div>
      <div className="min-w-0">
        <p className={`text-sm font-semibold truncate ${won ? 'text-green-400' : 'text-slate-300'}`}>{teamLabel(team)}</p>
        {won && <span className="text-[9px] font-bold uppercase tracking-wide text-green-500">Ganó</span>}
      </div>
    </div>
  )
}

function Pagination({ page, totalPages, onChange, busy }: { page: number; totalPages: number; onChange: (p: number) => void; busy?: boolean }) {
  if (totalPages <= 1) return null
  return (
    <div className="flex items-center justify-center gap-3 pt-1">
      <button disabled={page <= 1 || busy} onClick={() => onChange(page - 1)} className="btn-secondary text-xs px-3 py-1.5 disabled:opacity-40">
        ← Anterior
      </button>
      <span className="text-xs text-slate-500 tabular-nums">
        Página {page} de {totalPages}
      </span>
      <button disabled={page >= totalPages || busy} onClick={() => onChange(page + 1)} className="btn-secondary text-xs px-3 py-1.5 disabled:opacity-40">
        Siguiente →
      </button>
    </div>
  )
}
