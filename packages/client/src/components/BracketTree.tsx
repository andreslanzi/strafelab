import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { api } from '../lib/api'
import type { Match } from '@drxft/shared'

// ── Layout constants ──────────────────────────────────────────────────────────
const MATCH_W   = 188   // card width
const MATCH_H   = 70    // used for vertical centering in slot
const COL_GAP   = 52    // horizontal gap between columns (connector space)
const COL_W     = MATCH_W + COL_GAP
const BASE_SLOT = 96    // slot height for first-round matches
const PAD_V     = 20    // top/bottom canvas padding
const PAD_H     = 16    // left/right canvas padding

// ── Helpers ───────────────────────────────────────────────────────────────────
function getRoundLabel(round: number, total: number): string {
  const d = total - round
  if (d === 0) return 'Final'
  if (d === 1) return 'Semifinal'
  if (d === 2) return 'Cuartos'
  return `Ronda ${round}`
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
        className="flex items-center px-2 gap-2 rounded text-[11px]"
        style={{
          width: MATCH_W,
          height: 40,
          background: '#090f1c',
          border: '1px dashed #1e293b',
          opacity: 0.5,
        }}
      >
        <span className="flex-1 truncate text-green-500 font-medium">{n1}</span>
        <span className="text-[9px] text-slate-600">bye</span>
      </div>
    )
  }

  // ── Regular match ─────────────────────────────────────────────────────────
  return (
    <div
      className="flex flex-col rounded overflow-hidden text-[11px] select-none"
      style={{ width: MATCH_W, background: '#0f172a', border: '1px solid #1e293b' }}
    >
      {/* Round label */}
      <div className="px-2 py-[3px] text-[9px] text-slate-600 uppercase tracking-widest border-b border-slate-800 bg-slate-900/50">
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
            i === 0 ? 'border-b border-slate-800/50' : '',
            winner ? 'bg-green-950/25' : '',
          ].join(' ')}
        >
          <span
            className={`flex-1 truncate font-medium ${winner ? 'text-green-300' : 'text-slate-300'}`}
            title={name}
          >
            {name}
          </span>
          {score != null && score !== '' && (
            <span
              className={`tabular-nums font-bold shrink-0 ${
                winner ? 'text-green-400' : done ? 'text-slate-500' : 'text-slate-500'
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
            'text-[9px] py-[3px] text-center border-t border-slate-800 transition-colors',
            done
              ? 'text-slate-700 hover:text-slate-400 hover:bg-slate-800/40'
              : 'text-slate-600 hover:text-indigo-400 hover:bg-slate-800',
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
}

export function BracketTree({ matches, isAdmin, onResultSaved }: BracketTreeProps) {
  const [selected, setSelected] = useState<Match | null>(null)

  const treeMatches = matches.filter(
    m =>
      m.bracketRound != null &&
      ['ELIMINATION', 'SEMI_FINAL', 'FINAL'].includes(m.phase),
  )
  if (!treeMatches.length) return null

  // ── Group by round, sort ──────────────────────────────────────────────────
  const byRound = new Map<number, Match[]>()
  for (const m of treeMatches) {
    const r = m.bracketRound!
    if (!byRound.has(r)) byRound.set(r, [])
    byRound.get(r)!.push(m)
  }
  const rounds = [...byRound.entries()]
    .sort(([a], [b]) => a - b)
    .map(([rn, ms]) => ({
      rn,
      matches: [...ms].sort((a, b) => a.matchOrder - b.matchOrder),
    }))

  const totalRounds = rounds.length
  const r1Count = rounds[0]?.matches.length ?? 1

  // ── Canvas size ───────────────────────────────────────────────────────────
  const canvasH = r1Count * BASE_SLOT + PAD_V * 2
  const canvasW = PAD_H + (totalRounds - 1) * COL_W + MATCH_W + PAD_H

  // ── Connector data ────────────────────────────────────────────────────────
  // For each adjacent pair of rounds, draw connecting lines from
  // two feeder matches to their parent match.
  interface ConnGroup {
    key: string
    x0: number    // right edge of current column
    midX: number  // vertical bar X
    nextX: number // left edge of next column
    cy0: number   // center Y of top feeder
    cy1: number   // center Y of bottom feeder (may equal cy0 if only 1 feeder)
    cyP: number   // center Y of parent match
    hasPair: boolean
  }

  const connectors: ConnGroup[] = []

  for (let ri = 0; ri < totalRounds - 1; ri++) {
    const slotH     = BASE_SLOT * Math.pow(2, ri)
    const nextSlotH = slotH * 2
    const colLeft   = PAD_H + ri * COL_W
    const x0        = colLeft + MATCH_W
    const midX      = x0 + COL_GAP / 2
    const nextX     = PAD_H + (ri + 1) * COL_W
    const curCount  = rounds[ri].matches.length
    const nextCount = rounds[ri + 1].matches.length

    for (let pi = 0; pi < nextCount; pi++) {
      const i0 = pi * 2
      const i1 = pi * 2 + 1

      const cy0  = PAD_V + i0 * slotH + slotH / 2
      const cy1  = i1 < curCount ? PAD_V + i1 * slotH + slotH / 2 : cy0
      const cyP  = PAD_V + pi * nextSlotH + nextSlotH / 2

      connectors.push({
        key: `${ri}-${pi}`,
        x0, midX, nextX,
        cy0, cy1, cyP,
        hasPair: i1 < curCount,
      })
    }
  }

  // ── Match absolute positions ──────────────────────────────────────────────
  const cards = rounds.flatMap((round, ri) => {
    const slotH = BASE_SLOT * Math.pow(2, ri)
    const label = getRoundLabel(round.rn, totalRounds)
    const left  = PAD_H + ri * COL_W

    return round.matches.map((match, mi) => {
      const top = PAD_V + mi * slotH + (slotH - MATCH_H) / 2
      return { match, top, left, label }
    })
  })

  return (
    <>
      <div className="w-full overflow-x-auto rounded-xl border border-slate-800 bg-[#060e1a]">
        <div style={{ position: 'relative', width: canvasW, height: canvasH }}>

          {/* ── SVG connector lines ── */}
          <svg
            style={{
              position: 'absolute', inset: 0,
              width: canvasW, height: canvasH,
              pointerEvents: 'none',
            }}
          >
            {connectors.map(c => (
              <g key={c.key} stroke="#1e3a5f" strokeWidth={1.5} fill="none">
                {/* Horizontal from top feeder to midX */}
                <line x1={c.x0} y1={c.cy0} x2={c.midX} y2={c.cy0} />
                {/* Horizontal from bottom feeder to midX */}
                {c.hasPair && <line x1={c.x0} y1={c.cy1} x2={c.midX} y2={c.cy1} />}
                {/* Vertical bar joining the two feeders */}
                {c.hasPair && <line x1={c.midX} y1={c.cy0} x2={c.midX} y2={c.cy1} />}
                {/* Horizontal from midX to parent */}
                <line x1={c.midX} y1={c.cyP} x2={c.nextX} y2={c.cyP} />
              </g>
            ))}
          </svg>

          {/* ── Match cards ── */}
          {cards.map(({ match, top, left, label }) => (
            <div
              key={match.id}
              style={{ position: 'absolute', top, left }}
            >
              <MatchCard
                match={match}
                label={label}
                isAdmin={isAdmin}
                onEdit={() => setSelected(match)}
              />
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

        {/* Mode toggle */}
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
              <button onClick={onClose} className="btn-secondary text-xs">
                Cancelar
              </button>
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
              <button onClick={onClose} className="btn-secondary text-xs">
                Cancelar
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
