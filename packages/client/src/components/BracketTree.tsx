import { useState, useCallback } from 'react'
import { SingleEliminationBracket, SVGViewer } from '@g-loot/react-tournament-brackets'
import { useMutation } from '@tanstack/react-query'
import { api } from '../lib/api'
import type { Match } from '@drxft/shared'

// ── Theme ──────────────────────────────────────────────────────────────────────

const DARK_THEME = {
  textColor: { main: '#cbd5e1', highlighted: '#f1f5f9', dark: '#475569' },
  matchBackground: { wonColor: '#0f172a', lostColor: '#0f172a' },
  score: {
    background: { wonColor: '#14532d', lostColor: '#1e293b' },
    text: { highlightedWonColor: '#86efac', highlightedLostColor: '#64748b' },
  },
  border: { color: '#1e293b', highlightedColor: '#6366f1' },
  roundHeader: { backgroundColor: '#0f172a', fontColor: '#475569' },
  connectorColor: '#1e293b',
  connectorColorHighlight: '#6366f1',
  svgBackground: '#060e1a',
}

// ── Label helpers ─────────────────────────────────────────────────────────────

function getRoundLabel(round: number, totalRounds: number): string {
  const fromEnd = totalRounds - round
  if (fromEnd === 0) return 'Final'
  if (fromEnd === 1) return 'Semifinal'
  if (fromEnd === 2) return 'Cuartos'
  return `Ronda ${round}`
}

// ── Transform matches → library format ───────────────────────────────────────

function buildBracketData(matches: Match[]) {
  const byRound = new Map<number, Match[]>()
  for (const m of matches) {
    const r = m.bracketRound ?? 1
    if (!byRound.has(r)) byRound.set(r, [])
    byRound.get(r)!.push(m)
  }

  const rounds = [...byRound.entries()]
    .sort(([a], [b]) => a - b)
    .map(([round, ms]) => ({
      round,
      matches: [...ms].sort((a, b) => a.matchOrder - b.matchOrder),
    }))

  const result: any[] = []

  for (let ri = 0; ri < rounds.length; ri++) {
    const { round, matches: rms } = rounds[ri]
    const nextRound = rounds[ri + 1]

    for (let mi = 0; mi < rms.length; mi++) {
      const m = rms[mi]
      const isBye = m.team1Id === m.team2Id

      const nextMatchId = nextRound
        ? (nextRound.matches[Math.floor(mi / 2)]?.id ?? null)
        : null

      const isBO1 = m.format === 'BO1'
      const hasResults = m.mapResults.length > 0
      const mapsWon1 = m.mapResults.filter(r => r.rounds1 > r.rounds2).length
      const mapsWon2 = m.mapResults.filter(r => r.rounds2 > r.rounds1).length

      const score1 = hasResults
        ? (isBO1 ? String(m.mapResults[0]?.rounds1 ?? '') : String(mapsWon1))
        : undefined
      const score2 = hasResults
        ? (isBO1 ? String(m.mapResults[0]?.rounds2 ?? '') : String(mapsWon2))
        : undefined

      const name1 = m.team1.name ?? `Team ${m.team1.teamNumber}`
      const name2 = isBye ? 'BYE' : (m.team2.name ?? `Team ${m.team2.teamNumber}`)

      result.push({
        id: m.id,
        nextMatchId,
        tournamentRoundText: getRoundLabel(round, rounds.length),
        state: m.status === 'COMPLETED' ? 'DONE' : 'NO_PARTY',
        // Store original match for admin use
        _match: m,
        participants: [
          {
            id: m.team1Id,
            name: name1,
            resultText: isBye ? 'Avanza' : score1,
            isWinner: m.winnerId === m.team1Id,
            status: isBye ? 'WALK_OVER' : (m.status === 'COMPLETED' ? 'PLAYED' : null),
          },
          {
            id: isBye ? `bye-${m.id}` : m.team2Id,
            name: name2,
            resultText: isBye ? '' : score2,
            isWinner: false,
            status: isBye ? 'NO_SHOW' : (m.status === 'COMPLETED' ? 'PLAYED' : null),
          },
        ],
      })
    }
  }

  return result
}

// ── BracketTree ───────────────────────────────────────────────────────────────

interface BracketTreeProps {
  matches: Match[]
  isAdmin: boolean
  onResultSaved: () => void
}

