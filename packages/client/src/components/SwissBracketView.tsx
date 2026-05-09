import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../lib/api'
import type { SwissStandings, Match } from '@drxft/shared'

interface Props {
  tournamentId: string
  isAdmin: boolean
}

export function SwissBracketView({ tournamentId, isAdmin }: Props) {
  const queryClient = useQueryClient()

  const { data: swiss, isLoading } = useQuery<SwissStandings>({
    queryKey: ['swiss-standings', tournamentId],
    queryFn: () => api.get(`/tournaments/${tournamentId}/swiss-standings`).then(r => r.data),
    refetchInterval: 15_000,
  })

  if (isLoading) return <div className="animate-pulse card h-64" />
  if (!swiss) return null

  const { currentRound, winsToAdvance, lossesToEliminate, buckets, matches, teamMeta = {} } = swiss

  // ── Derive team W:L records from match data ──────────────────────────────────
  type TeamRec = {
    teamId: string; name: string | null; teamNumber: number
    wins: number; losses: number
    status: 'ONGOING' | 'ADVANCED' | 'ELIMINATED'
  }
  const teamRecordMap = new Map<string, TeamRec>()

  for (const m of matches) {
    for (const side of [{ id: m.team1Id, info: m.team1 }, { id: m.team2Id, info: m.team2 }] as const) {
      if (!teamRecordMap.has(side.id)) {
        teamRecordMap.set(side.id, { teamId: side.id, name: side.info.name, teamNumber: side.info.teamNumber, wins: 0, losses: 0, status: 'ONGOING' })
      }
    }
    if (m.status === 'COMPLETED' && m.winnerId) {
      const loserId = m.winnerId === m.team1Id ? m.team2Id : m.team1Id
      teamRecordMap.get(m.winnerId)!.wins++
      teamRecordMap.get(loserId)!.losses++
    }
  }
  for (const b of buckets) {
    for (const t of b.teams) {
      if (!teamRecordMap.has(t.teamId)) {
        teamRecordMap.set(t.teamId, { teamId: t.teamId, name: t.name, teamNumber: t.teamNumber, wins: 0, losses: 0, status: 'ONGOING' })
      }
    }
  }
  for (const rec of teamRecordMap.values()) {
    if (rec.wins >= winsToAdvance)          rec.status = 'ADVANCED'
    else if (rec.losses >= lossesToEliminate) rec.status = 'ELIMINATED'
    else                                      rec.status = 'ONGOING'
  }

  const allTeamRecs  = [...teamRecordMap.values()]
  const advanced     = allTeamRecs.filter(t => t.status === 'ADVANCED')
  const eliminated   = allTeamRecs.filter(t => t.status === 'ELIMINATED')
  const ongoing      = allTeamRecs.filter(t => t.status === 'ONGOING')

  // Group matches by swissRound
  const matchesByRound = new Map<number, Match[]>()
  for (const m of matches) {
    const r = m.swissRound ?? 0
    if (!matchesByRound.has(r)) matchesByRound.set(r, [])
    matchesByRound.get(r)!.push(m)
  }

  const cols = winsToAdvance + 1
  const rows = lossesToEliminate + 1
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['swiss-standings', tournamentId] })

  return (
    <div className="space-y-6">

      {/* ── Summary pill bar ── */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-2 text-sm font-semibold text-gray-700 dark:text-slate-300 bg-white dark:bg-slate-800/60 border border-gray-200 dark:border-slate-700 px-3 py-1 rounded-full">
          <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 dark:text-slate-500">Ronda</span>
          <span className="text-brand-600 dark:text-brand-400 font-black">{currentRound}</span>
        </div>
        <div className="flex items-center gap-1.5 text-xs font-semibold text-green-700 dark:text-green-400 bg-green-500/10 px-2.5 py-1 rounded-full border border-green-500/30">
          ✅ {advanced.length} Avanzados
        </div>
        <div className="flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400 bg-red-500/10 px-2.5 py-1 rounded-full border border-red-500/30">
          ❌ {eliminated.length} Eliminados
        </div>
        {ongoing.length > 0 && (
          <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-500 dark:text-slate-400 bg-gray-100 dark:bg-slate-800 px-2.5 py-1 rounded-full border border-gray-200 dark:border-slate-700">
            <span className="w-1.5 h-1.5 rounded-full bg-yellow-400 animate-pulse inline-block" />
            {ongoing.length} En juego
          </div>
        )}
      </div>

      {/* ── Swiss grid: standings only (no result entry here) ── */}
      <div className="overflow-x-auto pb-2">
        <div
          className="grid gap-3"
          style={{
            gridTemplateColumns: `repeat(${cols}, minmax(170px, 1fr))`,
            gridTemplateRows:    `repeat(${rows}, auto)`,
          }}
        >
          {Array.from({ length: rows }, (_, l) =>
            Array.from({ length: cols }, (_, w) => {
              const isStartCell    = w === 0 && l === 0
              const isAdvancedCol  = w === winsToAdvance
              const isEliminatedRow = l === lossesToEliminate

              if (w + l > winsToAdvance + lossesToEliminate - 1) return null
              if (w + l === 0 && !isStartCell)                    return null

              const teamsHere = allTeamRecs.filter(t => t.wins === w && t.losses === l)
              if (!isStartCell && teamsHere.length === 0)         return null

              return (
                <StandingsCell
                  key={`${w}:${l}`}
                  wins={w}
                  losses={l}
                  teams={teamsHere}
                  isAdvanced={isAdvancedCol}
                  isEliminated={isEliminatedRow}
                  teamMeta={teamMeta}
                  style={{ gridColumn: w + 1, gridRow: l + 1 }}
                />
              )
            })
          )}
        </div>
      </div>

      {/* ── Round-by-round detail (visible to all; result entry admin-only) ── */}
      {matches.length > 0 && (
        <RoundList
          matches={matches}
          matchesByRound={matchesByRound}
          tournamentId={tournamentId}
          isAdmin={isAdmin}
          teamMeta={teamMeta}
          onSaved={invalidate}
        />
      )}
    </div>
  )
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function getCellMatches(
  targetW: number, targetL: number,
  allMatches: Match[], _maxW: number, _maxL: number,
): Match[] {
  return allMatches.filter(m => {
    const priorForTeam1 = allMatches.filter(
      pm =>
        pm.status === 'COMPLETED' &&
        (pm.team1Id === m.team1Id || pm.team2Id === m.team1Id) &&
        (pm.swissRound ?? 0) < (m.swissRound ?? 0),
    )
    const w1 = priorForTeam1.filter(pm => pm.winnerId === m.team1Id).length
    const l1 = priorForTeam1.length - w1
    return w1 === targetW && l1 === targetL
  })
}

type FaceitMeta = { faceitTeamId: string | null; faceitTeamAvatar: string | null }
type TeamMeta   = Record<string, FaceitMeta>

// ── Team card with avatar + FACEIT link ───────────────────────────────────────

function TeamCard({
  teamId, name, teamNumber, status, teamMeta, size = 'md',
}: {
  teamId: string; name: string | null; teamNumber: number
  status: 'ONGOING' | 'ADVANCED' | 'ELIMINATED'
  teamMeta: TeamMeta; size?: 'sm' | 'md'
}) {
  const meta      = teamMeta[teamId]
  const avatar    = meta?.faceitTeamAvatar
  const href      = meta?.faceitTeamId ? `https://www.faceit.com/en/teams/${meta.faceitTeamId}` : undefined
  const label     = name ?? `Team ${teamNumber}`
  const initials  = label.slice(0, 2).toUpperCase()

  const colorCls =
    status === 'ADVANCED'
      ? 'border-green-500/40 bg-green-500/10 hover:border-green-400/60 hover:bg-green-500/20 text-green-700 dark:text-green-300'
      : status === 'ELIMINATED'
        ? 'border-red-500/30 bg-red-500/8 hover:border-red-400/50 hover:bg-red-500/15 text-red-600 dark:text-red-400'
        : 'border-slate-600/40 bg-slate-800/30 hover:border-slate-500/60 hover:bg-slate-700/40 text-slate-200'

  const avatarSize = size === 'sm' ? 'w-6 h-6 text-[9px]' : 'w-8 h-8 text-[11px]'
  const nameSize   = size === 'sm' ? 'text-[11px]'         : 'text-sm'

  const inner = (
    <div
      className={[
        'flex items-center gap-2.5 px-2.5 py-2 rounded-lg border transition-all duration-150',
        colorCls,
        href ? 'cursor-pointer group' : '',
      ].join(' ')}
    >
      {avatar
        ? <img src={avatar} alt={label} className={`${avatarSize} rounded-full shrink-0 object-cover ring-1 ring-white/10`} />
        : (
          <div className={`${avatarSize} rounded-full bg-slate-700 flex items-center justify-center font-bold text-slate-400 shrink-0`}>
            {initials}
          </div>
        )
      }
      <span className={`${nameSize} font-bold truncate ${href ? 'group-hover:underline underline-offset-2' : ''}`}>
        {label}
      </span>
    </div>
  )

  if (href) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className="block">
        {inner}
      </a>
    )
  }
  return inner
}

