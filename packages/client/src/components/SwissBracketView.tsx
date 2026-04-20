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

  const { currentRound, winsToAdvance, lossesToEliminate, buckets, matches } = swiss

  // ── Derive team W:L records from match data (most reliable source) ──────────
  // This covers all teams that have played at least one match, including terminal ones.
  type TeamRec = { teamId: string; name: string | null; teamNumber: number; wins: number; losses: number; status: 'ONGOING' | 'ADVANCED' | 'ELIMINATED' }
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
  // Also seed teams that haven't played yet (e.g. round 0) from buckets
  for (const b of buckets) {
    for (const t of b.teams) {
      if (!teamRecordMap.has(t.teamId)) {
        teamRecordMap.set(t.teamId, { teamId: t.teamId, name: t.name, teamNumber: t.teamNumber, wins: 0, losses: 0, status: 'ONGOING' })
      }
    }
  }
  // Apply status
  for (const rec of teamRecordMap.values()) {
    if (rec.wins >= winsToAdvance) rec.status = 'ADVANCED'
    else if (rec.losses >= lossesToEliminate) rec.status = 'ELIMINATED'
    else rec.status = 'ONGOING'
  }

  const allTeamRecs = [...teamRecordMap.values()]
  const advanced  = allTeamRecs.filter(t => t.status === 'ADVANCED')
  const eliminated = allTeamRecs.filter(t => t.status === 'ELIMINATED')
  const ongoing   = allTeamRecs.filter(t => t.status === 'ONGOING')

  // Group matches by swissRound
  const matchesByRound = new Map<number, Match[]>()
  for (const m of matches) {
    const r = m.swissRound ?? 0
    if (!matchesByRound.has(r)) matchesByRound.set(r, [])
    matchesByRound.get(r)!.push(m)
  }

  const cols = winsToAdvance + 1
  const rows = lossesToEliminate + 1

  return (
    <div className="space-y-6">

      {/* Summary bar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-slate-300">
          <span className="text-xs text-gray-400 dark:text-slate-500">Ronda</span>
          <span className="px-2 py-0.5 rounded bg-brand-500/20 text-brand-700 dark:text-brand-300 font-bold">{currentRound}</span>
        </div>
        <div className="flex items-center gap-1.5 text-xs font-semibold text-green-600 dark:text-green-400 bg-green-500/10 px-2.5 py-1 rounded-full border border-green-500/30">
          <span>✅</span> {advanced.length} Avanzados
        </div>
        <div className="flex items-center gap-1.5 text-xs font-semibold text-red-500 dark:text-red-400 bg-red-500/10 px-2.5 py-1 rounded-full border border-red-500/30">
          <span>❌</span> {eliminated.length} Eliminados
        </div>
        {ongoing.length > 0 && (
          <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-500 dark:text-slate-400 bg-gray-100 dark:bg-slate-800 px-2.5 py-1 rounded-full border border-gray-200 dark:border-slate-700">
            <span className="w-1.5 h-1.5 rounded-full bg-yellow-400 animate-pulse inline-block" />
            {ongoing.length} En juego
          </div>
        )}
      </div>

      {/* Swiss bracket grid */}
      <div className="overflow-x-auto pb-2">
        <div
          className="grid gap-3"
          style={{
            gridTemplateColumns: `repeat(${cols}, minmax(160px, 1fr))`,
            gridTemplateRows: `repeat(${rows}, auto)`,
          }}
        >
          {Array.from({ length: rows }, (_, l) =>
            Array.from({ length: cols }, (_, w) => {
              const isStartCell = w === 0 && l === 0
              const isAdvancedCol = w === winsToAdvance
              const isEliminatedRow = l === lossesToEliminate

              if (w + l > winsToAdvance + lossesToEliminate - 1) return null
              if (w + l === 0 && !isStartCell) return null

              // Teams at this exact W:L record right now (derived from match data)
              const teamsHere = allTeamRecs.filter(t => t.wins === w && t.losses === l)

              // Matches played from this W:L
              const cellMatches = getCellMatches(w, l, matches, winsToAdvance, lossesToEliminate)

              if (!isStartCell && teamsHere.length === 0 && cellMatches.length === 0) return null

              return (
                <SwissCell
                  key={`${w}:${l}`}
                  wins={w}
                  losses={l}
                  teams={teamsHere}
                  cellMatches={cellMatches}
                  isAdvanced={isAdvancedCol}
                  isEliminated={isEliminatedRow}
                  isAdmin={isAdmin}
                  tournamentId={tournamentId}
                  onResultSaved={() => queryClient.invalidateQueries({ queryKey: ['swiss-standings', tournamentId] })}
                  style={{ gridColumn: w + 1, gridRow: l + 1 }}
                />
              )
            })
          )}
        </div>
      </div>

      {/* Round-by-round accordion (admin only) */}
      {isAdmin && matches.length > 0 && (
        <RoundList matches={matches} matchesByRound={matchesByRound} tournamentId={tournamentId}
          onSaved={() => queryClient.invalidateQueries({ queryKey: ['swiss-standings', tournamentId] })} />
      )}
    </div>
  )
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Determine which W:L bucket a match "belongs" to visually.
 * We reconstruct each team's record BEFORE the match by counting prior completed matches.
 */
