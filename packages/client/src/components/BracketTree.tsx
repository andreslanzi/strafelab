import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { api } from '../lib/api'
import type { Match } from '@drxft/shared'

// ── Layout constants ──────────────────────────────────────────────────────────
const MATCH_W    = 188
const MATCH_H    = 70
const COL_GAP    = 52
const COL_W      = MATCH_W + COL_GAP
const BASE_SLOT  = 120   // increased for more breathing room between first-round matches
const PAD_V      = 20
const PAD_H      = 16

// ── Helpers ───────────────────────────────────────────────────────────────────
function getRoundLabel(ri: number, total: number): string {
  const fromEnd = total - 1 - ri  // 0 = final, 1 = semi, 2 = quarters …
  if (fromEnd === 0) return 'Final'
  if (fromEnd === 1) return 'Semifinal'
  if (fromEnd === 2) return 'Cuartos'
  return `Ronda ${ri + 1}`
}

function getScores(m: Match) {
  if (!m.mapResults.length) return { s1: null, s2: null }
  const bo1 = m.format === 'BO1'
  return {
    s1: bo1
      ? String(m.mapResults[0]?.rounds1 ?? '')
      : String(m.mapResults.filter(r => r.rounds1 > r.rounds2).length),
    s2: bo1
      ? String(m.mapResults[0]?.rounds2 ?? '')
      : String(m.mapResults.filter(r => r.rounds2 > r.rounds1).length),
  }
}

