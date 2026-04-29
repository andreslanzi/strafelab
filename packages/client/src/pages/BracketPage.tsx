import { useParams, Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, useEffect } from 'react'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import { SwissBracketView } from '../components/SwissBracketView'
import type { Match, ZoneStanding, TournamentPlayerStat, Tournament } from '@drxft/shared'

const PHASE_LABELS: Record<string, string> = {
  GROUP: 'Fase de grupos',
  ELIMINATION: 'Eliminatorias',
  SEMI_FINAL: 'Semifinales',
  FINAL: 'Final',
}

export function BracketPage() {
  const { id: tournamentId } = useParams<{ id: string }>()
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [activeTab, setActiveTab] = useState<string>('bracket')

  const { data: tournament } = useQuery<Tournament>({
    queryKey: ['tournament', tournamentId],
    queryFn: () => api.get(`/tournaments/${tournamentId}`).then(r => r.data),
  })

  const isSwiss = tournament?.type === 'SWISS'
  const isAdmin = !!user?.isAdmin

  const { data: matches = [], isLoading } = useQuery<Match[]>({
    queryKey: ['matches', tournamentId],
    queryFn: () => api.get(`/matches?tournamentId=${tournamentId}`).then(r => r.data),
    refetchInterval: 15_000,
  })

  const { data: standings = [] } = useQuery<{ zone: number; standings: ZoneStanding[] }[]>({
    queryKey: ['standings', tournamentId],
    queryFn: () => api.get(`/tournaments/${tournamentId}/standings`).then(r => r.data),
    refetchInterval: 15_000,
  })

  const { data: playerStats = [] } = useQuery<TournamentPlayerStat[]>({
    queryKey: ['player-stats', tournamentId],
    queryFn: () => api.get(`/tournaments/${tournamentId}/player-stats`).then(r => r.data),
    refetchInterval: 30_000,
  })

  // Reset to appropriate default tab when tournament type is known
  useEffect(() => {
    if (tournament) {
      setActiveTab(tournament.type === 'GROUP_STAGE' ? 'groups' : 'bracket')
    }
  }, [tournament?.type])

  if (isLoading && !isSwiss) return <div className="animate-pulse card h-64" />

  // ── Swiss view ────────────────────────────────────────────────────────────
  if (isSwiss) {
    const playoffMatches = matches.filter(m => ['ELIMINATION', 'SEMI_FINAL', 'FINAL'].includes(m.phase))
    const hasPlayoffs = playoffMatches.length > 0

    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <Link to={`/tournaments/${tournamentId}`} className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-300 mb-1 transition-colors">
              ← Volver al torneo
            </Link>
            <h1 className="text-2xl font-bold">{hasPlayoffs ? 'Swiss + Playoffs' : 'Group play'}</h1>
            <p className="text-sm text-gray-500 dark:text-slate-400 mt-0.5">Swiss System — {tournament?.name}</p>
          </div>
          <div className="flex rounded-lg overflow-hidden border border-gray-200 dark:border-slate-700">
            {(['bracket', 'stats'] as const).map(t => (
              <button key={t} onClick={() => setActiveTab(t)}
                className={`px-4 py-2 text-sm transition-colors ${activeTab === t ? 'bg-brand-600 text-white' : 'text-gray-500 dark:text-slate-400 hover:text-gray-900 dark:hover:text-slate-100'}`}>
                {t === 'bracket' ? 'Bracket' : 'Estadísticas'}
              </button>
            ))}
          </div>
        </div>

        {tournament?.status === 'COMPLETED' && (tournament as any).winners?.length > 0 && (
          <TrophyBanner tournament={tournament as any} />
        )}

        {activeTab === 'stats'
          ? <PlayerStatsTable stats={playerStats} />
          : <>
              {/* Swiss group-play grid */}
              <SwissBracketView tournamentId={tournamentId!} isAdmin={isAdmin} />

              {/* Direct-elimination playoffs (auto-generated after Swiss completes) */}
              {hasPlayoffs && (
                <section className="space-y-4 pt-2">
                  <div className="flex items-center gap-3 border-t border-slate-700/50 pt-4">
                    <h2 className="text-lg font-bold text-slate-200">Playoffs</h2>
                    <span className="text-xs text-slate-500 bg-slate-800 px-2 py-0.5 rounded-full">Eliminación directa</span>
                  </div>
                  {(['ELIMINATION', 'SEMI_FINAL', 'FINAL'] as const).map(phase => {
                    const phaseMatches = playoffMatches.filter(m => m.phase === phase)
                    if (!phaseMatches.length) return null
                    return (
                      <div key={phase} className="space-y-2">
                        <h3 className="text-sm text-slate-400 font-medium">{PHASE_LABELS[phase]}</h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {phaseMatches.map(match => (
                            <MatchCard key={match.id} match={match} isAdmin={user?.isAdmin ?? false}
                              onResultSaved={() => {
                                queryClient.invalidateQueries({ queryKey: ['matches', tournamentId] })
                                queryClient.invalidateQueries({ queryKey: ['player-stats', tournamentId] })
                              }}
                            />
                          ))}
                        </div>
                      </div>
                    )
                  })}
                </section>
              )}
            </>
        }
      </div>
    )
  }

  // ── Standard (non-Swiss) view ─────────────────────────────────────────────
  const groupMatches = matches.filter(m => m.phase === 'GROUP')
  // Keep ALL non-group matches, including byes (team1Id === team2Id).
  // Filtering out byes breaks the bracket structure: a 27-player bracket needs
  // 16 first-round slots (11 real + 5 byes). Without byes, the SVG Y-position
  // algorithm sees only 11 matches in round 0 vs 8 in round 1, causing indices
  // 11-15 to resolve as undefined and cards to stack up at y=0.
  const playoffMatches = matches.filter(m => m.phase !== 'GROUP')
  const hasGroups = tournament?.type === 'GROUP_STAGE'

  const tabs = hasGroups
    ? [
        { id: 'groups', label: 'Grupos' },
        { id: 'playoffs', label: 'Playoffs' },
        { id: 'stats', label: 'Estadísticas' },
      ]
    : [
        { id: 'bracket', label: 'Bracket' },
        { id: 'stats', label: 'Estadísticas' },
      ]

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['matches', tournamentId] })
    queryClient.invalidateQueries({ queryKey: ['player-stats', tournamentId] })
  }

  return (
    <div className="space-y-6">
      {/* Header + tabs */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <Link to={`/tournaments/${tournamentId}`} className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-300 mb-1 transition-colors">
            ← Volver al torneo
          </Link>
          <h1 className="text-2xl font-bold">{tournament?.name ?? 'Bracket'}</h1>
          <p className="text-sm text-gray-500 dark:text-slate-400 mt-0.5">
            {hasGroups ? 'Fase de grupos + Playoffs' : 'Eliminación directa'}
          </p>
        </div>
        <div className="flex rounded-lg overflow-hidden border border-gray-200 dark:border-slate-700">
          {tabs.map(t => (
            <button key={t.id} onClick={() => setActiveTab(t.id)}
              className={`px-4 py-2 text-sm transition-colors ${
                activeTab === t.id
                  ? 'bg-brand-600 text-white'
                  : 'text-gray-500 dark:text-slate-400 hover:text-gray-900 dark:hover:text-slate-100'
              }`}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tournament?.status === 'COMPLETED' && (tournament as any).winners?.length > 0 && (
        <TrophyBanner tournament={tournament as any} />
      )}

      {/* Estadísticas */}
      {activeTab === 'stats' && <PlayerStatsTable stats={playerStats} />}

      {/* Grupos tab — standings + group matches */}
      {activeTab === 'groups' && (
        <div className="space-y-6">
          {standings.length > 0 && (
            <section className="space-y-4">
              <h2 className="text-lg font-semibold text-gray-800 dark:text-slate-300">Tabla de posiciones</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                {standings.map(({ zone, standings: rows }) => (
                  <div key={zone} className="card self-start">
                    <h3 className="font-medium text-slate-300 mb-3">Zona {zone}</h3>
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-slate-500 border-b border-slate-700">
                          <th className="text-left pb-2">Team</th>
                          <th className="text-center pb-2">PJ</th>
                          <th className="text-center pb-2">PG</th>
                          <th className="text-center pb-2">PP</th>
                          <th className="text-center pb-2">RF</th>
                          <th className="text-center pb-2">RC</th>
                          <th className="text-center pb-2">DIFF</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row, i) => (
                          <tr key={row.teamId} className={i < rows.length - 1 ? 'border-b border-slate-800' : ''}>
                            <td className="py-1.5 font-medium text-slate-200">Team {row.teamNumber}</td>
                            <td className="text-center text-slate-400">{row.played}</td>
                            <td className="text-center text-green-400">{row.won}</td>
                            <td className="text-center text-red-400">{row.lost}</td>
                            <td className="text-center text-slate-300">{row.roundsFor}</td>
                            <td className="text-center text-slate-300">{row.roundsAgainst}</td>
                            <td className={`text-center font-medium ${row.roundDiff > 0 ? 'text-green-400' : row.roundDiff < 0 ? 'text-red-400' : 'text-slate-400'}`}>
                              {row.roundDiff > 0 ? '+' : ''}{row.roundDiff}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-gray-800 dark:text-slate-300">Partidos de grupos</h2>
            {groupMatches.length === 0 ? (
              <p className="text-slate-500 text-sm">No hay partidos de grupos todavía.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {groupMatches.map(match => (
                  <MatchCard key={match.id} match={match} isAdmin={user?.isAdmin ?? false} onResultSaved={invalidate} />
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Playoffs / Bracket tab — SVG tree + result cards */}
      {(activeTab === 'playoffs' || activeTab === 'bracket') && (
        <div className="space-y-6">
          {playoffMatches.length === 0 ? (
            <div className="card text-center py-10 text-slate-500 text-sm">
              {hasGroups
                ? 'Los playoffs se generan al finalizar la fase de grupos.'
                : 'Aún no hay partidos generados.'}
            </div>
          ) : (
            <>
              {/* Visual bracket tree — click any card to enter result (admin) */}
              <PlayoffBracket matches={playoffMatches} isAdmin={isAdmin} onResultSaved={invalidate} />
            </>
          )}
        </div>
      )}
    </div>
  )
}

function TrophyBanner({ tournament }: { tournament: any }) {
  return (
    <div className="rounded-xl border border-yellow-600/30 bg-gradient-to-br from-yellow-900/20 to-transparent overflow-hidden p-5 flex items-center gap-6">
      {tournament.trophyImageUrl && (
        <img
          src={tournament.trophyImageUrl}
          alt="Trofeo"
          className="w-24 h-24 object-contain shrink-0 drop-shadow-xl"
        />
      )}
      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold uppercase tracking-widest text-yellow-500/80 mb-2">Campeón</p>
        <div className="flex flex-wrap gap-2 mb-3">
          {tournament.winners.map((w: any) => (
            <div key={w.steamUsername} className="flex items-center gap-2">
              {w.steamAvatar && (
                <img src={w.steamAvatar} className="w-7 h-7 rounded-full ring-2 ring-yellow-500/40" alt="" />
              )}
              <span className="font-semibold text-yellow-300">{w.steamUsername}</span>
            </div>
          ))}
        </div>
        {tournament.runnerUp?.length > 0 && (
          <div className="flex items-center flex-wrap gap-2">
            <span className="text-[10px] text-slate-500 uppercase tracking-wider">Subcampeón</span>
            {tournament.runnerUp.map((u: any) => (
              <div key={u.steamUsername} className="flex items-center gap-1.5">
                {u.steamAvatar && (
                  <img src={u.steamAvatar} className="w-5 h-5 rounded-full opacity-60" alt="" />
                )}
                <span className="text-sm text-slate-400">{u.steamUsername}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function MatchCard({
  match, isAdmin, onResultSaved,
}: {
  match: Match
  isAdmin: boolean
  onResultSaved: () => void
}) {
  const mapsCount = { BO1: 1, BO3: 3, BO5: 5 }[match.format]
  const [showForm, setShowForm] = useState(false)
  const [inputMode, setInputMode] = useState<'faceit' | 'manual'>('faceit')
  const [faceitUrl, setFaceitUrl] = useState('')
  const [mapInputs, setMapInputs] = useState<{ rounds1: number; rounds2: number }[]>(
    Array.from({ length: mapsCount }, () => ({ rounds1: 0, rounds2: 0 }))
  )

  const openForm = () => {
    if (match.mapResults.length > 0) {
      setMapInputs(Array.from({ length: mapsCount }, (_, i) => {
        const r = match.mapResults.find(m => m.mapNumber === i + 1)
        return r ? { rounds1: r.rounds1, rounds2: r.rounds2 } : { rounds1: 0, rounds2: 0 }
      }))
    }
    if (match.faceitMatchId) setFaceitUrl(`https://www.faceit.com/en/cs2/room/${match.faceitMatchId}`)
    setShowForm(true)
  }

  const faceitMutation = useMutation({
    mutationFn: () => api.post(`/matches/${match.id}/faceit-result`, { faceitMatchUrl: faceitUrl }),
    onSuccess: () => { setShowForm(false); setFaceitUrl(''); onResultSaved() },
  })

  const manualMutation = useMutation({
    mutationFn: () => api.put(`/matches/${match.id}/result`, {
      mapResults: mapInputs.map((m, i) => ({ mapNumber: i + 1, ...m })),
    }),
    onSuccess: () => { setShowForm(false); onResultSaved() },
  })

  const isCompleted = match.status === 'COMPLETED'
  const isBO1 = match.format === 'BO1'
  const hasResults = match.mapResults.length > 0
  const mapsWon1 = match.mapResults.filter(r => r.rounds1 > r.rounds2).length
  const mapsWon2 = match.mapResults.filter(r => r.rounds2 > r.rounds1).length
  const team1Label = match.team1.name ?? `Team ${match.team1.teamNumber}`
  const team2Label = match.team2.name ?? `Team ${match.team2.teamNumber}`
  const hasStats = (match.playerStats?.length ?? 0) > 0
  const [statsOpen, setStatsOpen] = useState(false)

  return (
    <div className={`card space-y-2 ${isCompleted ? 'opacity-80' : ''}`}>
      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>{PHASE_LABELS[match.phase]} · {match.format}</span>
        {isCompleted && <span className="text-green-400">Completado</span>}
      </div>

      {/* Team names + score header */}
      <div className="flex items-center justify-between gap-3">
        <div className={`flex-1 text-center ${match.winnerId === match.team1Id ? 'text-green-300' : 'text-slate-400'}`}>
          <div className="font-semibold text-sm truncate">{team1Label}</div>
          {hasResults && isBO1 && (
            <div className="text-3xl font-bold leading-tight">{match.mapResults[0].rounds1}</div>
          )}
        </div>
        <div className="text-center shrink-0">
          {hasResults && !isBO1 ? (
            <div className="text-xl font-bold">
              <span className={mapsWon1 > mapsWon2 ? 'text-green-300' : 'text-slate-400'}>{mapsWon1}</span>
              <span className="text-slate-600 mx-1">—</span>
              <span className={mapsWon2 > mapsWon1 ? 'text-green-300' : 'text-slate-400'}>{mapsWon2}</span>
            </div>
          ) : (
            <span className="text-slate-600 text-xs">VS</span>
          )}
        </div>
        <div className={`flex-1 text-center ${match.winnerId === match.team2Id ? 'text-green-300' : 'text-slate-400'}`}>
          <div className="font-semibold text-sm truncate">{team2Label}</div>
          {hasResults && isBO1 && (
            <div className="text-3xl font-bold leading-tight">{match.mapResults[0].rounds2}</div>
          )}
        </div>
      </div>

      {/* Per-map breakdown for BO3/BO5 */}
      {!isBO1 && hasResults && (
        <div className="border-t border-slate-700/50 pt-2 space-y-1">
          {match.mapResults.map(map => {
            const t1w = map.rounds1 > map.rounds2
            const t2w = map.rounds2 > map.rounds1
            return (
              <div key={map.mapNumber} className="flex items-center text-sm gap-1">
                <span className={`flex-1 text-right font-medium ${t1w ? 'text-green-300' : 'text-slate-400'}`}>{map.rounds1}</span>
                <span className="text-slate-600 w-10 text-center text-xs">M{map.mapNumber}</span>
                <span className={`flex-1 font-medium ${t2w ? 'text-green-300' : 'text-slate-400'}`}>{map.rounds2}</span>
              </div>
            )
          })}
        </div>
      )}

      {/* Inline player stats (when FACEIT import was used) */}
      {hasStats && (
        <div className="border-t border-slate-700/50 pt-2">
          <button
            type="button"
            onClick={() => setStatsOpen(o => !o)}
            className="btn-ghost text-xs w-full flex items-center justify-between"
          >
            <span>Estadísticas</span>
            <span className={`text-slate-500 transition-transform ${statsOpen ? 'rotate-180' : ''}`}>▼</span>
          </button>
          {statsOpen && (
            <div className="mt-2">
            <MatchStatsTable
              stats={match.playerStats!}
              team1Id={match.team1Id} team2Id={match.team2Id}
              team1Label={team1Label} team2Label={team2Label}
            />
            </div>
          )}
        </div>
      )}

      {/* Admin result form */}
      {isAdmin && (
        <div className="border-t border-slate-700/50 pt-2">
          {!showForm ? (
            <button onClick={openForm} className="btn-ghost text-xs w-full">
              {isCompleted ? 'Editar resultado' : 'Cargar resultado'}
            </button>
          ) : (
            <div className="space-y-3">
              {/* Mode tabs */}
              <div className="flex rounded overflow-hidden border border-slate-700 text-xs">
                <button onClick={() => setInputMode('faceit')}
                  className={`flex-1 py-1.5 transition-colors ${inputMode === 'faceit' ? 'bg-orange-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}>
                  FACEIT
                </button>
                <button onClick={() => setInputMode('manual')}
                  className={`flex-1 py-1.5 transition-colors ${inputMode === 'manual' ? 'bg-slate-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}>
                  Manual
                </button>
              </div>

              {inputMode === 'faceit' ? (
                <div className="space-y-2">
                  <input
                    type="text"
                    value={faceitUrl}
                    onChange={e => setFaceitUrl(e.target.value)}
                    placeholder="https://www.faceit.com/en/cs2/room/1-..."
                    className="input text-xs w-full"
                  />
                  {faceitMutation.isError && (
                    <p className="text-red-400 text-xs">{(faceitMutation.error as any)?.response?.data?.error ?? 'Error al importar'}</p>
                  )}
                  <div className="flex gap-2">
                    <button onClick={() => faceitMutation.mutate()} disabled={faceitMutation.isPending || !faceitUrl.trim()}
                      className="btn-primary text-xs flex-1">
                      {faceitMutation.isPending ? 'Importando...' : 'Importar de FACEIT'}
                    </button>
                    <button onClick={() => setShowForm(false)} className="btn-secondary text-xs">Cancelar</button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {mapInputs.map((map, i) => (
                    <div key={i} className="flex items-center gap-2 text-xs">
                      <span className="text-slate-500 w-12 shrink-0">Mapa {i + 1}</span>
                      <input type="number" min={0} max={30} value={map.rounds1}
                        onChange={e => setMapInputs(p => p.map((m, j) => j === i ? { ...m, rounds1: +e.target.value } : m))}
                        className="input w-14 text-center text-xs py-1" />
                      <span className="text-slate-600">:</span>
                      <input type="number" min={0} max={30} value={map.rounds2}
                        onChange={e => setMapInputs(p => p.map((m, j) => j === i ? { ...m, rounds2: +e.target.value } : m))}
                        className="input w-14 text-center text-xs py-1" />
                    </div>
                  ))}
                  <div className="flex gap-2">
                    <button onClick={() => manualMutation.mutate()} disabled={manualMutation.isPending}
                      className="btn-primary text-xs flex-1">
                      {manualMutation.isPending ? '...' : 'Guardar'}
                    </button>
                    <button onClick={() => setShowForm(false)} className="btn-secondary text-xs">Cancelar</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── PlayoffBracket ───────────────────────────────────────────────────────────
// Renders a single-elimination bracket as an SVG-connected card tree.

const B_CARD_W = 230
const B_CARD_H = 68    // height of BracketCard (2 rows + divider)
const B_V_GAP  = 44    // vertical gap between cards — extra room for floating result form
const B_H_GAP  = 80    // horizontal gap between columns
const B_PAD    = 20    // outer padding inside the container
const B_LABEL_H = 24   // height reserved for column labels at the top

// Group bracket matches into display rounds by matchOrder batch.
// Mirrors the server-side getBracketBatchBounds() ranges so new (multi-round)
// and old (3-phase) bracket data are both displayed correctly.
function getBracketRoundKey(matchOrder: number): number {
  if (matchOrder >= 9999) return 9999
  if (matchOrder >= 5000) return 5000
  if (matchOrder >= 4000) return 4000
  if (matchOrder >= 3000) return 3000
  if (matchOrder >= 2000) return 2000
  if (matchOrder >= 1000) return 1000
  return 0
}

// Helper: extract winner name from a completed match (undefined if undecided)
function projectedWinner(match: Match | null): string | undefined {
  if (!match || !match.winnerId) return undefined
  const w = match.winnerId === match.team1Id ? match.team1 : match.team2
  return w.name ?? `Equipo ${w.teamNumber ?? '?'}`
}

// TBD placeholder card — optionally shows projected teams deduced from feeders.
// team1 / team2: known winner name → shown dimmed but readable.
// undefined  → true unknown, shown as italic "TBD".
function TBDBracketCard({ team1, team2 }: { team1?: string; team2?: string }) {
  const hasAny = team1 !== undefined || team2 !== undefined
  return (
    <div
      className={`w-full rounded-lg border text-xs ${
        hasAny
          ? 'border-slate-600/50 bg-slate-800/40'        // projected — slightly more visible
          : 'border-dashed border-slate-700/40 bg-slate-900/30'  // pure TBD
      }`}
      style={{ height: B_CARD_H }}
    >
      <div className="flex items-center gap-2 px-2.5 h-1/2 border-b border-slate-700/30">
        {team1 !== undefined ? (
          <>
            <span className="flex-1 text-[11px] font-medium text-slate-400 truncate">{team1}</span>
            <span className="shrink-0 text-[9px] text-slate-600 italic">proy.</span>
          </>
        ) : (
          <span className="text-slate-700 italic text-[11px]">TBD</span>
        )}
      </div>
      <div className="flex items-center gap-2 px-2.5 h-1/2">
        {team2 !== undefined ? (
          <>
            <span className="flex-1 text-[11px] font-medium text-slate-400 truncate">{team2}</span>
            <span className="shrink-0 text-[9px] text-slate-600 italic">proy.</span>
          </>
        ) : (
          <span className="text-slate-700 italic text-[11px]">TBD</span>
        )}
      </div>
    </div>
  )
}

function PlayoffBracket({ matches, isAdmin, onResultSaved }: { matches: Match[]; isAdmin: boolean; onResultSaved: () => void }) {
  // Group matches by matchOrder batch (handles any number of rounds)
  const roundMap = new Map<number, Match[]>()
  for (const m of matches) {
    const key = getBracketRoundKey(m.matchOrder)
    if (!roundMap.has(key)) roundMap.set(key, [])
    roundMap.get(key)!.push(m)
  }
  const existingRounds = [...roundMap.entries()]
    .sort(([a], [b]) => a - b)
    .map(([_, ms]) => ms.sort((a, b) => a.matchOrder - b.matchOrder))
    .filter(r => r.length > 0)

  if (existingRounds.length === 0) return null

  // firstBatchSize is always a power of 2 (bracketSeedOrder pads up).
  // Use it to compute the FULL bracket depth so column labels and TBD
  // placeholder columns are correct even when only early rounds exist in DB.
  const firstBatchSize = existingRounds[0].length
  const totalExpectedRounds = Math.round(Math.log2(firstBatchSize)) + 1

  // Build allRounds: actual matches for existing rounds, null-filled for future ones.
  const allRounds: (Match | null)[][] = []
  for (let ri = 0; ri < totalExpectedRounds; ri++) {
    const slotCount = Math.round(firstBatchSize / Math.pow(2, ri))
    if (ri < existingRounds.length && existingRounds[ri].length === slotCount) {
      allRounds.push(existingRounds[ri] as (Match | null)[])
    } else {
      allRounds.push(Array<Match | null>(slotCount).fill(null))
    }
  }

  // Column label: position-from-end relative to TOTAL expected depth
  function columnLabel(idx: number): string {
    const fromEnd = totalExpectedRounds - 1 - idx
    if (fromEnd === 0) return 'Final'
    if (fromEnd === 1) return 'Semifinales'
    if (fromEnd === 2) return 'Cuartos de Final'
    return 'Eliminatorias'
  }

  // Compute Y position (top of card) for each slot in each round.
  // Round 0: uniform spacing. Each subsequent round: center between pairs.
  const allPositions: number[][] = [
    allRounds[0].map((_, i) => i * (B_CARD_H + B_V_GAP)),
  ]
  for (let r = 1; r < allRounds.length; r++) {
    const prev = allPositions[r - 1]
    allPositions.push(
      allRounds[r].map((_, i) => {
        const c1 = (prev[i * 2] ?? 0) + B_CARD_H / 2
        const c2 = (prev[i * 2 + 1] ?? prev[i * 2] ?? 0) + B_CARD_H / 2
        return (c1 + c2) / 2 - B_CARD_H / 2
      })
    )
  }

  const firstCount = allRounds[0].length
  const svgH = B_LABEL_H + B_PAD * 2 + firstCount * B_CARD_H + Math.max(0, firstCount - 1) * B_V_GAP
  const svgW = B_PAD * 2 + totalExpectedRounds * B_CARD_W + Math.max(0, totalExpectedRounds - 1) * B_H_GAP

  // Column X helper
  const colX = (ri: number) => B_PAD + ri * (B_CARD_W + B_H_GAP)
  // Card top-Y helper (adds label + top padding)
  const cardY = (ri: number, mi: number) => B_LABEL_H + B_PAD + allPositions[ri][mi]
  // Card vertical center helper
  const midY  = (ri: number, mi: number) => cardY(ri, mi) + B_CARD_H / 2

  // Build SVG connector paths — span all expected rounds, dim future (null) ones
  type Connector = { key: string; d: string; dim: boolean }
  const connectors: Connector[] = []
  for (let r = 0; r < allRounds.length - 1; r++) {
    const midX = colX(r) + B_CARD_W + B_H_GAP / 2
    const nextX = colX(r + 1)

    for (let ni = 0; ni < allRounds[r + 1].length; ni++) {
      const yn = midY(r + 1, ni)
      const i1 = ni * 2
      const i2 = ni * 2 + 1
      const slot1 = allRounds[r][i1] ?? null
      const slot2 = allRounds[r][i2] ?? null
      // Dim lines only when both source slots are null (rounds not yet in DB)
      const bothNull = slot1 === null && slot2 === null

      // Three-path bracket connector (same pattern as DraftRoomPage):
      //   top feeder  → horizontal to midX, then vertical down to yn
      //   bot feeder  → horizontal to midX, then vertical up   to yn
      //   junction    → horizontal from midX to next card
      // Both feeders always end at the same yn so there is never a gap.
      if (i1 < allRounds[r].length) {
        const y1 = midY(r, i1)
        connectors.push({
          key: `${r}-${ni}-top`,
          d: `M ${colX(r) + B_CARD_W} ${y1} H ${midX} V ${yn}`,
          dim: bothNull,
        })
      }
      if (i2 < allRounds[r].length) {
        const y2 = midY(r, i2)
        connectors.push({
          key: `${r}-${ni}-bot`,
          d: `M ${colX(r) + B_CARD_W} ${y2} H ${midX} V ${yn}`,
          dim: bothNull,
        })
      }
      connectors.push({
        key: `${r}-${ni}-jct`,
        d: `M ${midX} ${yn} H ${nextX}`,
        dim: bothNull,
      })
    }
  }

  return (
    <div className="bracket-scroll overflow-x-auto rounded-xl border border-gray-200 dark:border-slate-700/60 bg-gray-50 dark:bg-slate-950/60 p-2 pb-3">
      <div style={{ position: 'relative', width: svgW, height: svgH }}>

        {/* Column labels */}
        {allRounds.map((_round, ri) => (
          <div
            key={ri}
            style={{ position: 'absolute', left: colX(ri), top: 4, width: B_CARD_W, textAlign: 'center' }}
            className="text-[10px] font-bold uppercase tracking-widest text-gray-400 dark:text-slate-500 select-none"
          >
            {columnLabel(ri)}
          </div>
        ))}

        {/* SVG connector lines */}
        <svg
          style={{ position: 'absolute', inset: 0, overflow: 'visible', pointerEvents: 'none' }}
          width={svgW}
          height={svgH}
        >
          {connectors.map(({ key, d, dim }) => (
            <path
              key={key}
              d={d}
              fill="none"
              stroke={dim ? 'rgb(30 41 59)' : 'rgb(71 85 105)'}
              strokeWidth={1.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </svg>

        {/* Match cards — real match or TBD placeholder for future rounds.
            For TBD slots, project winners from the previous round's feeders so
            teams appear as soon as their match finishes, before the whole round
            is complete and the server creates the next batch. */}
        {allRounds.map((round, ri) =>
          round.map((match, mi) => {
            let proj1: string | undefined
            let proj2: string | undefined
            if (match === null && ri > 0) {
              proj1 = projectedWinner(allRounds[ri - 1][mi * 2] ?? null)
              proj2 = projectedWinner(allRounds[ri - 1][mi * 2 + 1] ?? null)
            }
            return (
              <div
                key={match ? match.id : `tbd-${ri}-${mi}`}
                style={{ position: 'absolute', left: colX(ri), top: cardY(ri, mi), width: B_CARD_W }}
              >
                {match === null
                  ? <TBDBracketCard team1={proj1} team2={proj2} />
                  : <BracketCard match={match} isAdmin={isAdmin} onResultSaved={onResultSaved} />
                }
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

function BracketCard({ match, isAdmin, onResultSaved }: { match: Match; isAdmin: boolean; onResultSaved: () => void }) {
  // ── All hooks declared first (React rules of hooks) ──────────────────────────
  const t1 = match.team1.name ?? `Team ${match.team1.teamNumber}`
  const t2 = match.team2.name ?? `Team ${match.team2.teamNumber}`
  const isBO1 = match.format === 'BO1'
  const mapsCount = { BO1: 1, BO3: 3, BO5: 5 }[match.format] ?? 1
  const hasResults = match.mapResults.length > 0
  const mapsWon1 = match.mapResults.filter(r => r.rounds1 > r.rounds2).length
  const mapsWon2 = match.mapResults.filter(r => r.rounds2 > r.rounds1).length
  const isCompleted = match.status === 'COMPLETED'
  const score1 = isBO1 ? (match.mapResults[0]?.rounds1 ?? '') : mapsWon1
  const score2 = isBO1 ? (match.mapResults[0]?.rounds2 ?? '') : mapsWon2
  const isBye = match.team1Id === match.team2Id

  const [open, setOpen] = useState(false)
  const [inputMode, setInputMode] = useState<'faceit' | 'manual'>('faceit')
  const [faceitUrl, setFaceitUrl] = useState('')
  // Pre-fill with existing scores so editing a completed match shows current values
  const [mapInputs, setMapInputs] = useState(() =>
    Array.from({ length: mapsCount }, (_, i) => ({
      rounds1: match.mapResults[i]?.rounds1 ?? 0,
      rounds2: match.mapResults[i]?.rounds2 ?? 0,
    }))
  )

  const faceitMutation = useMutation({
    mutationFn: () => api.post(`/matches/${match.id}/faceit-result`, { faceitMatchUrl: faceitUrl }),
    onSuccess: () => { setOpen(false); setFaceitUrl(''); onResultSaved() },
  })
  const manualMutation = useMutation({
    mutationFn: () => api.put(`/matches/${match.id}/result`, {
      mapResults: mapInputs.map((m, i) => ({ mapNumber: i + 1, ...m })),
    }),
    onSuccess: () => { setOpen(false); onResultSaved() },
  })

  // ── Bye card — same 2-row structure (height = B_CARD_H) so SVG positions stay intact ──
  if (isBye) {
    return (
      <div className="rounded-lg overflow-hidden border border-slate-700/30 bg-slate-900/40 opacity-55">
        <div className="flex items-center gap-2 px-2.5 py-2">
          <span className="flex-1 text-xs font-medium truncate text-green-400/70">{t1}</span>
          <span className="text-[9px] font-bold uppercase tracking-wider text-green-600/60 bg-green-900/30 px-1.5 py-0.5 rounded shrink-0">BYE</span>
        </div>
        <div className="h-px bg-slate-700/30" />
        <div className="flex items-center px-2.5 py-2">
          <span className="text-[10px] italic text-slate-700">Pase automático</span>
        </div>
      </div>
    )
  }

  const canEdit = isAdmin

  function Row({ label, isWinner, score }: { label: string; isWinner: boolean; score: number | string }) {
    return (
      <div className={`flex items-center gap-2 px-2.5 py-2 ${isCompleted && isWinner ? 'bg-green-500/10' : ''}`}>
        <span className={`flex-1 text-xs font-medium truncate ${
          isCompleted ? (isWinner ? 'text-green-300' : 'text-slate-500') : 'text-slate-200'
        }`}>
          {label}
        </span>
        {(hasResults || isCompleted) && (
          <span className={`text-sm font-bold tabular-nums w-6 text-right shrink-0 ${
            isCompleted ? (isWinner ? 'text-green-300' : 'text-slate-500') : 'text-slate-300'
          }`}>
            {score}
          </span>
        )}
      </div>
    )
  }

  return (
    <div style={{ position: 'relative', zIndex: open ? 40 : 'auto' }}>
      <div
        className={`rounded-lg overflow-hidden border transition-colors ${
          canEdit
            ? isCompleted
              ? 'border-slate-600/70 bg-slate-800 cursor-pointer hover:border-brand-500/30'
              : 'border-slate-700/60 bg-slate-800/80 cursor-pointer hover:border-brand-500/40'
            : isCompleted
              ? 'border-slate-600/70 bg-slate-800'
              : 'border-slate-700/60 bg-slate-800/80'
        }`}
        onClick={() => canEdit && setOpen(o => !o)}
        title={canEdit ? (isCompleted ? 'Editar resultado' : 'Cargar resultado') : undefined}
      >
        <Row label={t1} isWinner={match.winnerId === match.team1Id} score={score1} />
        <div className="h-px bg-slate-700/60" />
        <Row label={t2} isWinner={match.winnerId === match.team2Id} score={score2} />
        {canEdit && (
          <div className="flex justify-center py-0.5 bg-slate-700/20">
            <span className="text-[9px] text-slate-600 uppercase tracking-widest">
              {isCompleted ? 'Editar resultado' : 'Cargar resultado'}
            </span>
          </div>
        )}
      </div>

      {open && (
        <div
          style={{ position: 'absolute', top: '100%', left: 0, width: 320, zIndex: 50 }}
          className="mt-2 bg-slate-900 border border-slate-700/80 rounded-xl shadow-2xl overflow-hidden"
          onClick={e => e.stopPropagation()}
        >
          {/* Header */}
          <div className="px-4 pt-3 pb-2.5 border-b border-slate-800 bg-slate-800/60">
            <div className="flex items-start justify-between gap-2">
              {/* Team names stacked */}
              <div className="flex-1 min-w-0 space-y-0.5">
                <p className="text-xs font-bold text-slate-100 truncate leading-tight">{t1}</p>
                <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-widest leading-tight">vs</p>
                <p className="text-xs font-bold text-slate-100 truncate leading-tight">{t2}</p>
              </div>
              {/* Badges + close */}
              <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                <span className="text-[10px] font-bold text-brand-400 bg-brand-500/10 border border-brand-500/20 rounded px-1.5 py-0.5">
                  {match.format}
                </span>
                {isCompleted && (
                  <span className="text-[9px] font-semibold text-yellow-400 bg-yellow-500/10 border border-yellow-500/20 rounded px-1.5 py-0.5 uppercase tracking-wider">
                    Editando
                  </span>
                )}
                <button
                  onClick={() => setOpen(false)}
                  className="w-5 h-5 flex items-center justify-center rounded text-slate-600 hover:text-slate-200 hover:bg-slate-700 transition-colors"
                >
                  ✕
                </button>
              </div>
            </div>
          </div>

          {/* Mode tabs */}
          <div className="flex border-b border-slate-800">
            {(['faceit', 'manual'] as const).map(m => (
              <button
                key={m}
                onClick={() => setInputMode(m)}
                className={`flex-1 py-2 text-xs font-semibold uppercase tracking-widest transition-colors ${
                  inputMode === m
                    ? 'text-brand-400 border-b-2 border-brand-500 -mb-px bg-brand-500/5'
                    : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                {m === 'faceit' ? 'FACEIT URL' : 'Manual'}
              </button>
            ))}
          </div>

          <div className="p-4 space-y-4">
            {inputMode === 'faceit' ? (
              <div className="space-y-3">
                <input
                  type="text"
                  placeholder="https://www.faceit.com/en/cs2/room/..."
                  value={faceitUrl}
                  onChange={e => setFaceitUrl(e.target.value)}
                  className="input text-xs w-full"
                />
                <div className="flex gap-2">
                  <button
                    onClick={() => faceitMutation.mutate()}
                    disabled={faceitMutation.isPending || !faceitUrl.trim()}
                    className="btn-primary text-xs flex-1 disabled:opacity-50"
                  >
                    {faceitMutation.isPending ? 'Importando…' : 'Importar resultado'}
                  </button>
                  <button onClick={() => setOpen(false)} className="btn-secondary text-xs">Cancelar</button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Column headers */}
                <div className="flex items-center text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  <span className="w-14 shrink-0" />
                  <span className="flex-1 text-center truncate text-slate-400">{t1}</span>
                  <span className="w-5 shrink-0" />
                  <span className="flex-1 text-center truncate text-slate-400">{t2}</span>
                </div>

                {/* Map rows */}
                <div className="space-y-2">
                  {mapInputs.map((map, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <span className="text-[11px] text-slate-500 w-14 shrink-0 font-medium">Mapa {i + 1}</span>
                      <input
                        type="number"
                        min={0}
                        max={30}
                        value={map.rounds1}
                        onChange={e => setMapInputs(p => p.map((m, j) => j === i ? { ...m, rounds1: +e.target.value } : m))}
                        className="input flex-1 text-center text-sm font-bold py-1.5 px-1"
                      />
                      <span className="text-slate-600 font-bold text-sm shrink-0">:</span>
                      <input
                        type="number"
                        min={0}
                        max={30}
                        value={map.rounds2}
                        onChange={e => setMapInputs(p => p.map((m, j) => j === i ? { ...m, rounds2: +e.target.value } : m))}
                        className="input flex-1 text-center text-sm font-bold py-1.5 px-1"
                      />
                    </div>
                  ))}
                </div>

                <div className="flex gap-2 pt-1 border-t border-slate-800">
                  <button
                    onClick={() => manualMutation.mutate()}
                    disabled={manualMutation.isPending}
                    className="btn-primary text-xs flex-1"
                  >
                    {manualMutation.isPending ? 'Guardando…' : 'Guardar resultado'}
                  </button>
                  <button onClick={() => setOpen(false)} className="btn-secondary text-xs">Cancelar</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── MatchStatsTable ──────────────────────────────────────────────────────────

import type { PlayerMatchStat } from '@drxft/shared'

function MatchStatsTable({ stats, team1Id, team2Id, team1Label, team2Label }: {
  stats: PlayerMatchStat[]
  team1Id: string; team2Id: string
  team1Label: string; team2Label: string
}) {
  const teams = [
    { id: team1Id, label: team1Label },
    { id: team2Id, label: team2Label },
  ]
  return (
    <div className="border-t border-slate-700/50 pt-2 space-y-3">
      {teams.map(team => {
        const players = stats.filter(s => s.teamId === team.id)
        if (!players.length) return null
        return (
          <div key={team.id}>
            <p className="text-[10px] text-slate-500 uppercase tracking-wide mb-1">{team.label}</p>
            <table className="w-full text-xs table-fixed">
              <thead>
                <tr className="text-slate-600">
                  <th className="text-left pb-1 w-24">Jugador</th>
                  <th className="text-center pb-1">K</th>
                  <th className="text-center pb-1">D</th>
                  <th className="text-center pb-1">KD</th>
                  <th className="text-center pb-1">ADR</th>
                  <th className="text-center pb-1">HS%</th>
                </tr>
              </thead>
              <tbody>
                {players.map(p => (
                  <tr key={p.faceitId} className="border-t border-slate-800">
                    <td className="py-0.5 text-slate-300 truncate" title={p.nickname}>{p.nickname}</td>
                    <td className="text-center text-slate-200">{p.kills}</td>
                    <td className="text-center text-slate-400">{p.deaths}</td>
                    <td className={`text-center font-medium ${p.kd >= 1 ? 'text-green-400' : 'text-red-400'}`}>{p.kd.toFixed(2)}</td>
                    <td className="text-center text-slate-300">{p.adr.toFixed(0)}</td>
                    <td className="text-center text-slate-400">{p.hsPercent.toFixed(0)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      })}
    </div>
  )
}

// ─── PlayerStatsTable (tournament-wide) ──────────────────────────────────────

type SortKey = 'kills' | 'deaths' | 'kd' | 'avgAdr' | 'avgHs' | 'matchesPlayed'

function PlayerStatsTable({ stats }: { stats: TournamentPlayerStat[] }) {
  const [sortBy, setSortBy] = useState<SortKey>('kills')

  if (!stats.length) {
    return (
      <div className="card text-center py-12 text-slate-500 text-sm">
        No hay estadísticas aún. Importá resultados desde FACEIT para verlas aquí.
      </div>
    )
  }

  const sorted = [...stats].sort((a, b) => b[sortBy] - a[sortBy])

  const col = (key: SortKey, label: string) => (
    <th
      onClick={() => setSortBy(key)}
      className={`text-center pb-2 cursor-pointer select-none px-1 hover:text-slate-200 transition-colors ${sortBy === key ? 'text-brand-400' : 'text-slate-500'}`}
    >
      {label}{sortBy === key ? ' ↓' : ''}
    </th>
  )

  return (
    <div className="card overflow-x-auto">
      <h2 className="text-base font-semibold text-slate-200 mb-3">Estadísticas del torneo</h2>
      <table className="w-full text-xs min-w-[520px]">
        <thead>
          <tr className="border-b border-slate-700">
            <th className="text-left pb-2 text-slate-500">Jugador</th>
            {col('matchesPlayed', 'PJ')}
            {col('kills', 'K')}
            {col('deaths', 'D')}
            {col('kd', 'KD')}
            {col('avgAdr', 'ADR')}
            {col('avgHs', 'HS%')}
          </tr>
        </thead>
        <tbody>
          {sorted.map((p, i) => (
            <tr key={p.faceitId} className="border-t border-slate-800">
              <td className="py-2">
                <div className="flex items-center gap-2">
                  {p.user?.steamAvatar && (
                    <img src={p.user.steamAvatar} alt="" className="w-5 h-5 rounded-full shrink-0" />
                  )}
                  <span className={`font-medium ${i === 0 ? 'text-yellow-300' : 'text-slate-200'}`}>{p.nickname}</span>
                </div>
              </td>
              <td className="text-center text-slate-400">{p.matchesPlayed}</td>
              <td className="text-center text-slate-100 font-semibold">{p.kills}</td>
              <td className="text-center text-slate-400">{p.deaths}</td>
              <td className={`text-center font-semibold ${p.kd >= 1 ? 'text-green-400' : 'text-red-400'}`}>{p.kd.toFixed(2)}</td>
              <td className="text-center text-slate-300">{p.avgAdr.toFixed(1)}</td>
              <td className="text-center text-slate-400">{p.avgHs.toFixed(0)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