function getCellMatches(
  targetW: number,
  targetL: number,
  allMatches: Match[],
  maxW: number,
  maxL: number,
): Match[] {
  // For each match, figure out what record team1 had before this match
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

// ── Cell component ────────────────────────────────────────────────────────────

type CellTeam = { teamId: string; name: string | null; teamNumber: number; wins: number; losses: number; status: 'ONGOING' | 'ADVANCED' | 'ELIMINATED' }

interface CellProps {
  wins: number
  losses: number
  teams: CellTeam[]
  cellMatches: Match[]
  isAdvanced: boolean
  isEliminated: boolean
  isAdmin: boolean
  tournamentId: string
  onResultSaved: () => void
  style: React.CSSProperties
}

function TeamChip({ team }: { team: CellTeam }) {
  const cls = team.status === 'ADVANCED'
    ? 'bg-green-100 border-green-300 text-green-700 dark:bg-green-500/20 dark:border-green-500/40 dark:text-green-300'
    : team.status === 'ELIMINATED'
      ? 'bg-red-100 border-red-300 text-red-700 dark:bg-red-500/20 dark:border-red-500/40 dark:text-red-300'
      : 'bg-yellow-50 border-yellow-300 text-yellow-700 dark:bg-yellow-400/10 dark:border-yellow-500/30 dark:text-yellow-200'
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold border ${cls}`}>
      {team.name ?? `Team ${team.teamNumber}`}
    </span>
  )
}

function SwissCell({ wins, losses, teams, cellMatches, isAdvanced, isEliminated, isAdmin, tournamentId, onResultSaved, style }: CellProps) {
  const label = `${wins}:${losses}`

  const baseClass = isAdvanced
    ? 'border-green-500/40 bg-green-500/8 dark:bg-green-900/20'
    : isEliminated
      ? 'border-red-500/40 bg-red-500/8 dark:bg-red-900/20'
      : 'border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900'

  // For intermediate cells: hide teams that already have a match shown here
  const matchedTeamIds = new Set(cellMatches.flatMap(m => [m.team1Id, m.team2Id]))
  const visibleTeams = teams.filter(t => !matchedTeamIds.has(t.teamId))

  return (
    <div className={`rounded-xl border p-3 text-xs ${baseClass}`} style={style}>
      {/* Header */}
      <div className="flex items-center justify-between mb-2">
        <span className={`font-bold text-sm ${isAdvanced ? 'text-green-600 dark:text-green-400' : isEliminated ? 'text-red-600 dark:text-red-400' : 'text-slate-400'}`}>
          {label}
        </span>
        {isAdvanced && <span className="text-[10px] font-bold text-green-600 dark:text-green-400 uppercase tracking-wide">Avanzado</span>}
        {isEliminated && <span className="text-[10px] font-bold text-red-600 dark:text-red-400 uppercase tracking-wide">Eliminado</span>}
      </div>

      {/* Team names — always rendered when teams exist */}
      {visibleTeams.length > 0 && (
        <div className="space-y-1 mb-2">
          {visibleTeams.map(t => (
            <div
              key={t.teamId}
              className={`text-[11px] font-semibold px-2 py-1 rounded ${
                isAdvanced
                  ? 'text-green-700 bg-green-100 dark:text-green-300 dark:bg-green-900/40'
                  : isEliminated
                    ? 'text-red-700 bg-red-100 dark:text-red-300 dark:bg-red-900/40'
                    : 'text-yellow-700 bg-yellow-50 dark:text-yellow-300 dark:bg-yellow-900/30'
              }`}
            >
              {t.name ?? `Team ${t.teamNumber}`}
            </div>
          ))}
        </div>
      )}

      {/* Matches played from this W:L */}
      {cellMatches.length > 0 && (
        <div className="space-y-1 pt-1 border-t border-gray-100 dark:border-slate-800">
          {cellMatches.map(m => (
            <MatchRow key={m.id} match={m} isAdmin={isAdmin} tournamentId={tournamentId} onSaved={onResultSaved} />
          ))}
        </div>
      )}
    </div>
  )
}

// ── Match row inside a cell ───────────────────────────────────────────────────

function MatchRow({ match, isAdmin, tournamentId, onSaved }: {
  match: Match
  isAdmin: boolean
  tournamentId: string
  onSaved: () => void
}) {
  const mapsCount = ({ BO1: 1, BO3: 3, BO5: 5 } as Record<string, number>)[match.format] ?? 1
  const [editing, setEditing] = useState(false)
  const [mode, setMode] = useState<'faceit' | 'manual'>('faceit')
  const [mapInputs, setMapInputs] = useState(
    Array.from({ length: mapsCount }, () => ({ rounds1: '', rounds2: '' }))
  )
  const [faceitUrl, setFaceitUrl] = useState('')
  const queryClient = useQueryClient()

  const invalidate = () => {
    onSaved()
    queryClient.invalidateQueries({ queryKey: ['matches', tournamentId] })
  }

  const manualMutation = useMutation({
    mutationFn: () =>
      api.put(`/matches/${match.id}/result`, {
        mapResults: mapInputs.map((m, i) => ({ mapNumber: i + 1, rounds1: Number(m.rounds1), rounds2: Number(m.rounds2) })),
      }),
    onSuccess: () => { setEditing(false); invalidate() },
  })

  const faceitMutation = useMutation({
    mutationFn: () =>
      api.post(`/matches/${match.id}/faceit-result`, { faceitMatchUrl: faceitUrl }),
    onSuccess: () => { setEditing(false); setFaceitUrl(''); invalidate() },
  })

  const t1Name = match.team1?.name ?? `Team ${match.team1?.teamNumber}`
  const t2Name = match.team2?.name ?? `Team ${match.team2?.teamNumber}`
  const isCompleted = match.status === 'COMPLETED'
  const isBO1 = match.format === 'BO1'

  const score = isCompleted && match.mapResults.length > 0
    ? isBO1
      ? `${match.mapResults[0].rounds1}–${match.mapResults[0].rounds2}`
      : `${match.mapResults.filter(r => r.rounds1 > r.rounds2).length}–${match.mapResults.filter(r => r.rounds2 > r.rounds1).length}`
    : null

  const setMap = (i: number, key: 'rounds1' | 'rounds2', val: string) =>
    setMapInputs(p => p.map((m, j) => j === i ? { ...m, [key]: val } : m))

  const manualValid = mapInputs.some(m => m.rounds1 !== '' && m.rounds2 !== '')

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <span className={`truncate flex-1 font-medium ${match.winnerId === match.team1Id ? 'text-green-600 dark:text-green-400' : isCompleted ? 'text-gray-400 dark:text-slate-500' : 'text-gray-700 dark:text-slate-300'}`}>
          {t1Name}
        </span>
        <span className={`font-mono text-[10px] shrink-0 ${score ? 'text-gray-400 dark:text-slate-500' : 'text-gray-300 dark:text-slate-600'}`}>
          {score ?? 'vs'}
        </span>
        <span className={`truncate flex-1 text-right font-medium ${match.winnerId === match.team2Id ? 'text-green-600 dark:text-green-400' : isCompleted ? 'text-gray-400 dark:text-slate-500' : 'text-gray-700 dark:text-slate-300'}`}>
          {t2Name}
        </span>
      </div>

      {isAdmin && !isCompleted && !editing && (
        <button
          onClick={() => setEditing(true)}
          className="w-full text-[10px] text-brand-600 dark:text-brand-400 hover:underline text-left"
        >
          + Ingresar resultado · {match.format}
        </button>
      )}

      {isAdmin && editing && (
        <div className="space-y-1.5 p-2 rounded-lg bg-gray-50 dark:bg-slate-800/60">
          {/* Mode tabs */}
          <div className="flex rounded overflow-hidden border border-slate-700 text-[10px]">
            <button onClick={() => setMode('faceit')}
              className={`flex-1 py-1 transition-colors ${mode === 'faceit' ? 'bg-orange-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}>
              FACEIT
            </button>
            <button onClick={() => setMode('manual')}
              className={`flex-1 py-1 transition-colors ${mode === 'manual' ? 'bg-slate-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}>
              Manual
            </button>
          </div>

          {mode === 'faceit' ? (
            <div className="space-y-1">
              <input
                className="input py-0.5 px-2 text-xs w-full"
                placeholder="https://www.faceit.com/en/cs2/room/..."
                value={faceitUrl}
                onChange={e => setFaceitUrl(e.target.value)}
              />
              {faceitMutation.isError && (
                <p className="text-red-400 text-[10px]">{(faceitMutation.error as any)?.response?.data?.error ?? 'Error al importar'}</p>
              )}
              <div className="flex gap-1">
                <button onClick={() => faceitMutation.mutate()}
                  disabled={faceitMutation.isPending || !faceitUrl.trim()}
                  className="btn-primary py-0.5 px-2 text-[10px] flex-1">
                  {faceitMutation.isPending ? 'Importando...' : 'Importar'}
                </button>
                <button onClick={() => setEditing(false)} className="text-gray-400 text-[10px] hover:text-gray-600 dark:hover:text-slate-300 px-1">✕</button>
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              {mapInputs.map((m, i) => (
                <div key={i} className="flex items-center gap-1">
                  {mapsCount > 1 && <span className="text-slate-500 text-[10px] w-8 shrink-0">M{i + 1}</span>}
                  <input type="number" min={0} max={30} placeholder="0"
                    className="input py-0.5 px-1 text-center text-xs w-12"
                    value={m.rounds1} onChange={e => setMap(i, 'rounds1', e.target.value)} />
                  <span className="text-gray-400 text-xs">–</span>
                  <input type="number" min={0} max={30} placeholder="0"
                    className="input py-0.5 px-1 text-center text-xs w-12"
                    value={m.rounds2} onChange={e => setMap(i, 'rounds2', e.target.value)} />
                </div>
              ))}
              <div className="flex gap-1 mt-1">
                <button onClick={() => manualMutation.mutate()}
                  disabled={manualMutation.isPending || !manualValid}
                  className="btn-primary py-0.5 px-2 text-[10px] flex-1">
                  ✓ Guardar
                </button>
                <button onClick={() => setEditing(false)} className="text-gray-400 text-[10px] hover:text-gray-600 dark:hover:text-slate-300 px-1">✕</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── Admin round list ──────────────────────────────────────────────────────────

function RoundList({ matches, matchesByRound, tournamentId, onSaved }: {
  matches: Match[]
  matchesByRound: Map<number, Match[]>
  tournamentId: string
  onSaved: () => void
}) {
  const [openRound, setOpenRound] = useState<number | null>(null)
  const queryClient = useQueryClient()

  const rounds = [...matchesByRound.keys()].sort((a, b) => a - b)

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold text-gray-700 dark:text-slate-300">Detalle por ronda</h3>
      {rounds.map(r => {
        const rMatches = matchesByRound.get(r) ?? []
        const done = rMatches.filter(m => m.status === 'COMPLETED').length
        const isOpen = openRound === r
        return (
          <div key={r} className="card">
            <button
              className="w-full flex items-center justify-between text-sm font-medium text-gray-700 dark:text-slate-300"
              onClick={() => setOpenRound(isOpen ? null : r)}
            >
              <span>Ronda {r}</span>
              <span className="text-xs text-gray-400 dark:text-slate-500">{done}/{rMatches.length} completados</span>
            </button>

            {isOpen && (
              <div className="mt-3 space-y-2">
                {rMatches.map(m => {
                  const t1Name = m.team1?.name ?? `Team ${m.team1?.teamNumber}`
                  const t2Name = m.team2?.name ?? `Team ${m.team2?.teamNumber}`
                  const isCompleted = m.status === 'COMPLETED'
                  const score = isCompleted && m.mapResults[0]
                    ? `${m.mapResults[0].rounds1}–${m.mapResults[0].rounds2}` : null

                  return (
                    <AdminMatchRow
                      key={m.id}
                      match={m}
                      t1Name={t1Name}
                      t2Name={t2Name}
                      score={score}
                      isCompleted={isCompleted}
                      tournamentId={tournamentId}
                      onSaved={() => { onSaved(); queryClient.invalidateQueries({ queryKey: ['matches', tournamentId] }) }}
                    />
                  )
                })}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

function AdminMatchRow({ match, t1Name, t2Name, score, isCompleted, tournamentId, onSaved }: {
  match: Match; t1Name: string; t2Name: string
  score: string | null; isCompleted: boolean
  tournamentId: string; onSaved: () => void
}) {
  const mapsCount = ({ BO1: 1, BO3: 3, BO5: 5 } as Record<string, number>)[match.format] ?? 1
  const [editing, setEditing] = useState(false)
  const [mode, setMode] = useState<'faceit' | 'manual'>('faceit')
  const [mapInputs, setMapInputs] = useState(
    Array.from({ length: mapsCount }, () => ({ rounds1: '', rounds2: '' }))
  )
  const [faceitUrl, setFaceitUrl] = useState('')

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

  return (
    <div className="flex flex-col gap-2 py-2 border-b border-gray-100 dark:border-slate-800 last:border-0">
      <div className="flex items-center gap-2 text-sm">
        <span className={`flex-1 font-medium ${match.winnerId === match.team1Id ? 'text-green-600 dark:text-green-400' : isCompleted ? 'text-gray-400 dark:text-slate-500' : 'text-gray-700 dark:text-slate-200'}`}>
          {t1Name}
        </span>
        <span className="text-xs text-gray-400 dark:text-slate-500 font-mono w-16 text-center">
          {score ?? match.format}
        </span>
        <span className={`flex-1 text-right font-medium ${match.winnerId === match.team2Id ? 'text-green-600 dark:text-green-400' : isCompleted ? 'text-gray-400 dark:text-slate-500' : 'text-gray-700 dark:text-slate-200'}`}>
          {t2Name}
        </span>
        {!isCompleted && !editing && (
          <button onClick={() => setEditing(true)} className="btn-ghost text-xs py-0.5 px-2 shrink-0">
            Resultado
          </button>
        )}
        {isCompleted && <span className="text-[10px] text-green-500 shrink-0">✓</span>}
      </div>

      {editing && (
        <div className="space-y-2 p-2 rounded-lg bg-gray-50 dark:bg-slate-800/60">
          {/* Mode tabs */}
          <div className="flex rounded overflow-hidden border border-slate-700 text-xs">
            <button onClick={() => setMode('faceit')}
              className={`flex-1 py-1 transition-colors ${mode === 'faceit' ? 'bg-orange-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}>
              FACEIT
            </button>
            <button onClick={() => setMode('manual')}
              className={`flex-1 py-1 transition-colors ${mode === 'manual' ? 'bg-slate-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}>
              Manual
            </button>
          </div>

          {mode === 'faceit' ? (
            <div className="space-y-2">
              <input className="input py-1 px-2 text-xs w-full" placeholder="https://www.faceit.com/en/cs2/room/..."
                value={faceitUrl} onChange={e => setFaceitUrl(e.target.value)} />
              {faceitMutation.isError && (
                <p className="text-red-400 text-xs">{(faceitMutation.error as any)?.response?.data?.error ?? 'Error al importar'}</p>
              )}
              <div className="flex gap-2">
                <button onClick={() => faceitMutation.mutate()}
                  disabled={faceitMutation.isPending || !faceitUrl.trim()}
                  className="btn-primary text-xs py-1 flex-1">
                  {faceitMutation.isPending ? 'Importando...' : 'Importar de FACEIT'}
                </button>
                <button onClick={() => setEditing(false)} className="btn-ghost text-xs py-1 px-3">Cancelar</button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {mapInputs.map((m, i) => (
                <div key={i} className="flex items-center gap-2">
                  {mapsCount > 1 && <span className="text-slate-500 text-xs w-10 shrink-0">Mapa {i + 1}</span>}
                  <input type="number" min={0} max={30} placeholder="0" className="input py-1 px-2 text-xs w-16 text-center"
                    value={m.rounds1} onChange={e => setMap(i, 'rounds1', e.target.value)} />
                  <span className="text-gray-400 text-xs">–</span>
                  <input type="number" min={0} max={30} placeholder="0" className="input py-1 px-2 text-xs w-16 text-center"
                    value={m.rounds2} onChange={e => setMap(i, 'rounds2', e.target.value)} />
                </div>
              ))}
              <div className="flex gap-2">
                <button onClick={() => manualMutation.mutate()}
                  disabled={manualMutation.isPending || !manualValid}
                  className="btn-primary text-xs py-1 flex-1">
                  {manualMutation.isPending ? '...' : 'Guardar'}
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