export function BracketTree({ matches, isAdmin, onResultSaved }: BracketTreeProps) {
  const [selectedMatch, setSelectedMatch] = useState<Match | null>(null)

  // Only matches with bracketRound set and relevant phases
  const treeMatches = matches.filter(
    m => m.bracketRound != null &&
      ['ELIMINATION', 'SEMI_FINAL', 'FINAL'].includes(m.phase)
  )
  if (!treeMatches.length) return null

  const bracketData = buildBracketData(treeMatches)

  // Size calculation
  const byRound = new Map<number, number>()
  for (const m of treeMatches) {
    const r = m.bracketRound!
    byRound.set(r, (byRound.get(r) ?? 0) + 1)
  }
  const totalRounds = byRound.size
  const maxMatchesInRound = Math.max(...byRound.values())
  const svgWidth  = Math.max(600, totalRounds * 240)
  const svgHeight = Math.max(300, maxMatchesInRound * 92 + 80)

  // Custom match node using closure to pass isAdmin + setSelectedMatch
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const MatchNode = useCallback(({ match }: { match: any }) => {
    const [top, bottom] = match.participants || []
    const isDone = match.state === 'DONE'

    return (
      <div
        className="flex flex-col rounded overflow-hidden text-[11px] select-none cursor-default"
        style={{ width: 192, background: '#0f172a', border: '1px solid #1e293b' }}
      >
        {/* Round label */}
        <div className="px-2 py-0.5 text-[9px] text-slate-600 uppercase tracking-wider bg-slate-900/60 border-b border-slate-800">
          {match.tournamentRoundText}
        </div>

        {/* Team rows */}
        {[top, bottom].map((party: any, i: number) => {
          if (!party) return null
          const isByeRow = party.name === 'BYE'
          const isWinner = party.isWinner

          return (
            <div
              key={i}
              className={`flex items-center gap-1.5 px-2 py-1.5 ${
                i === 0 ? 'border-b border-slate-800/60' : ''
              } ${isWinner ? 'bg-green-950/30' : ''}`}
            >
              <span
                className={`flex-1 truncate font-medium leading-tight ${
                  isByeRow
                    ? 'text-slate-700 italic text-[10px]'
                    : isWinner
                      ? 'text-green-300'
                      : 'text-slate-300'
                }`}
                title={party.name}
              >
                {party.name}
              </span>
              {party.resultText != null && party.resultText !== '' && !isByeRow && (
                <span
                  className={`font-bold tabular-nums shrink-0 ${
                    isWinner ? 'text-green-400' : isDone ? 'text-slate-500' : 'text-slate-400'
                  }`}
                >
                  {party.resultText}
                </span>
              )}
              {isByeRow && (
                <span className="text-[9px] text-slate-700">bye</span>
              )}
            </div>
          )
        })}

        {/* Admin edit button */}
        {isAdmin && !isDone && match._match && (
          <button
            onClick={(e) => { e.stopPropagation(); setSelectedMatch(match._match) }}
            className="text-[9px] text-slate-600 hover:text-brand-400 hover:bg-slate-800 py-0.5 text-center transition-colors border-t border-slate-800"
          >
            + cargar resultado
          </button>
        )}
        {isAdmin && isDone && match._match && (
          <button
            onClick={(e) => { e.stopPropagation(); setSelectedMatch(match._match) }}
            className="text-[9px] text-slate-700 hover:text-slate-400 hover:bg-slate-800/50 py-0.5 text-center transition-colors border-t border-slate-800"
          >
            editar
          </button>
        )}
      </div>
    )
  }, [isAdmin]) // eslint-disable-line

  return (
    <>
      <div className="w-full overflow-x-auto rounded-xl border border-slate-800 bg-[#060e1a]">
        <SingleEliminationBracket
          matches={bracketData}
          matchComponent={MatchNode as any}
          theme={DARK_THEME}
          options={{
            style: {
              roundHeader: { backgroundColor: '#0a1628', fontColor: '#475569' },
              connectorColor: '#1e293b',
              connectorColorHighlight: '#6366f1',
            },
          }}
          svgWrapper={({ children, ...props }: any) => (
            <SVGViewer
              width={svgWidth}
              height={svgHeight}
              SVGBackground="#060e1a"
              background="#060e1a"
              {...props}
            >
              {children}
            </SVGViewer>
          )}
        />
      </div>

      {/* Result entry modal */}
      {selectedMatch && (
        <ResultModal
          match={selectedMatch}
          onClose={() => setSelectedMatch(null)}
          onSaved={() => { setSelectedMatch(null); onResultSaved() }}
        />
      )}
    </>
  )
}

// ── Result Modal ──────────────────────────────────────────────────────────────

