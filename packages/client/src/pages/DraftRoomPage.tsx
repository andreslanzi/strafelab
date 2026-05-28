import React, { useState, useEffect, useRef, useMemo } from 'react'
import { useParams, Link, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { DndContext, DragEndEvent, DragOverlay, DragStartEvent, useDroppable, useDraggable } from '@dnd-kit/core'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import { socket } from '../lib/socket'
import type { Match, ZoneStanding, ZoneStandingsRow, DraftState } from '@drxft/shared'
import { ROLE_LABELS, ROLE_COLORS, type PlayerRole } from '@drxft/shared'
import { FaceitLevelBadge } from '../components/FaceitBadge'
import { NumberInput } from '../components/NumberInput'
import { Spinner } from '../components/Spinner'
import { UserPopover } from '../components/UserPopover'

// ─── CS2 map images ──────────────────────────────────────────────────────────
const MAP_IMAGES: Record<string, string> = {
  Mirage:   '/maps/mirage.jpeg',
  Inferno:  '/maps/inferno.jpeg',
  Nuke:     '/maps/nuke.jpeg',
  Ancient:  '/maps/ancient.jpeg',
  Anubis:   '/maps/anubis.jpeg',
  Dust2:    '/maps/dust2.jpeg',
  Vertigo:  '/maps/vertigo.jpeg',
  Overpass: '/maps/overpass.jpeg',
  Train:    '/maps/train.jpeg',
}

// ─── Tournament context banner ────────────────────────────────────────────────
export function TournamentBanner({ name, trophyImageUrl }: { name?: string; trophyImageUrl?: string | null }) {
  if (!name) return null
  return (
    <div className="flex items-center gap-3 pb-1 border-b border-slate-700/50">
      {trophyImageUrl && (
        <img src={trophyImageUrl} alt="Trofeo" className="w-10 h-10 object-contain shrink-0 drop-shadow" />
      )}
      <span className="text-sm font-semibold text-slate-300 truncate">{name}</span>
    </div>
  )
}

// ─── Types ───────────────────────────────────────────────────────────────────

type ZoneConfig = { teams: number; advancing: number }

type PoolPlayer = {
  id: string
  steamUsername: string
  steamAvatar: string | null
  faceitLevel: number | null
  faceitElo: number | null
  faceitNickname?: string | null
}

// ─── Stat color utility ───────────────────────────────────────────────────────

export type StatType = 'kills' | 'kd' | 'kr' | 'adr' | 'hs' | 'wr'

const STAT_THRESHOLDS: Record<StatType, [number, number]> = {
  //          [high,  medium]  — below medium = low
  kills: [18,   13],
  kd:    [1.30, 1.00],
  kr:    [0.80, 0.65],
  adr:   [90,   72],
  hs:    [58,   42],
  wr:    [60,   48],
}

// Returns a Tailwind text-color class based on competitive performance tier
export function getStatColor(stat: StatType, value: number | null | undefined): string {
  if (value == null) return 'text-slate-500'
  const [high, mid] = STAT_THRESHOLDS[stat]
  if (value >= high) return 'text-emerald-400/90'
  if (value >= mid)  return 'text-amber-400/80'
  return 'text-slate-500'
}

// ─── DraggablePlayerRow ──────────────────────────────────────────────────────

function DraggablePlayerRow({ player, isCaptain }: { player: PoolPlayer; isCaptain?: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: player.id })

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className={`flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-700 bg-slate-800
        cursor-grab active:cursor-grabbing select-none transition-opacity
        ${isDragging ? 'opacity-40' : 'hover:border-brand-600'}`}
    >
      {player.steamAvatar
        ? <img src={player.steamAvatar} alt="" className="w-7 h-7 rounded-full shrink-0" />
        : <div className="w-7 h-7 rounded-full bg-slate-700 shrink-0" />}
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-slate-100 truncate">{player.steamUsername}</p>
        {player.faceitNickname && (
          <p className="text-xs text-slate-500 truncate">{player.faceitNickname}</p>
        )}
      </div>
      {isCaptain && <span className="text-xs font-bold text-brand-400 shrink-0">C</span>}
      {player.faceitLevel && (
        <FaceitLevelBadge level={player.faceitLevel} elo={player.faceitElo} size="sm" />
      )}
    </div>
  )
}

// ─── DroppableTeamColumn ─────────────────────────────────────────────────────