// ── Standings cell (display only) ─────────────────────────────────────────────

interface StandingsCellProps {
  wins: number; losses: number
  teams: { teamId: string; name: string | null; teamNumber: number; status: 'ONGOING' | 'ADVANCED' | 'ELIMINATED' }[]
  isAdvanced: boolean; isEliminated: boolean
  teamMeta: TeamMeta
  style: React.CSSProperties
}

function StandingsCell({ wins, losses, teams, isAdvanced, isEliminated, teamMeta, style }: StandingsCellProps) {
  const label = `${wins}:${losses}`

  const borderCls = isAdvanced
    ? 'border-green-500/40 bg-green-500/5 dark:bg-green-900/15'
    : isEliminated
      ? 'border-red-500/30 bg-red-500/5 dark:bg-red-900/15'
      : 'border-slate-700/50 bg-white dark:bg-slate-900/60'

  const labelCls = isAdvanced
    ? 'text-green-600 dark:text-green-400'
    : isEliminated
      ? 'text-red-500 dark:text-red-400'
      : 'text-slate-400'

  return (
    <div className={`rounded-xl border p-3 ${borderCls}`} style={style}>
      {/* Record header */}
      <div className="flex items-center justify-between mb-2.5">
        <span className={`text-base font-black tabular-nums ${labelCls}`}>{label}</span>
        {isAdvanced  && <span className="text-[9px] font-black uppercase tracking-[0.15em] text-green-600 dark:text-green-400">Avanzado</span>}
        {isEliminated && <span className="text-[9px] font-black uppercase tracking-[0.15em] text-red-500 dark:text-red-400">Eliminado</span>}
      </div>

      {/* Team cards */}
      {teams.length > 0 ? (
        <div className="space-y-1.5">
          {teams.map(t => (
            <TeamCard
              key={t.teamId}
              teamId={t.teamId}
              name={t.name}
              teamNumber={t.teamNumber}
              status={t.status}
              teamMeta={teamMeta}
              size="md"
            />
          ))}
        </div>
      ) : (
        <p className="text-[11px] text-slate-500 italic">Sin equipos</p>
      )}
    </div>
  )
}