function ResultModal({
  match,
  onClose,
  onSaved,
}: {
  match: Match
  onClose: () => void
  onSaved: () => void
}) {
  const mapsCount = { BO1: 1, BO3: 3, BO5: 5 }[match.format]
  const [inputMode, setInputMode] = useState<'faceit' | 'manual'>('faceit')
  const [faceitUrl, setFaceitUrl] = useState(
    match.faceitMatchId ? `https://www.faceit.com/en/cs2/room/${match.faceitMatchId}` : ''
  )
  const [mapInputs, setMapInputs] = useState(
    Array.from({ length: mapsCount }, (_, i) => {
      const r = match.mapResults.find(m => m.mapNumber === i + 1)
      return r ? { rounds1: r.rounds1, rounds2: r.rounds2 } : { rounds1: 0, rounds2: 0 }
    })
  )

  const team1Label = match.team1.name ?? `Team ${match.team1.teamNumber}`
  const team2Label = match.team2.name ?? `Team ${match.team2.teamNumber}`

  const faceitMutation = useMutation({
    mutationFn: () => api.post(`/matches/${match.id}/faceit-result`, { faceitMatchUrl: faceitUrl }),
    onSuccess: () => { setFaceitUrl(''); onSaved() },
  })
  const manualMutation = useMutation({
    mutationFn: () => api.put(`/matches/${match.id}/result`, {
      mapResults: mapInputs.map((m, i) => ({ mapNumber: i + 1, ...m })),
    }),
    onSuccess: onSaved,
  })

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="card max-w-sm w-full space-y-4 border-slate-700 shadow-2xl">
        <div className="flex items-center justify-between">
          <div>
            <p className="font-semibold text-slate-100 text-sm">{team1Label} vs {team2Label}</p>
            <p className="text-xs text-slate-500 mt-0.5">{match.format}</p>
          </div>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-300 text-lg leading-none">✕</button>
        </div>

        {/* Mode toggle */}
        <div className="flex rounded overflow-hidden border border-slate-700 text-xs">
          <button
            onClick={() => setInputMode('faceit')}
            className={`flex-1 py-1.5 transition-colors ${inputMode === 'faceit' ? 'bg-orange-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}
          >
            FACEIT
          </button>
          <button
            onClick={() => setInputMode('manual')}
            className={`flex-1 py-1.5 transition-colors ${inputMode === 'manual' ? 'bg-slate-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}
          >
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
              <p className="text-red-400 text-xs">
                {(faceitMutation.error as any)?.response?.data?.error ?? 'Error al importar'}
              </p>
            )}
            <div className="flex gap-2">
              <button
                onClick={() => faceitMutation.mutate()}
                disabled={faceitMutation.isPending || !faceitUrl.trim()}
                className="btn-primary text-xs flex-1"
              >
                {faceitMutation.isPending ? 'Importando...' : 'Importar de FACEIT'}
              </button>
              <button onClick={onClose} className="btn-secondary text-xs">Cancelar</button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-1 text-[10px] text-slate-500 text-center mb-1">
              <span className="text-right pr-2 truncate">{team1Label}</span>
              <span></span>
              <span className="text-left pl-2 truncate">{team2Label}</span>
            </div>
            {mapInputs.map((map, i) => (
              <div key={i} className="flex items-center gap-2 text-xs">
                <input
                  type="number" min={0} max={30} value={map.rounds1}
                  onChange={e => setMapInputs(p => p.map((m, j) => j === i ? { ...m, rounds1: +e.target.value } : m))}
                  className="input w-14 text-center text-xs py-1"
                />
                <span className="text-slate-600 flex-1 text-center text-[10px]">
                  {mapsCount > 1 ? `M${i + 1}` : 'Rondas'}
                </span>
                <input
                  type="number" min={0} max={30} value={map.rounds2}
                  onChange={e => setMapInputs(p => p.map((m, j) => j === i ? { ...m, rounds2: +e.target.value } : m))}
                  className="input w-14 text-center text-xs py-1"
                />
              </div>
            ))}
            {manualMutation.isError && (
              <p className="text-red-400 text-xs">Error al guardar. Intentá de nuevo.</p>
            )}
            <div className="flex gap-2">
              <button
                onClick={() => manualMutation.mutate()}
                disabled={manualMutation.isPending}
                className="btn-primary text-xs flex-1"
              >
                {manualMutation.isPending ? '...' : 'Guardar resultado'}
              </button>
              <button onClick={onClose} className="btn-secondary text-xs">Cancelar</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
