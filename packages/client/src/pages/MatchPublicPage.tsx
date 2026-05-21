import { useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Helmet } from 'react-helmet-async'
import { api } from '../lib/api'
import { useAuthStore } from '../stores/auth.store'
import { FaceitLevelBadge, FACEIT_LEVEL_COLORS } from '../components/FaceitBadge'
import {
  FiExternalLink, FiDownload, FiLink, FiCheck,
  FiChevronLeft, FiAward, FiCalendar, FiAlertCircle,
  FiClock, FiRefreshCw,
} from 'react-icons/fi'

// ── Map images (same as DraftRoomPage) ──────────────────────────────────────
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

// Build avatar list for a team: captain first (with crown), then remaining members
function buildTeamAvatars(team: DraftTeamPublic) {
  const captainEntry = {
    avatar: team.captain.steamAvatar,
    name: team.captain.faceitNickname ?? team.captain.steamUsername,
    isCaptain: true,
  }
  const others = team.members
    .filter(m => m.user.steamUsername !== team.captain.steamUsername)
    .slice(0, 4)
    .map(m => ({
      avatar: m.user.steamAvatar,
      name: m.user.faceitNickname ?? m.user.steamUsername,
      isCaptain: false,
    }))
  return [captainEntry, ...others].slice(0, 5)
}

// ── Phase labels ──────────────────────────────────────────────────────────────
const PHASE_LABELS: Record<string, string> = {
  GROUP:       'Fase de Grupos',
  SWISS:       'Swiss',
  ELIMINATION: 'Eliminación',
  SEMI_FINAL:  'Semifinal',
  FINAL:       'Final',
  UPPER:       'Upper Bracket',
  LOWER:       'Lower Bracket',
  GRAND_FINAL: 'Gran Final',
}

// ── Types ────────────────────────────────────────────────────────────────────
interface TeamMember {
  user: {
    id: string
    steamUsername: string
    steamAvatar: string | null
    faceitLevel: number | null
    faceitNickname: string | null
    steamId: string | null
  }
}

interface DraftTeamPublic {
  id: string
  name: string
  teamNumber: number
  captain: {
    steamUsername: string
    faceitNickname: string | null
    faceitLevel: number | null
    steamAvatar: string | null
  }
  members: TeamMember[]
}

interface MapResult {
  mapNumber: number
  mapName: string | null
  rounds1: number
  rounds2: number
}

interface PlayerStat {
  id: string
  kills: number
  deaths: number
  assists: number
  headshots: number
  hsPercent: number
  kd: number
  adr: number
  teamId: string
  nickname: string
  faceitAvatar: string | null
  // Extended stats (null on matches imported before this feature)
  kr: number | null
  kast: number | null
  mvps: number | null
  aces: number | null
  quadKills: number | null
  tripleKills: number | null
  doubleKills: number | null
  faceitRating: number | null
  ratingSwing: number | null
  advancedStats: Record<string, unknown> | null   // raw FACEIT statsType=2 stats object
  user: {
    steamUsername: string
    steamAvatar: string | null
    faceitLevel: number | null
    faceitNickname: string | null
    steamId: string | null
    faceitElo: number | null
  } | null
}

interface PublicMatch {
  id: string
  phase: string
  format: 'BO1' | 'BO3' | 'BO5'
  status: 'PENDING' | 'ONGOING' | 'COMPLETED'
  scheduledAt: string | null
  completedAt: string | null
  faceitMatchId: string | null
  demoUrls: string[]
  tournament: {
    id: string
    name: string
    format: string
    type: string
    status: string
    bannerImageUrl: string | null
    isOfficial: boolean
  }
  team1: DraftTeamPublic | null
  team2: DraftTeamPublic | null
  winner: { id: string; name: string } | null
  mapResults: MapResult[]
  playerStats: PlayerStat[]
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function formatDate(iso: string | null) {
  if (!iso) return null
  return new Date(iso).toLocaleDateString('es-AR', {
    day: 'numeric', month: 'short', year: 'numeric',
  })
}

function getMapWinsFromTeam1Perspective(mapResults: MapResult[]) {
  const w1 = mapResults.filter(m => m.rounds1 > m.rounds2).length
  const w2 = mapResults.filter(m => m.rounds2 > m.rounds1).length
  return { w1, w2 }
}

function getStatColor(val: number, type: 'kd' | 'adr' | 'hs' | 'rating' | 'kast') {
  if (type === 'rating') {
    if (val >= 1.2) return 'text-emerald-400'
    if (val >= 1.0) return 'text-green-400'
    if (val >= 0.85) return 'text-slate-200'
    return 'text-red-400'
  }
  if (type === 'kast') {
    if (val >= 0.75) return 'text-emerald-400'
    if (val >= 0.65) return 'text-green-400'
    if (val >= 0.55) return 'text-slate-200'
    return 'text-red-400'
  }
  if (type === 'kd') {
    if (val >= 1.5) return 'text-emerald-400'
    if (val >= 1.2) return 'text-green-400'
    if (val >= 0.9) return 'text-slate-200'
    return 'text-red-400'
  }
  if (type === 'adr') {
    if (val >= 90) return 'text-emerald-400'
    if (val >= 70) return 'text-green-400'
    if (val >= 55) return 'text-slate-200'
    return 'text-red-400'
  }
  if (type === 'hs') {
    if (val >= 55) return 'text-emerald-400'
    if (val >= 40) return 'text-green-400'
    return 'text-slate-300'
  }
  return 'text-slate-200'
}

// ── Sub-components ─────────────────────────────────────────────────────────────

// Helper: safely read from advancedStats JSON
function adv(stat: PlayerStat, field: string): number | string | null {
  const v = (stat.advancedStats as any)?.[field]
  return v ?? null
}

// Helper: format number from advancedStats (handles string "1.23" form too)
function advNum(stat: PlayerStat, field: string): number | null {
  const v = adv(stat, field)
  if (v == null) return null
  const n = typeof v === 'number' ? v : parseFloat(String(v))
  return isNaN(n) ? null : n
}

// Rating badge
function RatingBadge({ val }: { val: number | null }) {
  if (val == null) return <span className="text-slate-600">—</span>
  const color = val >= 1.2 ? 'bg-emerald-500' : val >= 1.0 ? 'bg-yellow-500' : val >= 0.85 ? 'bg-slate-500' : 'bg-red-500'
  return <span className={`inline-block px-1.5 py-0.5 rounded text-xs font-bold text-white ${color} tabular-nums`}>{val.toFixed(2)}</span>
}

// Rank cell: FACEIT level badge + ELO
function RankCell({ stat }: { stat: PlayerStat }) {
  const level = stat.user?.faceitLevel
  const elo = stat.user?.faceitElo
  if (!level && !elo) return <td className="px-3 py-2.5 text-center text-slate-600">—</td>
  const levelColors: Record<number, string> = {
    1: '#eeeeee', 2: '#1ce400', 3: '#1ce400', 4: '#1ce400', 5: '#f8b31a',
    6: '#f8b31a', 7: '#f8b31a', 8: '#fe7b00', 9: '#fe7b00', 10: '#fe1f00',
  }
  const color = level ? levelColors[level] ?? '#999' : '#999'
  return (
    <td className="px-3 py-2.5 text-center">
      <div className="flex items-center justify-center gap-1.5">
        {level && (
          <span
            className="inline-flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-bold text-black"
            style={{ backgroundColor: color }}
          >
            {level}
          </span>
        )}
        {elo && <span className="text-xs text-slate-400 tabular-nums">{elo}</span>}
      </div>
    </td>
  )
}

// Shared player name cell (sticky)
function PlayerCell({ stat, isMvp, isBgAmber }: { stat: PlayerStat; isMvp: boolean; isBgAmber: boolean }) {
  const displayName = stat.user?.faceitNickname ?? stat.user?.steamUsername ?? stat.nickname
  const avatar = stat.faceitAvatar ?? stat.user?.steamAvatar
  const level = stat.user?.faceitLevel
  const steamId = stat.user?.steamId
  const levelColor = level ? FACEIT_LEVEL_COLORS[level] ?? '#ccc' : '#ccc'
  const bgClass = isBgAmber ? 'bg-amber-500/5' : 'bg-slate-900'
  return (
    <td className={`px-3 py-2.5 sticky left-0 z-10 ${bgClass}`}>
      <div className={`flex items-center gap-2 min-w-0 ${bgClass}`}>
        {isMvp && <span title="MVP da partida" className="text-amber-400 shrink-0"><FiAward size={12} /></span>}
        {avatar
          ? <img src={avatar} alt={displayName} className="w-6 h-6 rounded-full shrink-0 object-cover" />
          : <div className="w-6 h-6 rounded-full bg-slate-700 shrink-0" />}
        {steamId
          ? <Link to={`/profile/${steamId}`} className="text-sm font-medium text-slate-100 truncate max-w-[110px] hover:text-brand-400 transition-colors">{displayName}</Link>
          : <span className="text-sm font-medium text-slate-100 truncate max-w-[110px]">{displayName}</span>}
        {level && (
          <div className="shrink-0">
            <svg width={16} height={16} viewBox="0 0 36 36">
              <path d="M 8.5 27.5 A 13.5 13.5 0 1 1 27.5 27.5" fill="none" stroke="#1e293b" strokeWidth="3.5" strokeLinecap="round" />
              <path d="M 8.5 27.5 A 13.5 13.5 0 1 1 27.5 27.5" fill="none" stroke={levelColor} strokeWidth="3.5" strokeLinecap="round" />
              <text x="18" y="21" textAnchor="middle" dominantBaseline="middle" fill={levelColor} fontSize={level === 10 ? 12 : 14} fontWeight="700" fontFamily="Inter, Arial, sans-serif">{level}</text>
            </svg>
          </div>
        )}
      </div>
    </td>
  )
}

// Stats table for one team
function TeamStatsTable({
  teamName,
  stats,
  mvpId,
  winnerId,
  teamId,
}: {
  teamName: string
  stats: PlayerStat[]
  mvpId: string | null
  winnerId: string | null
  teamId: string
}) {
  const [activeTab, setActiveTab] = useState<'overview' | 'advanced' | 'entry' | 'tradeclutch'>('overview')
  const [copiedCrosshair, setCopiedCrosshair] = useState<string | null>(null)
  const isWinner = winnerId === teamId

  const getRowClass = (s: PlayerStat) => {
    const isMvpRow = s.id === mvpId
    return `border-b border-slate-800 transition-colors ${isMvpRow ? 'bg-amber-500/5 border-l-2 border-l-yellow-400/60' : 'hover:bg-slate-800/40'} ${!isWinner ? 'opacity-60' : ''}`
  }

  const tabs: { id: typeof activeTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'advanced', label: 'Advanced' },
    { id: 'entry', label: 'Entry' },
    { id: 'tradeclutch', label: 'Trade & Clutch' },
  ]