// ── Round list (visible to all) ───────────────────────────────────────────────

function RoundList({ matches, matchesByRound, tournamentId, isAdmin, teamMeta, onSaved }: {
  matches: Match[]
  matchesByRound: Map<number, Match[]>
  tournamentId: string
  isAdmin: boolean
  teamMeta: TeamMeta
  onSaved: () => void
}) {
  const queryClient = useQueryClient()
  const [openRound, setOpenRound] = useState<number | null>(() => {
    // Auto-open the latest round
    const rounds = [...matchesByRound.keys()]
    return rounds.length > 0 ? Math.max(...rounds) : null
  })

  const rounds = [...matchesByRound.keys()].sort((a, b) => a - b)

  return (
    <div className="space-y-2.5">
      <h3 className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">Detalle por ronda</h3>
      {rounds.map(r => {
        const rMatches = matchesByRound.get(r) ?? []
        const done     = rMatches.filter(m => m.status === 'COMPLETED').length
        const isOpen   = openRound === r
        const allDone  = done === rMatches.length && rMatches.length > 0

        return (
          <div key={r} className="rounded-xl border border-slate-700/40 overflow-hidden">
            {/* Accordion header */}
            <button
              className="w-full flex items-center justify-between px-4 py-3 bg-slate-800/30 hover:bg-slate-800/50 transition-colors"
              onClick={() => setOpenRound(isOpen ? null : r)}
            >
              <div className="flex items-center gap-2.5">
                <span className="text-sm font-bold text-slate-200">Ronda {r}</span>
                {allDone && (
                  <span className="text-[9px] font-black uppercase tracking-widest text-green-500 bg-green-500/10 border border-green-500/30 px-1.5 py-0.5 rounded-full">
                    Completa
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-slate-500">
                  {done}/{rMatches.length} resultados
                </span>
                <span className={`text-slate-400 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}>
                  ▾
                </span>
              </div>
            </button>

            {/* Matches */}
            {isOpen && (
              <div className="divide-y divide-slate-800/60">
                {rMatches.map(m => (
                  <RoundMatchRow
                    key={m.id}
                    match={m}
                    isAdmin={isAdmin}
                    tournamentId={tournamentId}
                    teamMeta={teamMeta}
                    onSaved={() => {
                      onSaved()
                      queryClient.invalidateQueries({ queryKey: ['matches', tournamentId] })
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ── Single match row inside a round ──────────────────────────────────────────

function RoundMatchRow({ match, isAdmin, tournamentId, teamMeta, onSaved }: {
  match: Match; isAdmin: boolean; tournamentId: string; teamMeta: TeamMeta; onSaved: () => void
}) {
  const mapsCount  = ({ BO1: 1, BO3: 3, BO5: 5 } as Record<string, number>)[match.format] ?? 1
  const [editing, setEditing] = useState(false)
  const [mode, setMode]       = useState<'faceit' | 'manual'>('faceit')
  const [mapInputs, setMapInputs] = useState(
    Array.from({ length: mapsCount }, () => ({ rounds1: '', rounds2: '' }))
  )
  const [faceitUrl, setFaceitUrl] = useState('')

  const t1 = match.team1
  const t2 = match.team2
  const isCompleted = match.status === 'COMPLETED'
  const isBO1 = match.format === 'BO1'

  const score = isCompleted && match.mapResults.length > 0
    ? isBO1
      ? `${match.mapResults[0].rounds1}–${match.mapResults[0].rounds2}`
      : `${match.mapResults.filter(r => r.rounds1 > r.rounds2).length}–${match.mapResults.filter(r => r.rounds2 > r.rounds1).length}`
    : null

  const manualMutation = useMutation({
    mutationFn: () =>
      api.put(`/matches/${match.id}/result`, {
        mapResults: mapInputs.map((m, i) => ({ mapNumber: i + 1, rounds1: Number(m.rounds1), rounds2: Number(m.rounds2) })),
      }),
    onSuccess: () => { setEditing(false); onSaved() },
  })

  const faceitMutation = useMutation({
    mutationFn: () =>
      api.post(`/matches/${match.id}/faceit-result`, { faceitMatchUrl: faceitUrl }),
    onSuccess: () => { setEditing(false); setFaceitUrl(''); onSaved() },
  })

  const setMap = (i: number, key: 'rounds1' | 'rounds2', val: string) =>
    setMapInputs(p => p.map((m, j) => j === i ? { ...m, [key]: val } : m))

  const manualValid = mapInputs.some(m => m.rounds1 !== '' && m.rounds2 !== '')

  const t1Won = match.winnerId === match.team1Id
  const t2Won = match.winnerId === match.team2Id

  return (
    <div className="px-4 py-3 space-y-2.5">
      {/* Teams row */}
      <div className="flex items-center gap-2">
        {/* Team 1 */}
        <div className="flex-1 min-w-0">
          <TeamCard
            teamId={match.team1Id}
            name={t1?.name ?? null}
            teamNumber={t1?.teamNumber ?? 0}
            status={t1Won ? 'ADVANCED' : isCompleted ? 'ELIMINATED' : 'ONGOING'}
            teamMeta={teamMeta}
            size="sm"
          />
        </div>

        {/* Score / format badge */}
        <div className="shrink-0 w-16 text-center">
          {score ? (
            <span className="text-sm font-black tabular-nums text-slate-300">{score}</span>
          ) : (
            <span className="text-[10px] font-bold text-slate-500 bg-slate-800 border border-slate-700 px-1.5 py-0.5 rounded">
              {match.format}
            </span>
          )}
        </div>

        {/* Team 2 */}
        <div className="flex-1 min-w-0 flex justify-end">
          <div className="w-full max-w-[160px]">
            <TeamCard
              teamId={match.team2Id}
              name={t2?.name ?? null}
              teamNumber={t2?.teamNumber ?? 0}
              status={t2Won ? 'ADVANCED' : isCompleted ? 'ELIMINATED' : 'ONGOING'}
              teamMeta={teamMeta}
              size="sm"
            />
          </div>
        </div>
      </div>

      {/* Admin result entry */}
      {isAdmin && !isCompleted && !editing && (
        <button
          onClick={() => setEditing(true)}
          className="w-full text-[11px] font-semibold text-brand-500 dark:text-brand-400 hover:text-brand-400 dark:hover:text-brand-300 transition-colors text-left py-0.5"
        >
          + Ingresar resultado
        </button>
      )}

      {isAdmin && editing && (
        <div className="space-y-2 p-3 rounded-lg bg-slate-800/60 border border-slate-700/40">
          <div className="flex rounded-lg overflow-hidden border border-slate-700 text-[11px]">
            <button onClick={() => setMode('faceit')}
              className={`flex-1 py-1.5 font-semibold transition-colors ${mode === 'faceit' ? 'bg-orange-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}>
              FACEIT
            </button>
            <button onClick={() => setMode('manual')}
              className={`flex-1 py-1.5 font-semibold transition-colors ${mode === 'manual' ? 'bg-slate-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}>
              Manual
            </button>
          </div>

          {mode === 'faceit' ? (
            <div className="space-y-1.5">
              <input
                className="input py-1 px-2.5 text-xs w-full"
                placeholder="https://www.faceit.com/en/cs2/room/..."
                value={faceitUrl}
                onChange={e => setFaceitUrl(e.target.value)}
              />
              {faceitMutation.isError && (
                <p className="text-red-400 text-[10px]">{(faceitMutation.error as any)?.response?.data?.error ?? 'Error al importar'}</p>
              )}
              <div className="flex gap-1.5">
                <button onClick={() => faceitMutation.mutate()}
                  disabled={faceitMutation.isPending || !faceitUrl.trim()}
                  className="btn-primary py-1 px-3 text-xs flex-1">
                  {faceitMutation.isPending ? 'Importando...' : 'Importar de FACEIT'}
                </button>
                <button onClick={() => setEditing(false)} className="btn-ghost text-xs py-1 px-3">Cancelar</button>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              {mapInputs.map((m, i) => (
                <div key={i} className="flex items-center gap-2">
                  {mapsCount > 1 && <span className="text-slate-500 text-[11px] w-12 shrink-0">Mapa {i + 1}</span>}
                  <input type="number" min={0} max={30} placeholder="0"
                    className="input py-0.5 px-2 text-center text-xs w-14"
                    value={m.rounds1} onChange={e => setMap(i, 'rounds1', e.target.value)} />
                  <span className="text-slate-500 text-xs">–</span>
                  <input type="number" min={0} max={30} placeholder="0"
                    className="input py-0.5 px-2 text-center text-xs w-14"
                    value={m.rounds2} onChange={e => setMap(i, 'rounds2', e.target.value)} />
                </div>
              ))}
              <div className="flex gap-1.5 mt-1">
                <button onClick={() => manualMutation.mutate()}
                  disabled={manualMutation.isPending || !manualValid}
                  className="btn-primary py-1 px-3 text-xs flex-1">
                  {manualMutation.isPending ? '...' : '✓ Guardar'}
                </button>
                <button onClick={() => setEditing(false)} className="btn-ghost text-xs py-1 px-3">Cancelar</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
