import { useState } from 'react'
import { useParams, Link, useNavigate, useLocation } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import type { Match, ZoneStandingsRow, TournamentPlayerStat } from '@drxft/shared'
import {
  TournamentBanner,
  MatchCard,
  BracketTree,
  DraftPlayerStatsTable,
  PlayoffBracketEditor,
  CloseTournamentButton,
} from './DraftRoomPage'

// Re-export for backward-compat (TournamentDetailPage imports PlayerStatsTable from here)
export { DraftPlayerStatsTable as PlayerStatsTable } from './DraftRoomPage'

export function BracketPage() {
  const { id: tournamentId } = useParams<{ id: string }>()
  const location = useLocation()
  const navigate = useNavigate()
  const { user } = useAuth()
  const queryClient = useQueryClient()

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
      <TournamentBanner name={tournament?.name} trophyImageUrl={tournament?.trophyImageUrl} />
      <div className="flex items-center justify-between gap-3">
        <div>
          <Link
            to={`/tournaments/${tournamentId}`}
            className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-300 mb-1 transition-colors"
          >
            ← Volver al torneo
          </Link>
          <h1 className="text-2xl font-bold">{tournament?.name ?? 'Torneo'}</h1>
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
                                <td className="py-1.5 font-medium text-slate-200 flex items-center gap-1.5">
                                  {isAdvancing && (
                                    <span className="w-1.5 h-1.5 rounded-full bg-green-500 shrink-0" />
                                  )}
                                  {row.name ?? `Team ${row.teamNumber}`}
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
