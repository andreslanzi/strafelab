import { useState, useEffect } from 'react'
import { useParams, Link, useNavigate, useLocation } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import { socket } from '../lib/socket'
import type { Match, ZoneStanding, ZoneStandingsRow, TournamentPlayerStat } from '@drxft/shared'
import { FaceitLevelBadge } from '../components/FaceitBadge'
import {
  MatchCard,
  BracketTree,
  BracketMatchCard,
  TBDBracketCard,
  DraftPlayerStatsTable,
  PlayoffBracketEditor,
  CloseTournamentButton,
} from './DraftRoomPage'

// ─── Types ────────────────────────────────────────────────────────────────────

interface TeamMember {
  id: string
  steamUsername: string | null
  steamAvatar: string | null
  faceitLevel: number | null
  faceitNickname: string | null
  isCaptain: boolean
  pickOrder: number
}

interface TournamentTeam {
  id: string
  teamNumber: number
  name: string | null
  avatar: string | null
  placement: number | null
  members: TeamMember[]
  faceitTeamId?: string | null
  wins: number
  losses: number
}

// ─── FaceitTeamMembers helper (used by tooltip + TeamsTab) ────────────────────
type FaceitMember = { playerId: string | null; nickname: string | null; avatar: string | null; faceitLevel: number | null; steamId?: string | null }

function useFaceitTeamMembers(faceitTeamId: string | null | undefined) {
  return useQuery<FaceitMember[]>({
    queryKey: ['faceit-team-members', faceitTeamId],
    queryFn:  () => api.get(`/faceit/teams/${faceitTeamId}/members`).then(r => r.data),
    enabled:  !!faceitTeamId,
    staleTime: 10 * 60 * 1000,
    gcTime:    30 * 60 * 1000,
  })
}