// ── Placeholder card (future match) ──────────────────────────────────────────
function PlaceholderCard({ label }: { label: string }) {
  return (
    <div
      className="flex flex-col rounded overflow-hidden text-[11px] opacity-40
                 border border-dashed border-slate-300 dark:border-[#1e2d40]
                 bg-slate-100 dark:bg-[#080e1a]"
      style={{ width: MATCH_W }}
    >
      <div className="px-2 py-[3px] text-[9px] uppercase tracking-widest
                      border-b border-slate-200 dark:border-[#1e2d40]/50
                      text-slate-400 dark:text-slate-700">
        {label}
      </div>
      {[0, 1].map(i => (
        <div
          key={i}
          className={`flex items-center px-2 py-[6px] ${
            i === 0 ? 'border-b border-slate-200/60 dark:border-[#1e2d40]/40' : ''
          }`}
        >
          <span className="text-slate-400 dark:text-slate-700 text-[10px] italic">
            Por definir
          </span>
        </div>
      ))}
    </div>
  )
}

// ── Match Card ────────────────────────────────────────────────────────────────
function MatchCard({
  match,
  label,
  isAdmin,
  onEdit,
}: {
  match: Match
  label: string
  isAdmin: boolean
  onEdit: () => void
}) {
  const isBye = match.team1Id === match.team2Id
  const done  = match.status === 'COMPLETED'
  const { s1, s2 } = getScores(match)

  const n1 = match.team1.name ?? `Team ${match.team1.teamNumber}`
  const n2 = isBye ? 'BYE' : (match.team2.name ?? `Team ${match.team2.teamNumber}`)
  const w1 = match.winnerId === match.team1Id
  const w2 = !isBye && match.winnerId === match.team2Id

  // ── Bye: compact dashed card ──────────────────────────────────────────────
  if (isBye) {
    return (
      <div
        className="flex items-center px-2 gap-2 rounded text-[11px] opacity-50
                   border border-dashed
                   border-slate-200 dark:border-[#1e293b]
                   bg-slate-50 dark:bg-[#090f1c]"
        style={{ width: MATCH_W, height: 40 }}
      >
        <span className="flex-1 truncate font-medium text-green-600 dark:text-green-500">
          {n1}
        </span>
        <span className="text-[9px] text-slate-400 dark:text-slate-600">bye</span>
      </div>
    )
  }

  // ── Regular match ─────────────────────────────────────────────────────────
  return (
    <div
      className="flex flex-col rounded overflow-hidden text-[11px] select-none
                 border border-slate-200 dark:border-[#1e293b]
                 bg-white dark:bg-[#0f172a]"
      style={{ width: MATCH_W }}
    >
      {/* Round label */}
      <div className="px-2 py-[3px] text-[9px] uppercase tracking-widest
                      border-b border-slate-100 dark:border-slate-800
                      text-slate-400 dark:text-slate-600
                      bg-slate-50 dark:bg-slate-900/50">
        {label}
      </div>

      {/* Team rows */}
      {[
        { name: n1, score: s1, winner: w1 },
        { name: n2, score: s2, winner: w2 },
      ].map(({ name, score, winner }, i) => (
        <div
          key={i}
          className={[
            'flex items-center gap-1.5 px-2 py-[5px]',
            i === 0
              ? 'border-b border-slate-100 dark:border-slate-800/50'
              : '',
            winner
              ? 'bg-green-50 dark:bg-green-950/25'
              : '',
          ].join(' ')}
        >
          <span
            className={`flex-1 truncate font-medium ${
              winner
                ? 'text-green-600 dark:text-green-300'
                : 'text-slate-700 dark:text-slate-300'
            }`}
            title={name}
          >
            {name}
          </span>
          {score != null && score !== '' && (
            <span
              className={`tabular-nums font-bold shrink-0 ${
                winner
                  ? 'text-green-500 dark:text-green-400'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
            >
              {score}
            </span>
          )}
        </div>
      ))}

      {/* Admin button */}
      {isAdmin && (
        <button
          onClick={onEdit}
          className={[
            'text-[9px] py-[3px] text-center transition-colors',
            'border-t border-slate-100 dark:border-slate-800',
            done
              ? 'text-slate-400 dark:text-slate-700 hover:text-slate-600 dark:hover:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/40'
              : 'text-slate-500 dark:text-slate-600 hover:text-indigo-500 dark:hover:text-indigo-400 hover:bg-slate-50 dark:hover:bg-slate-800',
          ].join(' ')}
        >
          {done ? 'editar' : '+ cargar resultado'}
        </button>
      )}
    </div>
  )
}

// ── BracketTree ───────────────────────────────────────────────────────────────
interface BracketTreeProps {
  matches: Match[]
  isAdmin: boolean
  onResultSaved: () => void
  /** Which match phases to include. Default: single-elimination phases. */
  phases?: string[]
  /** Project placeholder rounds for future matches. Default: true. */
  projectFuture?: boolean
}

export function BracketTree({
  matches,
  isAdmin,
  onResultSaved,
  phases = ['ELIMINATION', 'SEMI_FINAL', 'FINAL'],
  projectFuture = true,
}: BracketTreeProps) {
  const [selected, setSelected] = useState<Match | null>(null)

  const treeMatches = matches.filter(
    m => m.bracketRound != null && phases.includes(m.phase),
  )
  if (!treeMatches.length) return null

  // ── Group by round, sort ──────────────────────────────────────────────────
  const byRound = new Map<number, Match[]>()
  for (const m of treeMatches) {
    const r = m.bracketRound!
    if (!byRound.has(r)) byRound.set(r, [])
    byRound.get(r)!.push(m)
  }
  const realRounds = [...byRound.entries()]
    .sort(([a], [b]) => a - b)
    .map(([rn, ms]) => ({
      rn,
      matches: [...ms].sort((a, b) => a.matchOrder - b.matchOrder),
    }))

  // ── Build full round list (with optional future placeholders) ─────────────
  const r1Count = realRounds[0]?.matches.length ?? 1
  const totalRounds = projectFuture
    ? (r1Count <= 1 ? 1 : Math.round(Math.log2(r1Count)) + 1)
    : realRounds.length

  interface RoundSlot {
    ri: number
    label: string
    matches: Array<Match | null>
  }

  const allRounds: RoundSlot[] = Array.from({ length: totalRounds }, (_, ri) => {
    const label = getRoundLabel(ri, totalRounds)
    const real  = realRounds[ri]
    if (real) {
      return { ri, label, matches: real.matches as Array<Match | null> }
    }
    // Future round — fill with null placeholders
    const expected = Math.max(1, Math.round(r1Count / Math.pow(2, ri)))
    return { ri, label, matches: Array.from({ length: expected }, () => null) }
  })

  // ── Canvas size ───────────────────────────────────────────────────────────
  const canvasH = r1Count * BASE_SLOT + PAD_V * 2
  const canvasW = PAD_H + (totalRounds - 1) * COL_W + MATCH_W + PAD_H

  // ── Connectors ────────────────────────────────────────────────────────────
  interface ConnGroup {
    key: string
    x0: number; midX: number; nextX: number
    cy0: number; cy1: number; cyP: number
    hasPair: boolean
  }

  const connectors: ConnGroup[] = []
  for (let ri = 0; ri < totalRounds - 1; ri++) {
    const slotH     = BASE_SLOT * Math.pow(2, ri)
    const nextSlotH = slotH * 2
    const x0        = PAD_H + ri * COL_W + MATCH_W
    const midX      = x0 + COL_GAP / 2
    const nextX     = PAD_H + (ri + 1) * COL_W
    const curCount  = allRounds[ri].matches.length
    const nextCount = allRounds[ri + 1].matches.length

    for (let pi = 0; pi < nextCount; pi++) {
      const i0 = pi * 2
      const i1 = pi * 2 + 1

      const cy0 = PAD_V + i0 * slotH + slotH / 2
      const cy1 = i1 < curCount ? PAD_V + i1 * slotH + slotH / 2 : cy0
      const cyP = PAD_V + pi * nextSlotH + nextSlotH / 2

      connectors.push({
        key: `${ri}-${pi}`,
        x0, midX, nextX,
        cy0, cy1, cyP,
        hasPair: i1 < curCount,
      })
    }
  }

  // ── Card positions ────────────────────────────────────────────────────────
  const cards = allRounds.flatMap(({ ri, label, matches: ms }) => {
    const slotH = BASE_SLOT * Math.pow(2, ri)
    const left  = PAD_H + ri * COL_W
    return ms.map((match, mi) => ({
      key:   match ? String(match.id) : `ph-${ri}-${mi}`,
      match,
      top:   PAD_V + mi * slotH + (slotH - MATCH_H) / 2,
      left,
      label,
    }))
  })

  return (
    <>
      <div className="w-full overflow-x-auto rounded-xl
                      border border-slate-200 dark:border-slate-800
                      bg-slate-50 dark:bg-[#060e1a]">
        <div style={{ position: 'relative', width: canvasW, height: canvasH }}>

          {/* SVG connectors — uses currentColor so Tailwind dark: works */}
          <svg
            className="text-slate-300 dark:text-[#1e3a5f]"
            style={{
              position: 'absolute', inset: 0,
              width: canvasW, height: canvasH,
              pointerEvents: 'none',
            }}
          >
            {connectors.map(c => (
              <g key={c.key} stroke="currentColor" strokeWidth={1.5} fill="none">
                <line x1={c.x0}   y1={c.cy0} x2={c.midX} y2={c.cy0} />
                {c.hasPair && <line x1={c.x0}   y1={c.cy1} x2={c.midX} y2={c.cy1} />}
                {c.hasPair && <line x1={c.midX}  y1={c.cy0} x2={c.midX} y2={c.cy1} />}
                <line x1={c.midX} y1={c.cyP} x2={c.nextX} y2={c.cyP} />
              </g>
            ))}
          </svg>

          {/* Cards */}
          {cards.map(({ key, match, top, left, label }) => (
            <div key={key} style={{ position: 'absolute', top, left }}>
              {match === null ? (
                <PlaceholderCard label={label} />
              ) : (
                <MatchCard
                  match={match}
                  label={label}
                  isAdmin={isAdmin}
                  onEdit={() => setSelected(match)}
                />
              )}
            </div>
          ))}

        </div>
      </div>

      {selected && (
        <ResultModal
          match={selected}
          onClose={() => setSelected(null)}
          onSaved={() => { setSelected(null); onResultSaved() }}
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
    match.faceitMatchId ? `https://www.faceit.com/en/cs2/room/${match.faceitMatchId}` : '',
  )
  const [mapInputs, setMapInputs] = useState(
    Array.from({ length: mapsCount }, (_, i) => {
      const r = match.mapResults.find(m => m.mapNumber === i + 1)
      return r ? { rounds1: r.rounds1, rounds2: r.rounds2 } : { rounds1: 0, rounds2: 0 }
    }),
  )

  const team1Label = match.team1.name ?? `Team ${match.team1.teamNumber}`
  const team2Label = match.team2.name ?? `Team ${match.team2.teamNumber}`

  const faceitMutation = useMutation({
    mutationFn: () =>
      api.post(`/matches/${match.id}/faceit-result`, { faceitMatchUrl: faceitUrl }),
    onSuccess: () => { setFaceitUrl(''); onSaved() },
  })
  const manualMutation = useMutation({
    mutationFn: () =>
      api.put(`/matches/${match.id}/result`, {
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
            <p className="font-semibold text-slate-100 text-sm">
              {team1Label} vs {team2Label}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">{match.format}</p>
          </div>
          <button
            onClick={onClose}
            className="text-slate-500 hover:text-slate-300 text-lg leading-none"
          >
            ✕
          </button>
        </div>

        <div className="flex rounded overflow-hidden border border-slate-700 text-xs">
          <button
            onClick={() => setInputMode('faceit')}
            className={`flex-1 py-1.5 transition-colors ${
              inputMode === 'faceit' ? 'bg-orange-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            FACEIT
          </button>
          <button
            onClick={() => setInputMode('manual')}
            className={`flex-1 py-1.5 transition-colors ${
              inputMode === 'manual' ? 'bg-slate-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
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
              <span />
              <span className="text-left pl-2 truncate">{team2Label}</span>
            </div>
            {mapInputs.map((map, i) => (
              <div key={i} className="flex items-center gap-2 text-xs">
                <input
                  type="number" min={0} max={30} value={map.rounds1}
                  onChange={e =>
                    setMapInputs(p => p.map((m, j) => j === i ? { ...m, rounds1: +e.target.value } : m))
                  }
                  className="input w-14 text-center text-xs py-1"
                />
                <span className="text-slate-600 flex-1 text-center text-[10px]">
                  {mapsCount > 1 ? `M${i + 1}` : 'Rondas'}
                </span>
                <input
                  type="number" min={0} max={30} value={map.rounds2}
                  onChange={e =>
                    setMapInputs(p => p.map((m, j) => j === i ? { ...m, rounds2: +e.target.value } : m))
                  }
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
