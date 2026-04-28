import { useParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import { SwissBracketView } from '../components/SwissBracketView'
import type { Match, ZoneStanding, TournamentPlayerStat, Tournament } from '@drxft/shared'

const PHASE_LABELS: Record<string, string> = {
  GROUP: 'Fase de grupos',
  ELIMINATION: 'Eliminatorias',
  SEMI_FINAL: 'Semifinales',
  FINAL: 'Final',
  UPPER: 'Bracket Superior',
  LOWER: 'Bracket Inferior',
  GRAND_FINAL: 'Gran Final',
}

export function BracketPage() {
  const { id: tournamentId } = useParams<{ id: string }>()
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [activeTab, setActiveTab] = useState<'bracket' | 'stats'>('bracket')

  const { data: tournament } = useQuery<Tournament>({
    queryKey: ['tournament', tournamentId],
    queryFn: () => api.get(`/tournaments/${tournamentId}`).then(r => r.data),
  })

  const isSwiss = tournament?.type === 'SWISS'
  const isDoubleElim = tournament?.elimStyle === 'DOUBLE'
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

  if (isLoading && !isSwiss) return <div className="animate-pulse card h-64" />

  // ── Swiss view ────────────────────────────────────────────────────────────
  if (isSwiss) {
    const playoffMatches = matches.filter(m => ['ELIMINATION', 'SEMI_FINAL', 'FINAL'].includes(m.phase))
    const hasPlayoffs = playoffMatches.length > 0

    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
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
                    <h2 className="text-lg font-bold text-slate-200">🏆 Playoffs</h2>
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

  const groupMatches = matches.filter(m => m.phase === 'GROUP')
  const playoffMatches = matches.filter(m => m.phase !== 'GROUP')

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{isDoubleElim ? 'Doble Eliminación' : 'Playoffs'}</h1>
        <div className="flex rounded-lg overflow-hidden border border-gray-200 dark:border-slate-700">
          {(['bracket', 'stats'] as const).map(t => (
            <button key={t} onClick={() => setActiveTab(t)}
              className={`px-4 py-2 text-sm transition-colors ${activeTab === t ? 'bg-brand-600 text-white' : 'text-gray-500 dark:text-slate-400 hover:text-gray-900 dark:hover:text-slate-100'}`}>
              {t === 'bracket' ? (isDoubleElim ? 'Bracket' : 'Playoffs') : 'Estadísticas'}
            </button>
          ))}
        </div>
      </div>

      {tournament?.status === 'COMPLETED' && (tournament as any).winners?.length > 0 && (
        <TrophyBanner tournament={tournament as any} />
      )}

      {activeTab === 'stats' && (
        <PlayerStatsTable stats={playerStats} />
      )}

      {activeTab === 'bracket' && <>

      {/* Group standings */}
      {standings.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold text-slate-300">Tabla de posiciones</h2>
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

      {/* Group matches */}
      {groupMatches.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-slate-300">Partidos de grupos</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {groupMatches.map(match => (
              <MatchCard key={match.id} match={match} isAdmin={user?.isAdmin ?? false}
                onResultSaved={() => {
                  queryClient.invalidateQueries({ queryKey: ['matches', tournamentId] })
                  queryClient.invalidateQueries({ queryKey: ['player-stats', tournamentId] })
                }}
              />
            ))}
          </div>
        </section>
      )}

      {/* Double-elimination bracket */}
      {isDoubleElim && (
        <DoubleEliminationView
          matches={matches}
          isAdmin={user?.isAdmin ?? false}
          onResultSaved={() => {
            queryClient.invalidateQueries({ queryKey: ['matches', tournamentId] })
            queryClient.invalidateQueries({ queryKey: ['player-stats', tournamentId] })
          }}
        />
      )}

      {/* Single-elimination playoffs */}
      {!isDoubleElim && playoffMatches.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-slate-300">Playoffs</h2>
          {(() => {
            // Filter out synthetic bye matches (team plays itself)
            const visibleMatches = playoffMatches.filter(m => m.team1Id !== m.team2Id)
            if (!visibleMatches.length) return null

            // Group ELIMINATION matches by bracketRound
            const elimMatches = visibleMatches.filter(m => m.phase === 'ELIMINATION')
            const otherMatches = visibleMatches.filter(m => m.phase !== 'ELIMINATION')

            const elimByRound = new Map<number, typeof elimMatches>()
            for (const m of elimMatches) {
              const r = (m as any).bracketRound ?? 1
              if (!elimByRound.has(r)) elimByRound.set(r, [])
              elimByRound.get(r)!.push(m)
            }
            const sortedRounds = [...elimByRound.entries()].sort((a, b) => a[0] - b[0])
            const multipleElimRounds = sortedRounds.length > 1

            return (
              <>
                {sortedRounds.map(([round, roundMatches]) => (
                  <div key={`elim-${round}`} className="space-y-2">
                    <h3 className="text-sm text-slate-400 font-medium">
                      {multipleElimRounds ? `Ronda ${round}` : PHASE_LABELS['ELIMINATION']}
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {roundMatches.map(match => (
                        <MatchCard key={match.id} match={match} isAdmin={user?.isAdmin ?? false}
                          onResultSaved={() => {
                            queryClient.invalidateQueries({ queryKey: ['matches', tournamentId] })
                            queryClient.invalidateQueries({ queryKey: ['player-stats', tournamentId] })
                          }}
                        />
                      ))}
                    </div>
                  </div>
                ))}
                {(['SEMI_FINAL', 'FINAL'] as const).map(phase => {
                  const phaseMatches = otherMatches.filter(m => m.phase === phase)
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
              </>
            )
          })()}
        </section>
      )}
      </>}
    </div>
  )
}