function DroppableTeamColumn({
  teamIndex,
  players,
  onRemove,
}: {
  teamIndex: number
  players: PoolPlayer[]
  onRemove: (playerId: string) => void
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `team-${teamIndex}` })
  const slotsNeeded = Math.max(0, 5 - players.length)
  const isFull = players.length === 5

  return (
    <div
      ref={setNodeRef}
      className={`card min-h-48 transition-colors ${
        isOver && !isFull ? 'border-green-500 bg-green-950/20' : ''
      }`}
    >
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-bold text-slate-100 text-sm">
          {players[0] ? `Team ${players[0].steamUsername}` : `Team ${teamIndex + 1}`}
        </h3>
        <span className={`text-xs tabular-nums ${isFull ? 'text-green-400' : 'text-slate-500'}`}>
          {players.length}/5
        </span>
      </div>

      <div className="space-y-1">
        {players.map((p, i) => (
          <div key={p.id} className="relative group">
            <div className={`flex items-center gap-2 px-3 py-2 rounded-lg border bg-slate-800/80
              ${i === 0 ? 'border-brand-700/60' : 'border-slate-700'}`}
            >
              {p.steamAvatar
                ? <img src={p.steamAvatar} alt="" className="w-6 h-6 rounded-full shrink-0" />
                : <div className="w-6 h-6 rounded-full bg-slate-700 shrink-0" />}
              <span className="text-xs text-slate-200 truncate flex-1">{p.steamUsername}</span>
              {i === 0 && <span className="text-xs font-bold text-brand-400">C</span>}
              {p.faceitLevel && <FaceitLevelBadge level={p.faceitLevel} elo={null} size="sm" />}
            </div>
            <button
              onClick={() => onRemove(p.id)}
              className="absolute top-1/2 right-1 -translate-y-1/2 opacity-0 group-hover:opacity-100
                text-slate-500 hover:text-red-400 text-xs w-5 h-5 flex items-center justify-center
                transition-opacity z-10"
            >
              ✕
            </button>
          </div>
        ))}

        {Array.from({ length: slotsNeeded }).map((_, i) => (
          <div
            key={i}
            className={`h-9 rounded-lg border-2 border-dashed flex items-center justify-center text-xs
              ${isOver && !isFull ? 'border-green-700 text-green-700' : 'border-slate-700 text-slate-700'}`}
          >
            {i === 0 && players.length === 0 ? 'Capitán' : `Slot ${players.length + i + 1}`}
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── BracketTree ─────────────────────────────────────────────────────────────

// Group bracket matches by matchOrder range (mirrors server getBracketBatchBounds).
// Supports any number of rounds without relying on phase names.
function getBracketRoundKey(matchOrder: number): number {
  if (matchOrder >= 9999) return 9999
  if (matchOrder >= 5000) return 5000
  if (matchOrder >= 4000) return 4000
  if (matchOrder >= 3000) return 3000
  if (matchOrder >= 2000) return 2000
  if (matchOrder >= 1000) return 1000
  return 0
}

// matchCount = number of matches in the round; teamCount = matchCount * 2
function getRoundLabel(matchCount: number): string {
  const teams = matchCount * 2
  if (teams === 2)  return 'Final'
  if (teams === 4)  return 'Semifinales'
  if (teams === 8)  return 'Cuartos de final'
  return `${teams}vos de final`
}

const CARD_H = 72    // height of each bracket match card (px)
const CARD_W = 260   // width of each bracket match card (px)
const COL_GAP = 100  // horizontal space between rounds (where connector lines go)
const FIRST_SLOT = CARD_H + 36  // slot height in round 0: card + gap

export function BracketMatchCard({ match, isAdmin, onSaved }: { match: Match; isAdmin: boolean; onSaved: () => void | Promise<void> }) {
  const team1Won = match.winnerId === match.team1Id
  const team2Won = match.winnerId === match.team2Id
  const t1 = match.team1 ? (match.team1.name ?? `Team ${match.team1.teamNumber}`) : 'TBD'
  const t2 = match.team2 ? (match.team2.name ?? `Team ${match.team2.teamNumber}`) : 'TBD'
  const mapsWon1 = match.mapResults.filter(r => r.rounds1 > r.rounds2).length
  const mapsWon2 = match.mapResults.filter(r => r.rounds2 > r.rounds1).length
  const isBO1 = match.format === 'BO1'
  const hasResult = match.mapResults.length > 0
  const score1 = hasResult ? (isBO1 ? match.mapResults[0].rounds1 : mapsWon1) : null
  const score2 = hasResult ? (isBO1 ? match.mapResults[0].rounds2 : mapsWon2) : null

  const [detailOpen, setDetailOpen] = useState(false)

  // Clicking always opens the detail modal (view for all, edit form for admin inside MatchCard)
  const canOpen = hasResult || isAdmin

  return (
    <>
      {/* ── Compact bracket card ── */}
      <div
        className={`w-full h-full rounded-lg border overflow-hidden bg-slate-900 shadow-md text-xs transition-colors ${
          canOpen ? 'border-slate-700 hover:border-brand-500/40 cursor-pointer' : 'border-slate-700'
        }`}
        onClick={() => canOpen && setDetailOpen(true)}
      >
        {/* Team 1 row */}
        <div className={`flex items-center justify-between px-3 border-b border-slate-700/60 ${team1Won ? 'bg-green-950/50' : ''}`} style={{ height: '50%' }}>
          <span className={`font-semibold truncate flex-1 ${team1Won ? 'text-green-300' : 'text-slate-200'}`}>
            {team1Won && <span className="mr-1 text-green-400">›</span>}{t1}
          </span>
          <span className={`font-bold ml-2 w-5 text-right tabular-nums ${team1Won ? 'text-green-300' : score1 !== null ? 'text-slate-400' : 'text-slate-700'}`}>
            {score1 !== null ? score1 : '–'}
          </span>
        </div>
        {/* Team 2 row */}
        <div className={`flex items-center justify-between px-3 ${team2Won ? 'bg-green-950/50' : ''}`} style={{ height: '50%' }}>
          <span className={`font-semibold truncate flex-1 ${team2Won ? 'text-green-300' : 'text-slate-200'}`}>
            {team2Won && <span className="mr-1 text-green-400">›</span>}{t2}
          </span>
          <span className={`font-bold ml-2 w-5 text-right tabular-nums ${team2Won ? 'text-green-300' : score2 !== null ? 'text-slate-400' : 'text-slate-700'}`}>
            {score2 !== null ? score2 : '–'}
          </span>
        </div>
      </div>

      {/* ── Full detail modal — fixed overlay, renders MatchCard with all stats ── */}
      {detailOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
          onClick={() => setDetailOpen(false)}
        >
          {/* Backdrop */}
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" />

          {/* Close button — lives on the overlay, never covered by MatchCard layers */}
          <button
            onClick={() => setDetailOpen(false)}
            className="absolute top-4 right-4 z-[60] w-9 h-9 flex items-center justify-center rounded-full bg-black/70 border border-white/10 text-slate-400 hover:text-white hover:bg-black/90 transition-colors"
          >
            ✕
          </button>

          {/* Scrollable card — stopPropagation so backdrop click doesn't fire when scrolling */}
          <div
            className="relative w-full max-w-[95vw] sm:max-w-xl max-h-[90vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            {/* key forces a clean re-render if match data updates while modal is open */}
            <MatchCard
              key={`${match.id}-${match.mapResults.length}`}
              match={match}
              isAdmin={isAdmin}
              onSaved={() => { onSaved(); setDetailOpen(false) }}
            />
          </div>
        </div>
      )}
    </>
  )
}

// TBD placeholder card shown for rounds not yet generated
export function TBDBracketCard() {
  return (
    <div className="w-full h-full rounded-lg border border-dashed border-slate-700/40 bg-slate-900/30 text-xs">
      <div className="flex items-center px-2.5 h-1/2 border-b border-slate-700/30">
        <span className="text-slate-700 italic text-[11px]">TBD</span>
      </div>
      <div className="flex items-center px-2.5 h-1/2">
        <span className="text-slate-700 italic text-[11px]">TBD</span>
      </div>
    </div>
  )
}

// BYE card: synthetic match where a top seed advances directly without playing
function ByeBracketCard({ match }: { match: Match }) {
  const teamName = match.team1?.name ?? `Team ${match.team1?.teamNumber ?? '?'}`
  return (
    <div className="w-full h-full rounded-lg border border-brand-500/30 bg-brand-950/20 text-xs flex flex-col justify-center px-2.5 gap-1">
      <div className="flex items-center justify-between gap-1">
        <span className="font-semibold text-slate-200 truncate flex-1">{teamName}</span>
        <span className="text-[10px] font-bold text-brand-400 shrink-0 bg-brand-500/10 px-1.5 py-0.5 rounded">BYE</span>
      </div>
      <span className="text-[10px] text-slate-500 italic">Pasa directo</span>
    </div>
  )
}

export function BracketTree({ matches, isAdmin, onSaved }: { matches: Match[]; isAdmin: boolean; onSaved: () => void }) {
  const isBye = (m: Match) => m.team1Id !== null && m.team1Id === m.team2Id

  const bracketContainerRef = useRef<HTMLDivElement>(null)
  const [bracketScale, setBracketScale] = useState(1)
  useEffect(() => {
    const update = () => {
      const w = bracketContainerRef.current?.clientWidth ?? window.innerWidth
      setBracketScale(w < 480 ? 0.55 : w < 768 ? 0.75 : 1)
    }
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])

  if (matches.length === 0) return null

  // Group matches by matchOrder batch (handles any bracket depth)
  const batchMap = new Map<number, Match[]>()
  for (const m of matches) {
    const key = getBracketRoundKey(m.matchOrder)
    if (!batchMap.has(key)) batchMap.set(key, [])
    batchMap.get(key)!.push(m)
  }
  const existingBatches = [...batchMap.entries()]
    .sort(([a], [b]) => a - b)
    .map(([_, ms]) => ms.sort((a, b) => a.matchOrder - b.matchOrder))
    .filter(r => r.length > 0)

  if (existingBatches.length === 0) return null

  // First batch includes byes — its length determines the full bracket shape
  const firstBatchSize = existingBatches[0].length
  // Total rounds = round(log2(firstBatchSize)) + 1  (e.g. 8 matches → 4 rounds, 1 match → 1 round)
  // Math.round (not ceil) is needed so firstBatchSize=1 (single final) gives 1, not 2.
  const totalRounds = Math.round(Math.log2(Math.max(firstBatchSize, 1))) + 1

  type RoundDef = { label: string; slots: (Match | null)[] }
  const rounds: RoundDef[] = []

  for (let ri = 0; ri < totalRounds; ri++) {
    const slotCount = Math.ceil(firstBatchSize / Math.pow(2, ri))
    const batch = ri < existingBatches.length ? existingBatches[ri] : undefined

    // Use actual matches when count matches expected; otherwise TBD placeholders
    const slots: (Match | null)[] = (batch && batch.length === slotCount)
      ? batch
      : Array<Match | null>(slotCount).fill(null)

    rounds.push({ label: getRoundLabel(slotCount), slots })
  }

  if (rounds.length === 0) return null

  const numFirstRound = rounds[0].slots.length
  const totalHeight = FIRST_SLOT * numFirstRound
  const totalWidth = rounds.length * CARD_W + (rounds.length - 1) * COL_GAP

  function slotH(roundIdx: number) { return FIRST_SLOT * Math.pow(2, roundIdx) }
  function cardY(roundIdx: number, slotIdx: number) {
    return slotH(roundIdx) * slotIdx + (slotH(roundIdx) - CARD_H) / 2
  }
  function cardX(roundIdx: number) { return roundIdx * (CARD_W + COL_GAP) }
  function midY(roundIdx: number, slotIdx: number) { return cardY(roundIdx, slotIdx) + CARD_H / 2 }

  return (
    <div ref={bracketContainerRef} className="overflow-x-auto pb-4 w-full">
      <div style={{ transform: `scale(${bracketScale})`, transformOrigin: 'top left', width: `${totalWidth}px`, height: `${Math.ceil(totalHeight * bracketScale)}px` }}>
      {/* Round labels */}
      <div className="flex mb-3" style={{ width: totalWidth }}>
        {rounds.map((r, ri) => (
          <div
            key={ri}
            style={{ width: CARD_W, marginLeft: ri === 0 ? 0 : COL_GAP }}
            className="text-xs font-semibold text-slate-400 uppercase tracking-wider text-center"
          >
            {r.label}
          </div>
        ))}
      </div>

      {/* Bracket canvas */}
      <div style={{ position: 'relative', width: totalWidth, height: totalHeight }}>

        {/* SVG connector lines — always drawn for all rounds */}
        <svg
          style={{ position: 'absolute', inset: 0, width: totalWidth, height: totalHeight, overflow: 'visible' }}
          className="pointer-events-none"
        >
          {rounds.slice(0, -1).map((_, ri) => {
            const nextSlotCount = rounds[ri + 1].slots.length
            return Array.from({ length: nextSlotCount }, (__, nextIdx) => {
              const topIdx = nextIdx * 2
              const botIdx = nextIdx * 2 + 1
              const x1   = cardX(ri) + CARD_W
              const x2   = cardX(ri + 1)
              const xMid = x1 + COL_GAP / 2
              const yTop  = midY(ri, topIdx)
              const yBot  = midY(ri, botIdx)
              const yNext = midY(ri + 1, nextIdx)

              // Dim lines only when both feeding slots are TBD (null)
              const topSlot = rounds[ri].slots[topIdx]
              const botSlot = rounds[ri].slots[botIdx]
              const bothTBD = topSlot === null && botSlot === null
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

        {/* Cards — real match, BYE, or TBD placeholder */}
        {rounds.map((r, ri) =>
          r.slots.map((match, si) => (
            <div
              key={match ? match.id : `tbd-${ri}-${si}`}
              style={{
                position: 'absolute',
                left: cardX(ri),
                top: cardY(ri, si),
                width: CARD_W,
                height: CARD_H,
              }}
            >
              {match === null
                ? <TBDBracketCard />
                : isBye(match)
                  ? <ByeBracketCard match={match} />
                  : <BracketMatchCard match={match} isAdmin={isAdmin} onSaved={onSaved} />
              }
            </div>
          ))
        )}
      </div>
      </div>
    </div>
  )
}

// ─── MatchCard ───────────────────────────────────────────────────────────────

const PHASE_LABELS: Record<string, string> = {
  GROUP: 'Grupos',
  ELIMINATION: 'Eliminatorias',
  SEMI_FINAL: 'Semifinales',
  FINAL: 'Final',
}

export function MatchCard({
  match,
  isAdmin,
  onSaved,
}: {
  match: Match
  isAdmin: boolean
  onSaved: () => void | Promise<void>
}) {
  const mapsCount = { BO1: 1, BO3: 3, BO5: 5 }[match.format]
  const isBO1 = match.format === 'BO1'
  const [showForm, setShowForm] = useState(false)
  const [inputMode, setInputMode] = useState<'faceit' | 'manual'>('faceit')
  // BO1: single string. BO3/BO5: array of urls, one per map played
  const [faceitUrl, setFaceitUrl] = useState('')
  const [faceitUrls, setFaceitUrls] = useState<string[]>(['', ''])
  const [mapInputs, setMapInputs] = useState(() =>
    Array.from({ length: mapsCount }, () => ({ rounds1: 0, rounds2: 0 }))
  )

  const openForm = () => {
    if (match.mapResults.length > 0) {
      setMapInputs(Array.from({ length: mapsCount }, (_, i) => {
        const r = match.mapResults.find(m => m.mapNumber === i + 1)
        return r ? { rounds1: r.rounds1, rounds2: r.rounds2 } : { rounds1: 0, rounds2: 0 }
      }))
    }
    if (match.faceitMatchId) {
      const url = `https://www.faceit.com/en/cs2/room/${match.faceitMatchId}`
      setFaceitUrl(url)
      setFaceitUrls([url, ''])
    }
    setShowForm(true)
  }

  const formatMut = useMutation({
    mutationFn: async (newFormat: string) => {
      await api.patch(`/matches/${match.id}/format`, { format: newFormat })
      // Resize mapInputs to new map count without closing the form
      const newCount = { BO1: 1, BO3: 3, BO5: 5 }[newFormat] ?? 1
      setMapInputs(Array.from({ length: newCount }, (_, i) => ({
        rounds1: mapInputs[i]?.rounds1 ?? 0,
        rounds2: mapInputs[i]?.rounds2 ?? 0,
      })))
      setFaceitUrls(Array.from({ length: newCount }, (_, i) => faceitUrls[i] ?? ''))
      await onSaved()
    },
  })

  const faceitMut = useMutation({
    mutationFn: async (force: boolean) => {
      if (isBO1) {
        await api.post(`/matches/${match.id}/faceit-result`, { faceitMatchUrl: faceitUrl, force })
      } else {
        const filled = faceitUrls.filter(u => u.trim())
        await api.post(`/matches/${match.id}/faceit-result`, { faceitMatchUrls: filled, force })
      }
      await onSaved()
    },
    onSuccess: () => { setShowForm(false); setFaceitUrl(''); setFaceitUrls(['', '']) },
  })

  const manualMut = useMutation({
    mutationFn: async () => {
      await api.put(`/matches/${match.id}/result`, {
        mapResults: mapInputs.map((m, i) => ({ mapNumber: i + 1, ...m })),
      })
      await onSaved()
    },
    onSuccess: () => { setShowForm(false) },
  })

  const clearMut = useMutation({
    mutationFn: async () => {
      await api.delete(`/matches/${match.id}/result`)
      await onSaved()
    },
    onSuccess: () => { setShowForm(false) },
  })

  const isCompleted = match.status === 'COMPLETED'
  const team1Won = match.winnerId === match.team1Id
  const team2Won = match.winnerId === match.team2Id
  const team1Label = match.team1 ? (match.team1.name ?? `Team ${match.team1.teamNumber}`) : 'TBD'
  const team2Label = match.team2 ? (match.team2.name ?? `Team ${match.team2.teamNumber}`) : 'TBD'
  const hasResults = match.mapResults.length > 0
  const mapsWon1 = match.mapResults.filter(r => r.rounds1 > r.rounds2).length
  const mapsWon2 = match.mapResults.filter(r => r.rounds2 > r.rounds1).length
  const hasStats = (match.playerStats?.length ?? 0) > 0
  const [statsOpen, setStatsOpen] = useState(false)

  const firstMap = match.mapResults[0]
  const mapBg = firstMap?.mapName ? MAP_IMAGES[firstMap.mapName] : undefined

  // Score display
  const score1 = hasResults ? (isBO1 ? match.mapResults[0].rounds1 : mapsWon1) : null
  const score2 = hasResults ? (isBO1 ? match.mapResults[0].rounds2 : mapsWon2) : null

  // Narrative badge
  let narrative: string | null = null
  if (isCompleted && hasResults && isBO1) {
    const r = match.mapResults[0]
    const total = r.rounds1 + r.rounds2
    const diff = Math.abs(r.rounds1 - r.rounds2)
    if (total > 30) narrative = 'Overtime'
    else if (diff >= 10) narrative = 'Dominante'
  } else if (isCompleted && !isBO1) {
    const s1 = mapsWon1, s2 = mapsWon2
    if ((s1 === 2 && s2 === 0) || (s2 === 2 && s1 === 0)) narrative = 'Sweep'
  }

  // MVP = top kill player from winning team
  const winnerTeamId = team1Won ? match.team1Id : team2Won ? match.team2Id : null
  const mvp = winnerTeamId && match.playerStats?.length
    ? [...match.playerStats].filter(p => p.teamId === winnerTeamId).sort((a, b) => b.kills - a.kills)[0]
    : null

  return (
    <div className="relative overflow-hidden rounded-xl bg-slate-950" style={{ border: '1px solid rgba(255,255,255,0.09)' }}>

      {/* ── Layer 1: Map background — less blur, more texture ── */}
      <div className="absolute inset-0 z-0 pointer-events-none">
        {mapBg ? (
          <img src={mapBg} alt="" className="absolute inset-0 w-full h-full object-cover"
            style={{ filter: 'blur(1px) saturate(0.55) brightness(0.55)', opacity: 1 }} />
        ) : (
          <div className="absolute inset-0" style={{ background: 'linear-gradient(135deg, #0d1220 0%, #080c14 60%, #0a0f1a 100%)' }} />
        )}

        {/* Layer 2: Atmospheric overlays */}
        {/* Top vignette — keeps status bar readable */}
        <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(6,10,18,0.80) 0%, rgba(6,10,18,0.35) 30%, rgba(6,10,18,0.35) 70%, rgba(6,10,18,0.88) 100%)' }} />
        {/* Side vignettes — frame the composition */}
        <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse 130% 100% at 50% 50%, transparent 35%, rgba(6,10,18,0.70) 100%)' }} />
        {/* Winner directional glow */}
        {isCompleted && team1Won && <div className="absolute inset-y-0 left-0 w-2/5" style={{ background: 'linear-gradient(90deg, rgba(34,197,94,0.10) 0%, transparent 100%)' }} />}
        {isCompleted && team2Won && <div className="absolute inset-y-0 right-0 w-2/5" style={{ background: 'linear-gradient(270deg, rgba(34,197,94,0.10) 0%, transparent 100%)' }} />}
      </div>

      {/* ── Layer 3: Hero content ── */}

      {/* Status bar — slim, minimal */}
      <div className="relative z-10 flex items-center justify-between px-3 pt-2 pb-0">
        <div className="flex items-center gap-2">
          {isCompleted ? (
            <span className="text-[9px] font-black uppercase tracking-wider flex items-center gap-1" style={{ color: 'rgba(74,222,128,0.80)' }}>
              <svg className="w-2 h-2" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>
              Finalizado
            </span>
          ) : (
            <span className="text-[9px] font-black uppercase tracking-wider" style={{ color: 'rgba(148,163,184,0.40)' }}>Pendiente</span>
          )}
        </div>
        {match.faceitMatchId && (
          <a href={`https://www.faceit.com/en/cs2/room/${match.faceitMatchId}`} target="_blank" rel="noopener noreferrer"
            className="text-[9px] font-black uppercase tracking-wider flex items-center gap-1 transition-colors"
            style={{ color: 'rgba(249,115,22,0.50)' }}
            onMouseEnter={e => (e.currentTarget.style.color = 'rgba(249,115,22,0.90)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'rgba(249,115,22,0.50)')}>
            <svg className="w-2.5 h-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
            FACEIT
          </a>
        )}
      </div>

      {/* ── Score hero — three-column composition ── */}
      <div className="relative z-10 flex items-center px-3 pt-2.5 pb-3 gap-1">

        {/* Team 1 — centered within its column */}
        <div className="flex-1 min-w-0 text-center">
          <div className="text-[10px] font-bold uppercase tracking-wider truncate mb-0.5"
            style={{ color: team1Won ? 'rgba(74,222,128,0.80)' : 'rgba(203,213,225,0.55)' }}>
            {team1Label}
          </div>
          <div className="text-[46px] font-black leading-none tabular-nums"
            style={{
              color: team1Won ? '#ffffff' : 'rgba(148,163,184,0.65)',
              textShadow: team1Won ? '0 0 56px rgba(34,197,94,0.40), 0 2px 12px rgba(0,0,0,0.80)' : '0 2px 12px rgba(0,0,0,0.80)',
              letterSpacing: '-0.04em',
            }}>
            {score1 ?? '–'}
          </div>
        </div>

        {/* Center anchor — format + map name. Fills the dead zone. */}
        <div className="shrink-0 flex flex-col items-center justify-center gap-1 px-1" style={{ minWidth: 76 }}>
          {/* Format pill */}
          <span className="text-[7px] font-black uppercase tracking-[0.25em] px-2 py-0.5 rounded-full"
            style={{ background: 'rgba(4,7,14,0.85)', color: 'rgba(148,163,184,0.70)', border: '1px solid rgba(255,255,255,0.12)' }}>
            {match.format}
          </span>
          {/* Thin divider */}
          <div className="w-px h-3" style={{ background: 'linear-gradient(180deg, transparent, rgba(255,255,255,0.14), transparent)' }} />
          {/* Map name — the visual anchor */}
          {firstMap?.mapName ? (
            <span className="text-[12px] font-black uppercase text-center leading-none"
              style={{ color: 'rgba(226,232,240,0.80)', letterSpacing: '-0.02em' }}>
              {firstMap.mapName}
            </span>
          ) : (
            <span className="text-[8px] uppercase tracking-[0.3em]" style={{ color: 'rgba(100,116,139,0.30)' }}>·  ·  ·</span>
          )}
        </div>

        {/* Team 2 — centered within its column */}
        <div className="flex-1 min-w-0 text-center">
          <div className="text-[10px] font-bold uppercase tracking-wider truncate mb-0.5"
            style={{ color: team2Won ? 'rgba(74,222,128,0.80)' : 'rgba(203,213,225,0.55)' }}>
            {team2Label}
          </div>
          <div className="text-[46px] font-black leading-none tabular-nums"
            style={{
              color: team2Won ? '#ffffff' : 'rgba(148,163,184,0.65)',
              textShadow: team2Won ? '0 0 56px rgba(34,197,94,0.40), 0 2px 12px rgba(0,0,0,0.80)' : '0 2px 12px rgba(0,0,0,0.80)',
              letterSpacing: '-0.04em',
            }}>
            {score2 ?? '–'}
          </div>
        </div>
      </div>

      {/* ── BO3/5 per-map breakdown ── */}
      {!isBO1 && hasResults && (
        <div className="relative z-10 px-3 pb-2.5 space-y-1" style={{ borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: 8 }}>
          {match.mapResults.map(map => {
            const t1w = map.rounds1 > map.rounds2
            const t2w = map.rounds2 > map.rounds1
            const bg = map.mapName ? MAP_IMAGES[map.mapName] : undefined
            return (
              <div key={map.mapNumber} className="relative flex items-center rounded-md overflow-hidden"
                style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.05)', minHeight: 28 }}>
                {bg && (
                  <div className="absolute inset-0 pointer-events-none">
                    <img src={bg} alt="" className="w-full h-full object-cover"
                      style={{ filter: 'saturate(0.40) brightness(0.40)', opacity: 1 }} />
                    <div className="absolute inset-0" style={{ background: 'linear-gradient(90deg, rgba(6,10,18,0.75) 0%, rgba(6,10,18,0.25) 50%, rgba(6,10,18,0.75) 100%)' }} />
                  </div>
                )}
                <span className={`relative text-[13px] font-black tabular-nums w-9 text-center py-1.5 ${t1w ? 'text-green-300' : 'text-slate-400'}`}>{map.rounds1}</span>
                <span className="relative flex-1 text-center text-[8px] font-black uppercase tracking-[0.2em]"
                  style={{ color: 'rgba(148,163,184,0.55)' }}>
                  {map.mapName ?? `M${map.mapNumber}`}
                </span>
                <span className={`relative text-[13px] font-black tabular-nums w-9 text-center py-1.5 ${t2w ? 'text-green-300' : 'text-slate-400'}`}>{map.rounds2}</span>
              </div>
            )
          })}
        </div>
      )}

      {/* ── Layer 4: Stats — floating surface ── */}
      {hasStats && (
        <div className="relative z-10 mx-2 mb-2 rounded-lg overflow-hidden"
          style={{
            background: 'rgba(4,7,14,0.72)',
            border: '1px solid rgba(255,255,255,0.07)',
            backdropFilter: 'blur(10px)',
            WebkitBackdropFilter: 'blur(10px)',
          }}>
          <button type="button" onClick={() => setStatsOpen(o => !o)}
            className="w-full flex items-center justify-between px-3 py-2 transition-colors hover:bg-white/[0.03]">
            <span className="text-[9px] font-black uppercase tracking-[0.18em]" style={{ color: 'rgba(148,163,184,0.50)' }}>Estadísticas</span>
            <svg className={`w-3 h-3 transition-transform duration-200 ${statsOpen ? 'rotate-180' : ''}`}
              style={{ color: 'rgba(100,116,139,0.50)' }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <polyline points="6 9 12 15 18 9"/>
            </svg>
          </button>
          {statsOpen && (
            <div style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
              <DraftMatchStatsTable
                stats={match.playerStats!}
                team1Id={match.team1Id ?? ''} team2Id={match.team2Id ?? ''}
                team1Label={team1Label} team2Label={team2Label}
              />
            </div>
          )}
        </div>
      )}

      {/* ── Link to full public match page ── */}
      {isCompleted && (
        <div className="relative z-10 px-3 pb-2.5" style={{ borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: 8, background: 'rgba(8,12,20,0.60)' }}>
          <Link
            to={`/matches/${match.id}`}
            className="flex items-center justify-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider py-1.5 rounded-lg transition-colors"
            style={{ color: 'rgba(148,163,184,0.50)' }}
            onMouseEnter={e => (e.currentTarget.style.color = 'rgba(226,232,240,0.80)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'rgba(148,163,184,0.50)')}
          >
            <svg className="w-2.5 h-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
            Ver estadísticas completas
          </Link>
        </div>
      )}

      {/* ── Admin result form ── */}
      {isAdmin && (
        <div className="relative z-10 border-t pt-3 px-3 pb-3" style={{ borderColor: 'rgba(255,255,255,0.08)', background: 'rgba(8,12,20,0.92)' }}>
          {!showForm ? (
            <div className="flex gap-2">
              <button onClick={openForm} className="btn-ghost text-xs flex-1">
                {isCompleted ? 'Editar resultado' : 'Cargar resultado'}
              </button>
              {hasResults && (
                <button
                  onClick={() => clearMut.mutate()}
                  disabled={clearMut.isPending}
                  className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-red-700/50 text-red-400 hover:bg-red-950/40 hover:text-red-300 transition-colors disabled:opacity-40"
                >
                  {clearMut.isPending ? '…' : '🗑 Limpiar'}
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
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

              {/* Format selector */}
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-slate-500 shrink-0">Formato:</span>
                <div className="flex rounded overflow-hidden border border-slate-700 text-[10px]">
                  {(['BO1', 'BO3', 'BO5'] as const).map(fmt => (
                    <button
                      key={fmt}
                      type="button"
                      disabled={formatMut.isPending}
                      onClick={() => { if (fmt !== match.format) formatMut.mutate(fmt) }}
                      className={`px-2.5 py-1 transition-colors disabled:opacity-50 ${
                        match.format === fmt
                          ? 'bg-brand-600 text-white font-semibold'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-slate-700'
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
                {formatMut.isPending && (
                  <span className="w-3 h-3 border border-slate-400 border-t-transparent rounded-full animate-spin shrink-0" />
                )}
              </div>

              {inputMode === 'faceit' ? (
                <div className="space-y-2">
                  {isBO1 ? (
                    <input
                      type="text"
                      value={faceitUrl}
                      onChange={e => setFaceitUrl(e.target.value)}
                      placeholder="https://www.faceit.com/en/cs2/room/1-..."
                      className="input text-xs w-full"
                    />
                  ) : (
                    <div className="space-y-1.5">
                      <p className="text-xs text-slate-500">Un link por mapa jugado ({match.format})</p>
                      {faceitUrls.map((url, i) => (
                        <div key={i} className="flex items-center gap-1.5">
                          <span className="text-xs text-slate-400 w-8 shrink-0 text-right">M{i + 1}</span>
                          <input
                            type="text"
                            value={url}
                            onChange={e => setFaceitUrls(prev => prev.map((u, j) => j === i ? e.target.value : u))}
                            placeholder="https://www.faceit.com/en/cs2/room/1-..."
                            className="input text-xs flex-1"
                          />
                          {faceitUrls.length > 2 && (
                            <button
                              onClick={() => setFaceitUrls(prev => prev.filter((_, j) => j !== i))}
                              className="text-slate-400 hover:text-red-400 text-xs px-1"
                            >✕</button>
                          )}
                        </div>
                      ))}
                      {faceitUrls.length < mapsCount && (
                        <button
                          onClick={() => setFaceitUrls(prev => [...prev, ''])}
                          className="text-xs text-slate-500 hover:text-slate-300 underline ml-10"
                        >
                          + Agregar mapa {faceitUrls.length + 1}
                        </button>
                      )}
                    </div>
                  )}
                  {faceitMut.isError && (
                    <p className="text-red-400 text-xs">{(faceitMut.error as any)?.response?.data?.error ?? 'Error al importar'}</p>
                  )}
                  <div className="flex gap-2">
                    <button
                      onClick={() => faceitMut.mutate(false)}
                      disabled={faceitMut.isPending || (isBO1 ? !faceitUrl.trim() : faceitUrls.every(u => !u.trim()))}
                      className="btn-primary text-xs flex-1"
                    >
                      {faceitMut.isPending ? 'Importando...' : 'Importar de FACEIT'}
                    </button>
                    <button onClick={() => setShowForm(false)} className="btn-secondary text-xs">Cancelar</button>
                  </div>
                  {(faceitMut.error as any)?.response?.data?.canForce && (
                    <button
                      onClick={() => faceitMut.mutate(true)}
                      disabled={faceitMut.isPending}
                      className="w-full text-xs font-semibold py-1.5 rounded border border-orange-700/50 text-orange-400 hover:bg-orange-950/30 transition-colors disabled:opacity-40"
                    >
                      {faceitMut.isPending ? 'Importando...' : 'Forzar importación (≥1 jugador por lado)'}
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  {mapInputs.map((map, i) => (
                    <div key={i} className="flex items-center gap-2 text-xs">
                      <span className="text-slate-500 w-12 shrink-0">Mapa {i + 1}</span>
                      <input type="number" min={0} max={30} value={map.rounds1}
                        onChange={e => setMapInputs(p => p.map((m, j) => j === i ? { ...m, rounds1: +e.target.value } : m))}
                        className="input w-14 text-center text-xs py-1" />
                      <span className="text-slate-400">:</span>
                      <input type="number" min={0} max={30} value={map.rounds2}
                        onChange={e => setMapInputs(p => p.map((m, j) => j === i ? { ...m, rounds2: +e.target.value } : m))}
                        className="input w-14 text-center text-xs py-1" />
                    </div>
                  ))}
                  <div className="flex gap-2">
                    <button onClick={() => manualMut.mutate()} disabled={manualMut.isPending}
                      className="btn-primary text-xs flex-1">
                      {manualMut.isPending ? '...' : 'Guardar'}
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

// ─── DraftMatchStatsTable ─────────────────────────────────────────────────────

import type { PlayerMatchStat } from '@drxft/shared'

type MatchSortKey = 'kills' | 'deaths' | 'kd' | 'adr' | 'hsPercent'

// Colour helpers
function kdColor(kd: number): string {
  if (kd >= 1.5) return '#4ade80'   // bright green
  if (kd >= 1.15) return '#86efac'  // soft green
  if (kd >= 0.85) return '#94a3b8'  // neutral slate
  return '#6b7280'                   // dimmed
}
function adrColor(adr: number): string {
  if (adr >= 90) return '#4ade80'
  if (adr >= 70) return '#86efac'
  if (adr >= 55) return '#94a3b8'
  return '#6b7280'
}

export function DraftMatchStatsTable({ stats, team1Id, team2Id, team1Label, team2Label }: {
  stats: PlayerMatchStat[]
  team1Id: string; team2Id: string
  team1Label: string; team2Label: string
}) {
  const [sort, setSort] = useState<{ key: MatchSortKey; dir: 'asc' | 'desc' }>({ key: 'kills', dir: 'desc' })

  const sortPlayers = (players: PlayerMatchStat[]) =>
    [...players].sort((a, b) => sort.dir === 'desc' ? b[sort.key] - a[sort.key] : a[sort.key] - b[sort.key])

  // Primary metrics (bigger, coloured) vs secondary (smaller, muted)
  const PRIMARY: MatchSortKey[] = ['kills', 'kd', 'adr']
  const isPrimary = (k: MatchSortKey) => PRIMARY.includes(k)

  const ColH = ({ k, label }: { k: MatchSortKey; label: string }) => {
    const active = sort.key === k
    const primary = isPrimary(k)
    return (
      <th
        onClick={() => setSort(prev => ({ key: k, dir: prev.key === k && prev.dir === 'desc' ? 'asc' : 'desc' }))}
        className="cursor-pointer select-none text-right transition-colors"
        style={{
          paddingBottom: 6,
          paddingRight: primary ? 0 : undefined,
          color: active ? '#e2e8f0' : primary ? '#64748b' : '#374151',
          fontSize: primary ? 10 : 9,
          fontWeight: 700,
          letterSpacing: '0.10em',
          textTransform: 'uppercase',
        }}
      >
        {label}
        {active && <span style={{ color: '#00b4ff', marginLeft: 2 }}>{sort.dir === 'desc' ? '↓' : '↑'}</span>}
      </th>
    )
  }

  return (
    <div className="px-3 py-2.5 space-y-4">
      {[{ id: team1Id, label: team1Label }, { id: team2Id, label: team2Label }].map(team => {
        const players = sortPlayers(stats.filter(s => s.teamId === team.id))
        if (!players.length) return null
        // top killer in this team (for highlight)
        const topKiller = players.reduce((best, p) => p.kills > best.kills ? p : best, players[0])
        return (
          <div key={team.id}>
            {/* Team label */}
            <div className="flex items-center gap-2 mb-1.5">
              <span className="text-[8px] font-black uppercase tracking-[0.2em]" style={{ color: 'rgba(148,163,184,0.45)' }}>
                {team.label}
              </span>
              <div className="flex-1 h-px" style={{ background: 'rgba(255,255,255,0.04)' }} />
            </div>

            <div className="overflow-x-auto">
            <table className="w-full" style={{ borderCollapse: 'separate', borderSpacing: 0, minWidth: 500 }}>
              <thead>
                <tr>
                  {/* Player col — left aligned, no sort */}
                  <th className="text-left" style={{ paddingBottom: 6, fontSize: 9, fontWeight: 700, letterSpacing: '0.10em', textTransform: 'uppercase', color: '#374151' }}>
                    Jugador
                  </th>
                  {/* Primary */}
                  <ColH k="kills" label="K" />
                  <ColH k="kd"    label="K/D" />
                  <ColH k="adr"   label="ADR" />
                  {/* Secondary */}
                  <ColH k="deaths"    label="D" />
                  <ColH k="hsPercent" label="HS%" />
                </tr>
              </thead>
              <tbody>
                {players.map((p, idx) => {
                  const isTop = p.faceitId === topKiller.faceitId
                  return (
                    <tr key={p.faceitId}
                      style={{ borderTop: '1px solid rgba(255,255,255,0.035)' }}
                      onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.025)')}
                      onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                    >
                      {/* Player name */}
                      <td style={{ padding: '5px 0', maxWidth: 0 }}>
                        <div className="flex items-center gap-1.5" style={{ minWidth: 0 }}>
                          {p.faceitAvatar
                            ? <img src={p.faceitAvatar} alt="" className="w-[18px] h-[18px] rounded-full shrink-0" style={{ opacity: 0.85 }} />
                            : <div className="w-[18px] h-[18px] rounded-full shrink-0 flex items-center justify-center text-[7px] font-bold"
                                style={{ background: 'rgba(255,255,255,0.06)', color: '#64748b' }}>
                                {p.nickname[0]}
                              </div>
                          }
                          <span className="truncate text-[11px] font-semibold" title={p.nickname}
                            style={{ color: isTop ? '#f1f5f9' : '#94a3b8', letterSpacing: '-0.01em' }}>
                            {p.nickname}
                          </span>
                          {isTop && idx === 0 && (
                            <span className="shrink-0 text-[7px] font-black uppercase tracking-wider px-1 py-px rounded"
                              style={{ background: 'rgba(250,204,21,0.10)', color: 'rgba(250,204,21,0.65)', border: '1px solid rgba(250,204,21,0.15)' }}>
                              TOP
                            </span>
                          )}
                        </div>
                      </td>

                      {/* K — large, white */}
                      <td className="text-right tabular-nums" style={{ padding: '5px 0', fontSize: 13, fontWeight: 800, color: '#e2e8f0', letterSpacing: '-0.02em' }}>
                        {p.kills}
                      </td>

                      {/* K/D — coloured by value */}
                      <td className="text-right tabular-nums" style={{ padding: '5px 0 5px 8px', fontSize: 12, fontWeight: 700, color: kdColor(p.kd), letterSpacing: '-0.01em' }}>
                        {p.kd.toFixed(2)}
                      </td>

                      {/* ADR — coloured */}
                      <td className="text-right tabular-nums" style={{ padding: '5px 0 5px 8px', fontSize: 12, fontWeight: 700, color: adrColor(p.adr), letterSpacing: '-0.01em' }}>
                        {p.adr.toFixed(0)}
                      </td>

                      {/* Deaths — secondary, dimmed */}
                      <td className="text-right tabular-nums" style={{ padding: '5px 0 5px 8px', fontSize: 10, fontWeight: 500, color: '#374151' }}>
                        {p.deaths}
                      </td>

                      {/* HS% — secondary, dimmed */}
                      <td className="text-right tabular-nums" style={{ padding: '5px 0 5px 8px', fontSize: 10, fontWeight: 500, color: '#374151' }}>
                        {p.hsPercent.toFixed(0)}%
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ─── DraftPlayerStatsTable ───────────────────────────────────────────────────

type DraftSortKey = 'kills' | 'deaths' | 'kd' | 'avgAdr' | 'avgHs' | 'matchesPlayed'

export function DraftPlayerStatsTable({ stats }: { stats: import('@drxft/shared').TournamentPlayerStat[] }) {
  const [sort, setSort] = useState<{ key: DraftSortKey; dir: 'asc' | 'desc' }>({ key: 'kills', dir: 'desc' })

  if (!stats.length) {
    return (
      <div className="card text-center py-12 text-slate-500 text-sm">
        No hay estadísticas aún. Importá resultados desde FACEIT para verlas aquí.
      </div>
    )
  }

  const sorted = [...stats].sort((a, b) => sort.dir === 'desc' ? b[sort.key] - a[sort.key] : a[sort.key] - b[sort.key])

  const col = (key: DraftSortKey, label: string) => (
    <th onClick={() => setSort(prev => ({ key, dir: prev.key === key && prev.dir === 'desc' ? 'asc' : 'desc' }))}
      className={`text-center pb-2 cursor-pointer select-none px-1 hover:text-slate-200 transition-colors ${sort.key === key ? 'text-brand-400' : 'text-slate-500'}`}>
      {label}{sort.key === key ? (sort.dir === 'desc' ? ' ↓' : ' ↑') : ''}
    </th>
  )

  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-xs min-w-[520px]">
        <thead>
          <tr className="border-b border-slate-700">
            <th className="text-left pb-2 text-slate-500 w-6 pr-2">#</th>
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
              <td className="py-2 pr-2 text-slate-400 font-mono text-[11px] w-6 select-none">{i + 1}</td>
              <td className="py-2">
                {p.user?.steamId ? (
                  <UserPopover steamId={p.user.steamId} steamUsername={p.user.steamUsername} steamAvatar={p.user.steamAvatar}>
                    <div className="flex items-center gap-2">
                      {(p.user?.steamAvatar || p.faceitAvatar) && (
                        <img src={p.user?.steamAvatar ?? p.faceitAvatar!} alt="" className="w-5 h-5 rounded-full shrink-0" />
                      )}
                      <span className={`font-medium hover:text-brand-400 transition-colors ${i === 0 ? 'text-yellow-300' : 'text-slate-200'}`}>{p.nickname}</span>
                      {p.user?.faceitLevel && <FaceitLevelBadge level={p.user.faceitLevel} elo={null} size="xs" />}
                    </div>
                  </UserPopover>
                ) : (
                  <div className="flex items-center gap-2">
                    {(p.user?.steamAvatar || p.faceitAvatar) && (
                      <img src={p.user?.steamAvatar ?? p.faceitAvatar!} alt="" className="w-5 h-5 rounded-full shrink-0" />
                    )}
                    {p.user?.faceitLevel && <FaceitLevelBadge level={p.user.faceitLevel} elo={null} size="xs" />}
                    <span className={`font-medium ${i === 0 ? 'text-yellow-300' : 'text-slate-200'}`}>{p.nickname}</span>
                  </div>
                )}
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

// ─── Step indicator ───────────────────────────────────────────────────────────

function StepIndicator({ current, total }: { current: number; total: number }) {
  return (
    <div className="flex items-center gap-1 text-sm">
      {Array.from({ length: total }, (_, i) => i + 1).map(s => (
        <span key={s} className="flex items-center gap-1">
          <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold border transition-colors ${
            s < current ? 'border-green-500 bg-green-950 text-green-400'
            : s === current ? 'border-brand-500 bg-brand-950 text-brand-300'
            : 'border-slate-700 bg-slate-900 text-slate-400'
          }`}>
            {s < current ? '✓' : s}
          </span>
          {s < total && (
            <span className={`w-5 h-px ${s < current ? 'bg-green-800' : 'bg-slate-700'}`} />
          )}
        </span>
      ))}
    </div>
  )
}

// ─── PlayoffBracketEditor ─────────────────────────────────────────────────────

function computeDefaultSeeds(standings: ZoneStandingsRow[]): string[] {
  // Collect only advancing teams from each zone with their stats
  const allAdvancing: { teamId: string; points: number; roundDiff: number; roundsFor: number }[] = []
  for (const { standings: rows, teamsAdvancing } of standings) {
    for (const row of rows.slice(0, teamsAdvancing)) {
      allAdvancing.push({
        teamId: row.teamId,
        points: row.points,
        roundDiff: row.roundDiff,
        roundsFor: row.roundsFor,
      })
    }
  }

  // Global ranking: best team first, worst last
  // Tiebreaker: points → round diff → rounds for
  allAdvancing.sort((a, b) =>
    b.points - a.points || b.roundDiff - a.roundDiff || b.roundsFor - a.roundsFor
  )

  return allAdvancing.map(t => t.teamId)
}

// Same bracket seeding algorithm as the backend bracketSeedOrder().
// seeds[] is in rank order (index 0 = best seed).
// Returns pairs of seed indices that will face each other in the first round,
// in the correct bracket order so top seeds are on opposite halves.
function getBracketPairs(n: number): Array<[number, number] | [number, null]> {
  let size = 1
  while (size < n) size *= 2

  let positions = [1]
  let current = 1
  while (current < size) {
    current *= 2
    const next: number[] = []
    for (const p of positions) {
      next.push(p)
      next.push(current + 1 - p)
    }
    positions = next
  }

  const pairs: Array<[number, number] | [number, null]> = []
  for (let i = 0; i < positions.length; i += 2) {
    const idx1 = positions[i] - 1     // 0-indexed into seeds[]
    const idx2 = positions[i + 1] - 1
    const real1 = idx1 < n
    const real2 = idx2 < n
    if (!real1 && !real2) continue
    if (!real2) pairs.push([idx1, null]) // bye
    else        pairs.push([idx1, idx2])
  }
  return pairs
}

export function PlayoffBracketEditor({
  standings,
  tournamentId,
  onGenerated,
}: {
  standings: ZoneStandingsRow[]
  tournamentId: string
  onGenerated: () => void
}) {
  const [seeds, setSeeds] = useState<string[]>(() => computeDefaultSeeds(standings))
  const [selected, setSelected] = useState<number | null>(null)

  // Build team info map — include ALL teams for label lookup, rank reflects zone position
  const teamInfo = new Map<string, { name: string; zone: number; rank: number; advancing: boolean }>()
  standings.forEach(({ zone, teamsAdvancing, standings: rows }) => {
    rows.forEach((row, idx) => {
      teamInfo.set(row.teamId, {
        name: row.name ?? `Team ${row.teamNumber}`,
        zone,
        rank: idx + 1,
        advancing: idx < teamsAdvancing,
      })
    })
  })

  function handleSlotClick(idx: number) {
    if (selected === null) {
      setSelected(idx)
      return
    }
    if (selected === idx) {
      setSelected(null)
      return
    }
    // Swap the two slots
    setSeeds(prev => {
      const next = [...prev]
      ;[next[selected], next[idx]] = [next[idx], next[selected]]
      return next
    })
    setSelected(null)
  }

  const generateMut = useMutation({
    mutationFn: () => api.post('/matches/generate-playoffs', { tournamentId, orderedTeamIds: seeds }),
    onSuccess: () => onGenerated(),
  })

  const pairs = getBracketPairs(seeds.length)
  const phaseLabel = getRoundLabel(pairs.filter(([,b]) => b !== null).length)

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-semibold text-slate-200">Configurar cruces del playoff</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Hacé click en dos equipos para intercambiar su posición en el bracket.
          </p>
        </div>
        <button
          onClick={() => setSeeds(computeDefaultSeeds(standings))}
          className="text-xs text-slate-400 hover:text-slate-200 underline"
        >
          Restablecer
        </button>
      </div>

      {/* Matchup cards */}
      <div className="space-y-2">
        <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">{phaseLabel}</p>
        {pairs.map(([aIdx, bIdx], i) => {
          const aId = seeds[aIdx]
          const aInfo = teamInfo.get(aId)
          const bInfo = bIdx !== null ? teamInfo.get(seeds[bIdx]) : null
          const isBye = bIdx === null

          return (
            <div key={i} className="card flex items-center gap-3 py-3">
              <span className="text-xs text-slate-400 w-5 shrink-0 text-center">{i + 1}</span>

              {/* Team A slot */}
              <button
                onClick={() => !isBye && handleSlotClick(aIdx)}
                className={`flex-1 flex items-center gap-2 px-3 py-2 rounded-lg border transition-colors text-left
                  ${selected === aIdx
                    ? 'border-brand-500 bg-brand-950/40 ring-1 ring-brand-500'
                    : selected !== null && !isBye
                      ? 'border-slate-600 bg-slate-800 hover:border-brand-600'
                      : 'border-slate-700 bg-slate-800 hover:border-slate-500'
                  }`}
              >
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-slate-100 truncate">{aInfo?.name ?? aId}</p>
                  <p className="text-xs text-slate-500">Zona {aInfo?.zone} · {aInfo?.rank}°</p>
                </div>
              </button>

              {isBye ? (
                <div className="flex-1 flex items-center px-3 py-2 rounded-lg border border-dashed border-slate-700/40 bg-slate-900/30">
                  <p className="text-xs text-slate-400 italic">Pasa directo (bye)</p>
                </div>
              ) : (
                <>
                  <span className="text-xs font-bold text-slate-400 shrink-0">VS</span>
                  <button
                    onClick={() => handleSlotClick(bIdx!)}
                    className={`flex-1 flex items-center gap-2 px-3 py-2 rounded-lg border transition-colors text-left
                      ${selected === bIdx
                        ? 'border-brand-500 bg-brand-950/40 ring-1 ring-brand-500'
                        : selected !== null
                          ? 'border-slate-600 bg-slate-800 hover:border-brand-600'
                          : 'border-slate-700 bg-slate-800 hover:border-slate-500'
                      }`}
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-slate-100 truncate">{bInfo?.name ?? seeds[bIdx!]}</p>
                      <p className="text-xs text-slate-500">Zona {bInfo?.zone} · {bInfo?.rank}°</p>
                    </div>
                  </button>
                </>
              )}
            </div>
          )
        })}
      </div>

      {generateMut.isError && (
        <p className="text-red-400 text-sm">{(generateMut.error as any)?.response?.data?.error ?? 'Error al generar el bracket'}</p>
      )}

      <button
        onClick={() => generateMut.mutate()}
        disabled={generateMut.isPending}
        className="btn-primary w-full"
      >
        {generateMut.isPending ? 'Generando...' : '⚡ Confirmar y generar bracket'}
      </button>
    </div>
  )
}

// ─── PremadeTeamReview ────────────────────────────────────────────────────────

function PremadeTeamReview({
  tournamentId,
  registrations,
  allPlayers,
  onBack,
  onNext,
  onDeleted,
}: {
  tournamentId: string
  registrations: any[]
  allPlayers: PoolPlayer[]
  onBack: () => void
  onNext: () => void
  onDeleted: () => void
}) {
  const [confirmingId, setConfirmingId] = useState<string | null>(null)

  const deleteMut = useMutation({
    mutationFn: (registrationId: string) =>
      api.delete(`/tournaments/${tournamentId}/registrations/${registrationId}`),
    onSuccess: () => { setConfirmingId(null); onDeleted() },
  })

  return (
    <div className="space-y-4 max-w-lg">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 className="text-base font-semibold text-slate-200">
          Paso 2 — Equipos inscriptos ({allPlayers.length})
        </h2>
        <div className="flex items-center gap-2">
          <button onClick={onBack} className="btn-secondary text-sm">← Volver</button>
          <button onClick={onNext} disabled={allPlayers.length < 2} className="btn-primary text-sm">
            Siguiente →
          </button>
        </div>
      </div>

      <div className="space-y-2">
        {allPlayers.map((captain, i) => {
          const reg = registrations.find((r: any) => r.user?.id === captain.id)
          const teamName = reg?.faceitTeamName ?? `Team ${captain.steamUsername}`
          const avgElo = reg?.faceitTeamAvgElo ?? null
          const isConfirming = confirmingId === reg?.id
          // For PREMADE tournaments use the team's FACEIT avatar; fall back to captain's Steam avatar
          const avatar = reg?.faceitTeamAvatar || captain.steamAvatar

          return (
            <div
              key={captain.id}
              className={`flex items-center gap-3 p-3 rounded-lg border transition-colors
                ${isConfirming ? 'bg-red-950/40 border-red-700' : 'bg-slate-800 border-slate-700'}`}
            >
              <span className="text-xs font-bold text-slate-500 w-5 shrink-0">{i + 1}</span>

              {avatar
                ? <img src={avatar} alt="" className="w-8 h-8 rounded-full shrink-0 object-cover" />
                : <div className="w-8 h-8 rounded-full bg-slate-700 shrink-0 flex items-center justify-center text-slate-500 text-xs">?</div>}

              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-slate-100 truncate">{teamName}</p>
                <p className="text-xs text-slate-500 truncate">cap. {captain.steamUsername}</p>
              </div>

              {avgElo != null && !isConfirming && (
                <div className="shrink-0 text-right">
                  <div className="text-sm font-bold text-brand-400 leading-none">{avgElo}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">avg elo</div>
                </div>
              )}

              {isConfirming ? (
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-xs text-red-400">¿Eliminar?</span>
                  <button
                    onClick={() => deleteMut.mutate(reg.id)}
                    disabled={deleteMut.isPending}
                    className="text-xs px-2 py-1 rounded bg-red-700 hover:bg-red-600 text-white font-medium"
                  >
                    {deleteMut.isPending ? '...' : 'Sí'}
                  </button>
                  <button
                    onClick={() => setConfirmingId(null)}
                    className="text-xs px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-slate-300"
                  >
                    No
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setConfirmingId(reg?.id ?? null)}
                  className="shrink-0 w-7 h-7 flex items-center justify-center rounded-full
                    text-slate-400 hover:text-red-400 hover:bg-red-950/40 transition-colors text-sm"
                  title="Eliminar equipo"
                >
                  ✕
                </button>
              )}
            </div>
          )
        })}
      </div>

      {allPlayers.length < 2 && (
        <p className="text-xs text-yellow-400">Se necesitan al menos 2 equipos para continuar.</p>
      )}
    </div>
  )
}

// ─── GeneratePlayoffsButton ──────────────────────────────────────────────────

function GeneratePlayoffsButton({ tournamentId, onGenerated }: { tournamentId: string; onGenerated: () => void }) {
  const mut = useMutation({
    mutationFn: () => api.post('/matches/generate-playoffs', { tournamentId }),
    onSuccess: () => onGenerated(),
  })
  return (
    <button
      onClick={() => mut.mutate()}
      disabled={mut.isPending}
      className="btn-primary text-sm mx-auto"
    >
      {mut.isPending ? 'Generando...' : '⚡ Generar bracket de playoffs'}
    </button>
  )
}

// ─── CloseTournamentButton ───────────────────────────────────────────────────

export function CloseTournamentButton({
  tournamentId,
  winnerName,
  onClosed,
}: {
  tournamentId: string
  winnerName: string | null   // null = final not played yet
  onClosed: () => void
}) {
  const [confirmed, setConfirmed] = useState(false)
  const isReady = !!winnerName

  const closeMut = useMutation({
    mutationFn: () => api.post(`/tournaments/${tournamentId}/close`),
    onSuccess: () => { setConfirmed(false); onClosed() },
  })

  if (!confirmed) {
    return (
      <button
        onClick={() => isReady && setConfirmed(true)}
        disabled={!isReady}
        title={isReady ? undefined : 'La final aún no tiene ganador'}
        className="btn-primary text-sm disabled:opacity-40 disabled:cursor-not-allowed"
      >
        🏆 Finalizar Torneo
      </button>
    )
  }

  return (
    <div className="flex items-center gap-2 bg-slate-800 border border-yellow-700 rounded-lg px-3 py-1.5">
      <span className="text-xs text-slate-300">
        ¿Confirmar? Ganador: <span className="text-yellow-300 font-semibold">{winnerName}</span>
      </span>
      <button
        onClick={() => closeMut.mutate()}
        disabled={closeMut.isPending}
        className="btn-primary text-xs"
      >
        {closeMut.isPending ? '...' : 'Confirmar'}
      </button>
      <button onClick={() => setConfirmed(false)} className="btn-secondary text-xs">
        Cancelar
      </button>
    </div>
  )
}

// ─── Live Draft Room ──────────────────────────────────────────────────────────

type DraftPoolPlayer = DraftState['pickPool'][number]

function DraftPlayerSlot({
  player,
  isCaptain = false,
}: {
  player: DraftPoolPlayer
  isCaptain?: boolean
}) {
  const isTopRanked = player.faceitRanking != null && player.faceitRanking > 1 && player.faceitRanking <= 1000

  return (
    <div className={`flex items-center gap-2 p-1.5 rounded-md ${isCaptain ? 'bg-brand-900/30' : 'bg-slate-800/50'}`}>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-medium text-slate-200 truncate leading-tight">{player.steamUsername}</p>
        {(player.primaryRole || player.secondaryRole) && (
          <div className="flex items-center gap-1 flex-wrap mt-0.5">
            {player.primaryRole && (
              <span className={`text-[9px] px-1 py-0 rounded-full border font-medium leading-tight ${ROLE_COLORS[player.primaryRole as PlayerRole]}`}>
                {ROLE_LABELS[player.primaryRole as PlayerRole]}
              </span>
            )}
            {player.secondaryRole && (
              <span className={`text-[9px] px-1 py-0 rounded-full border font-medium leading-tight opacity-50 ${ROLE_COLORS[player.secondaryRole as PlayerRole]}`}>
                {ROLE_LABELS[player.secondaryRole as PlayerRole]}
              </span>
            )}
          </div>
        )}
      </div>
      <div className="shrink-0 flex items-center gap-1">
        {player.faceitLevel && (
          isTopRanked
            ? <span className="text-xs font-bold" style={{ color: '#AA1111' }}>#{player.faceitRanking}</span>
            : <FaceitLevelBadge level={player.faceitLevel} size="sm" />
        )}
      </div>
    </div>
  )
}

function CollapsibleTeamCard({
  team,
  isCurrentTeam,
  emptySlots,
}: {
  team: DraftState['teams'][number]
  isCurrentTeam: boolean
  emptySlots: number
}) {
  const [open, setOpen] = useState(isCurrentTeam)

  // Auto-expand when it's this team's turn; auto-collapse when it stops being their turn
  const wasCurrentRef = useRef(isCurrentTeam)
  useEffect(() => {
    if (isCurrentTeam) {
      setOpen(true)
    } else if (wasCurrentRef.current) {
      setOpen(false)
    }
    wasCurrentRef.current = isCurrentTeam
  }, [isCurrentTeam])

  return (
    <div
      className={`card transition-all duration-300 ${
        isCurrentTeam
          ? 'border-yellow-500/60 shadow-[0_0_16px_rgba(234,179,8,0.2)]'
          : 'border-slate-700'
      }`}
    >
      {/* Header — siempre visible */}
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between gap-2"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {isCurrentTeam && <span className="text-yellow-400 text-sm animate-pulse shrink-0">🎙</span>}
          <span className={`text-[11px] font-extrabold tracking-wide uppercase truncate ${isCurrentTeam ? 'text-yellow-400' : 'text-slate-300'}`}>
            {team.name ?? `Team ${team.captain.steamUsername}`}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className={`text-xs tabular-nums ${emptySlots === 0 ? 'text-green-400' : 'text-slate-500'}`}>
            {5 - emptySlots}/5
          </span>
          <svg className={`w-3 h-3 text-slate-500 transition-transform shrink-0 ${open ? 'rotate-90' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
        </div>
      </button>

      {/* Contenido colapsable */}
      {open && (
        <div className="mt-2 space-y-1.5">
          <DraftPlayerSlot player={team.captain} isCaptain />

          {team.members.map(m => (
            <DraftPlayerSlot key={m.id} player={m.user} />
          ))}

          {Array.from({ length: emptySlots }).map((_, idx) => (
            <div
              key={`empty-${idx}`}
              className={`h-8 rounded-md border border-dashed flex items-center justify-center ${
                isCurrentTeam && idx === 0
                  ? 'border-yellow-500/50 animate-pulse'
                  : 'border-slate-700/50'
              }`}
            >
              {isCurrentTeam && idx === 0 && (
                <span className="text-[10px] text-slate-400">eligiendo...</span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── CompletedMyTeamPanel ────────────────────────────────────────────────────

type VerifyResult =
  | { ok: true;  faceitTeamName: string }
  | {
      ok: false
      error: string
      missingPlayers?: string[]
      noFaceitPlayers?: string[]
      debug?: {
        faceitTeamMemberIds: string[]
        faceitMembersRaw: Record<string, unknown>[]
        ourPlayers: { display: string; faceitId: string | null; inTeam: boolean }[]
      }
    }

function CompletedMyTeamPanel({
  team,
  tournamentId,
  isConfirmed,
  isAdmin = false,
}: {
  team: DraftState['teams'][number]
  tournamentId: string
  isConfirmed: boolean
  isAdmin?: boolean
}) {
  const queryClient = useQueryClient()
  const [faceitTeamUrl, setFaceitTeamUrl] = useState('')
  const [verifyResult, setVerifyResult]   = useState<VerifyResult | null>(null)

  // Admin-only: inline nickname editing
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftNick, setDraftNick] = useState('')

  const nickMutation = useMutation({
    mutationFn: ({ userId, nickname }: { userId: string; nickname: string }) =>
      api.patch(`/users/${userId}/faceit-nickname`, { faceitNickname: nickname }).then(r => r.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['draft-state', tournamentId] })
      setEditingId(null)
    },
  })

  function startNickEdit(userId: string, current: string | null | undefined) {
    setEditingId(userId)
    setDraftNick(current ?? '')
    nickMutation.reset()
  }
  function cancelNickEdit() { setEditingId(null); nickMutation.reset() }
  function saveNickEdit(userId: string) { nickMutation.mutate({ userId, nickname: draftNick }) }

  const players = [
    { ...team.captain, isCaptain: true },
    ...team.members.map(m => ({ ...m.user, isCaptain: false })),
  ]

  // Team-level aggregates
  const eloPlayers = players.filter(p => p.faceitElo)
  const avgElo = eloPlayers.length > 0
    ? Math.round(eloPlayers.reduce((s, p) => s + p.faceitElo!, 0) / eloPlayers.length)
    : null

  const allRoles = players
    .flatMap(p => [p.primaryRole, p.secondaryRole])
    .filter(Boolean) as PlayerRole[]
  const uniqueRoles = Array.from(new Set(allRoles))

  const teamDisplayName = team.name ?? `Team ${team.captain.steamUsername}`

  // Team stat averages (skip nulls)
  function teamAvg(getter: (p: typeof players[number]) => number | null | undefined) {
    const vals = players.map(getter).filter((v): v is number => v != null)
    return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null
  }
  const teamStats = {
    kills:   teamAvg(p => (p as any).avgKills),
    kd:      teamAvg(p => p.kd),
    wr:      teamAvg(p => p.winRate),
    hs:      teamAvg(p => p.hsPercent),
    adr:     teamAvg(p => p.adr),
  }

  const verifyMutation = useMutation({
    mutationFn: () =>
      api.post<VerifyResult>(
        `/tournaments/${tournamentId}/teams/${team.id}/verify-faceit`,
        { faceitTeamUrl }
      ).then(r => r.data),
    onSuccess:  (data) => setVerifyResult(data),
    onError: (err: any) => {
      const msg = err?.response?.data?.error ?? 'Error al verificar. Intentá de nuevo.'
      setVerifyResult({ ok: false, error: msg })
    },
  })

  return (
    <div className="space-y-6">

      {/* ── 1. TEAM IDENTITY CARD ──────────────────────────────────────── */}
      <div className={`relative rounded-xl border overflow-hidden ${
        isConfirmed ? 'border-green-700/40' : 'border-slate-600/40'
      }`}>
        {/* left accent stripe */}
        <div className={`absolute left-0 top-0 bottom-0 w-[3px] ${
          isConfirmed ? 'bg-green-500' : 'bg-[#FF5500]'
        }`} />
        <div className="pl-5 pr-4 py-4 bg-slate-800/40">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-2 min-w-0">
              <div>
                <p className="text-[9px] uppercase tracking-widest text-slate-500 font-semibold mb-0.5">Tu equipo</p>
                <h3 className="text-2xl font-black tracking-tight text-white leading-none truncate">
                  {teamDisplayName}
                </h3>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {avgElo && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold tabular-nums bg-slate-700/60 border border-slate-600/40 px-2 py-1 rounded-md text-slate-200">
                    <span className="text-[8px] text-slate-500 uppercase tracking-wide font-semibold">AVG ELO</span>
                    <span style={{ color: '#f0f8ff' }}>{avgElo}</span>
                  </span>
                )}
                <span className="inline-flex items-center gap-1 text-[10px] bg-slate-700/60 border border-slate-600/40 px-2 py-1 rounded-md">
                  <span className="text-[8px] text-slate-500 uppercase tracking-wide font-semibold">CAP</span>
                  <span className="font-bold text-slate-100">{team.captain.faceitNickname ?? team.captain.steamUsername}</span>
                </span>
              </div>
            </div>
            <div className="shrink-0 text-right">
              {isConfirmed ? (
                <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-green-400 bg-green-900/40 px-2.5 py-1 rounded-full border border-green-700/40">
                  <svg className="w-2.5 h-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
                  VERIFICADO
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-amber-400/80 bg-amber-950/30 px-2.5 py-1 rounded-full border border-amber-800/30">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
                  PENDIENTE
                </span>
              )}
            </div>
          </div>

          {/* Team avg stats strip */}
          <p className="text-[9px] uppercase tracking-widest text-slate-500 font-bold mt-3 mb-1.5">Team Stats</p>
          <div className="grid grid-cols-5 rounded-lg overflow-hidden border border-slate-700/40 divide-x divide-slate-700/40">
            {([
              { label: 'KILLS',  stat: 'kills' as StatType, val: teamStats.kills, fmt: (v: number) => Math.round(v).toString() },
              { label: 'K/D',    stat: 'kd'    as StatType, val: teamStats.kd,    fmt: (v: number) => v.toFixed(2) },
              { label: 'WR',     stat: 'wr'    as StatType, val: teamStats.wr,    fmt: (v: number) => `${Math.round(v)}%` },
              { label: 'HS%',    stat: 'hs'    as StatType, val: teamStats.hs,    fmt: (v: number) => `${Math.round(v)}%` },
              { label: 'ADR',    stat: 'adr'   as StatType, val: teamStats.adr,   fmt: (v: number) => v.toFixed(0) },
            ]).map(({ label, stat, val, fmt }) => (
              <div key={label} className="flex flex-col items-center py-2 bg-slate-900/40">
                <span className="text-[8px] text-slate-500 leading-none font-medium uppercase tracking-wide">{label}</span>
                <span className={`text-sm font-black leading-none mt-1 tabular-nums ${getStatColor(stat, val)}`}>
                  {val != null ? fmt(val) : '—'}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── 3. PLAYER MINI CARDS ───────────────────────────────────────── */}
      <div className="border-t border-slate-700/40" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2">
        {players.map(p => {
          const isMissing = verifyResult?.ok === false && !!p.faceitNickname &&
            (verifyResult.missingPlayers?.includes(p.faceitNickname) ?? false)
          const noFaceit = verifyResult?.ok === false && !p.faceitNickname &&
            (verifyResult.noFaceitPlayers?.includes(p.steamUsername) ?? false)

          return (
            <div key={p.id} className={`group rounded-xl border overflow-hidden transition-colors ${
              isMissing   ? 'border-red-600/50 bg-red-950/15'
              : noFaceit  ? 'border-yellow-600/50 bg-yellow-950/15'
              : p.isCaptain ? 'border-brand-600/35 bg-brand-950/15'
              : 'border-slate-700/40 bg-slate-800/25'
            }`}>

              {/* Identity section */}
              <div className="p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <Link to={`/profile/${p.steamId}`} className="relative shrink-0 block">
                    {p.steamAvatar
                      ? <img src={p.steamAvatar} className="w-9 h-9 rounded-lg object-cover" alt="" />
                      : <div className="w-9 h-9 rounded-lg bg-slate-700" />
                    }
                    {p.faceitLevel != null && (
                      <span className="absolute -bottom-1 -right-1">
                        <FaceitLevelBadge level={p.faceitLevel} elo={null} size="sm" />
                      </span>
                    )}
                  </Link>
                  <div className="min-w-0 flex-1">
                    {/* Name row + admin edit */}
                    {isAdmin && editingId === p.id ? (
                      <div className="flex items-center gap-1">
                        <input
                          autoFocus
                          type="text"
                          value={draftNick}
                          onChange={e => { nickMutation.reset(); setDraftNick(e.target.value) }}
                          onKeyDown={e => {
                            if (e.key === 'Enter') saveNickEdit(p.id)
                            if (e.key === 'Escape') cancelNickEdit()
                          }}
                          placeholder="faceit nickname"
                          className="flex-1 min-w-0 bg-slate-900 border border-brand-500/60 rounded px-1.5 py-0.5 text-[10px] text-slate-100 font-mono focus:outline-none focus:border-brand-400"
                          disabled={nickMutation.isPending}
                        />
                        <button onClick={() => saveNickEdit(p.id)} disabled={nickMutation.isPending}
                          className="shrink-0 text-[9px] px-1.5 py-0.5 rounded bg-brand-600 text-white hover:bg-brand-500 disabled:opacity-50 font-bold">
                          {nickMutation.isPending ? '…' : '✓'}
                        </button>
                        <button onClick={cancelNickEdit}
                          className="shrink-0 text-[9px] px-1.5 py-0.5 rounded bg-slate-700 text-slate-300 hover:bg-slate-600">
                          ✕
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1 flex-wrap">
                        <Link to={`/profile/${p.steamId}`} className="text-[11px] font-bold text-slate-100 leading-tight truncate hover:text-[#00b4ff] transition-colors">
                          {p.faceitNickname ?? p.steamUsername}
                        </Link>
                        {p.isCaptain && (
                          <span className="text-[8px] bg-brand-500/20 text-brand-400 px-1 rounded font-black uppercase tracking-wide shrink-0">C</span>
                        )}
                        {isAdmin && (
                          <button
                            onClick={() => startNickEdit(p.id, p.faceitNickname)}
                            className="shrink-0 opacity-0 group-hover:opacity-100 text-slate-400 hover:text-brand-400 transition-all"
                            title="Editar nickname FACEIT"
                          >
                            <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536M9 13l6.586-6.586a2 2 0 012.828 0l.172.172a2 2 0 010 2.828L12 16H9v-3z"/>
                            </svg>
                          </button>
                        )}
                      </div>
                    )}
                    {nickMutation.isError && editingId === p.id && (
                      <p className="text-[9px] text-red-400 mt-0.5">
                        {(nickMutation.error as any)?.response?.data?.error ?? 'Error al guardar'}
                      </p>
                    )}
                    {p.faceitNickname && p.faceitNickname !== p.steamUsername && (
                      <p className="text-[9px] text-slate-500 truncate leading-tight">{p.steamUsername}</p>
                    )}
                    {p.faceitElo && (
                      <p className="text-[9px] text-slate-500 tabular-nums leading-tight">{p.faceitElo} ELO</p>
                    )}
                  </div>
                </div>

                {/* Role pills */}
                {(p.primaryRole || p.secondaryRole) && (
                  <div className="flex gap-1 flex-wrap">
                    {p.primaryRole && (
                      <span className={`text-[8px] px-1 py-0 rounded border font-semibold leading-tight ${ROLE_COLORS[p.primaryRole as PlayerRole]}`}>
                        {ROLE_LABELS[p.primaryRole as PlayerRole]}
                      </span>
                    )}
                    {p.secondaryRole && (
                      <span className={`text-[8px] px-1 py-0 rounded border font-semibold leading-tight opacity-50 ${ROLE_COLORS[p.secondaryRole as PlayerRole]}`}>
                        {ROLE_LABELS[p.secondaryRole as PlayerRole]}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Stats strip */}
              <div className="grid grid-cols-5 border-t border-slate-700/30 divide-x divide-slate-700/30">
                {([
                  { label: 'KILLS', stat: 'kills' as StatType, val: (p as any).avgKills, fmt: (v: number) => Math.round(v).toString() },
                  { label: 'K/D', stat: 'kd'    as StatType, val: p.kd,                fmt: (v: number) => v.toFixed(2) },
                  { label: 'WR',  stat: 'wr'    as StatType, val: p.winRate,           fmt: (v: number) => `${Math.round(v)}%` },
                  { label: 'HS',  stat: 'hs'    as StatType, val: p.hsPercent,         fmt: (v: number) => `${Math.round(v)}%` },
                  { label: 'ADR', stat: 'adr'   as StatType, val: p.adr,               fmt: (v: number) => v.toFixed(0) },
                ]).map(({ label, stat, val, fmt }) => (
                  <div key={label} className="flex flex-col items-center py-1.5 bg-slate-900/30">
                    <span className="text-[8px] text-slate-500 leading-none font-medium">{label}</span>
                    <span className={`text-[10px] font-bold leading-none mt-0.5 tabular-nums ${getStatColor(stat, val)}`}>
                      {val != null ? fmt(val) : '—'}
                    </span>
                  </div>
                ))}
              </div>

              {/* FACEIT profile link */}
              <div className="px-2 pb-2">
                {p.faceitNickname ? (
                  <a
                    href={`https://www.faceit.com/en/players/${p.faceitNickname}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-center gap-1.5 w-full text-[9px] font-semibold py-1 rounded border border-slate-600/35 bg-slate-700/40 text-slate-400 hover:bg-orange-600/15 hover:text-orange-400 hover:border-orange-600/30 transition-colors"
                  >
                    FACEIT
                    <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
                    </svg>
                  </a>
                ) : (
                  <p className="text-[9px] text-slate-400 italic text-center py-1">Sin cuenta FACEIT</p>
                )}
              </div>

              {/* Error flags */}
              {(isMissing || noFaceit) && (
                <div className={`mx-2 mb-2 text-[9px] font-bold text-center py-1 rounded ${
                  isMissing ? 'bg-red-900/50 text-red-400' : 'bg-yellow-900/50 text-yellow-400'
                }`}>
                  {isMissing ? '✗ Falta en el equipo' : '⚠ Sin cuenta FACEIT'}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* ── 4. INFO BOX + VERIFY ───────────────────────────────────────── */}
      {!isConfirmed && (
        <div className="rounded-xl border border-slate-700/40 bg-slate-800/20 px-4 py-3 flex items-start gap-3">
          <svg className="w-4 h-4 text-brand-400 shrink-0 mt-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
          <p className="text-xs text-slate-400 leading-relaxed">
            Agregá a tus teammates a FACEIT como amigo, invitalos al equipo y una vez que estén todos dentro confirmá el team.
          </p>
        </div>
      )}

      {/* ── 5. VERIFY PANEL ────────────────────────────────────────────── */}
      {isConfirmed ? (
        <div className="rounded-xl border border-green-600/30 bg-green-950/15 px-5 py-4 flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-green-500/15 border border-green-500/35 flex items-center justify-center shrink-0">
            <svg className="w-4 h-4 text-green-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
          </div>
          <div>
            <p className="text-sm font-bold text-green-300 leading-tight">Equipo verificado</p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Roster confirmado — esperando al organizador para generar el bracket.
            </p>
          </div>
        </div>
      ) : (
        <div className="relative rounded-xl border border-[#FF5500]/25 bg-[#FF5500]/[0.06] p-4 space-y-3 overflow-hidden">
          {/* subtle FACEIT orange glow top edge */}
          <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-[#FF5500]/60 to-transparent" />

          {/* Header */}
          <div className="flex items-center gap-2 mb-1">
            {/* FACEIT logo */}
            <svg className="w-4 h-4 text-[#FF5500] shrink-0" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M21 4.134c0-.143-.17-.18-.238-.071-2.177 3.553-3.436 5.563-4.525 7.429H3.174c-.17 0-.238.215-.102.287 5.41 2.153 13.233 5.42 17.622 7.214.102.036.306-.072.306-.144V4.134z" fill="currentColor"/>
            </svg>
            <p className="text-[9px] uppercase tracking-widest font-bold text-[#FF5500]/80">
              Verificar equipo en FACEIT
            </p>
          </div>

          {/* URL input */}
          <div>
            <label className="text-[8px] uppercase tracking-widest font-bold text-slate-500 block mb-1.5">
              Link de tu equipo de FACEIT
            </label>
            <div className={`flex items-center gap-2 rounded-lg border bg-slate-900/80 px-3 transition-colors ${
              faceitTeamUrl.includes('faceit.com') ? 'border-green-600/40' : 'border-slate-700/60 focus-within:border-[#FF5500]/50'
            }`}>
              <input
                type="text"
                value={faceitTeamUrl}
                onChange={e => { setFaceitTeamUrl(e.target.value); setVerifyResult(null) }}
                placeholder="https://www.faceit.com/en/teams/..."
                className="flex-1 bg-transparent py-2.5 text-sm text-slate-200 placeholder:text-slate-500 outline-none font-mono"
                disabled={verifyMutation.isPending}
              />
              {faceitTeamUrl.includes('faceit.com') && (
                <svg className="w-3 h-3 text-green-500 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
              )}
            </div>
            <p className="text-[9px] text-slate-500 mt-1">
              FACEIT → Teams → tu equipo → copiar URL del navegador
            </p>
          </div>

          {/* Error panel */}
          {verifyResult?.ok === false && (
            <div className="rounded-lg border border-red-700/35 bg-red-950/20 p-3 space-y-2">
              <p className="text-xs font-bold text-red-400 flex items-center gap-1.5">
                <svg className="w-3 h-3 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                Verificación fallida
              </p>
              <p className="text-[11px] text-red-300/80">{verifyResult.error}</p>
              {verifyResult.missingPlayers && verifyResult.missingPlayers.length > 0 && (
                <ul className="space-y-1">
                  {verifyResult.missingPlayers.map(nick => (
                    <li key={nick} className="text-[10px] text-red-300 flex items-center gap-1.5">
                      <span className="text-red-500 shrink-0">✗</span>
                      <span className="font-mono">{nick}</span>
                      <span className="text-red-400/50">no está en el equipo</span>
                    </li>
                  ))}
                </ul>
              )}
              {verifyResult.debug && (
                <details className="mt-1">
                  <summary className="text-[9px] text-slate-400 cursor-pointer hover:text-slate-400 select-none">🔍 Debug info</summary>
                  <div className="mt-2 space-y-2 text-[9px] font-mono">
                    <div>
                      <p className="text-slate-500 mb-1">IDs del equipo FACEIT ({verifyResult.debug.faceitTeamMemberIds.length}):</p>
                      {verifyResult.debug.faceitTeamMemberIds.length > 0
                        ? verifyResult.debug.faceitTeamMemberIds.map(id => <p key={id} className="text-slate-400 pl-2">• {id}</p>)
                        : <p className="text-yellow-400 pl-2">⚠ Sin IDs — posible problema con el campo del API</p>
                      }
                    </div>
                    <div>
                      <p className="text-slate-500 mb-1">Campos raw del miembro:</p>
                      <p className="text-slate-400 pl-2 break-all">{JSON.stringify(Object.keys(verifyResult.debug.faceitMembersRaw[0] ?? {}))}</p>
                    </div>
                    <div>
                      <p className="text-slate-500 mb-1">Nuestros jugadores:</p>
                      {verifyResult.debug.ourPlayers.map(op => (
                        <p key={op.display} className={`pl-2 ${op.inTeam ? 'text-green-400' : 'text-red-400'}`}>
                          {op.inTeam ? '✓' : '✗'} {op.display} — {op.faceitId ?? 'sin ID'}
                        </p>
                      ))}
                    </div>
                  </div>
                </details>
              )}
            </div>
          )}

          {/* Primary CTA */}
          <button
            onClick={() => verifyMutation.mutate()}
            disabled={!faceitTeamUrl.trim() || verifyMutation.isPending}
            className={`w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-bold tracking-wide transition-all ${
              faceitTeamUrl.trim() && !verifyMutation.isPending
                ? 'bg-[#FF5500] hover:bg-[#FF5500]/85 text-white shadow-lg shadow-[#FF5500]/25 hover:shadow-[#FF5500]/40 hover:scale-[1.01]'
                : 'bg-[#FF5500]/25 text-[#FF5500]/50 cursor-not-allowed'
            }`}
          >
            {verifyMutation.isPending ? (
              <><Spinner size="xs" /> Verificando con FACEIT...</>
            ) : (
              <>
                {/* FACEIT logo */}
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M21 4.134c0-.143-.17-.18-.238-.071-2.177 3.553-3.436 5.563-4.525 7.429H3.174c-.17 0-.238.215-.102.287 5.41 2.153 13.233 5.42 17.622 7.214.102.036.306-.072.306-.144V4.134z" fill="currentColor"/>
                </svg>
                Validar equipo en FACEIT
              </>
            )}
          </button>

        </div>
      )}

    </div>
  )
}

function AdminConfirmButtons({ teamId, isConfirmed, onConfirmTeam, onUnconfirmTeam }: {
  teamId: string
  isConfirmed: boolean
  onConfirmTeam: (id: string) => void
  onUnconfirmTeam: (id: string) => void
}) {
  const [pending, setPending] = useState(false)

  function handle(fn: (id: string) => void) {
    setPending(true)
    fn(teamId)
    setTimeout(() => setPending(false), 1500) // socket response has no callback, reset after 1.5s
  }

  return (
    <div className="flex gap-1.5">
      {!isConfirmed && (
        <button
          disabled={pending}
          onClick={() => handle(onConfirmTeam)}
          className="flex-1 flex items-center justify-center gap-1.5 text-xs py-1.5 rounded-lg bg-slate-700 text-slate-300 hover:bg-brand-600 hover:text-white transition-colors font-medium disabled:opacity-50"
        >
          {pending && <Spinner size="xs" />}
          {pending ? 'Confirmando...' : 'Confirmar manualmente'}
        </button>
      )}
      {isConfirmed && (
        <button
          disabled={pending}
          onClick={() => handle(onUnconfirmTeam)}
          className="flex-1 flex items-center justify-center gap-1.5 text-xs py-1.5 rounded-lg bg-slate-700 text-slate-500 hover:bg-red-900/60 hover:text-red-400 transition-colors font-medium disabled:opacity-50"
        >
          {pending && <Spinner size="xs" />}
          {pending ? 'Desconfirmando...' : 'Desconfirmar'}
        </button>
      )}
    </div>
  )
}

// ─── AdminTeamsOverview ───────────────────────────────────────────────────────

function AdminTeamsOverview({
  teams,
  confirmedTeams,
  tournamentId,
  onConfirmTeam,
  onUnconfirmTeam,
  onGenerateBracket,
  isGenerating,
}: {
  teams: DraftState['teams']
  confirmedTeams: string[]
  tournamentId: string
  onConfirmTeam: (teamId: string) => void
  onUnconfirmTeam: (teamId: string) => void
  onGenerateBracket: () => void
  isGenerating: boolean
}) {
  const queryClient = useQueryClient()
  const confirmedCount = teams.filter(t => confirmedTeams.includes(t.id)).length
  const allConfirmed = confirmedCount === teams.length

  const [showGenerateConfirm, setShowGenerateConfirm] = useState(false)

  // editingId: userId being edited; draftValue: current input value
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftValue, setDraftValue] = useState('')

  const nicknameMutation = useMutation({
    mutationFn: ({ userId, nickname }: { userId: string; nickname: string }) =>
      api.patch(`/users/${userId}/faceit-nickname`, { faceitNickname: nickname }).then(r => r.data),
    onSuccess: () => {
      // Refresh draft state so the new nickname is reflected immediately
      queryClient.invalidateQueries({ queryKey: ['draft-state', tournamentId] })
      setEditingId(null)
    },
  })

  function startEdit(userId: string, current: string | null | undefined) {
    setEditingId(userId)
    setDraftValue(current ?? '')
  }

  function cancelEdit() {
    setEditingId(null)
    nicknameMutation.reset()
  }

  function saveEdit(userId: string) {
    nicknameMutation.mutate({ userId, nickname: draftValue })
  }

  return (
    <div className="space-y-4">
      {/* Summary bar */}
      <div className="card flex items-center justify-between gap-3 flex-wrap">
        <div>
          <p className="text-sm font-semibold text-slate-100">
            {confirmedCount}/{teams.length} equipos confirmados
          </p>
          <p className="text-xs text-slate-400 mt-0.5">
            {allConfirmed
              ? 'Todos los equipos están listos. Podés generar el bracket.'
              : 'Esperando que los capitanes confirmen sus equipos en FACEIT.'}
          </p>
        </div>
        <button
          onClick={() => setShowGenerateConfirm(true)}
          disabled={isGenerating}
          className="btn-primary disabled:opacity-50"
        >
          {isGenerating ? 'Generando...' : '⚡ Generar Bracket'}
        </button>
      </div>

      {/* ── Confirmation modal ──────────────────────────────────────── */}
      {showGenerateConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="card max-w-sm w-full space-y-4 border-brand-700/60 shadow-2xl">
            <h3 className="font-semibold text-slate-100 text-base">⚡ Generar bracket</h3>

            {/* Confirmed / pending summary */}
            <div className="rounded-lg overflow-hidden border border-slate-700">
              <div className={`flex items-center justify-between px-3 py-2 ${
                allConfirmed ? 'bg-green-900/30' : 'bg-slate-800/60'
              }`}>
                <span className="text-xs text-slate-300">Equipos confirmados</span>
                <span className={`text-sm font-bold ${allConfirmed ? 'text-green-400' : 'text-slate-100'}`}>
                  {confirmedCount} / {teams.length}
                </span>
              </div>
              {!allConfirmed && (
                <div className="px-3 py-2 bg-yellow-950/30 border-t border-slate-700">
                  <p className="text-xs text-yellow-400/90 font-medium mb-1.5">
                    Equipos sin confirmar ({teams.length - confirmedCount}):
                  </p>
                  <ul className="space-y-0.5">
                    {teams
                      .filter(t => !confirmedTeams.includes(t.id))
                      .map(t => (
                        <li key={t.id} className="text-xs text-yellow-300/70 flex items-center gap-1.5">
                          <span className="text-yellow-600">•</span>
                          Team {t.captain.steamUsername}
                        </li>
                      ))}
                  </ul>
                </div>
              )}
            </div>

            <p className="text-sm text-slate-400">
              {allConfirmed
                ? 'Todos los equipos están listos. ¿Confirmás la generación del bracket?'
                : 'Algunos equipos aún no confirmaron su lineup en FACEIT. ¿Querés generar el bracket de todas formas?'}
            </p>

            <div className="flex gap-2">
              <button
                onClick={() => { setShowGenerateConfirm(false); onGenerateBracket() }}
                className="btn-primary flex-1"
              >
                Sí, generar
              </button>
              <button
                onClick={() => setShowGenerateConfirm(false)}
                className="btn-secondary flex-1"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Testing helper banner */}
      <div className="flex items-start gap-2 rounded-lg border border-yellow-700/40 bg-yellow-950/20 px-3 py-2.5 text-xs text-yellow-300/80">
        <span className="shrink-0 text-yellow-400 mt-0.5">🧪</span>
        <span>
          <strong className="text-yellow-300">Modo testing:</strong> hacé click en el ícono de lápiz junto al nickname de FACEIT de cualquier jugador para sobreescribirlo con un nombre real. Así podés verificar el equipo contra un equipo tuyo en FACEIT.
        </span>
      </div>

      {/* Teams grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {teams.map(team => {
          const isConfirmed = confirmedTeams.includes(team.id)
          const players = [
            { ...team.captain, isCaptain: true },
            ...team.members.map(m => ({ ...m.user, isCaptain: false })),
          ]
          return (
            <div
              key={team.id}
              className={`card space-y-2.5 transition-colors ${
                isConfirmed
                  ? 'border-green-700/50 bg-green-950/10'
                  : 'border-slate-700'
              }`}
            >
              {/* Team header */}
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] text-slate-500 uppercase tracking-wide">Equipo {team.teamNumber}</p>
                  <p className="text-sm font-bold text-slate-100 leading-tight">{team.name ?? `Team ${team.captain.steamUsername}`}</p>
                </div>
                {isConfirmed ? (
                  <span className="text-xs font-bold text-green-400 bg-green-900/40 px-2 py-0.5 rounded-full border border-green-700/40">
                    ✓ Listo
                  </span>
                ) : (
                  <span className="text-xs text-slate-500 bg-slate-800 px-2 py-0.5 rounded-full border border-slate-700">
                    Pendiente
                  </span>
                )}
              </div>

              {/* Players list with editable nicknames */}
              <div className="space-y-1.5">
                {players.map(p => (
                  <div key={p.id}>
                    {/* Steam username row */}
                    <div className="flex items-center gap-2">
                      <Link to={`/profile/${p.steamId}`} className="shrink-0">
                        {p.steamAvatar
                          ? <img src={p.steamAvatar} className="w-6 h-6 rounded-full shrink-0" alt="" />
                          : <div className="w-6 h-6 rounded-full bg-slate-700 shrink-0" />
                        }
                      </Link>
                      <Link to={`/profile/${p.steamId}`} className="text-xs text-slate-200 truncate flex-1 hover:text-[#00b4ff] transition-colors">{p.steamUsername}</Link>
                      {p.isCaptain && (
                        <span className="text-[9px] text-brand-400 font-bold shrink-0">CAP</span>
                      )}
                      {p.faceitLevel != null && (
                        <FaceitLevelBadge level={p.faceitLevel} elo={null} size="sm" />
                      )}
                    </div>

                    {/* FACEIT nickname row (editable) */}
                    {editingId === p.id ? (
                      <div className="flex items-center gap-1 mt-1 ml-8">
                        <input
                          autoFocus
                          type="text"
                          value={draftValue}
                          onChange={e => { nicknameMutation.reset(); setDraftValue(e.target.value) }}
                          onKeyDown={e => {
                            if (e.key === 'Enter') saveEdit(p.id)
                            if (e.key === 'Escape') cancelEdit()
                          }}
                          placeholder="ej: s1mple"
                          className="flex-1 bg-slate-900 border border-brand-500 rounded px-2 py-0.5 text-[11px] text-slate-100 font-mono focus:outline-none"
                          disabled={nicknameMutation.isPending}
                        />
                        <button
                          onClick={() => saveEdit(p.id)}
                          disabled={nicknameMutation.isPending}
                          className="text-[10px] px-2 py-0.5 rounded bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-50 font-semibold shrink-0"
                        >
                          {nicknameMutation.isPending ? '…' : '✓'}
                        </button>
                        <button
                          onClick={cancelEdit}
                          className="text-[10px] px-2 py-0.5 rounded bg-slate-700 text-slate-300 hover:bg-slate-600 shrink-0"
                        >
                          ✕
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => startEdit(p.id, p.faceitNickname)}
                        className="flex items-center gap-1.5 mt-0.5 ml-8 group"
                        title="Editar nickname de FACEIT"
                      >
                        <span className={`text-[11px] font-mono ${p.faceitNickname ? 'text-slate-400' : 'text-slate-400 italic'}`}>
                          {p.faceitNickname ?? 'sin nickname'}
                        </span>
                        <svg className="w-3 h-3 text-slate-400 group-hover:text-brand-400 transition-colors shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536M9 13l6.586-6.586a2 2 0 012.828 0l.172.172a2 2 0 010 2.828L12 16H9v-3z" />
                        </svg>
                      </button>
                    )}

                    {/* Save error */}
                    {nicknameMutation.isError && editingId === p.id && (
                      <p className="text-[10px] text-red-400 ml-8 mt-0.5">
                        {(nicknameMutation.error as any)?.response?.data?.error ?? 'Error al guardar'}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {/* Admin confirm / unconfirm buttons */}
              <AdminConfirmButtons
                teamId={team.id}
                isConfirmed={isConfirmed}
                onConfirmTeam={onConfirmTeam}
                onUnconfirmTeam={onUnconfirmTeam}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─── UndoPickButton ──────────────────────────────────────────────────────────

function UndoPickButton({ tournamentId }: { tournamentId: string }) {
  const queryClient = useQueryClient()
  const [confirm, setConfirm] = useState(false)

  const undoMutation = useMutation({
    mutationFn: () =>
      api.delete(`/tournaments/${tournamentId}/draft/undo-pick`).then(r => r.data),
    onSuccess: (data) => {
      // Server already broadcast draft:state via socket, but also update cache directly
      if (data.state) {
        queryClient.setQueryData(['draft-state', tournamentId], data.state)
      }
      setConfirm(false)
    },
    onError: () => setConfirm(false),
  })

  if (confirm) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-red-700/40 bg-red-950/20 px-3 py-1.5">
        <span className="text-xs text-red-300">¿Deshacer último pick?</span>
        <button
          onClick={() => undoMutation.mutate()}
          disabled={undoMutation.isPending}
          className="text-[10px] font-bold px-2 py-0.5 rounded bg-red-600 hover:bg-red-500 text-white disabled:opacity-50 transition-colors"
        >
          {undoMutation.isPending ? '...' : 'Sí'}
        </button>
        <button
          onClick={() => setConfirm(false)}
          className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-700 hover:bg-slate-600 text-slate-300 transition-colors"
        >
          No
        </button>
      </div>
    )
  }

  return (
    <button
      onClick={() => setConfirm(true)}
      className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800/60 text-slate-400 hover:border-red-700/50 hover:text-red-400 hover:bg-red-950/20 transition-all"
      title="Deshacer último pick (solo admin)"
    >
      <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 7v6h6"/><path d="M21 17a9 9 0 00-9-9 9 9 0 00-6 2.3L3 13"/>
      </svg>
      Deshacer pick
    </button>
  )
}

function LiveDraftRoom({
  state,
  isAdmin,
  currentUserId,
  currentTurnTeamId,
  onPick,
  isPicking,
  onGenerateBracket,
  isGenerating,
  onConfirmTeam,
}: {
  state: DraftState
  isAdmin: boolean
  currentUserId: string | undefined
  currentTurnTeamId: string | null
  onPick: (userId: string) => void
  isPicking: boolean
  onGenerateBracket: () => void
  isGenerating: boolean
  onConfirmTeam: (teamId: string) => void
}) {
  const queryClient = useQueryClient()
  const [pendingPick, setPendingPick] = useState<DraftPoolPlayer | null>(null)
  const [roleFilters, setRoleFilters]   = useState<PlayerRole[]>([])
  const [levelFilters, setLevelFilters] = useState<number[]>([])
  const [nameFilter, setNameFilter]     = useState('')

  // Optimistic confirm/unconfirm — update cache immediately without waiting for socket echo
  function handleConfirmTeam(teamId: string) {
    onConfirmTeam(teamId)
    queryClient.setQueryData(['draft-state', state.tournamentId], (prev: DraftState | undefined) => {
      if (!prev) return prev
      return { ...prev, confirmedTeams: Array.from(new Set([...prev.confirmedTeams, teamId])) }
    })
  }
  function handleUnconfirmTeam(teamId: string) {
    socket.emit('client:unconfirm_team', { tournamentId: state.tournamentId, teamId })
    queryClient.setQueryData(['draft-state', state.tournamentId], (prev: DraftState | undefined) => {
      if (!prev) return prev
      return { ...prev, confirmedTeams: prev.confirmedTeams.filter(id => id !== teamId) }
    })
  }

  // Derived: which levels / roles actually exist in the pool right now
  const availableLevels = Array.from(
    new Set(state.pickPool.map(p => p.faceitLevel).filter(Boolean) as number[])
  ).sort((a, b) => a - b)

  const availableRoles = Array.from(
    new Set(state.pickPool.flatMap(p => [p.primaryRole, p.secondaryRole]).filter(Boolean) as PlayerRole[])
  )

  // Apply filters — each group is OR-ed internally, groups are AND-ed
  const filteredPool = state.pickPool.filter(p => {
    const nameLower = nameFilter.trim().toLowerCase()
    const nameOk  = nameLower === '' || (
      p.steamUsername.toLowerCase().includes(nameLower) ||
      (p.faceitNickname ?? '').toLowerCase().includes(nameLower)
    )
    const levelOk = levelFilters.length === 0 || (p.faceitLevel != null && levelFilters.includes(p.faceitLevel))
    const roleOk  = roleFilters.length  === 0 || (
      (p.primaryRole   != null && roleFilters.includes(p.primaryRole  as PlayerRole)) ||
      (p.secondaryRole != null && roleFilters.includes(p.secondaryRole as PlayerRole))
    )
    return nameOk && levelOk && roleOk
  }).sort((a, b) => (b.faceitElo ?? 0) - (a.faceitElo ?? 0))

  function toggleLevel(lvl: number) {
    setLevelFilters(prev => prev.includes(lvl) ? prev.filter(l => l !== lvl) : [...prev, lvl])
  }
  function toggleRole(role: PlayerRole) {
    setRoleFilters(prev => prev.includes(role) ? prev.filter(r => r !== role) : [...prev, role])
  }
  function clearFilters() {
    setNameFilter('')
    setLevelFilters([])
    setRoleFilters([])
  }

  const isComplete = state.status === 'COMPLETE'
  const progress = state.totalPicks > 0 ? state.currentPickIndex / state.totalPicks : 0
  const currentTeam = state.teams.find(t => t.id === currentTurnTeamId)
  const PICKS_PER_TEAM = 4 // captain + 4 picks = 5 per team

  // Can the current user pick? Admin always can; captains only on their turn
  const myTeam = state.teams.find(t => t.captainId === currentUserId)
  const isMyTurn = !!myTeam && myTeam.id === currentTurnTeamId
  const canPick = (isAdmin || isMyTurn) && !isPicking && !isComplete

  // Grid cols based on team count
  const gridCols =
    state.teams.length <= 2 ? 'grid-cols-2' :
    state.teams.length <= 4 ? 'grid-cols-2 lg:grid-cols-4' :
    'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'

  return (
    <div className="space-y-4">
      {/* Progress header — hidden once draft is complete */}
      <div className={`card space-y-2.5 ${isComplete ? 'hidden' : ''}`}>
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            {!isComplete && currentTeam ? (
              <>
                <p className="text-xs text-slate-400 uppercase tracking-wider font-semibold">
                  Pick {state.currentPickIndex + 1} de {state.totalPicks}
                </p>
                <p className="text-sm text-slate-200 mt-0.5">
                  Turno de{' '}
                  <span className="font-bold text-yellow-300">
                    {currentTeam.captain.steamUsername}
                  </span>
                  <span className="text-slate-400 ml-1">
                    (Equipo {currentTeam.teamNumber})
                  </span>
                </p>
              </>
            ) : isComplete ? (
              <p className="text-sm font-semibold text-green-400">✓ Draft completado</p>
            ) : (
              <p className="text-sm text-slate-400">Iniciando draft...</p>
            )}
          </div>

          {isComplete && !isAdmin && !myTeam && (
            <span className="text-xs text-slate-400">Esperando que el organizador genere el bracket...</span>
          )}

          {/* Admin undo last pick */}
          {isAdmin && !isComplete && state.currentPickIndex > 0 && (
            <UndoPickButton tournamentId={state.tournamentId} />
          )}
        </div>

        {/* Progress bar */}
        <div className="h-1.5 rounded-full bg-slate-700 overflow-hidden">
          <div
            className="h-full bg-brand-500 transition-all duration-700 ease-out"
            style={{ width: `${progress * 100}%` }}
          />
        </div>

      </div>

      {/* ── Draft complete: full-width panels ────────────────────────────────── */}
      {isComplete && myTeam && (
        <CompletedMyTeamPanel
          team={myTeam}
          tournamentId={state.tournamentId}
          isConfirmed={state.confirmedTeams.includes(myTeam.id)}
          isAdmin={isAdmin}
        />
      )}
      {isComplete && isAdmin && (
        <AdminTeamsOverview
          teams={state.teams}
          confirmedTeams={state.confirmedTeams}
          tournamentId={state.tournamentId}
          onConfirmTeam={handleConfirmTeam}
          onUnconfirmTeam={handleUnconfirmTeam}
          onGenerateBracket={onGenerateBracket}
          isGenerating={isGenerating}
        />
      )}

      {/* Two-column layout: teams sidebar + player pool (only while in progress) */}
      {!isComplete && (
      <div className="flex gap-3 items-start">

        {/* Left: teams column — collapsed by default, highlights current turn */}
        <div className="w-52 shrink-0 space-y-2">
          {state.teams
            .map(team => (
              <CollapsibleTeamCard
                key={team.id}
                team={team}
                isCurrentTeam={team.id === currentTurnTeamId && !isComplete}
                emptySlots={PICKS_PER_TEAM - team.members.length}
              />
            ))}
        </div>

        {/* Right: player pool */}
        <div className="flex-1 min-w-0">
        <div className="card space-y-3">
          {/* Header */}
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              Pool —{' '}
              {(roleFilters.length > 0 || levelFilters.length > 0 || nameFilter.trim() !== '')
                ? <><span className="text-slate-100">{filteredPool.length}</span><span className="text-slate-400"> / {state.pickPool.length}</span></>
                : <span className="text-slate-100">{state.pickPool.length}</span>
              }{' '}jugadores
            </h3>
            {canPick ? (
              <span className="text-xs text-brand-400 font-semibold animate-pulse">
                {isMyTurn && !isAdmin ? '🎙 Tu turno — elegí un jugador' : '🎙 Elegí un jugador'}
              </span>
            ) : (
              <span className="text-xs text-slate-500 animate-pulse">Esperando pick...</span>
            )}
          </div>

          {/* Name search */}
          <div className="relative">
            <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500 pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z" />
            </svg>
            <input
              type="text"
              value={nameFilter}
              onChange={e => setNameFilter(e.target.value)}
              placeholder="Buscar jugador..."
              className="w-full bg-slate-800/60 border border-slate-700 rounded-lg pl-8 pr-8 py-1.5 text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-brand-500 transition-colors"
            />
            {nameFilter && (
              <button
                onClick={() => setNameFilter('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 transition-colors"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            )}
          </div>

          {/* Filters */}
          {(availableLevels.length > 0 || availableRoles.length > 0) && (
            <div className="space-y-2">
              {/* Level pills */}
              {availableLevels.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] text-slate-500 uppercase tracking-wide shrink-0">Nivel</span>
                  {availableLevels.map(lvl => {
                    const active = levelFilters.includes(lvl)
                    // Color by tier
                    const color =
                      lvl <= 4  ? active ? 'bg-slate-500 text-white border-slate-400'   : 'bg-transparent text-slate-400 border-slate-600 hover:border-slate-400' :
                      lvl <= 7  ? active ? 'bg-yellow-500 text-black border-yellow-400' : 'bg-transparent text-yellow-500 border-yellow-700 hover:border-yellow-500' :
                                  active ? 'bg-orange-500 text-white border-orange-400' : 'bg-transparent text-orange-400 border-orange-700 hover:border-orange-500'
                    return (
                      <button
                        key={lvl}
                        onClick={() => toggleLevel(lvl)}
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-full border transition-colors ${color}`}
                      >
                        {lvl}
                      </button>
                    )
                  })}
                </div>
              )}

              {/* Role pills */}
              {availableRoles.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] text-slate-500 uppercase tracking-wide shrink-0">Rol</span>
                  {availableRoles.map(role => {
                    const active = roleFilters.includes(role)
                    return (
                      <button
                        key={role}
                        onClick={() => toggleRole(role)}
                        className={`text-[9px] font-medium px-2 py-0.5 rounded-full border transition-colors ${
                          active ? ROLE_COLORS[role] + ' opacity-100' : 'bg-transparent text-slate-500 border-slate-700 hover:border-slate-500 hover:text-slate-300'
                        }`}
                      >
                        {ROLE_LABELS[role]}
                      </button>
                    )
                  })}
                  {(roleFilters.length > 0 || levelFilters.length > 0 || nameFilter.trim() !== '') && (
                    <button
                      onClick={clearFilters}
                      className="text-[9px] text-slate-500 hover:text-slate-300 ml-1 transition-colors"
                    >
                      ✕ limpiar
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1.5">
            {filteredPool.length === 0 && (
              <p className="col-span-full text-center text-sm text-slate-500 py-4">
                No hay jugadores con los filtros seleccionados.
              </p>
            )}
            {filteredPool.map(player => {
              const kdVal  = player.kd                 != null ? Number(player.kd).toFixed(2)               : '—'
              const krVal  = (player as any).kr        != null ? Number((player as any).kr).toFixed(2)      : '—'
              const adrVal = player.adr                != null ? Number(player.adr).toFixed(1)              : '—'
              const hsVal  = player.hsPercent          != null ? `${Number(player.hsPercent).toFixed(0)}%`  : '—'
              const killsVal = (player as any).avgKills != null ? Math.round(Number((player as any).avgKills)).toString() : '—'

              return (
                <button
                  key={player.id}
                  onClick={() => canPick && setPendingPick(player)}
                  className={`w-full flex flex-col overflow-hidden rounded-lg border text-left transition-all ${
                    canPick
                      ? 'border-slate-700/60 hover:border-brand-500/70 bg-slate-900/80 hover:bg-slate-800/60 cursor-pointer active:scale-[0.985]'
                      : 'border-slate-700/30 bg-slate-900/50 cursor-default opacity-50'
                  }`}
                >
                  {/* Top: identity */}
                  <div className="flex items-center gap-2 px-3 pt-2.5 pb-1.5">
                    <div className="relative shrink-0">
                      {player.steamAvatar
                        ? <img src={player.steamAvatar} className="w-7 h-7 rounded-full ring-1 ring-slate-700" alt="" />
                        : <div className="w-7 h-7 rounded-full bg-slate-700" />
                      }
                      {player.faceitLevel && (
                        <div className="absolute -bottom-1.5 -right-1.5">
                          <FaceitLevelBadge level={player.faceitLevel} size="xs" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-bold text-slate-100 truncate leading-tight">
                        {player.faceitNickname || player.steamUsername}
                      </p>
                      <div className="flex items-center gap-1 mt-0.5 flex-nowrap overflow-hidden">
                        {player.faceitElo && (
                          <span className="text-[10px] font-semibold text-slate-400 leading-none tabular-nums shrink-0">
                            {player.faceitElo} ELO
                          </span>
                        )}
                        {(player.primaryRole || player.secondaryRole) && player.faceitElo && (
                          <span className="text-slate-700 text-[9px] shrink-0">·</span>
                        )}
                        {player.primaryRole && (
                          <span className={`text-[8px] px-1 py-0 rounded border font-semibold leading-tight shrink-0 ${ROLE_COLORS[player.primaryRole as PlayerRole]}`}>
                            {ROLE_LABELS[player.primaryRole as PlayerRole]}
                          </span>
                        )}
                        {player.secondaryRole && (
                          <span className={`text-[8px] px-1 py-0 rounded border font-semibold leading-tight shrink-0 opacity-60 ${ROLE_COLORS[player.secondaryRole as PlayerRole]}`}>
                            {ROLE_LABELS[player.secondaryRole as PlayerRole]}
                          </span>
                        )}
                      </div>
                    </div>
                    {/* Trophies — right side */}
                    {player.medals && player.medals.length > 0 && (
                      <div className="flex gap-0.5 shrink-0">
                        {player.medals.slice(0, 2).map(medal => (
                          <div
                            key={medal.id}
                            title={`${medal.placement === 1 ? '🥇' : '🥈'} ${medal.tournamentName}`}
                            className={`w-4 h-4 rounded flex items-center justify-center border ${
                              medal.placement === 1 ? 'border-yellow-600/40 bg-yellow-900/20' : 'border-slate-600/30 bg-slate-800/30'
                            }`}
                          >
                            {medal.trophyImageUrl
                              ? <img src={medal.trophyImageUrl} alt="" className="w-3 h-3 object-contain" />
                              : <span className="text-[8px]">{medal.placement === 1 ? '🏆' : '🥈'}</span>
                            }
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Bottom: stats row */}
                  <div className="grid grid-cols-5 border-t border-slate-700/30 divide-x divide-slate-700/30">
                    <div className="flex flex-col items-center py-1.5">
                      <span className="text-[9px] text-slate-400 uppercase tracking-wide leading-none">KILLS</span>
                      <span className={`text-[11px] font-semibold leading-none mt-0.5 tabular-nums ${getStatColor('kills', (player as any).avgKills)}`}>{killsVal}</span>
                    </div>
                    <div className="flex flex-col items-center py-1.5">
                      <span className="text-[9px] text-slate-400 uppercase tracking-wide leading-none">K/D</span>
                      <span className={`text-[12px] font-bold leading-none mt-0.5 tabular-nums ${getStatColor('kd', player.kd)}`}>{kdVal}</span>
                    </div>
                    <div className="flex flex-col items-center py-1.5">
                      <span className="text-[9px] text-slate-400 uppercase tracking-wide leading-none">K/R</span>
                      <span className={`text-[11px] font-medium leading-none mt-0.5 tabular-nums ${getStatColor('kr', (player as any).kr)}`}>{krVal}</span>
                    </div>
                    <div className="flex flex-col items-center py-1.5">
                      <span className="text-[9px] text-slate-400 uppercase tracking-wide leading-none">ADR</span>
                      <span className={`text-[12px] font-bold leading-none mt-0.5 tabular-nums ${getStatColor('adr', player.adr)}`}>{adrVal}</span>
                    </div>
                    <div className="flex flex-col items-center py-1.5">
                      <span className="text-[9px] text-slate-400 uppercase tracking-wide leading-none">HS%</span>
                      <span className={`text-[11px] font-medium leading-none mt-0.5 tabular-nums ${getStatColor('hs', player.hsPercent)}`}>{hsVal}</span>
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        </div>
        </div>
      </div>
      )}

      {/* Confirmation modal */}
      {pendingPick && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="card max-w-sm w-full space-y-3 border-slate-700/60 shadow-2xl">
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Confirmar pick</p>

            {/* Identity */}
            <div className="flex items-center gap-3">
              <div className="relative shrink-0">
                {pendingPick.steamAvatar
                  ? <img src={pendingPick.steamAvatar} className="w-14 h-14 rounded-full ring-1 ring-slate-700" alt="" />
                  : <div className="w-14 h-14 rounded-full bg-slate-700" />
                }
                {pendingPick.faceitLevel && (
                  <div className="absolute -bottom-1.5 -right-1.5">
                    <FaceitLevelBadge level={pendingPick.faceitLevel} size="xs" />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-bold text-slate-100 text-base truncate">
                  {pendingPick.faceitNickname && pendingPick.faceitNickname !== pendingPick.steamUsername
                    ? pendingPick.faceitNickname
                    : pendingPick.steamUsername}
                </p>
                {pendingPick.faceitNickname && pendingPick.faceitNickname !== pendingPick.steamUsername && (
                  <p className="text-xs text-slate-500 truncate">{pendingPick.steamUsername}</p>
                )}
                {/* Roles */}
                {(pendingPick.primaryRole || pendingPick.secondaryRole) && (
                  <div className="flex items-center gap-1 mt-1 flex-nowrap">
                    {pendingPick.primaryRole && (
                      <span className={`text-[9px] px-1.5 py-0.5 rounded border font-semibold leading-tight ${ROLE_COLORS[pendingPick.primaryRole as PlayerRole]}`}>
                        {ROLE_LABELS[pendingPick.primaryRole as PlayerRole]}
                      </span>
                    )}
                    {pendingPick.secondaryRole && (
                      <span className={`text-[9px] px-1.5 py-0.5 rounded border font-semibold leading-tight opacity-60 ${ROLE_COLORS[pendingPick.secondaryRole as PlayerRole]}`}>
                        {ROLE_LABELS[pendingPick.secondaryRole as PlayerRole]}
                      </span>
                    )}
                  </div>
                )}
                {pendingPick.faceitElo && (
                  <p className="text-xs text-slate-400 tabular-nums mt-0.5">
                    {pendingPick.faceitElo} ELO
                  </p>
                )}
              </div>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-5 rounded-lg overflow-hidden border border-slate-700/40 divide-x divide-slate-700/40">
              {([
                { label: 'KILLS', stat: 'kills' as const, value: (pendingPick as any).avgKills, fmt: (v: number) => Math.round(v).toString() },
                { label: 'K/D',   stat: 'kd'    as const, value: pendingPick.kd,                fmt: (v: number) => v.toFixed(2) },
                { label: 'K/R',   stat: 'kr'    as const, value: (pendingPick as any).kr,        fmt: (v: number) => v.toFixed(2) },
                { label: 'ADR',   stat: 'adr'   as const, value: pendingPick.adr,               fmt: (v: number) => v.toFixed(1) },
                { label: 'HS%',   stat: 'hs'    as const, value: pendingPick.hsPercent,          fmt: (v: number) => `${Math.round(v)}%` },
              ]).map(({ label, stat, value, fmt }) => (
                <div key={label} className="flex flex-col items-center py-2 bg-slate-800/40">
                  <span className="text-[9px] text-slate-400 uppercase tracking-wide leading-none font-medium">{label}</span>
                  <span className={`text-[12px] font-bold leading-none mt-1 tabular-nums ${getStatColor(stat, value)}`}>
                    {value != null ? fmt(value) : '—'}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex gap-2 pt-1">
              <button
                onClick={() => { onPick(pendingPick.id); setPendingPick(null) }}
                disabled={isPicking}
                className="btn-primary flex-1 disabled:opacity-50"
              >
                {isPicking ? 'Pickeando...' : '✓ Confirmar'}
              </button>
              <button onClick={() => setPendingPick(null)} className="btn-secondary flex-1">
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── PlayerRosterStep ────────────────────────────────────────────────────────

/** Sub-row used inside the two-column DnD roster */
function RosterPlayerRow({
  reg,
  index,
  confirmId,
  setConfirmId,
  onRemove,
  isRemoving,
  checkInRequired,
  draggable = false,
  promoteMut,
  selected,
  onToggleSelect,
}: {
  reg: any
  index: number
  confirmId: string | null
  setConfirmId: (id: string | null) => void
  onRemove?: (id: string) => void
  isRemoving?: boolean
  checkInRequired: boolean
  draggable?: boolean
  promoteMut?: { mutate: (id: string) => void; isPending: boolean; variables?: string }
  selected?: boolean
  onToggleSelect?: (id: string) => void
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: reg.id, disabled: !draggable })

  return (
    <div
      ref={setNodeRef}
      {...(draggable ? { ...listeners, ...attributes } : {})}
      className={`flex items-center gap-2 px-3 py-2 rounded-lg border transition-colors select-none ${
        isDragging
          ? 'opacity-40 border-brand-500/50 bg-brand-950/20'
          : selected
            ? 'border-red-700/40 bg-red-950/20'
            : 'border-slate-800/60 bg-slate-900/30 hover:border-slate-700/50'
      } ${draggable ? 'cursor-grab active:cursor-grabbing' : ''}`}
    >
      {/* Drag handle / checkbox / index */}
      {draggable ? (
        <span className="text-slate-400 shrink-0 text-sm leading-none">⠿</span>
      ) : onToggleSelect ? (
        <input
          type="checkbox"
          checked={!!selected}
          onChange={() => onToggleSelect(reg.id)}
          onClick={e => e.stopPropagation()}
          className="w-3.5 h-3.5 shrink-0 accent-red-500 cursor-pointer"
        />
      ) : (
        <span className="text-[10px] text-slate-700 w-5 text-right shrink-0 tabular-nums">{index + 1}</span>
      )}

      {/* Avatar */}
      {reg.user?.steamAvatar
        ? <img src={reg.user.steamAvatar} className="w-7 h-7 rounded-full shrink-0" alt="" />
        : <div className="w-7 h-7 rounded-full bg-slate-700 shrink-0 flex items-center justify-center text-xs font-bold text-slate-400">
            {(reg.user?.steamUsername ?? '?').slice(0, 1)}
          </div>
      }

      {/* Name */}
      <div className="flex-1 min-w-0">
        <span className="text-sm font-medium text-slate-100 truncate block">
          {reg.user?.steamUsername ?? '—'}
        </span>
        {reg.user?.faceitNickname && (
          <span className="text-[10px] text-slate-500 truncate block">{reg.user.faceitNickname}</span>
        )}
      </div>

      {/* Faceit level */}
      {reg.user?.faceitLevel && <FaceitLevelBadge level={reg.user.faceitLevel} size="sm" />}

      {/* Check-in indicator (confirmed column) */}
      {checkInRequired && !draggable && (
        <span className={`text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded shrink-0 ${
          reg.checkedIn ? 'text-green-400 bg-green-500/10' : 'text-red-400 bg-red-500/10'
        }`}>
          {reg.checkedIn ? '✓' : '✗'}
        </span>
      )}

      {/* Promote button (waitlist column) */}
      {draggable && promoteMut && (
        <button
          onPointerDown={e => e.stopPropagation()} // don't start drag
          onClick={() => promoteMut.mutate(reg.id)}
          disabled={promoteMut.isPending && promoteMut.variables === reg.id}
          className="text-[10px] px-2 py-0.5 rounded border border-brand-700/40 text-brand-400/70 hover:bg-brand-900/20 hover:text-brand-300 hover:border-brand-600/50 transition-colors shrink-0"
        >
          {promoteMut.isPending && promoteMut.variables === reg.id ? '...' : '← Confirmar'}
        </button>
      )}

      {/* Remove button (confirmed column) */}
      {!draggable && onRemove && (
        confirmId === reg.id ? (
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => onRemove(reg.id)}
              disabled={isRemoving}
              className="text-[10px] px-2 py-0.5 rounded bg-red-700 text-white font-semibold hover:bg-red-600 disabled:opacity-50"
            >
              {isRemoving ? '...' : 'Sí'}
            </button>
            <button
              onClick={() => setConfirmId(null)}
              className="text-[10px] px-2 py-0.5 rounded bg-slate-700 text-slate-300 hover:bg-slate-600"
            >
              No
            </button>
          </div>
        ) : (
          <button
            onClick={() => setConfirmId(reg.id)}
            className="text-[10px] px-2 py-0.5 rounded border border-slate-700/50 text-slate-500 hover:bg-slate-800/40 hover:text-slate-300 hover:border-slate-600/60 transition-colors shrink-0"
          >
            ← Espera
          </button>
        )
      )}
    </div>
  )
}

/** Droppable zone wrapper */
function DropZone({ id, children, isEmpty }: { id: string; children: React.ReactNode; isEmpty: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id })
  return (
    <div
      ref={setNodeRef}
      className={`flex-1 min-h-[120px] rounded-xl border-2 border-dashed transition-colors p-1 ${
        isOver
          ? 'border-green-500/60 bg-green-950/15'
          : isEmpty
            ? 'border-slate-700/40 bg-slate-900/10'
            : 'border-slate-800/30 bg-transparent'
      }`}
    >
      {children}
    </div>
  )
}

function PlayerRosterStep({
  tournamentId,
  registrations,
  checkInRequired,
  onNext,
  onRefresh,
}: {
  tournamentId: string
  registrations: any[]
  checkInRequired: boolean
  onNext: () => void
  onRefresh: () => void
}) {
  const queryClient = useQueryClient()
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [activeDragId, setActiveDragId] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkConfirm, setBulkConfirm] = useState(false)

  // When check-in is required: uncheckin (checkedIn=false) moves player to right column.
  // When check-in is NOT required: demote to WAITLISTED status so the filter works correctly.
  const removeEndpoint = (regId: string) =>
    checkInRequired
      ? `/tournaments/${tournamentId}/registrations/${regId}/uncheckin`
      : `/tournaments/${tournamentId}/registrations/${regId}/to-waitlist`

  const removeMut = useMutation({
    mutationFn: (regId: string) => api.patch(removeEndpoint(regId)),
    onSuccess: () => {
      setConfirmId(null)
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      onRefresh()
    },
  })

  const bulkRemoveMut = useMutation({
    mutationFn: (ids: string[]) =>
      Promise.all(ids.map(id => api.patch(removeEndpoint(id)))),
    onSuccess: () => {
      setSelectedIds(new Set())
      setBulkConfirm(false)
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      onRefresh()
    },
  })

  function toggleSelect(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  function toggleSelectAll(ids: string[]) {
    setSelectedIds(prev =>
      prev.size === ids.length ? new Set() : new Set(ids)
    )
  }

  const promoteMut = useMutation({
    mutationFn: (regId: string) =>
      api.patch(`/tournaments/${tournamentId}/registrations/${regId}/promote`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      onRefresh()
    },
  })

  // LEFT column: checked-in confirmed players, sorted by checkedInAt ASC (first to check in → top)
  // If tournament has no check-in, show all confirmed sorted by elo (old behaviour)
  const confirmed = [...registrations]
    .filter((r: any) => r.status === 'CONFIRMED' && (!checkInRequired || r.checkedIn))
    .sort((a: any, b: any) =>
      checkInRequired
        ? new Date(a.checkedInAt ?? 0).getTime() - new Date(b.checkedInAt ?? 0).getTime()
        : (b.user?.faceitElo ?? 0) - (a.user?.faceitElo ?? 0)
    )

  // RIGHT column: WAITLISTED + CONFIRMED without check-in (both can be dragged/confirmed to Habilitados)
  const waitlisted = [
    ...registrations.filter((r: any) => r.status === 'WAITLISTED'),
    ...(checkInRequired
      ? registrations.filter((r: any) => r.status === 'CONFIRMED' && !r.checkedIn)
      : []
    ),
  ].sort((a: any, b: any) => new Date(a.registeredAt).getTime() - new Date(b.registeredAt).getTime())

  // confirmed already equals draftEligible after the filter above
  const draftEligible = confirmed

  const total = draftEligible.length
  const remainder = total % 5
  const teamsOf5 = Math.floor(total / 5)

  const activeDragReg = activeDragId ? waitlisted.find((r: any) => r.id === activeDragId) : null

  function handleDragStart(event: DragStartEvent) {
    setActiveDragId(event.active.id as string)
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveDragId(null)
    if (event.over?.id === 'confirmed-zone') {
      const regId = event.active.id as string
      promoteMut.mutate(regId)
    }
  }

  return (
    <DndContext onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div className="space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-200">Paso 1 — Revisión de jugadores</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Mové jugadores de la lista de espera, o eliminá el excedente antes de configurar equipos.
            </p>
          </div>
          <Link to={`/tournaments/${tournamentId}`} className="btn-secondary text-sm">← Volver</Link>
        </div>

        {/* Stats bar */}
        <div className={`rounded-xl border px-4 py-3 flex items-center gap-6 flex-wrap ${
          remainder === 0 ? 'border-green-700/30 bg-green-950/15' : 'border-yellow-700/30 bg-yellow-950/15'
        }`}>
          <div>
            <div className="text-2xl font-black text-slate-100 tabular-nums leading-none">{total}</div>
            <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-500 mt-0.5">{checkInRequired ? 'con check-in' : 'confirmados'}</div>
          </div>
          <div>
            <div className="text-2xl font-black text-brand-400 tabular-nums leading-none">{teamsOf5}</div>
            <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-500 mt-0.5">equipos posibles</div>
          </div>
          {waitlisted.length > 0 && (
            <div>
              <div className="text-2xl font-black text-yellow-400 tabular-nums leading-none">{waitlisted.length}</div>
              <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-500 mt-0.5">sin habilitar</div>
            </div>
          )}
          {remainder === 0 ? (
            <div className="flex items-center gap-2 text-green-400 text-sm font-semibold ml-auto">
              <span className="w-2 h-2 rounded-full bg-green-400" />
              Número exacto ✓
            </div>
          ) : (
            <div className="ml-auto text-right">
              <div className="text-sm font-bold text-yellow-400">Sobran {remainder} jugador{remainder !== 1 ? 'es' : ''}</div>
              <div className="text-[10px] text-yellow-600">
                Necesitás remover {remainder} para {teamsOf5} equipos de 5
              </div>
            </div>
          )}
        </div>

        {/* Two-column DnD layout */}
        <div className="grid grid-cols-2 gap-4">
          {/* LEFT — Confirmed / Habilitados — entire panel is the drop zone */}
          <DropZone id="confirmed-zone" isEmpty={confirmed.length === 0}>
            <div className="space-y-2 p-2">
              {/* Header row with select-all */}
              <div className="flex items-center gap-2">
                {confirmed.length > 0 && (
                  <input
                    type="checkbox"
                    checked={selectedIds.size === confirmed.length && confirmed.length > 0}
                    ref={el => { if (el) el.indeterminate = selectedIds.size > 0 && selectedIds.size < confirmed.length }}
                    onChange={() => toggleSelectAll(confirmed.map((r: any) => r.id))}
                    className="w-3.5 h-3.5 accent-red-500 cursor-pointer shrink-0"
                    title="Seleccionar todos"
                  />
                )}
                <span className="text-xs font-semibold uppercase tracking-widest text-slate-500">
                  Habilitados
                </span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-green-500/10 text-green-400">
                  {confirmed.length}
                </span>
              </div>

              {/* Bulk remove banner */}
              {selectedIds.size > 0 && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-700/40 bg-slate-800/20">
                  <span className="text-xs text-slate-300 font-semibold flex-1">
                    {selectedIds.size} seleccionado{selectedIds.size !== 1 ? 's' : ''}
                  </span>
                  {bulkConfirm ? (
                    <>
                      <span className="text-[10px] text-slate-400">¿Mover a espera?</span>
                      <button
                        onClick={() => bulkRemoveMut.mutate(Array.from(selectedIds))}
                        disabled={bulkRemoveMut.isPending}
                        className="text-[10px] px-2 py-0.5 rounded bg-slate-600 text-white font-semibold hover:bg-slate-500 disabled:opacity-50"
                      >
                        {bulkRemoveMut.isPending ? '...' : 'Sí'}
                      </button>
                      <button
                        onClick={() => setBulkConfirm(false)}
                        className="text-[10px] px-2 py-0.5 rounded bg-slate-700 text-slate-300 hover:bg-slate-600"
                      >
                        Cancelar
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        onClick={() => setSelectedIds(new Set())}
                        className="text-[10px] text-slate-500 hover:text-slate-300 transition-colors"
                      >
                        Limpiar
                      </button>
                      <button
                        onClick={() => setBulkConfirm(true)}
                        className="text-[10px] px-2.5 py-1 rounded border border-slate-600/50 text-slate-400 font-semibold hover:bg-slate-700/40 hover:border-slate-500/60 transition-colors"
                      >
                        ← Espera ({selectedIds.size})
                      </button>
                    </>
                  )}
                </div>
              )}

              <div className="space-y-1.5 max-h-[55vh] overflow-y-auto bracket-scroll pr-1">
                {confirmed.length === 0 && (
                  <p className="text-xs text-slate-400 text-center py-6">
                    Sin jugadores confirmados.
                  </p>
                )}
                {confirmed.map((r: any, i: number) => (
                  <RosterPlayerRow
                    key={r.id}
                    reg={r}
                    index={i}
                    confirmId={confirmId}
                    setConfirmId={setConfirmId}
                    onRemove={(id) => removeMut.mutate(id)}
                    isRemoving={removeMut.isPending && (removeMut.variables as string) === r.id}
                    checkInRequired={checkInRequired}
                    draggable={false}
                    selected={selectedIds.has(r.id)}
                    onToggleSelect={toggleSelect}
                  />
                ))}
              </div>
            </div>
          </DropZone>

          {/* RIGHT — Waitlist */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-widest text-slate-500">
                Lista de espera
              </span>
              {waitlisted.length > 0 && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-yellow-500/10 text-yellow-400">
                  {waitlisted.length}
                </span>
              )}
            </div>
            <div className="rounded-xl border border-slate-800/40 bg-slate-900/10 p-1">
              <div className="space-y-1.5 max-h-[55vh] overflow-y-auto bracket-scroll pr-1">
                {waitlisted.length === 0 && (
                  <p className="text-xs text-slate-400 text-center py-6">
                    Sin jugadores en espera.
                  </p>
                )}
                {waitlisted.map((r: any, i: number) => (
                  <RosterPlayerRow
                    key={r.id}
                    reg={r}
                    index={i}
                    confirmId={confirmId}
                    setConfirmId={setConfirmId}
                    checkInRequired={checkInRequired}
                    draggable={true}
                    promoteMut={{
                      mutate: (id) => promoteMut.mutate(id),
                      isPending: promoteMut.isPending,
                      variables: promoteMut.variables as string | undefined,
                    }}
                  />
                ))}
              </div>
            </div>
            {waitlisted.length > 0 && (
              <p className="text-[10px] text-slate-400 text-center">
                Arrastrá hacia la izquierda o usá ← Confirmar
              </p>
            )}
          </div>
        </div>

        {/* Footer */}
        <button
          onClick={onNext}
          className="btn-primary w-full"
        >
          Siguiente → Configurar equipos ({teamsOf5} equipo{teamsOf5 !== 1 ? 's' : ''} de 5)
          {remainder > 0 && <span className="ml-2 text-yellow-300 font-normal text-xs">⚠ {remainder} sin equipo</span>}
        </button>
      </div>

      {/* DragOverlay — ghost card while dragging */}
      <DragOverlay>
        {activeDragReg && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-brand-500/50 bg-slate-900 shadow-xl opacity-90 pointer-events-none w-56">
            {activeDragReg.user?.steamAvatar
              ? <img src={activeDragReg.user.steamAvatar} className="w-7 h-7 rounded-full shrink-0" alt="" />
              : <div className="w-7 h-7 rounded-full bg-slate-700 shrink-0 flex items-center justify-center text-xs font-bold text-slate-400">
                  {(activeDragReg.user?.steamUsername ?? '?').slice(0, 1)}
                </div>
            }
            <span className="text-sm font-medium text-slate-100 truncate">
              {activeDragReg.user?.steamUsername ?? '—'}
            </span>
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}

// ─── PremadeTeamRow ───────────────────────────────────────────────────────────
function PremadeTeamRow({
  reg,
  index,
  side,
  onAction,
  isLoading,
}: {
  reg: any
  index: number
  side: 'confirmed' | 'waitlisted'
  onAction?: () => void
  isLoading?: boolean
}) {
  const captain = reg.user
  const teamName = reg.faceitTeamName ?? captain?.steamUsername ?? '—'
  const teamAvatar = reg.faceitTeamAvatar ?? null

  return (
    <div className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg border border-slate-800/60 bg-slate-900/30 hover:border-slate-700/50 transition-colors group">
      {/* Seed / index */}
      <span className={`text-[10px] font-bold w-5 text-right shrink-0 tabular-nums ${
        reg.seed ? 'text-brand-400' : 'text-slate-700'
      }`}>
        {reg.seed ?? index + 1}
      </span>

      {/* Team avatar */}
      {teamAvatar
        ? <img src={teamAvatar} className="w-8 h-8 rounded-lg object-cover shrink-0 bg-slate-800" alt="" />
        : <div className="w-8 h-8 rounded-lg bg-slate-800 shrink-0 flex items-center justify-center text-sm font-bold text-slate-500">
            {teamName.slice(0, 1).toUpperCase()}
          </div>
      }

      {/* Team name + captain */}
      <div className="flex-1 min-w-0">
        <div className="text-sm font-semibold text-slate-100 truncate leading-tight">{teamName}</div>
        {captain && (
          <div className="flex items-center gap-1.5 mt-0.5">
            {captain.steamAvatar && (
              <img src={captain.steamAvatar} className="w-3.5 h-3.5 rounded-full shrink-0" alt="" />
            )}
            <span className="text-[10px] text-slate-500 truncate">
              {captain.faceitNickname ?? captain.steamUsername ?? '—'}
            </span>
            {captain.faceitLevel != null && (
              <FaceitLevelBadge level={captain.faceitLevel} size="xs" />
            )}
          </div>
        )}
      </div>

      {/* Check-in dot */}
      {reg.checkedIn && (
        <span className="w-2 h-2 rounded-full bg-green-400 shrink-0" title="Check-in realizado" />
      )}

      {/* Action */}
      {side === 'confirmed' && onAction && (
        <button
          onClick={onAction}
          disabled={isLoading}
          className="shrink-0 text-[10px] font-semibold text-slate-500 hover:text-red-400 hover:bg-red-950/30 px-2 py-1 rounded transition-colors opacity-0 group-hover:opacity-100 disabled:opacity-30"
          title="Mover a lista de espera"
        >
          ← Espera
        </button>
      )}
      {side === 'waitlisted' && onAction && (
        <button
          onClick={onAction}
          disabled={isLoading}
          className="shrink-0 text-[10px] font-semibold text-brand-400 hover:text-brand-300 hover:bg-brand-950/40 px-2 py-1 rounded border border-brand-700/30 transition-colors disabled:opacity-30"
        >
          Confirmar →
        </button>
      )}
    </div>
  )
}

// ─── PremadeRosterStep ─────────────────────────────────────────────────────────
function PremadeRosterStep({
  tournamentId,
  registrations,
  checkInRequired,
  onNext,
  onRefresh,
}: {
  tournamentId: string
  registrations: any[]
  checkInRequired: boolean
  onNext: () => void
  onRefresh: () => void
}) {
  const queryClient = useQueryClient()

  const removeEndpoint = (regId: string) =>
    checkInRequired
      ? `/tournaments/${tournamentId}/registrations/${regId}/uncheckin`
      : `/tournaments/${tournamentId}/registrations/${regId}/to-waitlist`

  const removeMut = useMutation({
    mutationFn: (regId: string) => api.patch(removeEndpoint(regId)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      onRefresh()
    },
  })

  const promoteMut = useMutation({
    mutationFn: (regId: string) =>
      api.patch(`/tournaments/${tournamentId}/registrations/${regId}/promote`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      onRefresh()
    },
  })

  const confirmed = [...registrations]
    .filter((r: any) => r.status === 'CONFIRMED' && (!checkInRequired || r.checkedIn))
    .sort((a: any, b: any) => {
      if (a.seed && b.seed) return a.seed - b.seed
      if (a.seed) return -1
      if (b.seed) return 1
      return new Date(a.registeredAt ?? 0).getTime() - new Date(b.registeredAt ?? 0).getTime()
    })

  const waitlisted = [
    ...registrations.filter((r: any) => r.status === 'WAITLISTED'),
    ...(checkInRequired
      ? registrations.filter((r: any) => r.status === 'CONFIRMED' && !r.checkedIn)
      : []
    ),
  ].sort((a: any, b: any) =>
    new Date(a.registeredAt ?? 0).getTime() - new Date(b.registeredAt ?? 0).getTime()
  )

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-200">Paso 1 — Equipos inscriptos</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Revisá los equipos habilitados para el torneo. Podés mover equipos de la lista de espera antes de continuar.
          </p>
        </div>
        <Link to={`/tournaments/${tournamentId}`} className="btn-secondary text-sm">← Volver</Link>
      </div>

      {/* Stats bar */}
      <div className={`rounded-xl border px-4 py-3 flex items-center gap-6 flex-wrap ${
        confirmed.length > 0 ? 'border-green-700/30 bg-green-950/15' : 'border-slate-700/30 bg-slate-900/20'
      }`}>
        <div>
          <div className="text-2xl font-black text-slate-100 tabular-nums leading-none">{confirmed.length}</div>
          <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-500 mt-0.5">
            {checkInRequired ? 'con check-in' : 'confirmados'}
          </div>
        </div>
        {waitlisted.length > 0 && (
          <div>
            <div className="text-2xl font-black text-yellow-400 tabular-nums leading-none">{waitlisted.length}</div>
            <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-500 mt-0.5">en espera</div>
          </div>
        )}
        {confirmed.length > 0 && (
          <div className="flex items-center gap-2 text-green-400 text-sm font-semibold ml-auto">
            <span className="w-2 h-2 rounded-full bg-green-400 shrink-0" />
            {confirmed.length} equipo{confirmed.length !== 1 ? 's' : ''} listo{confirmed.length !== 1 ? 's' : ''}
          </div>
        )}
      </div>

      {/* Two-column layout */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Left: confirmed / habilitados */}
        <div className="space-y-2">
          <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-600 px-1">
            Habilitados ({confirmed.length})
          </p>
          {confirmed.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-800 py-10 text-center text-xs text-slate-600">
              Ningún equipo confirmado aún
            </div>
          ) : (
            confirmed.map((reg, i) => (
              <PremadeTeamRow
                key={reg.id}
                reg={reg}
                index={i}
                side="confirmed"
                onAction={() => removeMut.mutate(reg.id)}
                isLoading={removeMut.isPending}
              />
            ))
          )}
        </div>

        {/* Right: lista de espera */}
        {waitlisted.length > 0 && (
          <div className="space-y-2">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-600 px-1">
              Lista de espera ({waitlisted.length})
            </p>
            {waitlisted.map((reg, i) => (
              <PremadeTeamRow
                key={reg.id}
                reg={reg}
                index={i}
                side="waitlisted"
                onAction={() => promoteMut.mutate(reg.id)}
                isLoading={promoteMut.isPending}
              />
            ))}
          </div>
        )}
      </div>

      {/* Footer CTA */}
      <div className="flex items-center justify-between pt-2 border-t border-slate-800/50">
        <span className="text-xs text-slate-500">
          {confirmed.length === 0
            ? 'No hay equipos confirmados para continuar.'
            : `${confirmed.length} equipo${confirmed.length !== 1 ? 's' : ''} listo${confirmed.length !== 1 ? 's' : ''} para el torneo`
          }
        </span>
        <button
          onClick={onNext}
          disabled={confirmed.length === 0}
          className="btn-primary text-sm disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Siguiente → Configurar zonas ({confirmed.length} equipo{confirmed.length !== 1 ? 's' : ''})
        </button>
      </div>
    </div>
  )
}

// ─── DraftRoomPage ────────────────────────────────────────────────────────────

export function DraftRoomPage() {
  const { id: tournamentId } = useParams<{ id: string }>()
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  // ── Wizard state ─────────────────────────────────────────────────────────
  // step 0 = player roster review (new), 1 = zone/team config, 2 = draft mode, 3 = confirm
  const [wizardStep, setWizardStep] = useState<0 | 1 | 2 | 3>(0)
  const [zoneConfigs, setZoneConfigs] = useState<ZoneConfig[]>([{ teams: 4, advancing: 2 }])
  const [numTeamsDirect, setNumTeamsDirect] = useState(4)
  const [teamPlayers, setTeamPlayers] = useState<PoolPlayer[][]>([])
  const [activePlayerId, setActivePlayerId] = useState<string | null>(null)
  const [playerSearch, setPlayerSearch] = useState('')
  // Step-2 mode selector: null = choosing, 'live' = live draft, 'manual' = DnD
  const [draftMode, setDraftMode] = useState<'live' | 'manual' | null>(null)
  const [selectedCaptains, setSelectedCaptains] = useState<string[]>([])
  const [captainPickOrder, setCaptainPickOrder] = useState<'selection' | 'random'>('selection')
  const [captainSort, setCaptainSort] = useState<'checkin' | 'elo'>('checkin')

  // ── Play view state ───────────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState<'grupos' | 'bracket' | 'stats'>('grupos')
  const [activeZone, setActiveZone] = useState(0)

  // ── Queries ───────────────────────────────────────────────────────────────
  const { data: tournament, isLoading } = useQuery({
    queryKey: ['tournament', tournamentId],
    queryFn: () => api.get(`/tournaments/${tournamentId}`).then(r => r.data),
    enabled: !!tournamentId,
  })

  const { data: matches = [] } = useQuery<Match[]>({
    queryKey: ['matches', tournamentId],
    queryFn: () => api.get(`/matches?tournamentId=${tournamentId}`).then(r => r.data),
    enabled: tournament?.status === 'ONGOING' || tournament?.status === 'COMPLETED',
    refetchInterval: 15_000,
  })

  const { data: standings = [] } = useQuery<ZoneStandingsRow[]>({
    queryKey: ['standings', tournamentId],
    queryFn: () => api.get(`/tournaments/${tournamentId}/standings`).then(r => r.data),
    enabled: tournament?.status === 'ONGOING' || tournament?.status === 'COMPLETED',
    refetchInterval: 15_000,
  })

  const { data: playerStats = [] } = useQuery<import('@drxft/shared').TournamentPlayerStat[]>({
    queryKey: ['player-stats', tournamentId],
    queryFn: () => api.get(`/tournaments/${tournamentId}/player-stats`).then(r => r.data),
    enabled: tournament?.status === 'ONGOING' || tournament?.status === 'COMPLETED',
    refetchInterval: 30_000,
  })

  // ── Setup mutation ────────────────────────────────────────────────────────
  const setupMutation = useMutation({
    mutationFn: () => {
      // Use cache so we never mis-detect PREMADE (stale closure would send teams: [] and fail)
      const t = queryClient.getQueryData<typeof tournament>(['tournament', tournamentId])
      const _isGroupStage = t?.type === 'GROUP_STAGE'
      const _isPremade = t?.format === 'PREMADE'
      if (_isPremade) {
        return api.post(`/tournaments/${tournamentId}/draft/setup-and-generate`, {
          zones: _isGroupStage ? zoneConfigs : undefined,
        })
      }
      const teamData = teamPlayers.map(players => players.map(p => p.id))
      return api.post(`/tournaments/${tournamentId}/draft/setup-and-generate`, {
        zones: _isGroupStage ? zoneConfigs : undefined,
        teams: teamData,
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      queryClient.invalidateQueries({ queryKey: ['matches', tournamentId] })
      queryClient.invalidateQueries({ queryKey: ['standings', tournamentId] })
      // PREMADE tournaments always go to /bracket after setup — /draft is only for live snake draft
      const t = queryClient.getQueryData<any>(['tournament', tournamentId])
      if (t?.format === 'PREMADE') {
        navigate(`/tournaments/${tournamentId}/bracket`, { replace: true })
        return
      }
    },
  })

  // ── Live draft queries & mutations ───────────────────────────────────────
  const { data: liveDraftData } = useQuery<DraftState>({
    queryKey: ['draft-state', tournamentId],
    queryFn: () => api.get(`/tournaments/${tournamentId}/draft`).then(r => r.data),
    enabled: tournament?.status === 'DRAFT',
    refetchInterval: 0,
  })

  // Derived — always computed from the canonical draft state so it stays in sync
  // even on page load, reconnect, or refresh mid-draft. Never stale like a useState.
  const currentTurnTeamId = useMemo<string | null>(() => {
    if (!liveDraftData || liveDraftData.status !== 'IN_PROGRESS') return null
    const teamNumber = liveDraftData.snakeOrder[liveDraftData.currentPickIndex]
    return liveDraftData.teams.find(t => t.teamNumber === teamNumber)?.id ?? null
  }, [liveDraftData])

  const startLiveDraftMutation = useMutation({
    mutationFn: (captainIds: string[]) =>
      api.post(`/tournaments/${tournamentId}/draft/start`, { numTeams: captainIds.length, captainIds }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      queryClient.invalidateQueries({ queryKey: ['draft-state', tournamentId] })
    },
  })

  const pickPlayerMutation = useMutation({
    mutationFn: (targetUserId: string) =>
      api.post(`/tournaments/${tournamentId}/draft/pick`, { targetUserId }),
    onSuccess: (res) => {
      // Update query cache with the fresh state from the response —
      // currentTurnTeamId is now derived from liveDraftData, so no setState needed
      queryClient.setQueryData(['draft-state', tournamentId], res.data)
    },
  })

  const generateBracketMutation = useMutation({
    mutationFn: () =>
      api.post(`/tournaments/${tournamentId}/draft/generate-bracket`,
        tournament?.type === 'GROUP_STAGE' ? { zones: zoneConfigs } : {}
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      queryClient.invalidateQueries({ queryKey: ['matches', tournamentId] })
      queryClient.invalidateQueries({ queryKey: ['standings', tournamentId] })
    },
  })

  // ── Socket: join tournament room, receive live draft events ──────────────
  useEffect(() => {
    if (!tournamentId) return
    if (!socket.connected) socket.connect()
    socket.emit('client:join', tournamentId)

    // Update query cache — currentTurnTeamId is derived from it, no setState needed
    socket.on('draft:state', (state: DraftState) => {
      queryClient.setQueryData(['draft-state', tournamentId], state)
    })
    // draft:pick and draft:turn_change are superseded by draft:state which the server
    // now broadcasts after every pick — no HTTP round-trip needed from any client.
    socket.on('draft:complete', () => {
      queryClient.invalidateQueries({ queryKey: ['draft-state', tournamentId] })
    })
    socket.on('draft:team_confirmed', ({ teamId, confirmedTeams, teamName }: { teamId: string; confirmedTeams: string[]; teamName?: string }) => {
      queryClient.setQueryData(['draft-state', tournamentId], (prev: DraftState | undefined) => {
        if (!prev) return prev
        const teams = teamName
          ? prev.teams.map(t => t.id === teamId ? { ...t, name: teamName } : t)
          : prev.teams
        return { ...prev, confirmedTeams, teams }
      })
    })
    socket.on('tournament:status_change', ({ status }: { status: string }) => {
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      if (status === 'DRAFT') queryClient.invalidateQueries({ queryKey: ['draft-state', tournamentId] })
      if (status === 'ONGOING') {
        queryClient.invalidateQueries({ queryKey: ['matches', tournamentId] })
        queryClient.invalidateQueries({ queryKey: ['standings', tournamentId] })
      }
    })

    return () => {
      socket.off('draft:state')
      socket.off('draft:complete')
      socket.off('draft:team_confirmed')
      socket.off('tournament:status_change')
    }
  }, [tournamentId, queryClient])

  // When the page loads into an already-DRAFT tournament (e.g. after a page refresh),
  // the wizard never ran so zoneConfigs is still the 1-zone default.
  // Restore it from tournament.numZones so generate-bracket sends the right number of zones.
  useEffect(() => {
    if (
      tournament?.status === 'DRAFT' &&
      tournament?.type === 'GROUP_STAGE' &&
      tournament?.numZones != null &&
      tournament.numZones > 1 &&
      zoneConfigs.length === 1   // still at default — wizard didn't run this session
    ) {
      const totalTeams = (tournament as any).draftTeams?.length
        ?? liveDraftData?.teams?.length
        ?? undefined
      const numZones = tournament.numZones
      if (totalTeams && totalTeams >= numZones * 2) {
        const base = Math.floor(totalTeams / numZones)
        const rem  = totalTeams % numZones
        setZoneConfigs(
          Array.from({ length: numZones }, (_, i) => {
            const teams = base + (i < rem ? 1 : 0)
            return { teams, advancing: Math.max(1, Math.floor(teams / 2)) }
          })
        )
      } else {
        // totalTeams not available yet — just set the right zone count with placeholder teams
        setZoneConfigs(Array.from({ length: numZones }, () => ({ teams: 4, advancing: 2 })))
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tournament?.status, tournament?.type, tournament?.numZones, liveDraftData?.teams?.length])

  if (isLoading) return <div className="animate-pulse card h-64" />

  const isOngoing = tournament?.status === 'ONGOING' || tournament?.status === 'COMPLETED'
  const isDraft = tournament?.status === 'DRAFT'
  const isGroupStage = tournament?.type === 'GROUP_STAGE'
  const isPremade = tournament?.format === 'PREMADE'

  // All ongoing/completed tournaments go to /bracket
  if (isOngoing) {
    navigate(`/tournaments/${tournamentId}/bracket`, { replace: true })
    return null
  }

  // ── Player pool from confirmed registrations ──────────────────────────────
  // If the tournament uses check-in, only include players who actually checked in.
  const checkInRequired = !!tournament?.checkInOpenAt
  const allPlayers: PoolPlayer[] = (tournament?.registrations ?? [])
    .filter((r: any) => r.status === 'CONFIRMED' && (!checkInRequired || r.checkedIn))
    .map((r: any) => ({ ...r.user, checkedInAt: r.checkedInAt ?? null } as PoolPlayer & { checkedInAt: string | null }))

  const assignedIds = new Set(teamPlayers.flat().map(p => p.id))
  const availablePool = allPlayers.filter(p => !assignedIds.has(p.id))
  const filteredPool = availablePool.filter(p =>
    playerSearch === '' ||
    p.steamUsername.toLowerCase().includes(playerSearch.toLowerCase()) ||
    (p.faceitNickname ?? '').toLowerCase().includes(playerSearch.toLowerCase())
  )

  // ── Zone / team totals ────────────────────────────────────────────────────
  // Premade: each confirmed registration = 1 team (captain already selected their FACEIT team)
  const totalTeams = isPremade
    ? allPlayers.length
    : isGroupStage
      ? zoneConfigs.reduce((s, z) => s + z.teams, 0)
      : numTeamsDirect

  const zonesValid =
    !isGroupStage ||
    (zoneConfigs.length > 0 &&
      zoneConfigs.every(z => z.teams >= 2 && z.advancing >= 1 && z.advancing < z.teams))

  const teamsReady =
    isPremade ||
    (teamPlayers.length === totalTeams && teamPlayers.every(t => t.length === 5))

  // ── Drag & drop ───────────────────────────────────────────────────────────
  function handleDragStart(e: DragStartEvent) {
    setActivePlayerId(e.active.id as string)
  }

  function handleDragEnd(e: DragEndEvent) {
    setActivePlayerId(null)
    const { over, active } = e
    if (!over || !user?.isAdmin) return
    const overId = String(over.id)
    if (!overId.startsWith('team-')) return
    const teamIdx = parseInt(overId.split('-')[1], 10)
    if (isNaN(teamIdx)) return

    const team = teamPlayers[teamIdx] ?? []
    if (team.length >= 5) return

    const playerId = String(active.id)
    if (team.some(p => p.id === playerId)) return
    if (assignedIds.has(playerId)) return

    const player = allPlayers.find(p => p.id === playerId)
    if (!player) return

    setTeamPlayers(prev => {
      const next = prev.map(t => [...t])
      next[teamIdx] = [...next[teamIdx], player]
      return next
    })
  }

  function removeFromTeam(teamIdx: number, playerId: string) {
    setTeamPlayers(prev => {
      const next = prev.map(t => [...t])
      next[teamIdx] = next[teamIdx].filter(p => p.id !== playerId)
      return next
    })
  }

  function shuffleTeams() {
    const needed = totalTeams * 5
    if (allPlayers.length < needed) return
    const shuffled = [...allPlayers]
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
    }
    const assigned = shuffled.slice(0, needed)
    const teams: PoolPlayer[][] = []
    for (let t = 0; t < totalTeams; t++) {
      teams.push(assigned.slice(t * 5, (t + 1) * 5))
    }
    setTeamPlayers(teams)
  }

  function goToStep2() {
    if (!isPremade) setTeamPlayers(Array.from({ length: totalTeams }, () => []))
    setWizardStep(2)
  }

  const activeDraggingPlayer = allPlayers.find(p => p.id === activePlayerId)

  const pageTitle = isPremade ? 'Configuración de zonas' : 'Sala de Draft'

  // ── DRAFT: Live draft room (admin + spectators) ───────────────────────────
  if (isDraft) {
    return (
      <div className="space-y-4">
        <TournamentBanner name={tournament?.name} trophyImageUrl={tournament?.trophyImageUrl} />
        {liveDraftData?.status !== 'COMPLETE' && (
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h1 className="text-2xl font-bold">🎙 Draft en Vivo</h1>
            <span className="text-sm px-3 py-1 rounded-full bg-yellow-900/40 text-yellow-300 border border-yellow-700/40">
              En draft
            </span>
          </div>
        )}
        {liveDraftData ? (
          <LiveDraftRoom
            state={liveDraftData}
            isAdmin={!!user?.isAdmin}
            currentUserId={user?.id}
            currentTurnTeamId={currentTurnTeamId}
            onPick={(userId) => pickPlayerMutation.mutate(userId)}
            isPicking={pickPlayerMutation.isPending}
            onGenerateBracket={() => generateBracketMutation.mutate()}
            isGenerating={generateBracketMutation.isPending}
            onConfirmTeam={(teamId) => socket.emit('client:confirm_team', { tournamentId: tournamentId!, teamId })}
          />
        ) : (
          <div className="card text-center py-16 animate-pulse text-slate-500">
            <p>Cargando estado del draft...</p>
          </div>
        )}
      </div>
    )
  }

  // ── Non-admin waiting view ────────────────────────────────────────────────
  if (!user?.isAdmin) {
    return (
      <div className="space-y-4">
        <TournamentBanner name={tournament?.name} trophyImageUrl={tournament?.trophyImageUrl} />
        <div>
          <Link to={`/tournaments/${tournamentId}`} className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-300 mb-1 transition-colors">
            ← Volver al torneo
          </Link>
          <h1 className="text-2xl font-bold">{pageTitle}</h1>
        </div>
        <div className="card text-center py-16 text-slate-500">
          <p className="text-lg">Esperando al administrador...</p>
          <p className="text-sm mt-2">El torneo comenzará pronto.</p>
        </div>
      </div>
    )
  }

  // ── Admin wizard: Steps 0–3 ───────────────────────────────────────────────
  const totalSteps = 4

  return (
    <div className="space-y-5">
      <TournamentBanner name={tournament?.name} trophyImageUrl={tournament?.trophyImageUrl} />
      {/* Header */}
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{pageTitle}</h1>
        <StepIndicator current={wizardStep + 1} total={totalSteps} />
      </div>

      {/* ────────────────────────────────────────────────────────────────── */}
      {/* Step 0: Roster review — players (DRAFT) or teams (PREMADE)         */}
      {/* ────────────────────────────────────────────────────────────────── */}
      {wizardStep === 0 && (
        isPremade ? (
          <PremadeRosterStep
            tournamentId={tournamentId!}
            registrations={(tournament?.registrations ?? []) as any[]}
            checkInRequired={checkInRequired}
            onNext={() => setWizardStep(1)}
            onRefresh={() => queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })}
          />
        ) : (
          <PlayerRosterStep
            tournamentId={tournamentId!}
            registrations={(tournament?.registrations ?? []) as any[]}
            checkInRequired={checkInRequired}
            onNext={() => setWizardStep(1)}
            onRefresh={() => queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })}
          />
        )
      )}

      {/* ────────────────────────────────────────────────────────────────── */}
      {/* Step 1: Zone / team count config                                   */}
      {/* ────────────────────────────────────────────────────────────────── */}
      {wizardStep === 1 && (
        <div className="space-y-4 max-w-md">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-200">
              {isGroupStage ? 'Paso 2 — Configurar zonas' : 'Paso 2 — Configurar equipos'}
            </h2>
            <button onClick={() => setWizardStep(0)} className="btn-secondary text-sm">← Volver</button>
          </div>

          {isGroupStage ? (
            <div className="card space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs text-slate-400">
                  Total de equipos configurados:{' '}
                  <span className={`font-bold ${totalTeams === Math.floor(allPlayers.length / 5) ? 'text-green-400' : 'text-yellow-400'}`}>
                    {totalTeams}
                  </span>
                  {' '}/ {Math.floor(allPlayers.length / 5)} disponibles
                </span>
                <span className="text-xs text-slate-500">
                  {allPlayers.length} jugadores inscriptos
                </span>
              </div>

              <div className="space-y-2">
                {zoneConfigs.map((zone, i) => (
                  <div key={i} className="flex items-center gap-3 bg-slate-800 rounded-lg px-3 py-2">
                    <span className="text-xs font-semibold text-slate-400 w-14 shrink-0">
                      Zona {i + 1}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <label className="text-xs text-slate-500">Equipos</label>
                      <NumberInput
                        value={zone.teams} min={2} max={32}
                        className="w-20 text-sm py-1"
                        onChange={v => {
                          const next = [...zoneConfigs]
                          next[i] = { ...next[i], teams: Math.max(2, Number(v) || 2) }
                          setZoneConfigs(next)
                        }}
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <label className="text-xs text-slate-500">Clasifican</label>
                      <NumberInput
                        value={zone.advancing} min={1} max={Math.max(1, zone.teams - 1)}
                        className="w-20 text-sm py-1"
                        onChange={v => {
                          const next = [...zoneConfigs]
                          next[i] = {
                            ...next[i],
                            advancing: Math.max(1, Math.min(zone.teams - 1, Number(v) || 1)),
                          }
                          setZoneConfigs(next)
                        }}
                      />
                    </div>
                    {zoneConfigs.length > 1 && (
                      <button
                        className="ml-auto text-slate-500 hover:text-red-400 text-sm"
                        onClick={() => setZoneConfigs(zoneConfigs.filter((_, idx) => idx !== i))}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <button
                className="btn-ghost text-xs w-full"
                onClick={() => setZoneConfigs([...zoneConfigs, { teams: 4, advancing: 2 }])}
              >
                + Agregar zona
              </button>
            </div>
          ) : isPremade ? (
            <div className="card space-y-2">
              <p className="text-sm text-slate-300">
                Se usarán los <span className="font-bold text-brand-400">{totalTeams}</span> equipos inscritos.
              </p>
              <p className="text-xs text-slate-500">
                Los equipos se asignan automáticamente desde las inscripciones confirmadas.
              </p>
            </div>
          ) : (
            <div className="card space-y-3">
              {/* Player count summary */}
              <div className="flex items-center justify-between rounded-lg bg-slate-800 px-3 py-2">
                <span className="text-xs text-slate-400">
                  Jugadores confirmados
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-slate-100">{allPlayers.length}</span>
                  <span className="text-xs text-slate-500">
                    → hasta{' '}
                    <span className="font-semibold text-brand-400">
                      {Math.floor(allPlayers.length / 5)} equipos
                    </span>
                  </span>
                </div>
              </div>

              <label className="text-sm text-slate-300">Cantidad de equipos</label>
              <NumberInput
                value={numTeamsDirect} min={2} max={Math.floor(allPlayers.length / 5) || 32}
                className="w-36 text-sm"
                onChange={v => setNumTeamsDirect(Math.max(2, Number(v) || 2))}
              />
              <p className={`text-xs ${numTeamsDirect * 5 > allPlayers.length ? 'text-red-400' : 'text-slate-500'}`}>
                {numTeamsDirect * 5 > allPlayers.length
                  ? `⚠ Faltan ${numTeamsDirect * 5 - allPlayers.length} jugadores (tenés ${allPlayers.length}, necesitás ${numTeamsDirect * 5}).`
                  : `Se necesitan ${numTeamsDirect * 5} jugadores — quedan ${allPlayers.length - numTeamsDirect * 5} sin asignar.`
                }
              </p>
            </div>
          )}

          {isGroupStage && !zonesValid && (
            <p className="text-xs text-yellow-400">
              Cada zona necesita al menos 2 equipos y los que clasifican deben ser menos que el total de la zona.
            </p>
          )}

          <button
            disabled={!zonesValid}
            onClick={goToStep2}
            className="btn-primary w-full"
          >
            {isPremade
              ? `Siguiente → Revisar equipos (${totalTeams} equipos)`
              : `Siguiente → Armar equipos (${totalTeams} equipos)`}
          </button>
        </div>
      )}

      {/* ────────────────────────────────────────────────────────────────── */}
      {/* Step 2: Premade — revisión de equipos inscriptos                  */}
      {/* ────────────────────────────────────────────────────────────────── */}
      {wizardStep === 2 && isPremade && (
        <PremadeTeamReview
          tournamentId={tournamentId!}
          registrations={tournament?.registrations ?? []}
          allPlayers={allPlayers}
          onBack={() => setWizardStep(1)}
          onNext={() => setWizardStep(3)}
          onDeleted={() => queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })}
        />
      )}

      {/* ────────────────────────────────────────────────────────────────── */}
      {/* Step 2: Draft — Mode selector → Live or Manual                    */}
      {/* ────────────────────────────────────────────────────────────────── */}

      {/* 2A: Choose draft mode */}
      {wizardStep === 2 && !isPremade && draftMode === null && (
        <div className="space-y-4 max-w-md">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-200">Paso 3 — Modo de armado</h2>
            <button onClick={() => setWizardStep(1)} className="btn-secondary text-sm">← Volver</button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              onClick={() => { setDraftMode('live'); setSelectedCaptains([]); setCaptainPickOrder('selection') }}
              className="card text-left hover:border-brand-500 hover:bg-brand-900/10 transition-colors cursor-pointer"
            >
              <div className="text-2xl mb-2">🎙</div>
              <div className="font-semibold text-slate-100">Draft en Vivo</div>
              <div className="text-xs text-slate-400 mt-1">
                Pick a pick frente a la audiencia. Todos los espectadores lo ven en tiempo real.
              </div>
            </button>
            <button
              onClick={() => { setDraftMode('manual'); setTeamPlayers(Array.from({ length: totalTeams }, () => [])) }}
              className="card text-left hover:border-slate-500 transition-colors cursor-pointer"
            >
              <div className="text-2xl mb-2">🖱️</div>
              <div className="font-semibold text-slate-100">Manual (Drag & Drop)</div>
              <div className="text-xs text-slate-400 mt-1">
                Armás los equipos vos mismo y generás el bracket de una sola vez.
              </div>
            </button>
          </div>
        </div>
      )}

      {/* 2B: Live draft — captain selector */}
      {wizardStep === 2 && !isPremade && draftMode === 'live' && (
        <div className="space-y-4 w-full">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-base font-semibold text-slate-200">
              Paso 2 — Elegir Capitanes ({selectedCaptains.length}/{totalTeams})
            </h2>
            <div className="flex gap-2">
              <button onClick={() => setDraftMode(null)} className="btn-secondary text-sm">← Volver</button>
              <button
                disabled={selectedCaptains.length !== totalTeams || startLiveDraftMutation.isPending}
                onClick={() => {
                  const orderedIds =
                    captainPickOrder === 'random'
                      ? [...selectedCaptains].sort(() => Math.random() - 0.5)
                      : selectedCaptains
                  startLiveDraftMutation.mutate(orderedIds)
                }}
                className="btn-primary text-sm disabled:opacity-50"
              >
                {startLiveDraftMutation.isPending ? 'Iniciando...' : '🎙 Iniciar Draft en Vivo'}
              </button>
            </div>
          </div>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <p className="text-xs text-slate-400">
              Seleccioná {totalTeams} jugadores como capitanes de cada equipo.
              El resto irá al pool de picks.
            </p>
            {/* Sort buttons */}
            <div className="flex gap-1.5">
              <button
                onClick={() => setCaptainSort('checkin')}
                className={`text-xs px-3 py-1.5 rounded-lg border transition-colors ${
                  captainSort === 'checkin'
                    ? 'bg-brand-500/20 border-brand-500/50 text-brand-300'
                    : 'border-slate-700 text-slate-400 hover:border-slate-600 hover:text-slate-300'
                }`}
              >
                ⏱ Check-in
              </button>
              <button
                onClick={() => setCaptainSort('elo')}
                className={`text-xs px-3 py-1.5 rounded-lg border transition-colors ${
                  captainSort === 'elo'
                    ? 'bg-brand-500/20 border-brand-500/50 text-brand-300'
                    : 'border-slate-700 text-slate-400 hover:border-slate-600 hover:text-slate-300'
                }`}
              >
                📊 ELO
              </button>
            </div>
          </div>
          {startLiveDraftMutation.isError && (
            <p className="text-xs text-red-400">
              {(startLiveDraftMutation.error as any)?.response?.data?.error ?? 'Error al iniciar'}
            </p>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 max-h-[50vh] overflow-y-auto pr-1">
            {[...allPlayers].sort((a, b) => {
              if (captainSort === 'elo') {
                return ((b as any).faceitElo ?? 0) - ((a as any).faceitElo ?? 0)
              }
              // checkin: earliest first
              return new Date((a as any).checkedInAt ?? 0).getTime() - new Date((b as any).checkedInAt ?? 0).getTime()
            }).map(player => {
              const isSelected = selectedCaptains.includes(player.id)
              const selectionIndex = selectedCaptains.indexOf(player.id)
              const isDisabled = !isSelected && selectedCaptains.length >= totalTeams
              return (
                <label
                  key={player.id}
                  className={`flex items-center gap-3 p-2.5 rounded-lg border cursor-pointer transition-colors select-none ${
                    isSelected
                      ? 'border-brand-500 bg-brand-900/20'
                      : isDisabled
                      ? 'opacity-40 cursor-not-allowed border-slate-700/50'
                      : 'border-slate-700 hover:border-slate-600 bg-slate-800/30'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    disabled={isDisabled}
                    onChange={() =>
                      setSelectedCaptains(prev =>
                        prev.includes(player.id)
                          ? prev.filter(id => id !== player.id)
                          : [...prev, player.id]
                      )
                    }
                    className="accent-brand-400 shrink-0"
                  />
                  {player.steamAvatar
                    ? <img src={player.steamAvatar} className="w-8 h-8 rounded-full shrink-0" alt="" />
                    : <div className="w-8 h-8 rounded-full bg-slate-700 shrink-0" />
                  }
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-100 truncate">{player.steamUsername}</p>
                    {player.faceitElo && (
                      <p className="text-xs text-slate-500">{player.faceitElo} ELO</p>
                    )}
                  </div>
                  {isSelected && captainPickOrder === 'selection' && (
                    <span className="text-xs font-bold text-brand-400 shrink-0 w-5 text-right">
                      #{selectionIndex + 1}
                    </span>
                  )}
                </label>
              )
            })}
          </div>

          {/* Pick order toggle — only visible once all captains are selected */}
          {selectedCaptains.length === totalTeams && (
            <div className="rounded-xl border border-slate-700 bg-slate-800/40 p-3 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-semibold text-slate-300 uppercase tracking-wide">
                  Orden de picks del 1er round
                </span>
                <div className="flex gap-1.5">
                  <button
                    onClick={() => setCaptainPickOrder('selection')}
                    className={`text-xs px-3 py-1.5 rounded-lg border transition-colors ${
                      captainPickOrder === 'selection'
                        ? 'border-brand-500 bg-brand-900/30 text-brand-300 font-semibold'
                        : 'border-slate-600 text-slate-400 hover:border-slate-500'
                    }`}
                  >
                    📋 Por selección
                  </button>
                  <button
                    onClick={() => setCaptainPickOrder('random')}
                    className={`text-xs px-3 py-1.5 rounded-lg border transition-colors ${
                      captainPickOrder === 'random'
                        ? 'border-brand-500 bg-brand-900/30 text-brand-300 font-semibold'
                        : 'border-slate-600 text-slate-400 hover:border-slate-500'
                    }`}
                  >
                    🔀 Aleatorio
                  </button>
                </div>
              </div>

              {captainPickOrder === 'selection' && (
                <ol className="space-y-1">
                  {selectedCaptains.map((id, idx) => {
                    const p = allPlayers.find(pl => pl.id === id)
                    return (
                      <li key={id} className="flex items-center gap-2 text-xs text-slate-300">
                        <span className="w-5 h-5 rounded-full bg-brand-700/50 text-brand-300 font-bold flex items-center justify-center shrink-0 text-[10px]">
                          {idx + 1}
                        </span>
                        {p?.steamAvatar
                          ? <img src={p.steamAvatar} className="w-5 h-5 rounded-full shrink-0" alt="" />
                          : <div className="w-5 h-5 rounded-full bg-slate-700 shrink-0" />
                        }
                        <span className="truncate">{p?.steamUsername ?? id}</span>
                        {idx === 0 && <span className="text-[10px] text-amber-400 font-semibold shrink-0">primer pick</span>}
                      </li>
                    )
                  })}
                </ol>
              )}

              {captainPickOrder === 'random' && (
                <p className="text-xs text-slate-400">
                  El orden será sorteado al azar al iniciar el draft.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* 2C: Manual — existing DnD team builder */}
      {wizardStep === 2 && !isPremade && draftMode === 'manual' && (
        <DndContext onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
          <div className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 className="text-base font-semibold text-slate-200">Paso 2 — Armar equipos</h2>
              <div className="flex items-center gap-2">
                <button
                  onClick={shuffleTeams}
                  disabled={allPlayers.length < totalTeams * 5}
                  title={allPlayers.length < totalTeams * 5 ? `Se necesitan ${totalTeams * 5} jugadores (hay ${allPlayers.length})` : 'Asignar jugadores aleatoriamente a los equipos'}
                  className="btn-secondary text-sm"
                >
                  🔀 Shuffle
                </button>
                {!teamsReady && (
                  <span className="text-xs text-yellow-400">
                    {teamPlayers.filter(t => t.length === 5).length}/{totalTeams} equipos completos
                  </span>
                )}
                <button onClick={() => setDraftMode(null)} className="btn-secondary text-sm">
                  ← Volver
                </button>
                <button
                  disabled={!teamsReady}
                  onClick={() => setWizardStep(3)}
                  className="btn-primary text-sm"
                >
                  Siguiente →
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
              {/* Pool */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                  Pool ({availablePool.length})
                </h3>
                <input
                  type="text"
                  placeholder="Buscar jugador..."
                  className="input w-full text-sm py-1.5"
                  value={playerSearch}
                  onChange={e => setPlayerSearch(e.target.value)}
                />
                <div className="space-y-1 max-h-[65vh] overflow-y-auto pr-1">
                  {filteredPool.map(p => (
                    <DraggablePlayerRow key={p.id} player={p} />
                  ))}
                  {filteredPool.length === 0 && availablePool.length === 0 && (
                    <p className="text-slate-400 text-xs py-3 text-center">
                      Todos los jugadores asignados
                    </p>
                  )}
                  {filteredPool.length === 0 && availablePool.length > 0 && (
                    <p className="text-slate-400 text-xs py-3 text-center">Sin resultados</p>
                  )}
                </div>
              </div>

              {/* Team columns */}
              <div className="lg:col-span-3 grid grid-cols-2 xl:grid-cols-3 gap-3">
                {teamPlayers.map((players, i) => (
                  <DroppableTeamColumn
                    key={i}
                    teamIndex={i}
                    players={players}
                    onRemove={pid => removeFromTeam(i, pid)}
                  />
                ))}
              </div>
            </div>
          </div>

          <DragOverlay dropAnimation={null}>
            {activeDraggingPlayer && (
              <DraggablePlayerRow player={activeDraggingPlayer} />
            )}
          </DragOverlay>
        </DndContext>
      )}

      {/* ────────────────────────────────────────────────────────────────── */}
      {/* Step 3: Confirm + generate                                         */}
      {/* ────────────────────────────────────────────────────────────────── */}
      {wizardStep === 3 && (
        <div className="space-y-4 max-w-lg">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-200">Paso 3 — Confirmar y generar</h2>
            <button onClick={() => setWizardStep(2)} className="btn-secondary text-sm">
              ← Volver
            </button>
          </div>

          <div className="card space-y-5">
            {/* Zone summary */}
            {isGroupStage && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                  Zonas ({zoneConfigs.length})
                </h3>
                {zoneConfigs.map((z, i) => (
                  <div key={i} className="flex justify-between text-sm pb-1 border-b border-slate-800 last:border-0">
                    <span className="text-slate-300">Zona {i + 1}</span>
                    <span className="text-slate-500">
                      {z.teams} equipos · {z.advancing} clasifican
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Team summary */}
            <div className="space-y-1.5">
              <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                Equipos ({totalTeams})
              </h3>
              {isPremade
                ? allPlayers.map((captain, i) => {
                    const reg = (tournament?.registrations ?? []).find((r: any) => r.user?.id === captain.id)
                    const teamName = reg?.faceitTeamName ?? `Team ${captain.steamUsername}`
                    return (
                      <div key={captain.id} className="text-sm flex justify-between">
                        <span className="text-slate-300 font-medium truncate">{teamName}</span>
                        <span className="text-slate-500 shrink-0 ml-2">cap. {captain.steamUsername}</span>
                      </div>
                    )
                  })
                : teamPlayers.map((players, i) => (
                    <div key={i} className="text-sm">
                      <span className="text-slate-300 font-medium">
                        {players[0] ? `Team ${players[0].steamUsername}` : `Team ${i + 1}`}:{' '}
                      </span>
                      <span className="text-brand-400">{players[0]?.steamUsername}</span>
                      {players.slice(1).map(p => (
                        <span key={p.id} className="text-slate-400">, {p.steamUsername}</span>
                      ))}
                    </div>
                  ))
              }
            </div>

            <p className="text-xs text-slate-500 border-t border-slate-800 pt-3">
              {isPremade
                ? 'Los equipos serán distribuidos aleatoriamente en las zonas.'
                : 'Los equipos serán distribuidos aleatoriamente en las zonas al generar el bracket.'}
            </p>
          </div>

          {setupMutation.isError && (
            <p className="text-sm text-red-400 bg-red-950/50 border border-red-800 rounded-lg px-3 py-2">
              {(setupMutation.error as any)?.response?.data?.error ?? 'Error al generar el bracket'}
            </p>
          )}

          <button
            onClick={() => setupMutation.mutate()}
            disabled={setupMutation.isPending}
            className="btn-primary w-full py-3 text-base font-semibold"
          >
            {setupMutation.isPending
              ? 'Generando...'
              : isPremade
                ? '🎯 Generar bracket'
                : '🔀 Mezclar y generar bracket'}
          </button>
        </div>
      )}
    </div>
  )
}