// ─── Standings tooltip ────────────────────────────────────────────────────────
function TeamMembersTooltip({ row }: { row: ZoneStanding }) {
  const { data: faceitMembers } = useFaceitTeamMembers(row.faceitTeamId)

  // Prefer FACEIT members (all 5); fall back to standings members (captain only for PREMADE)
  const members: Array<{ name: string | null; avatar: string | null; faceitLevel: number | null; isCaptain: boolean }> =
    faceitMembers && faceitMembers.length > 0
      ? faceitMembers.map((m, i) => ({
          name:        m.nickname ?? m.steamId ?? '—',
          avatar:      m.avatar ?? null,
          faceitLevel: m.faceitLevel ?? null,
          isCaptain:   i === 0,   // first member returned is the captain
        }))
      : row.members

  if (members.length === 0) return null

  return (
    <div className="absolute left-0 top-full mt-1.5 z-50 hidden group-hover/team:block w-56 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl px-3 py-2.5 pointer-events-none">
      <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-2">Jugadores</p>
      <div className="space-y-1">
        {members.map((member, idx) => (
          <div key={idx} className="flex items-center gap-2">
            {member.avatar ? (
              <img src={member.avatar} className="w-6 h-6 rounded-full shrink-0" />
            ) : (
              <div className="w-6 h-6 rounded-full bg-slate-700 shrink-0" />
            )}
            {member.faceitLevel != null ? (
              <FaceitLevelBadge level={member.faceitLevel} size="xs" />
            ) : (
              <span className="w-[22px] shrink-0" />
            )}
            <span className="text-xs text-slate-200 truncate flex-1">{member.name ?? '—'}</span>
            {member.isCaptain && (
              <span className="text-[9px] font-bold text-brand-400 shrink-0">Cap</span>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── TeamCard (used by TeamsTab) ─────────────────────────────────────────────

function TeamCard({ team, placementLabel }: { team: TournamentTeam; placementLabel: Record<number, string> }) {
  const { data: faceitMembers } = useFaceitTeamMembers(team.faceitTeamId)
  const displayName = team.name ?? `Team ${team.teamNumber}`

  // For PREMADE teams, prefer FACEIT members (full roster); fall back to stored members
  const members: Array<{ id?: string; nick: string; avatar: string | null; faceitLevel: number | null; isCaptain: boolean }> =
    team.faceitTeamId && faceitMembers && faceitMembers.length > 0
      ? faceitMembers.map((m, i) => ({
          id:          m.playerId ?? String(i),
          nick:        m.nickname ?? m.steamId ?? '—',
          avatar:      m.avatar ?? null,
          faceitLevel: m.faceitLevel ?? null,
          isCaptain:   i === 0,
        }))
      : team.members.map(m => ({
          id:          m.id,
          nick:        m.faceitNickname ?? m.steamUsername ?? '—',
          avatar:      m.steamAvatar ?? null,
          faceitLevel: m.faceitLevel ?? null,
          isCaptain:   m.isCaptain,
        }))

  return (
    <div
      className={[
        'rounded-xl border bg-slate-900/60 overflow-hidden',
        team.placement === 1
          ? 'border-yellow-500/50 shadow-lg shadow-yellow-900/20'
          : team.placement === 2
            ? 'border-slate-400/40'
            : 'border-slate-700/60',
      ].join(' ')}
    >
      {/* Header */}
      <div className={[
        'flex items-center gap-3 px-4 py-3',
        team.placement === 1 ? 'bg-yellow-900/20' : 'bg-slate-800/50',
      ].join(' ')}>
        {team.avatar ? (
          <img src={team.avatar} className="w-8 h-8 rounded-lg object-cover shrink-0" />
        ) : (
          <div className="w-8 h-8 rounded-lg bg-slate-700 shrink-0 flex items-center justify-center text-slate-500 text-xs font-bold">
            {team.teamNumber}
          </div>
        )}
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-slate-100 text-sm truncate">{displayName}</p>
          {team.placement && placementLabel[team.placement] && (
            <p className="text-[11px] text-yellow-400">{placementLabel[team.placement]}</p>
          )}
        </div>
      </div>

      {/* Players */}
      <div className="divide-y divide-slate-800/60">
        {members.map((member) => (
          <div
            key={member.id}
            className={['flex items-center gap-2.5 px-4 py-2', member.isCaptain ? 'bg-brand-950/30' : ''].join(' ')}
          >
            {member.avatar ? (
              <img src={member.avatar} className="w-7 h-7 rounded-full shrink-0" />
            ) : (
              <div className="w-7 h-7 rounded-full bg-slate-700 shrink-0" />
            )}
            {member.faceitLevel != null ? (
              <FaceitLevelBadge level={member.faceitLevel} size="xs" />
            ) : (
              <span className="w-[22px] shrink-0" />
            )}
            <span className="flex-1 text-xs text-slate-200 truncate">{member.nick}</span>
            {member.isCaptain && (
              <span className="text-[9px] font-bold uppercase tracking-wide text-brand-400 bg-brand-500/10 border border-brand-500/20 px-1.5 py-0.5 rounded shrink-0">Cap</span>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── TeamsTab ─────────────────────────────────────────────────────────────────

function TeamsTab({ tournamentId }: { tournamentId: string }) {
  const { data: teams = [], isLoading } = useQuery<TournamentTeam[]>({
    queryKey: ['teams', tournamentId],
    queryFn: () => api.get(`/tournaments/${tournamentId}/teams`).then(r => r.data),
  })

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="card animate-pulse h-52" />
        ))}
      </div>
    )
  }

  if (teams.length === 0) {
    return (
      <div className="card text-center py-10 text-slate-500">
        No hay equipos formados todavía.
      </div>
    )
  }

  // Build dynamic placement labels based on the actual placements returned
  const placementNumbers = [...new Set(teams.map(t => t.placement).filter((p): p is number => p !== null))]
  const placementLabel: Record<number, string> = {}
  for (const p of placementNumbers) {
    placementLabel[p] =
      p === 1 ? '🥇 Campeón'
      : p === 2 ? '🥈 Subcampeón'
      : p === 3 ? '🥉 3er – 4to'
      : `${p}°`
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {teams.map(team => (
        <TeamCard key={team.id} team={team} placementLabel={placementLabel} />
      ))}
    </div>
  )
}

// ─── HubSyncButton ───────────────────────────────────────────────────────────

function HubSyncButton({ tournamentId }: { tournamentId: string }) {
  const queryClient = useQueryClient()
  const [result, setResult] = useState<{ imported: number; skipped: number; alreadyDone: number; errors: string[] } | null>(null)

  const mutation = useMutation({
    mutationFn: () => api.post(`/matches/sync-hub-matches?tournamentId=${tournamentId}`).then(r => r.data),
    onSuccess: (data) => {
      setResult(data)
      queryClient.invalidateQueries({ queryKey: ['matches', tournamentId] })
      queryClient.invalidateQueries({ queryKey: ['standings', tournamentId] })
      queryClient.invalidateQueries({ queryKey: ['player-stats', tournamentId] })
      setTimeout(() => setResult(null), 10000)
    },
  })

  return (
    <div className="flex flex-col items-end gap-1.5">
      <button
        onClick={() => mutation.mutate()}
        disabled={mutation.isPending}
        title="Importar resultados desde el hub de FACEIT"
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 border border-slate-600 hover:border-emerald-500 text-slate-300 hover:text-white transition-all disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {mutation.isPending ? (
          <>
            <svg className="animate-spin h-3 w-3" viewBox="0 0 24 24" fill="none">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
            </svg>
            Sincronizando hub…
          </>
        ) : '🎯 Sync hub'}
      </button>

      {mutation.isError && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300 max-w-[240px] text-right">
          Error al sincronizar con el hub
        </div>
      )}

      {result && (
        <div className={`rounded-lg border px-3 py-2 text-xs max-w-[260px] space-y-0.5 text-right ${
          result.imported > 0
            ? 'border-emerald-500/30 bg-emerald-500/10'
            : 'border-slate-600/40 bg-slate-800/60'
        }`}>
          {result.imported > 0 && (
            <p className="font-semibold text-emerald-300">
              ✓ {result.imported} resultado{result.imported !== 1 ? 's' : ''} importado{result.imported !== 1 ? 's' : ''}
            </p>
          )}
          {result.imported === 0 && (
            <p className="font-medium text-slate-300">Sin resultados nuevos</p>
          )}
          {result.alreadyDone > 0 && (
            <p className="text-slate-400">{result.alreadyDone} ya estaban cargados</p>
          )}
          {result.skipped > 0 && (
            <p className="text-slate-400">{result.skipped} omitidos (sin coincidencia de equipos)</p>
          )}
          {result.errors.length > 0 && (
            <p className="text-red-400">{result.errors.length} error{result.errors.length !== 1 ? 'es' : ''} al importar</p>
          )}
        </div>
      )}
    </div>
  )
}

// ─── DEBracketTree ───────────────────────────────────────────────────────────
// Double elimination bracket renderer — groups matches by bracketRound.

const CARD_H = 72
const CARD_W = 260
const COL_GAP = 100
const FIRST_SLOT = CARD_H + 36

function getDERoundLabel(phase: string, round: number, totalRounds: number): string {
  if (phase === 'UPPER') {
    const ubRounds = totalRounds
    if (round === ubRounds) return 'UB Final'
    if (round === ubRounds - 1) return 'UB Semis'
    if (round === ubRounds - 2) return 'UB Cuartos'
    return `UB Round ${round}`
  }
  // LOWER
  if (round === totalRounds) return 'LB Final'
  return `LB Round ${round}`
}

function DEBracketTree({
  matches,
  phase,
  isAdmin,
  onSaved,
}: {
  matches: Match[]
  phase: 'UPPER' | 'LOWER'
  isAdmin: boolean
  onSaved: () => void
}) {
  const isBye = (m: Match) => m.team1Id !== null && m.team1Id === m.team2Id

  if (matches.length === 0) {
    return (
      <div className="card text-center py-8 text-slate-500">
        No hay partidos en este bracket todavía.
      </div>
    )
  }

  // Group by bracketRound
  const roundMap = new Map<number, Match[]>()
  for (const m of matches) {
    const r = m.bracketRound ?? 1
    if (!roundMap.has(r)) roundMap.set(r, [])
    roundMap.get(r)!.push(m)
  }
  const rounds = [...roundMap.entries()]
    .sort(([a], [b]) => a - b)
    .map(([r, ms]) => ({
      roundNum: r,
      slots: ms.sort((a, b) => a.matchOrder - b.matchOrder),
    }))

  if (rounds.length === 0) return null

  const totalRounds = rounds[rounds.length - 1].roundNum
  const firstRoundSize = rounds[0].slots.length

  // Canvas sizing: slot height is based on actual slot count per round, not assumed halving.
  // This handles LB integration rounds (same count as previous) correctly.
  const slotH = (ri: number) => FIRST_SLOT * firstRoundSize / rounds[ri].slots.length
  const cardY = (ri: number, si: number) => slotH(ri) * si + (slotH(ri) - CARD_H) / 2
  const cardX = (ri: number) => ri * (CARD_W + COL_GAP)
  const midY = (ri: number, si: number) => cardY(ri, si) + CARD_H / 2

  const totalHeight = FIRST_SLOT * firstRoundSize
  const totalWidth = rounds.length * CARD_W + (rounds.length - 1) * COL_GAP

  return (
    <div className="overflow-x-auto pb-4">
      {/* Round labels */}
      <div className="flex mb-3" style={{ width: totalWidth }}>
        {rounds.map(({ roundNum }, ri) => (
          <div
            key={roundNum}
            style={{ width: CARD_W, marginLeft: ri === 0 ? 0 : COL_GAP }}
            className="text-xs font-semibold text-slate-400 uppercase tracking-wider text-center"
          >
            {getDERoundLabel(phase, roundNum, totalRounds)}
          </div>
        ))}
      </div>

      {/* Bracket canvas */}
      <div style={{ position: 'relative', width: totalWidth, height: totalHeight }}>
        {/* SVG connector lines */}
        <svg
          style={{ position: 'absolute', inset: 0, width: totalWidth, height: totalHeight, overflow: 'visible' }}
          className="pointer-events-none"
        >
          {rounds.slice(0, -1).map(({ slots: currentSlots }, ri) => {
            const nextSlots = rounds[ri + 1].slots
            const x1   = cardX(ri) + CARD_W
            const x2   = cardX(ri + 1)
            const xMid = x1 + COL_GAP / 2

            // 1:1 transition (LB integration round — same slot count as previous)
            if (currentSlots.length === nextSlots.length) {
              return currentSlots.map((slot, idx) => {
                const y = midY(ri, idx)
                const yNext = midY(ri + 1, idx)
                const isTBD = !slot?.team1 && !slot?.team2
                const lineColor = isTBD ? '#1e293b' : '#334155'
                return (
                  <g key={`conn-${ri}-${idx}`}>
                    <path d={`M ${x1} ${y} H ${xMid} V ${yNext} H ${x2}`} fill="none" stroke={lineColor} strokeWidth="1.5" strokeLinejoin="round" />
                  </g>
                )
              })
            }

            // 2:1 transition (standard elimination — two feed into one)
            return Array.from({ length: nextSlots.length }, (_, nextIdx) => {
              const topIdx = nextIdx * 2
              const botIdx = nextIdx * 2 + 1
              const yTop  = midY(ri, topIdx)
              const yBot  = midY(ri, botIdx)
              const yNext = midY(ri + 1, nextIdx)
              const topSlot = currentSlots[topIdx]
              const botSlot = currentSlots[botIdx]
              const bothTBD = (!topSlot?.team1 && !topSlot?.team2) && (!botSlot?.team1 && !botSlot?.team2)
              const lineColor = bothTBD ? '#1e293b' : '#334155'

              return (
                <g key={`conn-${ri}-${nextIdx}`}>
                  <path d={`M ${x1} ${yTop} H ${xMid} V ${yNext}`} fill="none" stroke={lineColor} strokeWidth="1.5" strokeLinejoin="round" />
                  <path d={`M ${x1} ${yBot} H ${xMid} V ${yNext}`} fill="none" stroke={lineColor} strokeWidth="1.5" strokeLinejoin="round" />
                  <path d={`M ${xMid} ${yNext} H ${x2}`}           fill="none" stroke={lineColor} strokeWidth="1.5" />
                </g>
              )
            })
          })}
        </svg>

        {/* Cards */}
        {rounds.map(({ slots }, ri) =>
          slots.map((match, si) => (
            <div
              key={match.id}
              style={{
                position: 'absolute',
                left: cardX(ri),
                top: cardY(ri, si),
                width: CARD_W,
                height: CARD_H,
              }}
            >
              {(!match.team1 && !match.team2)
                ? <TBDBracketCard />
                : isBye(match)
                  ? (
                    <div className="w-full h-full rounded-lg border border-brand-500/30 bg-brand-950/20 text-xs flex flex-col justify-center px-2.5 gap-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold text-slate-200 truncate flex-1">
                          {match.team1 ? (match.team1.name ?? `Team ${match.team1.teamNumber}`) : 'TBD'}
                        </span>
                        <span className="text-[10px] font-bold text-brand-400 shrink-0 bg-brand-500/10 px-1.5 py-0.5 rounded">BYE</span>
                      </div>
                      <span className="text-[10px] text-slate-500 italic">Pasa directo</span>
                    </div>
                  )
                  : <BracketMatchCard match={match} isAdmin={isAdmin} onSaved={onSaved} />
              }
            </div>
          ))
        )}
      </div>
    </div>
  )
}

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

      <div className="grid grid-cols-1 xs:grid-cols-3 gap-2 xs:gap-3">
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

  const { data: tournament, isLoading: tournamentLoading, isError: tournamentError } = useQuery({
    queryKey: ['tournament', tournamentId],
    queryFn: () => api.get(`/tournaments/${tournamentId}`).then(r => r.data),
    enabled: !!tournamentId,
    retry: false,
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

  const [activeTab, setActiveTab] = useState<'grupos' | 'bracket' | 'stats' | 'equipos'>('grupos')
  const [activeZone, setActiveZone] = useState(0)
  const [deBracketTab, setDeBracketTab] = useState<'upper' | 'lower'>('upper')

  // ── Bulk sync extended stats ─────────────────────────────────────────────
  type SyncResult = { advanced: number; basicOnly: number; alreadyAdvanced: number; total: number }
  const [syncResult, setSyncResult] = useState<SyncResult | null>(null)
  const syncAllStatsMutation = useMutation({
    mutationFn: () => api.post(`/matches/sync-all-extended-stats?tournamentId=${tournamentId}`).then(r => r.data),
    onSuccess: (data) => {
      setSyncResult({
        advanced:       data.advanced,
        basicOnly:      data.basicOnly,
        alreadyAdvanced: data.alreadyAdvanced,
        total:          data.total,
      })
      invalidateAll()
      setTimeout(() => setSyncResult(null), 8000)
    },
  })
  const isAdminOrCreator = user?.isAdmin || user?.id === tournament?.creatorId
  const isModerator = !!(user && tournament?.moderatorIds?.includes(user.id))
  const canEditResults = isAdminOrCreator || isModerator
  const eligibleMatchCount = matches.filter(m => m.faceitMatchId && (m.playerStats?.length ?? 0) > 0).length

  if (tournamentLoading || matchesLoading) return <div className="animate-pulse card h-64" />
  if (tournamentError || !tournament) return (
    <div className="card text-center py-16 space-y-3">
      <p className="text-4xl">🔒</p>
      <p className="text-slate-200 font-semibold text-lg">Torneo no encontrado</p>
      <p className="text-slate-500 text-sm">Este torneo no existe o no tenés acceso para verlo.</p>
      <Link to="/tournaments" className="inline-block mt-2 text-sm text-brand-400 hover:text-brand-300">
        ← Ver torneos
      </Link>
    </div>
  )

  const isGroupStage = tournament?.type === 'GROUP_STAGE'
  const isCompleted = tournament?.status === 'COMPLETED'

  const isDoubleElim = tournament?.type === 'DOUBLE_ELIMINATION'
  const groupMatches = matches.filter(m => m.phase === 'GROUP')
  const playoffMatches = matches.filter(m => m.phase !== 'GROUP')
  const finalMatch = matches.find(m => (m.phase === 'FINAL' || m.phase === 'GRAND_FINAL') && m.status === 'COMPLETED')

  async function invalidateAll(): Promise<void> {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['matches', tournamentId] }),
      queryClient.invalidateQueries({ queryKey: ['standings', tournamentId] }),
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] }),
      queryClient.invalidateQueries({ queryKey: ['player-stats', tournamentId] }),
    ])
  }

  // Pick a sensible default tab when tournament has no group stage
  const effectiveTab = (activeTab === 'grupos' && !isGroupStage) ? 'bracket' : activeTab

  const hasTeams = matches.some(m => m.team1 || m.team2)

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
          {canEditResults && eligibleMatchCount > 0 && (
            <div className="flex flex-col items-end gap-1">
              <button
                onClick={() => syncAllStatsMutation.mutate()}
                disabled={syncAllStatsMutation.isPending}
                title={`Sincronizar extended stats de ${eligibleMatchCount} partida${eligibleMatchCount !== 1 ? 's' : ''} con FACEIT`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 border border-slate-600 hover:border-brand-500 text-slate-300 hover:text-white transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {syncAllStatsMutation.isPending ? (
                  <>
                    <svg className="animate-spin h-3 w-3" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                    </svg>
                    Sincronizando…
                  </>
                ) : (
                  <>⚡ Sync stats ({eligibleMatchCount})</>
                )}
              </button>
              {syncResult && (
                <span className="text-[10px] text-right leading-snug flex flex-col items-end gap-0.5">
                  <span>
                    {syncResult.advanced > 0 && <span className="text-emerald-400">⚡ {syncResult.advanced} advanced</span>}
                    {syncResult.basicOnly > 0 && <span className="text-slate-400">{syncResult.advanced > 0 ? ' · ' : ''}{syncResult.basicOnly} básicas</span>}
                    {syncResult.alreadyAdvanced > 0 && <span className="text-slate-500"> · {syncResult.alreadyAdvanced} ya OK</span>}
                  </span>
                  {syncResult.basicOnly > 0 && (
                    <span className="text-yellow-600/80">↻ {syncResult.basicOnly} pend. — esperá unos min</span>
                  )}
                </span>
              )}
              {syncAllStatsMutation.isError && (
                <span className="text-[10px] text-red-400">Error al sincronizar</span>
              )}
            </div>
          )}
          {canEditResults && (tournament?.hubQueueIds?.length ?? 0) > 0 && (
            <HubSyncButton tournamentId={tournamentId!} />
          )}
          {user?.isAdmin && !isCompleted && (
            <CloseTournamentButton
              tournamentId={tournamentId!}
              winnerName={finalMatch?.winnerId
                ? (finalMatch.winnerId === finalMatch.team1Id
                  ? (finalMatch.team1 ? (finalMatch.team1.name ?? `Team ${finalMatch.team1.teamNumber}`) : null)
                  : (finalMatch.team2 ? (finalMatch.team2.name ?? `Team ${finalMatch.team2.teamNumber}`) : null))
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
        {hasTeams && (
          <button
            onClick={() => setActiveTab('equipos')}
            className={`px-5 py-2 text-sm font-medium transition-colors ${
              effectiveTab === 'equipos'
                ? 'text-brand-400 border-b-2 border-brand-500'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Equipos
          </button>
        )}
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
              m => (m.team1Id != null && zoneTeamIds.has(m.team1Id)) || (m.team2Id != null && zoneTeamIds.has(m.team2Id))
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
                            <th className="text-center pb-2 hidden xs:table-cell">PJ</th>
                            <th className="text-center pb-2">PG</th>
                            <th className="text-center pb-2 hidden xs:table-cell">PP</th>
                            <th className="text-center pb-2 hidden xs:table-cell">DIFF</th>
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
                                    <TeamMembersTooltip row={row} />
                                  </div>
                                </td>
                                <td className="text-center text-slate-400 hidden xs:table-cell">{row.played}</td>
                                <td className="text-center text-green-400">{row.won}</td>
                                <td className="text-center text-red-400 hidden xs:table-cell">{row.lost}</td>
                                <td className={`text-center font-medium hidden xs:table-cell ${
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
                          isAdmin={canEditResults}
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
          ) : isDoubleElim ? (
            /* ── Double Elimination view ── */
            <div className="space-y-4">
              {/* UB / LB tab switcher */}
              <div className="flex gap-1 bg-slate-800/50 rounded-lg p-1 w-fit">
                <button
                  onClick={() => setDeBracketTab('upper')}
                  className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
                    deBracketTab === 'upper'
                      ? 'bg-brand-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Upper Bracket
                </button>
                <button
                  onClick={() => setDeBracketTab('lower')}
                  className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
                    deBracketTab === 'lower'
                      ? 'bg-brand-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Lower Bracket
                </button>
              </div>

              {deBracketTab === 'upper' && (
                <DEBracketTree
                  matches={matches.filter(m => m.phase === 'UPPER')}
                  phase="UPPER"
                  isAdmin={canEditResults}
                  onSaved={invalidateAll}
                />
              )}

              {deBracketTab === 'lower' && (
                <div className="space-y-8">
                  <DEBracketTree
                    matches={matches.filter(m => m.phase === 'LOWER')}
                    phase="LOWER"
                    isAdmin={canEditResults}
                    onSaved={invalidateAll}
                  />

                  {/* Grand Final section */}
                  {matches.filter(m => m.phase === 'GRAND_FINAL').length > 0 && (
                    <div className="space-y-3">
                      <div className="flex items-center gap-3">
                        <div className="h-px flex-1 bg-yellow-700/40" />
                        <span className="text-sm font-bold text-yellow-400 uppercase tracking-widest">
                          Gran Final
                        </span>
                        <div className="h-px flex-1 bg-yellow-700/40" />
                      </div>
                      <div className="flex justify-center">
                        {matches.filter(m => m.phase === 'GRAND_FINAL').map(m => (
                          <div
                            key={m.id}
                            style={{ width: CARD_W + 40, height: CARD_H + 24 }}
                            className="rounded-xl border-2 border-yellow-600/60 bg-yellow-950/20 p-2 shadow-lg shadow-yellow-900/20"
                          >
                            <BracketMatchCard
                              match={m}
                              isAdmin={canEditResults}
                              onSaved={invalidateAll}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* Visual bracket tree — click any card to enter result (admin/moderator) */
            <BracketTree matches={playoffMatches} isAdmin={canEditResults} onSaved={invalidateAll} />
          )}
        </div>
      )}

      {/* ── Stats tab ───────────────────────────────────────────────────────── */}
      {effectiveTab === 'stats' && (
        <DraftPlayerStatsTable stats={playerStats} />
      )}

      {/* ── Equipos tab ─────────────────────────────────────────────────────── */}
      {effectiveTab === 'equipos' && (
        <TeamsTab tournamentId={tournamentId!} />
      )}
    </div>
  )
}