  const handleCopyCrosshair = (code: string) => {
    navigator.clipboard.writeText(code).then(() => {
      setCopiedCrosshair(code)
      setTimeout(() => setCopiedCrosshair(null), 1500)
    })
  }

  return (
    <div className="rounded-xl overflow-hidden border border-slate-800">
      {/* Team header */}
      <div className={`flex items-center gap-2 px-4 py-2.5 ${isWinner ? 'bg-brand-500/10 border-b border-brand-500/20' : 'bg-slate-800/60 border-b border-slate-700/50'}`}>
        {isWinner && <FiAward size={14} className="text-brand-400 shrink-0" />}
        <span className={`text-sm font-semibold ${isWinner ? 'text-brand-300' : 'text-slate-300'}`}>{teamName}</span>
        {isWinner && <span className="ml-auto text-xs text-brand-400 font-medium">Ganador</span>}
      </div>

      {/* Tab pills */}
      <div className="flex items-center gap-1.5 px-3 py-2 bg-slate-900/80 border-b border-slate-800">
        {tabs.map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`text-xs px-3 py-1 rounded-full font-medium transition-colors ${
              activeTab === tab.id
                ? 'bg-brand-500 text-white'
                : 'bg-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-700'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ── Overview tab ── */}
      {activeTab === 'overview' && (
        <div className="overflow-x-auto">
          <table className="w-full" style={{ minWidth: 860 }}>
            <thead>
              <tr className="text-xs text-slate-500 border-b border-slate-800 bg-slate-900/80">
                <th className="px-3 py-2 text-left font-medium sticky left-0 bg-slate-900/80 z-10">Jugador</th>
                <th className="px-3 py-2 text-center font-medium">Rank</th>
                <th className="px-3 py-2 text-center font-medium">Rating</th>
                <th className="px-3 py-2 text-center font-medium">Swing</th>
                <th className="px-3 py-2 text-center font-medium">K</th>
                <th className="px-3 py-2 text-center font-medium">D</th>
                <th className="px-3 py-2 text-center font-medium">A</th>
                <th className="px-3 py-2 text-center font-medium">ADR</th>
                <th className="px-3 py-2 text-center font-medium">K/D</th>
                <th className="px-3 py-2 text-center font-medium">K/R</th>
                <th className="px-3 py-2 text-center font-medium">HS</th>
                <th className="px-3 py-2 text-center font-medium">HS%</th>
                <th className="px-3 py-2 text-center font-medium text-amber-400/70" title="5 kills en un round">5k</th>
                <th className="px-3 py-2 text-center font-medium text-brand-400/70" title="4 kills en un round">4k</th>
                <th className="px-3 py-2 text-center font-medium">3k</th>
                <th className="px-3 py-2 text-center font-medium">2k</th>
                <th className="px-3 py-2 text-center font-medium text-yellow-400/70">MVPs</th>
              </tr>
            </thead>
            <tbody>
              {stats.map(s => {
                const isMvp = s.id === mvpId
                const ratingVal = s.faceitRating ?? advNum(s, 'faceit_rating')
                const swingRaw = s.ratingSwing ?? advNum(s, 'faceit_rating_swing')
                const swingPct = swingRaw != null ? (swingRaw * 100).toFixed(2) : null
                const krVal = s.kr ?? advNum(s, 'kr')
                return (
                  <tr key={s.id} className={getRowClass(s)}>
                    <PlayerCell stat={s} isMvp={isMvp} isBgAmber={isMvp} />
                    <RankCell stat={s} />
                    <td className="px-3 py-2.5 text-center">
                      <RatingBadge val={ratingVal} />
                    </td>
                    <td className="px-3 py-2.5 text-center text-xs font-mono tabular-nums">
                      {swingPct != null
                        ? <span className={swingRaw! >= 0 ? 'text-emerald-400' : 'text-red-400'}>{swingRaw! >= 0 ? '+' : ''}{swingPct}%</span>
                        : <span className="text-slate-600">—</span>}
                    </td>
                    <td className="px-3 py-2.5 text-center text-sm font-mono text-slate-200">{s.kills}</td>
                    <td className="px-3 py-2.5 text-center text-sm font-mono text-slate-400">{s.deaths}</td>
                    <td className="px-3 py-2.5 text-center text-sm font-mono text-slate-400">{s.assists}</td>
                    <td className={`px-3 py-2.5 text-center text-sm font-mono ${getStatColor(s.adr, 'adr')}`}>{s.adr.toFixed(1)}</td>
                    <td className={`px-3 py-2.5 text-center text-sm font-mono font-semibold ${getStatColor(s.kd, 'kd')}`}>{s.kd.toFixed(2)}</td>
                    <td className="px-3 py-2.5 text-center text-sm font-mono text-slate-300">{krVal != null ? krVal.toFixed(2) : '—'}</td>
                    <td className="px-3 py-2.5 text-center text-sm font-mono text-slate-300">{s.headshots}</td>
                    <td className={`px-3 py-2.5 text-center text-sm font-mono ${getStatColor(s.hsPercent, 'hs')}`}>{s.hsPercent.toFixed(0)}%</td>
                    <td className={`px-3 py-2.5 text-center text-xs font-mono tabular-nums ${s.aces ? 'text-amber-300 font-bold' : 'text-slate-600'}`}>{s.aces ?? '—'}</td>
                    <td className={`px-3 py-2.5 text-center text-xs font-mono tabular-nums ${s.quadKills ? 'text-brand-300' : 'text-slate-600'}`}>{s.quadKills ?? '—'}</td>
                    <td className={`px-3 py-2.5 text-center text-xs font-mono tabular-nums ${(s.tripleKills ?? 0) > 0 ? 'text-slate-200' : 'text-slate-600'}`}>{s.tripleKills ?? '—'}</td>
                    <td className={`px-3 py-2.5 text-center text-xs font-mono tabular-nums ${(s.doubleKills ?? 0) > 0 ? 'text-slate-400' : 'text-slate-600'}`}>{s.doubleKills ?? '—'}</td>
                    <td className={`px-3 py-2.5 text-center text-xs font-mono tabular-nums ${(s.mvps ?? 0) > 0 ? 'text-yellow-400' : 'text-slate-600'}`}>{s.mvps ?? '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Advanced tab ── */}
      {activeTab === 'advanced' && (
        <div className="overflow-x-auto">
          <table className="w-full" style={{ minWidth: 860 }}>
            <thead>
              <tr className="text-xs text-slate-500 border-b border-slate-800 bg-slate-900/80">
                <th className="px-3 py-2 text-left font-medium sticky left-0 bg-slate-900/80 z-10">Jugador</th>
                <th className="px-3 py-2 text-center font-medium">Rank</th>
                <th className="px-3 py-2 text-center font-medium" title="Round Win Share">RWS</th>
                <th className="px-3 py-2 text-center font-medium" title="Kill/Assist/Survived/Traded">KAST</th>
                <th className="px-3 py-2 text-center font-medium">K/R</th>
                <th className="px-3 py-2 text-center font-medium">ADR</th>
                <th className="px-3 py-2 text-center font-medium" title="Accuracy">Acc</th>
                <th className="px-3 py-2 text-center font-medium" title="Sniper Accuracy">S.Acc</th>
                <th className="px-3 py-2 text-center font-medium">Shots</th>
                <th className="px-3 py-2 text-center font-medium">Hits</th>
                <th className="px-3 py-2 text-center font-medium" title="Multi-kill rounds">MK</th>
                <th className="px-3 py-2 text-center font-medium" title="Multi-kill round %">MK%</th>
                <th className="px-3 py-2 text-center font-medium" title="Rating Points">RP</th>
                <th className="px-3 py-2 text-center font-medium" title="Rating Score">RS</th>
                <th className="px-3 py-2 text-center font-medium">Crosshair</th>
              </tr>
            </thead>
            <tbody>
              {stats.map(s => {
                const isMvp = s.id === mvpId
                const kastVal = s.kast ?? advNum(s, 'kast')
                const krVal = s.kr ?? advNum(s, 'kr')
                const rwsVal = advNum(s, 'rws')
                const accVal = advNum(s, 'accuracy')
                const saccVal = advNum(s, 'sniper_accuracy')
                const shotsVal = advNum(s, 'shots')          // player.stats.shots
                const hitsVal = advNum(s, 'hits')            // player.stats.hits
                const mkVal = advNum(s, 'multi_kills')       // player.stats.multi_kills
                const mkPctVal = advNum(s, 'multi_kills_rate') // player.stats.multi_kills_rate
                const rpVal = advNum(s, 'rp')
                const rsVal = advNum(s, 'rs')
                const crosshairVal = adv(s, 'crosshair') as string | null  // player.crosshair (player-level)
                return (
                  <tr key={s.id} className={getRowClass(s)}>
                    <PlayerCell stat={s} isMvp={isMvp} isBgAmber={isMvp} />
                    <RankCell stat={s} />
                    <td className="px-3 py-2.5 text-center text-xs font-mono tabular-nums text-slate-300">{rwsVal != null ? rwsVal.toFixed(2) : '—'}</td>
                    <td className={`px-3 py-2.5 text-center text-xs font-mono tabular-nums ${kastVal != null ? getStatColor(kastVal, 'kast') : 'text-slate-600'}`}>
                      {kastVal != null ? `${(kastVal * 100).toFixed(0)}%` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-center text-xs font-mono tabular-nums text-slate-300">{krVal != null ? krVal.toFixed(2) : '—'}</td>
                    <td className={`px-3 py-2.5 text-center text-xs font-mono tabular-nums ${getStatColor(s.adr, 'adr')}`}>{s.adr.toFixed(1)}</td>
                    <td className="px-3 py-2.5 text-center text-xs font-mono tabular-nums text-slate-300">{accVal != null ? `${accVal.toFixed(1)}%` : '—'}</td>
                    <td className="px-3 py-2.5 text-center text-xs font-mono tabular-nums text-slate-300">{saccVal != null ? `${saccVal.toFixed(1)}%` : '—'}</td>
                    <td className="px-3 py-2.5 text-center text-xs font-mono tabular-nums text-slate-400">{shotsVal != null ? shotsVal : '—'}</td>
                    <td className="px-3 py-2.5 text-center text-xs font-mono tabular-nums text-slate-400">{hitsVal != null ? hitsVal : '—'}</td>
                    <td className="px-3 py-2.5 text-center text-xs font-mono tabular-nums text-slate-300">{mkVal != null ? mkVal : '—'}</td>
                    <td className="px-3 py-2.5 text-center text-xs font-mono tabular-nums text-slate-300">{mkPctVal != null ? `${(mkPctVal * 100).toFixed(1)}%` : '—'}</td>
                    <td className="px-3 py-2.5 text-center text-xs font-mono tabular-nums text-slate-300">{rpVal != null ? Math.round(rpVal) : '—'}</td>
                    <td className="px-3 py-2.5 text-center text-xs font-mono tabular-nums text-slate-300">{rsVal != null ? rsVal.toFixed(1) : '—'}</td>
                    <td className="px-3 py-2.5 text-center">
                      {crosshairVal
                        ? (
                          <button
                            onClick={() => handleCopyCrosshair(crosshairVal)}
                            title="Copiar código de crosshair"
                            className="text-[10px] font-mono text-slate-400 hover:text-slate-200 bg-slate-800 hover:bg-slate-700 px-1.5 py-0.5 rounded transition-colors max-w-[90px] truncate block"
                          >
                            {copiedCrosshair === crosshairVal ? <FiCheck size={10} className="inline text-emerald-400" /> : crosshairVal}
                          </button>
                        )
                        : <span className="text-slate-600">—</span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Entry tab ── */}
      {activeTab === 'entry' && (
        <div className="overflow-x-auto">
          <table className="w-full" style={{ minWidth: 560 }}>
            <thead>
              <tr className="text-xs text-slate-500 border-b border-slate-800 bg-slate-900/80">
                <th className="px-3 py-2 text-left font-medium sticky left-0 bg-slate-900/80 z-10">Jugador</th>
                <th className="px-3 py-2 text-center font-medium">Rank</th>
                <th className="px-3 py-2 text-center font-medium" title="Entry attempts">Attempts</th>
                <th className="px-3 py-2 text-center font-medium">Kills</th>
                <th className="px-3 py-2 text-center font-medium">Deaths</th>
                <th className="px-3 py-2 text-center font-medium">Diff</th>
                <th className="px-3 py-2 text-center font-medium" title="Entry attempts / rounds played">Att%</th>
                <th className="px-3 py-2 text-center font-medium" title="Entry kills / attempts">Success%</th>
              </tr>
            </thead>
            <tbody>
              {stats.map(s => {
                const isMvp = s.id === mvpId
                const attempts = advNum(s, 'entry_attempts')
                const kills = advNum(s, 'entry_kills')
                const deaths = advNum(s, 'entry_deaths')
                // Use pre-computed diff/rates if available, else derive
                const diff = advNum(s, 'entry_diff') ?? ((kills != null && deaths != null) ? kills - deaths : null)
                const attPctRaw = advNum(s, 'entry_attempts_rate')
                const roundsPlayed = advNum(s, 'rounds_played')
                const attPct = attPctRaw != null
                  ? attPctRaw * 100
                  : (attempts != null && roundsPlayed != null && roundsPlayed > 0) ? (attempts / roundsPlayed * 100) : null
                const successPctRaw = advNum(s, 'entry_success_rate')
                const successPct = successPctRaw != null
                  ? successPctRaw * 100
                  : (kills != null && attempts != null && attempts > 0) ? (kills / attempts * 100) : null
                return (
                  <tr key={s.id} className={getRowClass(s)}>
                    <PlayerCell stat={s} isMvp={isMvp} isBgAmber={isMvp} />
                    <RankCell stat={s} />
                    <td className="px-3 py-2.5 text-center text-sm font-mono tabular-nums text-slate-300">{attempts ?? '—'}</td>
                    <td className="px-3 py-2.5 text-center text-sm font-mono tabular-nums text-slate-200">{kills ?? '—'}</td>
                    <td className="px-3 py-2.5 text-center text-sm font-mono tabular-nums text-slate-400">{deaths ?? '—'}</td>
                    <td className="px-3 py-2.5 text-center text-sm font-mono tabular-nums font-semibold">
                      {diff != null
                        ? <span className={diff >= 0 ? 'text-emerald-400' : 'text-red-400'}>{diff >= 0 ? '+' : ''}{diff}</span>
                        : <span className="text-slate-600">—</span>}
                    </td>
                    <td className="px-3 py-2.5 text-center text-xs font-mono tabular-nums text-slate-300">{attPct != null ? `${attPct.toFixed(1)}%` : '—'}</td>
                    <td className="px-3 py-2.5 text-center text-xs font-mono tabular-nums text-slate-300">{successPct != null ? `${successPct.toFixed(1)}%` : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Trade & Clutch tab ── */}
      {activeTab === 'tradeclutch' && (
        <div className="overflow-x-auto space-y-0 divide-y divide-slate-800">
          {/* Trade section */}
          <div>
            <div className="px-4 py-2 bg-slate-800/40">
              <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Trade</span>
            </div>
            <table className="w-full" style={{ minWidth: 540 }}>
              <thead>
                <tr className="text-xs text-slate-500 border-b border-slate-800 bg-slate-900/80">
                  <th className="px-3 py-2 text-left font-medium sticky left-0 bg-slate-900/80 z-10">Jugador</th>
                  <th className="px-3 py-2 text-center font-medium">Rank</th>
                  <th className="px-3 py-2 text-center font-medium" title="Trade kills">Trade K</th>
                  <th className="px-3 py-2 text-center font-medium" title="Deaths traded">Deaths Traded</th>
                  <th className="px-3 py-2 text-center font-medium" title="Traded entry kills">Traded Entry K</th>
                  <th className="px-3 py-2 text-center font-medium" title="Traded entry deaths">Traded Entry D</th>
                </tr>
              </thead>
              <tbody>
                {stats.map(s => {
                  const isMvp = s.id === mvpId
                  return (
                    <tr key={s.id} className={getRowClass(s)}>
                      <PlayerCell stat={s} isMvp={isMvp} isBgAmber={isMvp} />
                      <RankCell stat={s} />
                      <td className="px-3 py-2.5 text-center text-sm font-mono tabular-nums text-slate-300">{advNum(s, 'trade_kills') ?? '—'}</td>
                      <td className="px-3 py-2.5 text-center text-sm font-mono tabular-nums text-slate-300">{advNum(s, 'deaths_traded') ?? '—'}</td>
                      <td className="px-3 py-2.5 text-center text-sm font-mono tabular-nums text-slate-300">{advNum(s, 'entry_kills_traded') ?? '—'}</td>
                      <td className="px-3 py-2.5 text-center text-sm font-mono tabular-nums text-slate-300">{advNum(s, 'entry_deaths_traded') ?? '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* Clutch section */}
          <div>
            <div className="px-4 py-2 bg-slate-800/40">
              <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Clutch</span>
            </div>
            <table className="w-full" style={{ minWidth: 640 }}>
              <thead>
                <tr className="text-xs text-slate-500 border-b border-slate-800 bg-slate-900/80">
                  <th className="px-3 py-2 text-left font-medium sticky left-0 bg-slate-900/80 z-10">Jugador</th>
                  <th className="px-3 py-2 text-center font-medium">Rank</th>
                  <th className="px-3 py-2 text-center font-medium">Wins</th>
                  <th className="px-3 py-2 text-center font-medium">Lost</th>
                  <th className="px-3 py-2 text-center font-medium">Success%</th>
                  <th className="px-3 py-2 text-center font-medium text-red-400/70">1v5</th>
                  <th className="px-3 py-2 text-center font-medium text-orange-400/70">1v4</th>
                  <th className="px-3 py-2 text-center font-medium text-yellow-400/70">1v3</th>
                  <th className="px-3 py-2 text-center font-medium text-slate-300">1v2</th>
                  <th className="px-3 py-2 text-center font-medium text-slate-400">1v1</th>
                </tr>
              </thead>
              <tbody>
                {stats.map(s => {
                  const isMvp = s.id === mvpId
                  const wins = advNum(s, 'clutch_rounds_won')
                  const losses = advNum(s, 'clutch_rounds_lost')
                  // Use pre-computed rate if available, else derive from wins/losses
                  const successPctRaw = advNum(s, 'clutch_success_rate')
                  const successPct = successPctRaw != null
                    ? successPctRaw * 100
                    : (wins != null && losses != null && (wins + losses) > 0)
                      ? (wins / (wins + losses) * 100)
                      : null
                  const v5 = advNum(s, 'wins1v5')
                  const v4 = advNum(s, 'wins1v4')
                  const v3 = advNum(s, 'wins1v3')
                  const v2 = advNum(s, 'wins1v2')
                  const v1 = advNum(s, 'wins1v1')
                  return (
                    <tr key={s.id} className={getRowClass(s)}>
                      <PlayerCell stat={s} isMvp={isMvp} isBgAmber={isMvp} />
                      <RankCell stat={s} />
                      <td className="px-3 py-2.5 text-center text-sm font-mono tabular-nums text-emerald-400">{wins ?? '—'}</td>
                      <td className="px-3 py-2.5 text-center text-sm font-mono tabular-nums text-slate-400">{losses ?? '—'}</td>
                      <td className="px-3 py-2.5 text-center text-xs font-mono tabular-nums text-slate-300">{successPct != null ? `${successPct.toFixed(1)}%` : '—'}</td>
                      <td className={`px-3 py-2.5 text-center text-xs font-mono tabular-nums ${(v5 ?? 0) > 0 ? 'text-red-400 font-bold' : 'text-slate-600'}`}>{v5 ?? '—'}</td>
                      <td className={`px-3 py-2.5 text-center text-xs font-mono tabular-nums ${(v4 ?? 0) > 0 ? 'text-orange-400 font-bold' : 'text-slate-600'}`}>{v4 ?? '—'}</td>
                      <td className={`px-3 py-2.5 text-center text-xs font-mono tabular-nums ${(v3 ?? 0) > 0 ? 'text-yellow-400' : 'text-slate-600'}`}>{v3 ?? '—'}</td>
                      <td className={`px-3 py-2.5 text-center text-xs font-mono tabular-nums ${(v2 ?? 0) > 0 ? 'text-slate-300' : 'text-slate-600'}`}>{v2 ?? '—'}</td>
                      <td className={`px-3 py-2.5 text-center text-xs font-mono tabular-nums ${(v1 ?? 0) > 0 ? 'text-slate-400' : 'text-slate-600'}`}>{v1 ?? '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Skeleton loading ──────────────────────────────────────────────────────────
function MatchSkeleton() {
  return (
    <div className="animate-pulse space-y-6">
      <div className="h-6 w-48 bg-slate-800 rounded" />
      <div className="rounded-2xl bg-slate-900 border border-slate-800 p-6 md:p-10">
        <div className="flex items-center justify-between gap-4">
          <div className="flex-1 space-y-3">
            <div className="h-8 w-36 bg-slate-800 rounded" />
            <div className="h-4 w-24 bg-slate-700 rounded" />
          </div>
          <div className="text-center space-y-2">
            <div className="h-10 w-24 bg-slate-800 rounded" />
            <div className="h-4 w-12 bg-slate-700 rounded mx-auto" />
          </div>
          <div className="flex-1 space-y-3 flex flex-col items-end">
            <div className="h-8 w-36 bg-slate-800 rounded" />
            <div className="h-4 w-24 bg-slate-700 rounded" />
          </div>
        </div>
      </div>
      <div className="h-48 bg-slate-900 border border-slate-800 rounded-2xl" />
      <div className="h-64 bg-slate-900 border border-slate-800 rounded-xl" />
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────────
export function MatchPublicPage() {
  const { matchId } = useParams<{ matchId: string }>()
  const [linkCopied, setLinkCopied] = useState(false)
  const [sortCol, setSortCol] = useState<'kills' | 'kd' | 'adr' | 'hs' | 'rating'>('kills')
  const [demoLoading, setDemoLoading] = useState<number | null>(null)
  const [demoError, setDemoError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshResult, setRefreshResult] = useState<string | null>(null)
  const { user } = useAuthStore()
  const queryClient = useQueryClient()

  const handleDemoDownload = async (resourceUrl: string, index: number) => {
    setDemoLoading(index)
    setDemoError(null)
    try {
      // The proxy endpoint validates the URL, exchanges it for a signed URL, and
      // responds with a 302 redirect. Opening it in a new tab triggers the download.
      const proxyUrl = `/api/matches/${matchId}/demo?url=${encodeURIComponent(resourceUrl)}`
      window.open(proxyUrl, '_blank', 'noopener,noreferrer')
    } catch {
      setDemoError('No se pudo iniciar la descarga. Intentá de nuevo.')
    } finally {
      setDemoLoading(null)
    }
  }

  const { data: match, isLoading, isError } = useQuery<PublicMatch>({
    queryKey: ['match-public', matchId],
    queryFn: () => api.get(`/matches/${matchId}/public`).then(r => r.data),
    enabled: !!matchId,
    staleTime: 60_000,
  })

  // Fetch related matches for tournament context
  const { data: relatedMatches } = useQuery<any[]>({
    queryKey: ['matches-related', match?.tournament?.id],
    queryFn: () => api.get(`/matches?tournamentId=${match!.tournament.id}`).then(r => r.data),
    enabled: !!match?.tournament?.id,
    staleTime: 60_000,
  })

  const handleCopyLink = () => {
    navigator.clipboard.writeText(window.location.href)
    setLinkCopied(true)
    setTimeout(() => setLinkCopied(false), 2000)
  }

  const handleRefreshStats = async () => {
    setRefreshing(true)
    setRefreshResult(null)
    try {
      const { data } = await api.post(`/matches/${matchId}/refresh-extended-stats`)
      setRefreshResult(`✓ ${data.updated}/${data.total} jugadores actualizados`)
      queryClient.invalidateQueries({ queryKey: ['match-public', matchId] })
    } catch (e: any) {
      setRefreshResult(`✗ ${e?.response?.data?.error ?? 'Error desconocido'}`)
    } finally {
      setRefreshing(false)
      setTimeout(() => setRefreshResult(null), 5000)
    }
  }

  // ── Loading state ──
  if (isLoading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-8">
        <MatchSkeleton />
      </div>
    )
  }

  // ── Error / 404 state ──
  if (isError || !match) {
    return (
      <>
        <Helmet>
          <title>Partida no encontrada — StrafeLab</title>
          <meta name="robots" content="noindex, nofollow" />
        </Helmet>
        <div className="max-w-4xl mx-auto px-4 py-16 text-center">
          <FiAlertCircle size={40} className="text-slate-600 mx-auto mb-4" />
          <h1 className="text-xl font-bold text-slate-200 mb-2">Partida no encontrada</h1>
          <p className="text-slate-500 mb-6">Esta partida no existe o fue eliminada.</p>
          <Link to="/tournaments" className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-sm font-medium transition-colors">
            Ver torneos →
          </Link>
        </div>
      </>
    )
  }

  // ── Derived data ──
  const t1 = match.team1
  const t2 = match.team2
  const { w1, w2 } = getMapWinsFromTeam1Perspective(match.mapResults)
  const isCompleted = match.status === 'COMPLETED'
  const isPending = match.status === 'PENDING'

  const team1Stats = match.playerStats.filter(s => s.teamId === t1?.id)
  const team2Stats = match.playerStats.filter(s => s.teamId === t2?.id)

  const sortStats = (stats: PlayerStat[]) => {
    return [...stats].sort((a, b) => {
      if (sortCol === 'kills')  return b.kills - a.kills
      if (sortCol === 'kd')     return b.kd - a.kd
      if (sortCol === 'adr')    return b.adr - a.adr
      if (sortCol === 'hs')     return b.hsPercent - a.hsPercent
      if (sortCol === 'rating') return (b.faceitRating ?? 0) - (a.faceitRating ?? 0)
      return 0
    })
  }
  const hasAnyRating = match.playerStats.some(s => s.faceitRating != null)

  // MVP: prefer highest faceitRating on winner's team, fallback to KD
  const winnerStats = match.winner
    ? match.playerStats.filter(s => s.teamId === match.winner!.id)
    : match.playerStats
  const hasRating = winnerStats.some(s => s.faceitRating != null)
  const mvp = winnerStats.length > 0
    ? [...winnerStats].sort((a, b) =>
        hasRating
          ? (b.faceitRating ?? 0) - (a.faceitRating ?? 0)
          : b.kd - a.kd
      )[0]
    : null

  // SEO meta
  const pageTitle = t1 && t2
    ? `${t1.name} vs ${t2.name} — ${match.tournament.name}`
    : `Partida — ${match.tournament.name}`

  let metaDescription: string
  if (isCompleted && match.winner) {
    const loser = match.winner.name === t1?.name ? t2?.name : t1?.name
    const [ws, ls] = match.winner.name === t1?.name ? [w1, w2] : [w2, w1]
    metaDescription = `${match.winner.name} derrotó a ${loser ?? '?'} ${ws}–${ls} en ${PHASE_LABELS[match.phase] ?? match.phase} de ${match.tournament.name}. Stats completas, MVP y resultados por mapa en StrafeLab.`
  } else {
    metaDescription = `${t1?.name ?? '?'} vs ${t2?.name ?? '?'} · ${match.format} · ${PHASE_LABELS[match.phase] ?? match.phase} — ${match.tournament.name}. StrafeLab`
  }

  const isIndexable = isCompleted && match.playerStats.length >= 4 && match.tournament.isOfficial
  const canonicalUrl = `https://www.strafe-lab.com/matches/${match.id}`
  const ogImage = match.tournament.bannerImageUrl ?? undefined

  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'SportsEvent',
    name: pageTitle,
    sport: 'Counter-Strike 2',
    competitor: [
      ...(t1 ? [{ '@type': 'SportsTeam', name: t1.name }] : []),
      ...(t2 ? [{ '@type': 'SportsTeam', name: t2.name }] : []),
    ],
    startDate: match.scheduledAt ?? undefined,
    endDate: match.completedAt ?? undefined,
    eventStatus: isCompleted
      ? 'https://schema.org/EventCompleted'
      : 'https://schema.org/EventScheduled',
    organizer: { '@type': 'Organization', name: 'StrafeLab' },
    url: canonicalUrl,
  }

  // Related matches (exclude current, take up to 4, show only completed with teams)
  const otherMatches = (relatedMatches ?? [])
    .filter((m: any) => m.id !== match.id && m.team1 && m.team2 && m.status === 'COMPLETED')
    .slice(0, 4)

  return (
    <>
      <Helmet>
        <title>{pageTitle} | StrafeLab</title>
        <meta name="description" content={metaDescription} />
        <link rel="canonical" href={canonicalUrl} />
        {!isIndexable && <meta name="robots" content="noindex, nofollow" />}
        {/* Open Graph */}
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="StrafeLab" />
        <meta property="og:url" content={canonicalUrl} />
        <meta property="og:title" content={pageTitle} />
        <meta property="og:description" content={metaDescription} />
        {ogImage && <meta property="og:image" content={ogImage} />}
        {ogImage && <meta property="og:image:width" content="1200" />}
        {ogImage && <meta property="og:image:height" content="630" />}
        {/* Twitter */}
        <meta name="twitter:card" content={ogImage ? 'summary_large_image' : 'summary'} />
        <meta name="twitter:title" content={pageTitle} />
        <meta name="twitter:description" content={metaDescription} />
        {ogImage && <meta name="twitter:image" content={ogImage} />}
        {/* JSON-LD */}
        <script type="application/ld+json">{JSON.stringify(structuredData)}</script>
      </Helmet>

      <div className="max-w-4xl mx-auto px-4 py-6 space-y-6">

        {/* ── Breadcrumb ── */}
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <Link to="/tournaments" className="hover:text-slate-300 transition-colors">Torneos</Link>
          <span>/</span>
          <Link to={`/tournaments/${match.tournament.id}`} className="hover:text-slate-300 transition-colors truncate max-w-[180px]">
            {match.tournament.name}
          </Link>
          <span>/</span>
          <span className="text-slate-400">{PHASE_LABELS[match.phase] ?? match.phase}</span>
        </div>

        {/* ── Hero card ── */}
        <div className="relative rounded-2xl overflow-hidden border border-slate-800 bg-slate-900">
          {/* Banner bg */}
          {match.tournament.bannerImageUrl && (
            <div
              className="absolute inset-0 bg-cover bg-center opacity-[0.07]"
              style={{ backgroundImage: `url(${match.tournament.bannerImageUrl})` }}
            />
          )}
          <div className="relative z-10 px-6 pt-5 pb-6 md:px-10">
            {/* Top row: tournament + phase badge + status */}
            <div className="flex items-center justify-between gap-2 mb-5 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <Link
                  to={`/tournaments/${match.tournament.id}`}
                  className="text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors"
                >
                  {match.tournament.name}
                </Link>
                <span className="text-slate-700">·</span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700 font-medium">
                  {PHASE_LABELS[match.phase] ?? match.phase}
                </span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-500 border border-slate-700">
                  {match.format}
                </span>
              </div>
              {/* Status badge */}
              {match.status === 'COMPLETED' && (
                <span className="text-xs px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium">
                  Completado
                </span>
              )}
              {match.status === 'ONGOING' && (
                <span className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-red-500/10 text-red-400 border border-red-500/20 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse" />
                  En vivo
                </span>
              )}
              {match.status === 'PENDING' && (
                <span className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-slate-700/60 text-slate-400 border border-slate-700 font-medium">
                  <FiClock size={10} />
                  Pendiente
                </span>
              )}
            </div>

            {/* Teams + Score */}
            <div className="flex items-center justify-between gap-4">
              {/* Team 1 */}
              <div className="flex-1 min-w-0">
                {t1 ? (
                  <div className={`transition-opacity ${match.winner && match.winner.id !== t1.id ? 'opacity-50' : ''}`}>
                    <h1 className="text-2xl md:text-3xl font-bold text-white truncate">{t1.name}</h1>
                    <div className="flex flex-wrap gap-1 mt-2">
                      {buildTeamAvatars(t1).map((p, i) => (
                        <div key={i} title={`${p.name}${p.isCaptain ? ' (C)' : ''}`} className="relative">
                          {p.avatar
                            ? <img src={p.avatar} alt={p.name} className={`w-6 h-6 rounded-full object-cover ${p.isCaptain ? 'ring-2 ring-brand-400' : 'ring-1 ring-slate-700'}`} />
                            : <div className={`w-6 h-6 rounded-full bg-slate-700 ${p.isCaptain ? 'ring-2 ring-brand-400' : 'ring-1 ring-slate-600'}`} />
                          }
                          {p.isCaptain && <span className="absolute -top-1 -right-1 text-[8px] bg-brand-500 text-white rounded-full w-3 h-3 flex items-center justify-center font-bold leading-none">C</span>}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <span className="text-slate-500 text-lg">Por definir</span>
                )}
              </div>

              {/* Score */}
              <div className="text-center shrink-0 px-4">
                {isCompleted && match.mapResults.length > 0 ? (
                  <>
                    <div className="text-4xl md:text-5xl font-black tabular-nums text-white">
                      {w1}<span className="text-slate-600 mx-1">–</span>{w2}
                    </div>
                    <div className="text-xs text-slate-500 mt-1">Series</div>
                  </>
                ) : isPending ? (
                  <div className="text-2xl text-slate-600 font-bold">vs</div>
                ) : (
                  <div className="text-4xl font-black text-slate-600">vs</div>
                )}
              </div>

              {/* Team 2 */}
              <div className="flex-1 min-w-0 text-right">
                {t2 ? (
                  <div className={`transition-opacity ${match.winner && match.winner.id !== t2.id ? 'opacity-50' : ''}`}>
                    <h2 className="text-2xl md:text-3xl font-bold text-white truncate">{t2.name}</h2>
                    <div className="flex flex-wrap justify-end gap-1 mt-2">
                      {buildTeamAvatars(t2).map((p, i) => (
                        <div key={i} title={`${p.name}${p.isCaptain ? ' (C)' : ''}`} className="relative">
                          {p.avatar
                            ? <img src={p.avatar} alt={p.name} className={`w-6 h-6 rounded-full object-cover ${p.isCaptain ? 'ring-2 ring-brand-400' : 'ring-1 ring-slate-700'}`} />
                            : <div className={`w-6 h-6 rounded-full bg-slate-700 ${p.isCaptain ? 'ring-2 ring-brand-400' : 'ring-1 ring-slate-600'}`} />
                          }
                          {p.isCaptain && <span className="absolute -top-1 -right-1 text-[8px] bg-brand-500 text-white rounded-full w-3 h-3 flex items-center justify-center font-bold leading-none">C</span>}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <span className="text-slate-500 text-lg">Por definir</span>
                )}
              </div>
            </div>

            {/* Bottom row: meta info + actions */}
            <div className="flex flex-wrap items-center gap-3 mt-5 pt-4 border-t border-slate-800">
              {match.completedAt && (
                <span className="flex items-center gap-1.5 text-xs text-slate-500">
                  <FiCalendar size={11} />
                  {formatDate(match.completedAt)}
                </span>
              )}
              {match.scheduledAt && !match.completedAt && (
                <span className="flex items-center gap-1.5 text-xs text-slate-500">
                  <FiCalendar size={11} />
                  {formatDate(match.scheduledAt)}
                </span>
              )}
              {match.faceitMatchId && (
                <a
                  href={`https://www.faceit.com/en/cs2/room/${match.faceitMatchId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 text-xs text-orange-400 hover:text-orange-300 transition-colors"
                >
                  <FiExternalLink size={11} />
                  Ver en FACEIT
                </a>
              )}
              {/* Demo download — hidden until FACEIT Downloads API key is approved */}
              <div className="ml-auto flex items-center gap-2">
                {/* Admin/creator: refresh extended stats (server enforces permission) */}
                {user?.isAdmin && (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleRefreshStats}
                      disabled={refreshing}
                      title="Re-fetch Rating, KAST, K/R, multi-kills desde FACEIT stats API"
                      className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-violet-400 transition-colors px-3 py-1.5 rounded-lg border border-slate-800 hover:border-violet-500/40 disabled:opacity-50 disabled:cursor-wait"
                    >
                      <FiRefreshCw size={11} className={refreshing ? 'animate-spin' : ''} />
                      {refreshing ? 'Actualizando...' : 'Actualizar stats'}
                    </button>
                    {refreshResult && (
                      <span className={`text-xs ${refreshResult.startsWith('✓') ? 'text-emerald-400' : 'text-red-400'}`}>
                        {refreshResult}
                      </span>
                    )}
                  </div>
                )}
                <button
                  onClick={handleCopyLink}
                  className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-300 transition-colors px-3 py-1.5 rounded-lg border border-slate-800 hover:border-slate-600"
                >
                  {linkCopied ? (
                    <><FiCheck size={11} className="text-emerald-400" /> Copiado</>
                  ) : (
                    <><FiLink size={11} /> Compartir</>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* ── Pending state ── */}
        {isPending && (
          <div className="rounded-xl border border-slate-800 bg-slate-900 px-6 py-10 text-center">
            <FiClock size={28} className="text-slate-600 mx-auto mb-3" />
            <p className="text-slate-400 font-medium">Partida programada</p>
            {match.scheduledAt && (
              <p className="text-slate-500 text-sm mt-1">{formatDate(match.scheduledAt)}</p>
            )}
          </div>
        )}

        {/* ── Map Results ── */}
        {match.mapResults.length > 0 && (
          <section>
            <h2 className="text-sm font-semibold text-slate-400 uppercase tracking-widest mb-3">
              Resultados por mapa
            </h2>
            <div className="flex flex-col gap-2">
              {match.mapResults.map(mr => {
                const bg = mr.mapName ? MAP_IMAGES[mr.mapName] : undefined
                const t1Wins = mr.rounds1 > mr.rounds2
                const t2Wins = mr.rounds2 > mr.rounds1
                const winnerName = t1Wins ? t1?.name : t2Wins ? t2?.name : null

                return (
                  <div key={mr.mapNumber} className="relative flex items-center gap-3 rounded-xl overflow-hidden border border-slate-800 bg-slate-900 px-4 py-3">
                    {/* Subtle map bg */}
                    {bg && <div className="absolute inset-0 bg-cover bg-center opacity-[0.08]" style={{ backgroundImage: `url(${bg})` }} />}
                    <div className="absolute inset-0 bg-gradient-to-r from-slate-900/80 via-transparent to-slate-900/80" />
                    {/* Thumbnail */}
                    {bg && (
                      <div className="relative shrink-0 w-14 h-9 rounded-lg overflow-hidden border border-slate-700/50">
                        <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${bg})` }} />
                      </div>
                    )}
                    {/* Map name */}
                    <span className="relative text-xs font-semibold text-slate-300 w-16 shrink-0">
                      {mr.mapName ?? `Mapa ${mr.mapNumber}`}
                    </span>
                    {/* Score — team1 left, separator, team2 right */}
                    <div className="relative flex items-center gap-2 flex-1 justify-center">
                      <span className={`text-lg font-black tabular-nums ${t1Wins ? 'text-white' : 'text-slate-500'}`}>{mr.rounds1}</span>
                      <span className="text-slate-600 text-sm">–</span>
                      <span className={`text-lg font-black tabular-nums ${t2Wins ? 'text-white' : 'text-slate-500'}`}>{mr.rounds2}</span>
                    </div>
                    {/* Winner tag */}
                    {winnerName
                      ? <span className="relative text-[10px] text-brand-400 font-semibold shrink-0">✓ {winnerName}</span>
                      : <span className="relative w-16 shrink-0" />
                    }
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* ── Stats: no data state ── */}
        {!isPending && match.playerStats.length === 0 && (
          <div className="rounded-xl border border-slate-800 bg-slate-900 px-6 py-8 text-center">
            <p className="text-slate-500 text-sm">Sincronizando estadísticas con FACEIT…</p>
          </div>
        )}

        {/* ── Player Stats Tables ── */}
        {match.playerStats.length > 0 && (
          <section>
            {/* Sort controls */}
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-400 uppercase tracking-widest">
                Estadísticas
              </h2>
              <div className="flex items-center gap-1">
                {([
                  { id: 'kills',  label: 'K' },
                  { id: 'rating', label: 'Rating', hidden: !hasAnyRating },
                  { id: 'kd',     label: 'K/D' },
                  { id: 'adr',    label: 'ADR' },
                  { id: 'hs',     label: 'HS%' },
                ] as const).filter(c => !('hidden' in c && c.hidden)).map(col => (
                  <button
                    key={col.id}
                    onClick={() => setSortCol(col.id)}
                    className={`text-xs px-2.5 py-1 rounded-lg border transition-colors
                      ${sortCol === col.id
                        ? 'border-brand-500/50 bg-brand-500/10 text-brand-300'
                        : 'border-slate-800 text-slate-500 hover:text-slate-300 hover:border-slate-700'
                      }`}
                  >
                    {col.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-4">
              {t1 && team1Stats.length > 0 && (
                <TeamStatsTable
                  teamName={t1.name}
                  stats={sortStats(team1Stats)}
                  mvpId={mvp?.id ?? null}
                  winnerId={match.winner?.id ?? null}
                  teamId={t1.id}
                />
              )}
              {t2 && team2Stats.length > 0 && (
                <TeamStatsTable
                  teamName={t2.name}
                  stats={sortStats(team2Stats)}
                  mvpId={mvp?.id ?? null}
                  winnerId={match.winner?.id ?? null}
                  teamId={t2.id}
                />
              )}
            </div>
          </section>
        )}

        {/* ── MVP Card ── */}
        {mvp && isCompleted && (
          <section>
            <h2 className="text-sm font-semibold text-slate-400 uppercase tracking-widest mb-3">
              MVP de la partida
            </h2>
            <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 flex items-center gap-4">
              {/* Avatar */}
              <div className="relative shrink-0">
                {(mvp.faceitAvatar ?? mvp.user?.steamAvatar) ? (
                  <img
                    src={mvp.faceitAvatar ?? mvp.user?.steamAvatar ?? ''}
                    alt={mvp.user?.faceitNickname ?? mvp.user?.steamUsername ?? mvp.nickname}
                    className="w-16 h-16 rounded-full object-cover ring-2 ring-amber-500/40"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-full bg-slate-800 ring-2 ring-amber-500/20" />
                )}
                <FiAward size={16} className="absolute -bottom-1 -right-1 text-amber-400 bg-slate-900 rounded-full p-0.5" />
              </div>
              {/* Info */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-base font-bold text-white truncate">
                    {mvp.user?.faceitNickname ?? mvp.user?.steamUsername ?? mvp.nickname}
                  </span>
                  {mvp.user?.faceitLevel && (
                    <FaceitLevelBadge level={mvp.user.faceitLevel} size="xs" />
                  )}
                </div>
                <p className="text-sm text-amber-400/80 font-medium mt-0.5">{match.winner?.name}</p>
              </div>
              {/* Stats */}
              <div className="flex items-center gap-4 shrink-0">
                <div className="text-center">
                  <p className="text-xl font-black text-white tabular-nums">{mvp.kills}</p>
                  <p className="text-xs text-slate-500">Kills</p>
                </div>
                <div className="text-center">
                  <p className={`text-xl font-black tabular-nums ${getStatColor(mvp.kd, 'kd')}`}>{mvp.kd.toFixed(2)}</p>
                  <p className="text-xs text-slate-500">K/D</p>
                </div>
                <div className="text-center hidden sm:block">
                  <p className={`text-xl font-black tabular-nums ${getStatColor(mvp.adr, 'adr')}`}>{mvp.adr.toFixed(0)}</p>
                  <p className="text-xs text-slate-500">ADR</p>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* ── Related Matches ── */}
        {otherMatches.length > 0 && (
          <section>
            <h2 className="text-sm font-semibold text-slate-400 uppercase tracking-widest mb-3">
              Más partidas del torneo
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {otherMatches.map((m: any) => {
                const mw1 = m.mapResults.filter((r: any) => r.rounds1 > r.rounds2).length
                const mw2 = m.mapResults.filter((r: any) => r.rounds2 > r.rounds1).length
                // BO1: show round score instead of map wins (1–0 is meaningless)
                const isBO1 = m.format === 'BO1' || m.mapResults.length === 1
                const scoreLabel = isBO1 && m.mapResults.length > 0
                  ? `${m.mapResults[0].rounds1}–${m.mapResults[0].rounds2}`
                  : `${mw1}–${mw2}`
                const winnerIsT1 = m.winner?.id === m.team1?.id
                const winnerIsT2 = m.winner?.id === m.team2?.id
                // Map background from first map played
                const firstMapName: string | null = m.mapResults[0]?.mapName ?? null
                const cardBg = firstMapName ? MAP_IMAGES[firstMapName] : undefined

                return (
                  <Link
                    key={m.id}
                    to={`/matches/${m.id}`}
                    className="relative flex items-center overflow-hidden rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-600 transition-all group"
                  >
                    {/* Map background */}
                    {cardBg && (
                      <div className="absolute inset-0 bg-cover bg-center opacity-[0.07] group-hover:opacity-[0.12] transition-opacity" style={{ backgroundImage: `url(${cardBg})` }} />
                    )}
                    <div className="relative z-10 flex items-center w-full px-4 py-3 gap-2">
                      {/* Team 1 */}
                      <span className={`flex-1 text-sm font-semibold truncate ${winnerIsT1 ? 'text-white' : winnerIsT2 ? 'text-slate-500' : 'text-slate-300'}`}>
                        {m.team1?.name}
                      </span>
                      {/* Score + format */}
                      <div className="shrink-0 text-center px-1">
                        <p className="text-sm font-black tabular-nums text-slate-100 leading-none">{scoreLabel}</p>
                        <p className="text-[10px] text-slate-600 mt-0.5">{m.format}</p>
                      </div>
                      {/* Team 2 */}
                      <span className={`flex-1 text-sm font-semibold truncate text-right ${winnerIsT2 ? 'text-white' : winnerIsT1 ? 'text-slate-500' : 'text-slate-300'}`}>
                        {m.team2?.name}
                      </span>
                    </div>
                  </Link>
                )
              })}
            </div>
          </section>
        )}

        {/* ── Social CTA ── */}
        <section className="rounded-xl border border-slate-800 bg-gradient-to-br from-brand-500/5 to-slate-900 p-6 text-center">
          <p className="text-sm text-slate-400 mb-1">¿Querés jugar torneos como este?</p>
          <h3 className="text-lg font-bold text-white mb-4">Competí en StrafeLab</h3>
          <div className="flex items-center justify-center gap-3 flex-wrap">
            <Link
              to="/tournaments"
              className="px-4 py-2 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-sm font-medium transition-colors"
            >
              Ver torneos →
            </Link>
            <Link
              to="/matchmaking"
              className="px-4 py-2 rounded-lg border border-slate-700 hover:border-slate-500 text-slate-300 text-sm font-medium transition-colors"
            >
              Ir a lobbies
            </Link>
          </div>
        </section>

        {/* ── Back link ── */}
        <div className="pt-2">
          <Link
            to={`/tournaments/${match.tournament.id}`}
            className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-300 transition-colors"
          >
            <FiChevronLeft size={14} />
            Volver al torneo
          </Link>
        </div>

      </div>
    </>
  )
}