// ─── DoubleEliminationView ────────────────────────────────────────────────────

function DoubleEliminationView({
  matches, isAdmin, onResultSaved,
}: {
  matches: Match[]
  isAdmin: boolean
  onResultSaved: () => void
}) {
  const upperMatches = matches.filter(m => m.phase === 'UPPER')
  const lowerMatches = matches.filter(m => m.phase === 'LOWER')
  const grandFinal = matches.find(m => m.phase === 'GRAND_FINAL')

  // Group by bracketRound, sort rounds ascending
  function groupByRound(ms: Match[]) {
    const map = new Map<number, Match[]>()
    for (const m of ms) {
      const r = m.bracketRound ?? 0
      if (!map.has(r)) map.set(r, [])
      map.get(r)!.push(m)
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0])
  }

  const upperRounds = groupByRound(upperMatches)
  const lowerRounds = groupByRound(lowerMatches)

  const hasAny = upperMatches.length > 0 || lowerMatches.length > 0 || !!grandFinal
  if (!hasAny) return null

  return (
    <div className="space-y-6">
      {/* Upper Bracket */}
      {upperRounds.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-3 border-t border-slate-700/50 pt-4">
            <h2 className="text-lg font-bold text-slate-200">🏅 Bracket Superior</h2>
            <span className="text-xs text-slate-500 bg-slate-800 px-2 py-0.5 rounded-full">Upper Bracket</span>
          </div>
          {upperRounds.map(([round, roundMatches]) => (
            <div key={round} className="space-y-2">
              <h3 className="text-sm text-slate-400 font-medium">Ronda {round}</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {roundMatches.filter(m => m.team1Id !== m.team2Id).map(match => (
                  <MatchCard key={match.id} match={match} isAdmin={isAdmin} onResultSaved={onResultSaved} />
                ))}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Lower Bracket */}
      {lowerRounds.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-3 border-t border-slate-700/50 pt-4">
            <h2 className="text-lg font-bold text-slate-200">⬇️ Bracket Inferior</h2>
            <span className="text-xs text-slate-500 bg-slate-800 px-2 py-0.5 rounded-full">Lower Bracket</span>
          </div>
          {lowerRounds.map(([round, roundMatches]) => (
            <div key={round} className="space-y-2">
              <h3 className="text-sm text-slate-400 font-medium">Ronda {round}</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {roundMatches.filter(m => m.team1Id !== m.team2Id).map(match => (
                  <MatchCard key={match.id} match={match} isAdmin={isAdmin} onResultSaved={onResultSaved} />
                ))}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Grand Final */}
      {grandFinal && (
        <section className="space-y-3">
          <div className="flex items-center gap-3 border-t border-yellow-700/40 pt-4">
            <h2 className="text-lg font-bold text-yellow-300">🏆 Gran Final</h2>
            <span className="text-xs text-yellow-600/80 bg-yellow-900/30 px-2 py-0.5 rounded-full">Grand Final</span>
          </div>
          <div className="max-w-sm">
            <MatchCard match={grandFinal} isAdmin={isAdmin} onResultSaved={onResultSaved} />
          </div>
        </section>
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
        <p className="text-xs font-semibold uppercase tracking-widest text-yellow-500/80 mb-2">🏆 Campeón</p>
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
