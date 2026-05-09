import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, useEffect, useRef } from 'react'
import { api } from '../lib/api'
import { MatchResultModal } from './MatchResultModal'
import type { SwissStandings, Match } from '@drxft/shared'

interface Props {
  tournamentId: string
  isAdmin: boolean
}

// ── Types ─────────────────────────────────────────────────────────────────────

type FaceitMeta = { faceitTeamId: string | null; faceitTeamAvatar: string | null }
type TeamMeta   = Record<string, FaceitMeta>

type TeamRec = {
  teamId: string; name: string | null; teamNumber: number
  wins: number; losses: number
  status: 'ONGOING' | 'ADVANCED' | 'ELIMINATED'
}

// ── Main component ────────────────────────────────────────────────────────────

export function SwissBracketView({ tournamentId, isAdmin }: Props) {
  const queryClient = useQueryClient()

  const { data: swiss, isLoading } = useQuery<SwissStandings>({
    queryKey: ['swiss-standings', tournamentId],
    queryFn:  () => api.get(`/tournaments/${tournamentId}/swiss-standings`).then(r => r.data),
    refetchInterval: 15_000,
  })

  if (isLoading) return <div className="animate-pulse card h-64" />
  if (!swiss)   return null

  const { currentRound, winsToAdvance, lossesToEliminate, buckets, matches, teamMeta = {} } = swiss

  // Derive live W:L records from all match results
  const teamRecordMap = new Map<string, TeamRec>()
  for (const m of matches) {
    for (const side of [{ id: m.team1Id, info: m.team1 }, { id: m.team2Id, info: m.team2 }] as const) {
      if (!teamRecordMap.has(side.id))
        teamRecordMap.set(side.id, { teamId: side.id, name: side.info.name, teamNumber: side.info.teamNumber, wins: 0, losses: 0, status: 'ONGOING' })
    }
    if (m.status === 'COMPLETED' && m.winnerId) {
      const loserId = m.winnerId === m.team1Id ? m.team2Id : m.team1Id
      teamRecordMap.get(m.winnerId)!.wins++
      teamRecordMap.get(loserId)!.losses++
    }
  }
  // Seed teams that haven't played yet
  for (const b of buckets) {
    for (const t of b.teams)
      if (!teamRecordMap.has(t.teamId))
        teamRecordMap.set(t.teamId, { teamId: t.teamId, name: t.name, teamNumber: t.teamNumber, wins: 0, losses: 0, status: 'ONGOING' })
  }
  // Apply terminal status
  for (const rec of teamRecordMap.values()) {
    if      (rec.wins   >= winsToAdvance)    rec.status = 'ADVANCED'
    else if (rec.losses >= lossesToEliminate) rec.status = 'ELIMINATED'
    else                                       rec.status = 'ONGOING'
  }

  const allTeamRecs = [...teamRecordMap.values()]
  const advanced    = allTeamRecs.filter(t => t.status === 'ADVANCED')
  const eliminated  = allTeamRecs.filter(t => t.status === 'ELIMINATED')
  const ongoing     = allTeamRecs.filter(t => t.status === 'ONGOING')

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

      {/* Summary bar */}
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

      {/* Swiss bracket grid — each cell shows the matches played from that W:L */}
      <div className="overflow-x-auto pb-2">
        <div
          className="grid gap-2.5"
          style={{
            gridTemplateColumns: `repeat(${cols}, minmax(180px, 1fr))`,
            gridTemplateRows:    `repeat(${rows}, auto)`,
          }}
        >
          {Array.from({ length: rows }, (_, l) =>
            Array.from({ length: cols }, (_, w) => {
              const isStartCell     = w === 0 && l === 0
              const isAdvancedCol   = w === winsToAdvance
              const isEliminatedRow = l === lossesToEliminate

              // Trim impossible cells (can't reach w+l > rounds played)
              if (w + l > winsToAdvance + lossesToEliminate - 1) return null
              if (w + l === 0 && !isStartCell)                   return null

              const cellMatches = getCellMatches(w, l, matches)
              // Teams currently at this record with no scheduled match yet
              const matchedTeamIds = new Set(cellMatches.flatMap(m => [m.team1Id, m.team2Id]))
              const waitingTeams   = allTeamRecs.filter(t => t.wins === w && t.losses === l && !matchedTeamIds.has(t.teamId))

              if (!isStartCell && cellMatches.length === 0 && waitingTeams.length === 0) return null

              return (
                <SwissCell
                  key={`${w}:${l}`}
                  wins={w}
                  losses={l}
                  cellMatches={cellMatches}
                  waitingTeams={waitingTeams}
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

      {/* Round detail — visible to all; result entry admin-only */}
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

// ── Helper: which matches were played when team1 had exactly W wins + L losses ─

function getCellMatches(targetW: number, targetL: number, allMatches: Match[]): Match[] {
  return allMatches.filter(m => {
    const prior = allMatches.filter(
      pm =>
        pm.status === 'COMPLETED' &&
        (pm.team1Id === m.team1Id || pm.team2Id === m.team1Id) &&
        (pm.swissRound ?? 0) < (m.swissRound ?? 0),
    )
    const w1 = prior.filter(pm => pm.winnerId === m.team1Id).length
    const l1 = prior.length - w1
    return w1 === targetW && l1 === targetL
  })
}

// ── Team avatar + name, tiny variant ─────────────────────────────────────────

function TeamMini({
  teamId, name, teamNumber, won, lost, teamMeta, flip = false,
}: {
  teamId: string; name: string | null; teamNumber: number
  won: boolean; lost: boolean; teamMeta: TeamMeta; flip?: boolean
}) {
  const meta    = teamMeta[teamId]
  const avatar  = meta?.faceitTeamAvatar
  const href    = meta?.faceitTeamId ? `https://www.faceit.com/en/teams/${meta.faceitTeamId}` : undefined
  const label   = name ?? `Team ${teamNumber}`
  const initials = label.slice(0, 2).toUpperCase()

  const textCls = won  ? 'text-green-400 font-bold'
    : lost ? 'text-red-400/70'
    : 'text-slate-300 font-semibold'

  const avatarRing = won  ? 'ring-1 ring-green-500/60'
    : lost ? 'ring-1 ring-red-500/60 opacity-50'
    : 'ring-1 ring-slate-600/40'

  const content = (
    <div className={`flex items-center gap-1.5 min-w-0 ${flip ? 'flex-row-reverse' : ''}`}>
      {/* Avatar */}
      {avatar
        ? <img src={avatar} alt={label}
            className={`w-6 h-6 rounded-full shrink-0 object-cover ${avatarRing}`} />
        : <div className={`w-6 h-6 rounded-full bg-slate-700 flex items-center justify-center text-[8px] font-black text-slate-400 shrink-0 ${avatarRing}`}>
            {initials}
          </div>
      }
      <span className={`text-[11px] truncate ${textCls} ${href ? 'hover:underline underline-offset-2 cursor-pointer' : ''}`}>
        {label}
      </span>
    </div>
  )

  if (href)
    return <a href={href} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1">{content}</a>
  return <div className="min-w-0 flex-1">{content}</div>
}

// ── Match card inside a cell ──────────────────────────────────────────────────

function MatchCard({ match, teamMeta }: { match: Match; teamMeta: TeamMeta }) {
  const isCompleted = match.status === 'COMPLETED'
  const isBO1       = match.format === 'BO1'
  const t1Won = isCompleted && match.winnerId === match.team1Id
  const t2Won = isCompleted && match.winnerId === match.team2Id

  const score = isCompleted && match.mapResults.length > 0
    ? isBO1
      ? `${match.mapResults[0].rounds1}–${match.mapResults[0].rounds2}`
      : `${match.mapResults.filter(r => r.rounds1 > r.rounds2).length}–${match.mapResults.filter(r => r.rounds2 > r.rounds1).length}`
    : null

  const faceitUrl = match.faceitMatchId
    ? `https://www.faceit.com/en/cs2/room/${match.faceitMatchId}`
    : null

  return (
    <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg border border-slate-700/20 bg-slate-800/20">
      <AvatarOnly teamId={match.team1Id} name={match.team1?.name ?? null} teamNumber={match.team1?.teamNumber ?? 0}
        won={t1Won} lost={isCompleted && !t1Won} teamMeta={teamMeta} />

      <span className="flex-1 text-center text-[10px] font-mono font-bold text-slate-500 tabular-nums">
        {score ?? 'vs'}
      </span>

      <AvatarOnly teamId={match.team2Id} name={match.team2?.name ?? null} teamNumber={match.team2?.teamNumber ?? 0}
        won={t2Won} lost={isCompleted && !t2Won} teamMeta={teamMeta} />

      {faceitUrl && (
        <a href={faceitUrl} target="_blank" rel="noopener noreferrer"
          title="Ver partida en FACEIT"
          className="shrink-0 ml-0.5 text-slate-600 hover:text-orange-400 transition-colors"
        >
          <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
            <polyline points="15 3 21 3 21 9" />
            <line x1="10" y1="14" x2="21" y2="3" />
          </svg>
        </a>
      )}
    </div>
  )
}

// ── Avatar-only chip (used inside cells) ─────────────────────────────────────

function AvatarOnly({
  teamId, name, teamNumber, won, lost, teamMeta,
}: {
  teamId: string; name: string | null; teamNumber: number
  won: boolean; lost: boolean; teamMeta: TeamMeta
}) {
  const meta    = teamMeta[teamId]
  const avatar  = meta?.faceitTeamAvatar
  const label   = name ?? `Team ${teamNumber}`
  const initials = label.slice(0, 2).toUpperCase()

  const ringCls = won  ? 'ring-2 ring-green-500/70'
    : lost ? 'ring-1 ring-red-500/60 opacity-50'
    : 'ring-1 ring-slate-600/40'

  const inner = avatar
    ? <img src={avatar} alt={label} title={label}
        className={`w-7 h-7 rounded-full object-cover shrink-0 ${ringCls}`} />
    : <div title={label}
        className={`w-7 h-7 rounded-full bg-slate-700 flex items-center justify-center text-[9px] font-black text-slate-400 shrink-0 ${ringCls}`}>
        {initials}
      </div>

  const href = meta?.faceitTeamId ? `https://www.faceit.com/en/teams/${meta.faceitTeamId}` : undefined
  if (href)
    return <a href={href} target="_blank" rel="noopener noreferrer">{inner}</a>
  return inner
}

// ── Cell ──────────────────────────────────────────────────────────────────────

function SwissCell({
  wins, losses, cellMatches, waitingTeams,
  isAdvanced, isEliminated, teamMeta, style,
}: {
  wins: number; losses: number
  cellMatches: Match[]; waitingTeams: TeamRec[]
  isAdvanced: boolean; isEliminated: boolean
  teamMeta: TeamMeta; style: React.CSSProperties
}) {
  const label = `${wins}:${losses}`

  const borderCls = isAdvanced
    ? 'border-green-500/50 bg-green-950/40 dark:bg-green-950/50'
    : isEliminated
      ? 'border-red-700/50 bg-red-950/30 dark:bg-red-950/40'
      : 'border-slate-700/40 bg-slate-900/40 dark:bg-slate-900/60'

  const labelCls = isAdvanced
    ? 'text-green-400'
    : isEliminated
      ? 'text-red-400'
      : 'text-slate-400'

  const badgeCls = isAdvanced
    ? 'text-[9px] font-black uppercase tracking-widest text-green-400 bg-green-500/15 border border-green-500/30 px-1.5 py-0.5 rounded-full'
    : isEliminated
      ? 'text-[9px] font-black uppercase tracking-widest text-red-400 bg-red-500/10 border border-red-500/25 px-1.5 py-0.5 rounded-full'
      : ''

  return (
    <div className={`rounded-xl border p-2.5 ${borderCls}`} style={style}>
      {/* Header */}
      <div className="flex items-center justify-between mb-2">
        <span className={`text-base font-black tabular-nums leading-none ${labelCls}`}>{label}</span>
        {isAdvanced   && <span className={badgeCls}>Avanzado</span>}
        {isEliminated && <span className={badgeCls}>Eliminado</span>}
      </div>

      {/* Match cards */}
      <div className="space-y-1">
        {cellMatches.map(m => (
          <MatchCard key={m.id} match={m} teamMeta={teamMeta} />
        ))}

        {/* Teams waiting for their next match (between rounds) */}
        {waitingTeams.map(t => (
          <div key={t.teamId} className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg border border-slate-700/20 border-dashed opacity-60">
            <TeamMini
              teamId={t.teamId} name={t.name} teamNumber={t.teamNumber}
              won={false} lost={false} teamMeta={teamMeta}
            />
            <span className="text-[10px] text-slate-600 ml-auto shrink-0">pendiente</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Round list (accordion, visible to all) ────────────────────────────────────

function RoundList({ matches, matchesByRound, tournamentId, isAdmin, teamMeta, onSaved }: {
  matches: Match[]; matchesByRound: Map<number, Match[]>
  tournamentId: string; isAdmin: boolean
  teamMeta: TeamMeta; onSaved: () => void
}) {
  const queryClient = useQueryClient()

  const rounds = [...matchesByRound.keys()].sort((a, b) => a - b)

  // Active round = first round with at least one non-COMPLETED match; fallback to last round
  const activeRound = rounds.find(r =>
    (matchesByRound.get(r) ?? []).some(m => m.status !== 'COMPLETED')
  ) ?? (rounds.length > 0 ? rounds[rounds.length - 1] : null)

  const [openRound, setOpenRound] = useState<number | null>(activeRound)

  // When the active round advances (a round just completed), auto-switch
  const prevActiveRef = useRef(activeRound)
  useEffect(() => {
    if (activeRound !== prevActiveRef.current) {
      prevActiveRef.current = activeRound
      setOpenRound(activeRound)
    }
  }, [activeRound])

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
                <span className="text-[11px] text-slate-500">{done}/{rMatches.length} resultados</span>
                <span className={`text-slate-400 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}>▾</span>
              </div>
            </button>

            {isOpen && (
              <div className="divide-y divide-slate-800/60">
                {rMatches.map(m => (
                  <RoundMatchRow
                    key={m.id}
                    match={m}
                    isAdmin={isAdmin}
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

// ── Match row inside the round accordion ─────────────────────────────────────

function RoundMatchRow({ match, isAdmin, teamMeta, onSaved }: {
  match: Match; isAdmin: boolean; teamMeta: TeamMeta; onSaved: () => void
}) {
  const [modalOpen, setModalOpen] = useState(false)

  const isCompleted = match.status === 'COMPLETED'
  const isBO1       = match.format === 'BO1'
  const t1Won = isCompleted && match.winnerId === match.team1Id
  const t2Won = isCompleted && match.winnerId === match.team2Id

  const score = isCompleted && match.mapResults.length > 0
    ? isBO1
      ? `${match.mapResults[0].rounds1}–${match.mapResults[0].rounds2}`
      : `${match.mapResults.filter(r => r.rounds1 > r.rounds2).length}–${match.mapResults.filter(r => r.rounds2 > r.rounds1).length}`
    : null

  return (
    <div className="px-4 py-3 flex items-center gap-3">
      {/* Team 1 */}
      <div className="flex-1 min-w-0">
        <TeamCard
          teamId={match.team1Id} name={match.team1?.name ?? null}
          teamNumber={match.team1?.teamNumber ?? 0}
          won={t1Won} lost={isCompleted && !t1Won} teamMeta={teamMeta}
        />
      </div>

      {/* Score / action button */}
      <div className="shrink-0 w-20 flex flex-col items-center gap-1">
        {score
          ? <span className="text-sm font-black tabular-nums text-slate-200">{score}</span>
          : <span className="text-[10px] font-bold text-slate-500 bg-slate-800 border border-slate-700 px-1.5 py-0.5 rounded">
              {match.format}
            </span>
        }
        {isAdmin && (
          <button
            onClick={() => setModalOpen(true)}
            className={[
              'text-[10px] font-semibold transition-colors',
              isCompleted ? 'text-slate-600 hover:text-slate-400' : 'text-brand-500 hover:text-brand-300',
            ].join(' ')}
          >
            {isCompleted ? 'Editar' : 'Resultado'}
          </button>
        )}
      </div>

      {/* Team 2 */}
      <div className="flex-1 min-w-0 flex justify-end">
        <div className="w-full max-w-[160px]">
          <TeamCard
            teamId={match.team2Id} name={match.team2?.name ?? null}
            teamNumber={match.team2?.teamNumber ?? 0}
            won={t2Won} lost={isCompleted && !t2Won} teamMeta={teamMeta} flip
          />
        </div>
      </div>

      {modalOpen && (
        <MatchResultModal
          match={match}
          onClose={() => setModalOpen(false)}
          onSaved={() => { setModalOpen(false); onSaved() }}
        />
      )}
    </div>
  )
}

// ── Larger team card for the round list rows ──────────────────────────────────

function TeamCard({
  teamId, name, teamNumber, won, lost, teamMeta, flip = false,
}: {
  teamId: string; name: string | null; teamNumber: number
  won: boolean; lost: boolean; teamMeta: TeamMeta; flip?: boolean
}) {
  const meta    = teamMeta[teamId]
  const avatar  = meta?.faceitTeamAvatar
  const href    = meta?.faceitTeamId ? `https://www.faceit.com/en/teams/${meta.faceitTeamId}` : undefined
  const label   = name ?? `Team ${teamNumber}`
  const initials = label.slice(0, 2).toUpperCase()

  const textCls = won  ? 'text-green-400 font-bold'
    : lost ? 'text-red-400/70'
    : 'text-slate-200 font-semibold'

  const ringCls = won  ? 'ring-1 ring-green-500/50'
    : lost ? 'ring-1 ring-red-500/60 opacity-50'
    : 'ring-1 ring-slate-600/30'

  const inner = (
    <div className={`flex items-center gap-2 min-w-0 ${flip ? 'flex-row-reverse' : ''}`}>
      {avatar
        ? <img src={avatar} alt={label} className={`w-7 h-7 rounded-full shrink-0 object-cover ${ringCls}`} />
        : <div className={`w-7 h-7 rounded-full bg-slate-700 flex items-center justify-center text-[9px] font-black text-slate-400 shrink-0 ${ringCls}`}>
            {initials}
          </div>
      }
      <span className={`text-sm truncate ${textCls} ${href ? 'hover:underline underline-offset-2' : ''}`}>{label}</span>
    </div>
  )

  if (href)
    return <a href={href} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 block">{inner}</a>
  return <div className="min-w-0 flex-1">{inner}</div>
}
