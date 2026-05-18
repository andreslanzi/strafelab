import { useState, useEffect } from 'react'
import { useParams, Link, useNavigate, useLocation } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import { socket } from '../lib/socket'
import type { Match, ZoneStandingsRow, TournamentPlayerStat } from '@drxft/shared'
import {
  MatchCard,
  BracketTree,
  DraftPlayerStatsTable,
  PlayoffBracketEditor,
  CloseTournamentButton,
} from './DraftRoomPage'

// ─── ZoneResetPanel ──────────────────────────────────────────────────────────
// Admin-only emergency panel to wipe and regenerate group stage zones.

type ZoneConfig = { teams: number; advancing: number }

function ZoneResetPanel({
  tournamentId,
  onReset,
}: {
  tournamentId: string
  onReset: () => void
}) {
  const [open, setOpen] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [numZones, setNumZones] = useState(2)
  const [teamsPerZone, setTeamsPerZone] = useState(4)
  const [advancingPerZone, setAdvancingPerZone] = useState(2)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)

  const mutation = useMutation({
    mutationFn: () => {
      const zones: ZoneConfig[] = Array.from({ length: numZones }, () => ({
        teams: teamsPerZone,
        advancing: advancingPerZone,
      }))
      return api.post(`/tournaments/${tournamentId}/draft/reset-group-stage`, { zones })
    },
    onSuccess: () => {
      setSuccess(true)
      setError(null)
      setConfirmed(false)
      onReset()
    },
    onError: (err: any) => {
      setError(err?.response?.data?.error ?? 'Error al resetear las zonas')
    },
  })

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="text-xs text-orange-400 hover:text-orange-300 border border-orange-800 hover:border-orange-600 rounded-lg px-3 py-1.5 transition-colors"
      >
        ⚠ Admin: Resetear zonas
      </button>
    )
  }

  return (
    <div className="border border-orange-800 bg-orange-950/20 rounded-xl p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-orange-300">⚠ Resetear zonas del grupo</h3>
        <button onClick={() => { setOpen(false); setConfirmed(false); setError(null); setSuccess(false) }}
          className="text-slate-500 hover:text-slate-300 text-xs">✕ Cerrar</button>
      </div>

      <p className="text-xs text-slate-400">
        Esto borra <strong className="text-orange-300">todos los partidos y resultados</strong> actuales
        y redistribuye los equipos en nuevas zonas. Usalo solo si las zonas quedaron mal armadas.
      </p>

      <div className="grid grid-cols-3 gap-3">
        <div className="space-y-1">
          <label className="text-xs text-slate-400">N° de zonas</label>
          <input
            type="number" min={1} max={8} value={numZones}
            onChange={e => setNumZones(Math.max(1, parseInt(e.target.value) || 1))}
            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-sm text-slate-200 text-center"
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs text-slate-400">Equipos / zona</label>
          <input
            type="number" min={2} max={16} value={teamsPerZone}
            onChange={e => setTeamsPerZone(Math.max(2, parseInt(e.target.value) || 2))}
            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-sm text-slate-200 text-center"
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs text-slate-400">Clasifican / zona</label>
          <input
            type="number" min={1} max={teamsPerZone - 1} value={advancingPerZone}
            onChange={e => setAdvancingPerZone(Math.max(1, parseInt(e.target.value) || 1))}
            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-sm text-slate-200 text-center"
          />
        </div>
      </div>

      <p className="text-xs text-slate-500">
        Total esperado: {numZones} × {teamsPerZone} = <strong className="text-slate-300">{numZones * teamsPerZone} equipos</strong>
        {' '}· Clasifican: {numZones} × {advancingPerZone} = <strong className="text-slate-300">{numZones * advancingPerZone}</strong>
      </p>
      <p className="text-xs text-slate-500 italic">
        Si el total no coincide exactamente con los equipos del torneo, el servidor redistribuye automáticamente.
      </p>

      {error && (
        <p className="text-xs text-red-400 bg-red-950/50 border border-red-800 rounded-lg px-3 py-2">{error}</p>
      )}
      {success && (
        <p className="text-xs text-green-400 bg-green-950/50 border border-green-800 rounded-lg px-3 py-2">
          ✓ Zonas reseteadas correctamente. Recargá la página para ver los nuevos partidos.
        </p>
      )}

      {!confirmed ? (
        <button
          onClick={() => setConfirmed(true)}
          className="w-full py-2 text-sm font-medium rounded-lg bg-orange-900/50 text-orange-300 border border-orange-700 hover:bg-orange-900 transition-colors"
        >
          Continuar →
        </button>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-orange-300 font-semibold text-center">
            ¿Seguro? Esta acción no se puede deshacer.
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => setConfirmed(false)}
              className="flex-1 py-2 text-sm rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors"
            >
              Cancelar
            </button>
            <button
              onClick={() => mutation.mutate()}
              disabled={mutation.isPending}
              className="flex-1 py-2 text-sm font-semibold rounded-lg bg-orange-700 text-white hover:bg-orange-600 disabled:opacity-50 transition-colors"
            >
              {mutation.isPending ? 'Reseteando...' : '🔄 Resetear zonas'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// Re-export for backward-compat (TournamentDetailPage imports PlayerStatsTable from here)
export { DraftPlayerStatsTable as PlayerStatsTable } from './DraftRoomPage'

export function BracketPage() {
  const { id: tournamentId } = useParams<{ id: string }>()
  const location = useLocation()
  const navigate = useNavigate()
  const { user } = useAuth()
  const queryClient = useQueryClient()

  // ── Real-time updates from FACEIT webhook ────────────────────────────────
  // When the webhook imports a match result the server emits match:result_updated.
  // Immediately invalidate all bracket queries so the map image, score, standings
  // and player stats refresh without waiting for the polling interval.
  useEffect(() => {
    if (!tournamentId) return
    if (!socket.connected) socket.connect()
    socket.emit('client:join', tournamentId)

    const handler = () => {
      queryClient.invalidateQueries({ queryKey: ['matches', tournamentId] })
      queryClient.invalidateQueries({ queryKey: ['standings', tournamentId] })
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      queryClient.invalidateQueries({ queryKey: ['player-stats', tournamentId] })
    }
    socket.on('match:result_updated', handler)
    return () => {
      socket.off('match:result_updated', handler)
    }
  }, [tournamentId, queryClient])

  // /playoffs route redirects to /bracket
  const isPlayoffsRoute = location.pathname.endsWith('/playoffs')
  if (isPlayoffsRoute) {
    navigate(`/tournaments/${tournamentId}/bracket`, { replace: true })
    return null
  }

  const { data: tournament, isLoading: tournamentLoading } = useQuery({
    queryKey: ['tournament', tournamentId],
    queryFn: () => api.get(`/tournaments/${tournamentId}`).then(r => r.data),
    enabled: !!tournamentId,
  })

  const { data: matches = [], isLoading: matchesLoading } = useQuery<Match[]>({
    queryKey: ['matches', tournamentId],
    queryFn: () => api.get(`/matches?tournamentId=${tournamentId}`).then(r => r.data),
    refetchInterval: 15_000,
    enabled: !!tournamentId,
  })

  const { data: standings = [] } = useQuery<ZoneStandingsRow[]>({
    queryKey: ['standings', tournamentId],
    queryFn: () => api.get(`/tournaments/${tournamentId}/standings`).then(r => r.data),
    refetchInterval: 15_000,
    enabled: !!tournamentId,
  })

  const { data: playerStats = [] } = useQuery<TournamentPlayerStat[]>({
    queryKey: ['player-stats', tournamentId],
    queryFn: () => api.get(`/tournaments/${tournamentId}/player-stats`).then(r => r.data),
    refetchInterval: 30_000,
    enabled: !!tournamentId,
  })

  const [activeTab, setActiveTab] = useState<'grupos' | 'bracket' | 'stats'>('grupos')
  const [activeZone, setActiveZone] = useState(0)

  if (tournamentLoading || matchesLoading) return <div className="animate-pulse card h-64" />

  const isGroupStage = tournament?.type === 'GROUP_STAGE'
  const isCompleted = tournament?.status === 'COMPLETED'

  const groupMatches = matches.filter(m => m.phase === 'GROUP')
  const playoffMatches = matches.filter(m => m.phase !== 'GROUP')
  const finalMatch = matches.find(m => m.phase === 'FINAL' && m.status === 'COMPLETED')

  function invalidateAll() {
    queryClient.invalidateQueries({ queryKey: ['matches', tournamentId] })
    queryClient.invalidateQueries({ queryKey: ['standings', tournamentId] })
    queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
    queryClient.invalidateQueries({ queryKey: ['player-stats', tournamentId] })
  }

  // Pick a sensible default tab when tournament has no group stage
  const effectiveTab = (activeTab === 'grupos' && !isGroupStage) ? 'bracket' : activeTab

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <Link
            to={`/tournaments/${tournamentId}`}
            className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-300 mb-3 transition-colors"
          >
            ← Volver al torneo
          </Link>
          <h1 className="text-3xl font-bold">{tournament?.name ?? 'Torneo'}</h1>
        </div>
        <div className="flex items-center gap-3">
          {user?.isAdmin && !isCompleted && (
            <CloseTournamentButton
              tournamentId={tournamentId!}
              winnerName={finalMatch?.winnerId
                ? (finalMatch.winnerId === finalMatch.team1Id
                  ? (finalMatch.team1.name ?? `Team ${finalMatch.team1.teamNumber}`)
                  : (finalMatch.team2.name ?? `Team ${finalMatch.team2.teamNumber}`))
                : null}
              onClosed={invalidateAll}
            />
          )}
          <span className={`text-sm px-3 py-1 rounded-full ${isCompleted ? 'bg-yellow-900 text-yellow-300' : 'bg-green-900 text-green-300'}`}>
            {isCompleted ? 'Finalizado' : 'En curso'}
          </span>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-0 border-b border-slate-700">
        {isGroupStage && (
          <button
            onClick={() => setActiveTab('grupos')}
            className={`px-5 py-2 text-sm font-medium transition-colors ${
              effectiveTab === 'grupos'
                ? 'text-brand-400 border-b-2 border-brand-500'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Zonas
          </button>
        )}
        {(['bracket', 'stats'] as const).map(tab => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-5 py-2 text-sm font-medium transition-colors ${
              effectiveTab === tab
                ? 'text-brand-400 border-b-2 border-brand-500'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {tab === 'bracket' ? 'Playoffs' : 'Estadísticas'}
          </button>
        ))}
      </div>

      {/* ── Grupos tab ──────────────────────────────────────────────────────── */}
      {effectiveTab === 'grupos' && isGroupStage && (
        <div className="space-y-4">
          {/* Admin: zone reset panel */}
          {user?.isAdmin && !isCompleted && (
            <ZoneResetPanel tournamentId={tournamentId!} onReset={invalidateAll} />
          )}

          {standings.length === 0 && groupMatches.length === 0 ? (
            <div className="card text-center py-8 text-slate-500">
              No hay fase de grupos para este torneo.
            </div>
          ) : standings.length > 0 ? (() => {
            const safeZone = Math.min(activeZone, standings.length - 1)
            const { zone, standings: rows, teamsAdvancing } = standings[safeZone]
            const zoneTeamIds = new Set(rows.map(r => r.teamId))
            const zoneMatches = groupMatches.filter(
              m => zoneTeamIds.has(m.team1Id) || zoneTeamIds.has(m.team2Id)
            )
            const completedInZone = zoneMatches.filter(m => m.status === 'COMPLETED').length

            return (
              <>
                {/* Zone tab pills */}
                {standings.length > 1 && (
                  <div className="flex gap-2 flex-wrap">
                    {standings.map(({ zone: z }, idx) => (
                      <button
                        key={z}
                        onClick={() => setActiveZone(idx)}
                        className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${
                          idx === safeZone
                            ? 'bg-brand-600 text-white'
                            : 'bg-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-700'
                        }`}
                      >
                        Zona {z}
                      </button>
                    ))}
                  </div>
                )}

                {/* Zone content */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold text-slate-200">Zona {zone}</h2>
                    <span className={`text-xs font-medium ${completedInZone === zoneMatches.length ? 'text-green-400' : 'text-slate-500'}`}>
                      {completedInZone}/{zoneMatches.length} partidos finalizados
                    </span>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                    {/* Standings */}
                    <div className="card self-start">
                      <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">
                        Tabla de posiciones
                      </h3>
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-slate-500 border-b border-slate-700">
                            <th className="text-left pb-2">Equipo</th>
                            <th className="text-center pb-2">PJ</th>
                            <th className="text-center pb-2">PG</th>
                            <th className="text-center pb-2">PP</th>
                            <th className="text-center pb-2">DIFF</th>
                            <th className="text-center pb-2 text-yellow-400 font-bold">PTS</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((row, i) => {
                            const isAdvancing = i < teamsAdvancing
                            const isLastAdvancing = i === teamsAdvancing - 1
                            return (
                              <tr
                                key={row.teamId}
                                className={[
                                  isLastAdvancing ? 'border-b-2 border-green-700' : i < rows.length - 1 ? 'border-b border-slate-800' : '',
                                  isAdvancing ? 'bg-green-950/20' : '',
                                ].join(' ')}
                              >
                                <td className="py-1.5 font-medium text-slate-200">
                                  <div className="relative inline-flex items-center gap-1.5 group/team cursor-default">
                                    {isAdvancing && (
                                      <span className="w-1.5 h-1.5 rounded-full bg-green-500 shrink-0" />
                                    )}
                                    <span>{row.name ?? `Team ${row.teamNumber}`}</span>
                                    {/* Hover tooltip with player list */}
                                    {row.members && row.members.length > 0 && (
                                      <div className="absolute left-0 top-full mt-1.5 z-50 hidden group-hover/team:block w-max max-w-[200px] bg-slate-900 border border-slate-700 rounded-lg shadow-xl px-3 py-2 pointer-events-none">
                                        <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-1.5">Jugadores</p>
                                        {row.members.map((name, idx) => (
                                          <div key={idx} className="flex items-center gap-1.5 py-0.5">
                                            {idx === 0 && (
                                              <span className="text-[9px] font-bold text-brand-400 uppercase tracking-wide shrink-0">C</span>
                                            )}
                                            {idx > 0 && (
                                              <span className="w-3 shrink-0" />
                                            )}
                                            <span className="text-xs text-slate-200 truncate">{name}</span>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </td>
                                <td className="text-center text-slate-400">{row.played}</td>
                                <td className="text-center text-green-400">{row.won}</td>
                                <td className="text-center text-red-400">{row.lost}</td>
                                <td className={`text-center font-medium ${
                                  row.roundDiff > 0 ? 'text-green-400'
                                  : row.roundDiff < 0 ? 'text-red-400'
                                  : 'text-slate-400'
                                }`}>
                                  {row.roundDiff > 0 ? '+' : ''}{row.roundDiff}
                                </td>
                                <td className="text-center font-bold text-yellow-300">{row.points}</td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Matches */}
                    <div className="space-y-2">
                      <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">
                        Partidos
                      </h3>
                      {zoneMatches.map(m => (
                        <MatchCard
                          key={m.id}
                          match={m}
                          isAdmin={user?.isAdmin ?? false}
                          onSaved={invalidateAll}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )
          })() : null}
        </div>
      )}

      {/* ── Bracket tab ─────────────────────────────────────────────────────── */}
      {effectiveTab === 'bracket' && (
        <div className="space-y-6">
          {playoffMatches.length === 0 ? (
            user?.isAdmin && groupMatches.length > 0 && groupMatches.every(m => m.status === 'COMPLETED') && standings.length > 0 ? (
              <PlayoffBracketEditor
                standings={standings}
                tournamentId={tournamentId!}
                onGenerated={invalidateAll}
              />
            ) : (
              <div className="card text-center py-10 space-y-2">
                <p className="text-slate-400 font-medium">Bracket pendiente</p>
                <p className="text-slate-400 text-sm">
                  Se generará cuando se completen todos los partidos de zonas.
                </p>
              </div>
            )
          ) : (
            /* Visual bracket tree — click any card to enter result (admin) */
            <BracketTree matches={playoffMatches} isAdmin={user?.isAdmin ?? false} onSaved={invalidateAll} />
          )}
        </div>
      )}

      {/* ── Stats tab ───────────────────────────────────────────────────────── */}
      {effectiveTab === 'stats' && (
        <DraftPlayerStatsTable stats={playerStats} />
      )}
    </div>
  )
}
