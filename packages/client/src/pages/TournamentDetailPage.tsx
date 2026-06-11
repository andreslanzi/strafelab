import { useState, useEffect, useRef, Fragment, useCallback } from 'react'
import { createPortal } from 'react-dom'
import {
  DndContext, closestCenter, DragEndEvent,
  KeyboardSensor, PointerSensor, useSensor, useSensors,
} from '@dnd-kit/core'
import {
  SortableContext, verticalListSortingStrategy,
  useSortable, arrayMove,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useParams, Link } from 'react-router-dom'
import { useQuery, useQueries, useMutation, useQueryClient } from '@tanstack/react-query'
import { FaCoins, FaChevronRight, FaChevronDown, FaDiscord } from 'react-icons/fa6'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import { FaceitLevelBadge, FaceitRankingBadge } from '../components/FaceitBadge'
import { SponsorRails } from '../components/SponsorRails'
import { SteamLoginButton } from '../components/SteamLoginButton'
import { FaceitTeamPicker } from '../components/FaceitTeamPicker'
import { socket } from '../lib/socket'
import { ConfirmModal } from '../components/ConfirmModal'
import { UserPopover } from '../components/UserPopover'
import { NumberInput } from '../components/NumberInput'
import { RangeSlider } from '../components/RangeSlider'
import { ModeratorPicker } from '../components/ModeratorPicker'
import { Spinner } from '../components/Spinner'
import { PlayerStatsTable } from './BracketPage'
import type { TournamentPlayerStat, TournamentTeamStat } from '@drxft/shared'
import { ROLE_COLORS } from '@drxft/shared'

// ── Countdown — isolated clock so only this node re-renders every second ──────
// Parent clock ticks at 30s (enough for boolean transitions). The Countdown
// component carries its own 1-second interval and never causes the parent
// to re-render.
function Countdown({ to, format = 'auto' }: { to: Date; format?: 'seconds' | 'minutes' | 'auto' }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const ms = format === 'minutes' ? 30_000 : 1_000
    const id = setInterval(() => tick(n => n + 1), ms)
    return () => clearInterval(id)
  }, [format])
  const totalMs = to.getTime() - Date.now()
  if (totalMs <= 0) return null
  if (format === 'minutes') {
    const totalMin = Math.ceil(totalMs / 60_000)
    if (totalMin <= 120) return <>{totalMin} min.</>
    const d = Math.floor(totalMin / 1440), h = Math.floor((totalMin % 1440) / 60), m = totalMin % 60
    return <>{[d > 0 && `${d}d`, `${String(h).padStart(2,'0')}h`, `${String(m).padStart(2,'0')}m`].filter(Boolean).join(' ')}</>
  }
  const totalSec = Math.ceil(totalMs / 1000)
  const m = Math.floor(totalSec / 60), s = totalSec % 60
  if (format === 'seconds') return <>{m > 0 ? `${m}m ${String(s).padStart(2,'0')}s` : `${s}s`}</>
  // 'auto' — full d/h/m/s for registration countdown
  const d = Math.floor(totalSec / 86400), h = Math.floor((totalSec % 86400) / 3600)
  const min = Math.floor((totalSec % 3600) / 60), sec = totalSec % 60
  if (d > 0) return <>{`${d}d ${String(h).padStart(2,'0')}h ${String(min).padStart(2,'0')}m ${String(sec).padStart(2,'0')}s`}</>
  return <>{`${String(h).padStart(2,'0')}h ${String(min).padStart(2,'0')}m ${String(sec).padStart(2,'0')}s`}</>
}

const FORMAT_LABELS: Record<string, string> = { BO1: 'BO1', BO3: 'BO3', BO5: 'BO5' }

const BRACKET_LABELS: Record<string, string> = {
  GROUP_STAGE:        'Fase de grupos + Playoff',
  DIRECT_ELIMINATION: 'Eliminación directa',
  DOUBLE_ELIMINATION: 'Doble Eliminación',
  SWISS:              'Swiss System',
}

const TOURNAMENT_FORMAT_LABELS: Record<string, string> = {
  DRAFT: 'Draft',
  PREMADE: 'Premade',
  SOLO: '1v1 Solo',
}

// ── Stable module-level sub-components (avoid remount flicker on re-render) ──

function ResultStatBlock({ label, value, accent = false }: { label: string; value: string | number; accent?: boolean }) {
  return (
    <div className="flex-1 min-w-0 text-center py-3 px-2 rounded-xl border"
      style={{
        background: accent ? 'rgba(212,175,55,0.08)' : 'rgba(255,255,255,0.03)',
        borderColor: accent ? 'rgba(212,175,55,0.25)' : 'rgba(255,255,255,0.06)',
      }}>
      <div className="text-xl font-black tabular-nums leading-none mb-1"
        style={{ color: accent ? '#f5d060' : '#e2e8f0' }}>
        {value}
      </div>
      <div className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">{label}</div>
    </div>
  )
}

function ResultPlayerCard({ p, isGold, selected, onClick }: { p: any; isGold: boolean; selected: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick}
      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl border text-left transition-all duration-200"
      style={{
        background: selected
          ? isGold ? 'rgba(212,175,55,0.16)' : 'rgba(148,163,184,0.10)'
          : 'rgba(255,255,255,0.015)',
        borderColor: selected
          ? isGold ? 'rgba(212,175,55,0.65)' : 'rgba(148,163,184,0.40)'
          : 'rgba(255,255,255,0.04)',
        boxShadow: selected
          ? isGold
            ? '0 0 18px rgba(212,175,55,0.22), inset 0 0 10px rgba(212,175,55,0.06)'
            : '0 0 12px rgba(148,163,184,0.12)'
          : 'none',
        opacity: selected ? 1 : 0.45,
        transform: selected ? 'scale(1.02)' : 'scale(1)',
      }}>
      <div className="relative shrink-0">
        {p.avatar
          ? <img src={p.avatar} className="w-8 h-8 rounded-full object-cover" alt=""
              style={{ border: selected ? (isGold ? '1.5px solid rgba(212,175,55,0.6)' : '1.5px solid rgba(148,163,184,0.4)') : '1.5px solid transparent' }} />
          : <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold"
              style={{ background: isGold ? 'rgba(212,175,55,0.15)' : 'rgba(100,116,139,0.2)', color: isGold ? '#d4af37' : '#94a3b8' }}>
              {(p.nickname ?? '?').slice(0,1).toUpperCase()}
            </div>
        }
        {p.faceitLevel && (
          <span className="absolute -bottom-0.5 -right-0.5 scale-[0.65] origin-bottom-right">
            <FaceitLevelBadge level={p.faceitLevel} size="xs" />
          </span>
        )}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs font-bold truncate leading-none" style={{ color: isGold ? '#fde68a' : '#cbd5e1' }}>{p.nickname}</p>
        {p.coinsPerPlayer > 0 && (
          <p className="text-[10px] flex items-center gap-0.5 mt-0.5 tabular-nums"
            style={{ color: isGold ? 'rgba(212,175,55,0.65)' : 'rgba(148,163,184,0.5)' }}>
            {p.coinsPerPlayer.toLocaleString()} <FaCoins className="w-2 h-2" />
          </p>
        )}
      </div>
    </button>
  )
}

export function TournamentDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [showChampionPath, setShowChampionPath] = useState(false)

  const [selectedTeamId, setSelectedTeamId] = useState('')
  const [selectedTeamName, setSelectedTeamName] = useState('')
  const [selectedTeamAvatar, setSelectedTeamAvatar] = useState<string | null>(null)

  // Alert modal (check-in removed notification)
  const [alertModal, setAlertModal] = useState<{ open: boolean; message: string }>({ open: false, message: '' })
  const [showRegistrantsModal, setShowRegistrantsModal] = useState(false)
  const [showPremadeRegModal, setShowPremadeRegModal] = useState(false)
  const [showRegInfoModal, setShowRegInfoModal] = useState(false)
  const [showInsufficientCoinsModal, setShowInsufficientCoinsModal] = useState(false)
  const [statsOpen, setStatsOpen]   = useState(false)
  const [statsTab, setStatsTab]     = useState<'players' | 'teams'>('players')
  const [checkInListModal, setCheckInListModal] = useState<'confirmed' | 'pending' | null>(null)
  const [activeTab, setActiveTab] = useState<'info' | 'participants' | 'teams' | 'rewards' | 'rules' | 'format' | null>(null)
  const tabDefaultSet = useRef(false)
  const [trophyModalOpen, setTrophyModalOpen] = useState(false)
  const [checkInBannerExpanded, setCheckInBannerExpanded] = useState(false)

  // Tracks whether the hero banner image has finished loading (for skeleton fade)
  const [bannerLoaded, setBannerLoaded] = useState(false)

  // Live clock so check-in window opens/closes automatically without requiring a page reload
  const [now, setNow] = useState(() => new Date())

  const { data: tournament, isLoading } = useQuery({
    queryKey: ['tournament', id],
    queryFn: () => api.get(`/tournaments/${id}`).then(r => r.data),
  })

  // Preload banner + trophy as soon as the API resolves — gives the browser a
  // head start before the images are encountered in the render tree.
  if (tournament?.bannerImageUrl) {
    const url = tournament.bannerImageUrl
    if (!document.querySelector(`link[rel="preload"][href="${url}"]`)) {
      const l = document.createElement('link'); l.rel = 'preload'; l.as = 'image'; l.href = url
      document.head.appendChild(l)
    }
  }
  if (tournament?.trophyImageUrl) {
    const url = tournament.trophyImageUrl
    if (!document.querySelector(`link[rel="preload"][href="${url}"]`)) {
      const l = document.createElement('link'); l.rel = 'preload'; l.as = 'image'; l.href = url
      document.head.appendChild(l)
    }
  }

  const statsEnabled = tournament?.status === 'ONGOING' || tournament?.status === 'COMPLETED'

  const { data: playerStats = [] } = useQuery<TournamentPlayerStat[]>({
    queryKey: ['player-stats', id],
    queryFn: () => api.get(`/tournaments/${id}/player-stats`).then(r => r.data),
    enabled: statsEnabled,
  })

  const isTeamFormat = tournament?.format === 'DRAFT' || tournament?.format === 'PREMADE'

  const { data: teamStats = [] } = useQuery<TournamentTeamStat[]>({
    queryKey: ['team-stats', id],
    queryFn:  () => api.get(`/tournaments/${id}/team-stats`).then(r => r.data),
    enabled:  statsEnabled && isTeamFormat,
  })

  // Ceremony data (player stats for completed tournament spotlight)
  // staleTime: Infinity — prevents background refetches that would reset the modal's phase animation
  const { data: ceremonyData, isLoading: isCeremonyLoading } = useQuery({
    queryKey: ['ceremony', id],
    queryFn: () => api.get(`/tournaments/${id}/ceremony`).then(r => r.data),
    enabled: !!id && tournament?.status === 'COMPLETED',
    staleTime: Infinity,
  })

  // Teams tab — visible for DRAFT tournaments only (PREMADE tab WIP)
  const showTeamsTab = tournament?.format === 'DRAFT' &&
    (tournament?.status === 'ONGOING' || tournament?.status === 'COMPLETED')
  const { data: teamsData = [], isLoading: isTeamsLoading } = useQuery<any[]>({
    queryKey: ['tournament-teams', id],
    queryFn: () => api.get(`/tournaments/${id}/teams`).then(r => r.data),
    enabled: !!id && showTeamsTab,
  })
  const [selectedWinnerId,   setSelectedWinnerId]   = useState<string | null>(null)
  const [selectedRunnerUpId, setSelectedRunnerUpId] = useState<string | null>(null)
  const [ceremonyView,       setCeremonyView]       = useState<'champion' | 'runnerUp'>('champion')

  // Cargar equipos FACEIT del usuario solo para torneos premade
  const { data: faceitTeams = [], isLoading: loadingTeams } = useQuery({
    queryKey: ['faceit-teams'],
    queryFn: () => api.get('/faceit/my-teams').then(r => r.data),
    enabled: !!user && tournament?.format === 'PREMADE',
    retry: false,
  })

  // Para el banner de ceremonia PREMADE: miembros completos del equipo campeón/subcampeón
  const findCeremonyReg = (players: any[]) =>
    (tournament?.registrations ?? []).find((r: any) =>
      players?.some((p: any) => p.steamId === r.user?.steamId)
    )
  const winnerCeremonyFaceitTeamId   = tournament?.format === 'PREMADE' ? (findCeremonyReg(tournament?.winners ?? [])?.faceitTeamId ?? null)  : null
  const runnerUpCeremonyFaceitTeamId = tournament?.format === 'PREMADE' ? (findCeremonyReg(tournament?.runnerUp ?? [])?.faceitTeamId ?? null) : null

  const { data: winnerFaceitMembers = [] } = useQuery<any[]>({
    queryKey: ['faceit-team-members', winnerCeremonyFaceitTeamId],
    queryFn:  () => api.get(`/faceit/teams/${winnerCeremonyFaceitTeamId}/members`).then(r => r.data),
    enabled:  !!winnerCeremonyFaceitTeamId,
    staleTime: 10 * 60 * 1000,
  })
  const { data: runnerUpFaceitMembers = [] } = useQuery<any[]>({
    queryKey: ['faceit-team-members', runnerUpCeremonyFaceitTeamId],
    queryFn:  () => api.get(`/faceit/teams/${runnerUpCeremonyFaceitTeamId}/members`).then(r => r.data),
    enabled:  !!runnerUpCeremonyFaceitTeamId,
    staleTime: 10 * 60 * 1000,
  })

  // "Buscando Team" interest list — only for PREMADE tournaments
  const { data: interestedPlayers = [], isLoading: isInterestLoading } = useQuery<any[]>({
    queryKey: ['tournament-interest', id],
    queryFn: () => api.get(`/tournaments/${id}/interest`).then(r => r.data),
    enabled: !!id && tournament?.format === 'PREMADE',
    staleTime: 30_000,
  })

  const addInterestMutation = useMutation({
    mutationFn: () => api.post(`/tournaments/${id}/interest`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['tournament-interest', id] }),
  })

  const removeInterestMutation = useMutation({
    mutationFn: () => api.delete(`/tournaments/${id}/interest`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['tournament-interest', id] }),
  })

  // Helper: update cached user coins immediately (optimistic) then background-sync with server
  function patchUserCoins(delta: number) {
    if (!delta) return
    queryClient.setQueryData<any>(['me'], (old: any) =>
      old ? { ...old, coins: Math.max(0, (old.coins ?? 0) + delta) } : old
    )
    queryClient.invalidateQueries({ queryKey: ['me'] })
  }

  const registerMutation = useMutation({
    mutationFn: () => {
      const body = tournament?.format === 'PREMADE'
        ? { faceitTeamId: selectedTeamId, faceitTeamName: selectedTeamName, faceitTeamAvatar: selectedTeamAvatar }
        : {}
      return api.post(`/tournaments/${id}/register`, body)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tournament', id] })
      patchUserCoins(-(tournament?.entryFee ?? 0))
      setShowPremadeRegModal(false)
    },
  })

  const unregisterMutation = useMutation({
    mutationFn: () => api.delete(`/tournaments/${id}/register`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tournament', id] })
      patchUserCoins(tournament?.entryFee ?? 0)
    },
  })

  const checkInMutation = useMutation({
    mutationFn: () => api.post(`/tournaments/${id}/checkin`),
    onSuccess: () => {
      queryClient.refetchQueries({ queryKey: ['tournament', id] })
      queryClient.refetchQueries({ queryKey: ['checkin-status', id] })
    },
  })

  const startSoloMutation = useMutation({
    mutationFn: () => api.post(`/tournaments/${id}/start`, {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['tournament', id] }),
  })

  const bulkCheckInMutation = useMutation({
    mutationFn: () => api.post(`/tournaments/${id}/bulk-checkin`, {}),
    onSuccess: () => {
      queryClient.refetchQueries({ queryKey: ['tournament', id] })
      queryClient.refetchQueries({ queryKey: ['checkin-status', id] })
    },
  })

  const forceCheckInMutation = useMutation({
    mutationFn: (registrationId: string) => api.post(`/tournaments/${id}/registrations/${registrationId}/force-checkin`),
    onSuccess: () => {
      queryClient.refetchQueries({ queryKey: ['checkin-status', id] })
      queryClient.refetchQueries({ queryKey: ['tournament', id] })
    },
  })

  // Admin/organizer check-in status
  const canManageForCheckin = !!(user?.isAdmin || (user && tournament?.creatorId === user?.id))
  const { data: checkInStatus, refetch: refetchCheckIn } = useQuery({
    queryKey: ['checkin-status', id],
    queryFn: () => api.get(`/tournaments/${id}/checkin-status`).then(r => r.data),
    enabled: canManageForCheckin && !!tournament?.checkInOpenAt,
    refetchInterval: 30000,
  })

  // Listen for socket notification when removed due to missed check-in
  useEffect(() => {
    const handleRemoved = (data: { tournamentId: string; tournamentName: string; reason: string }) => {
      if (data.tournamentId !== id) return
      queryClient.invalidateQueries({ queryKey: ['tournament', id] })
      setAlertModal({ open: true, message: data.reason })
    }
    socket.on('tournament:checkin_removed', handleRemoved)
    return () => { socket.off('tournament:checkin_removed', handleRemoved) }
  }, [id, queryClient])

  // When the tournament is closed: refresh data, coins, and show ceremony once per user
  // Ensure this page is always in the tournament socket room — even if the
  // viewer is an admin/organizer who is not a registered participant (Layout.tsx
  // only joins rooms for registered players, so non-participants miss broadcasts).
  useEffect(() => {
    if (!id) return
    if (!socket.connected) socket.connect()
    socket.emit('client:join', id)
  }, [id])

  useEffect(() => {
    const handleClosed = (data: {
      tournamentId: string
      winnerPlayerIds: string[]
      runnerUpPlayerIds: string[]
    }) => {
      if (data.tournamentId !== id) return
      queryClient.invalidateQueries({ queryKey: ['tournament', id] })
      if (user && (data.winnerPlayerIds.includes(user.id) || data.runnerUpPlayerIds.includes(user.id))) {
        queryClient.invalidateQueries({ queryKey: ['me'] })
      }
    }
    socket.on('tournament:closed', handleClosed)
    return () => { socket.off('tournament:closed', handleClosed) }
  }, [id, user, queryClient])

  // Set the default open tab once — participants for active tournaments, none for completed
  useEffect(() => {
    if (tournament && !tabDefaultSet.current) {
      tabDefaultSet.current = true
      if (tournament.status !== 'COMPLETED') {
        setActiveTab('participants')
      }
    }
  }, [tournament])

  // Tick every 30s — just enough to flip the check-in open/close booleans on time.
  // Second-precise countdowns are handled by the isolated <Countdown> component
  // so only that node re-renders every second, not the whole page.
  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(interval)
  }, [])

  if (isLoading) return <div className="animate-pulse card h-64" />
  if (!tournament) return <div className="text-slate-400">Torneo no encontrado.</div>

  const isPremade    = tournament.format === 'PREMADE'
  const isSolo       = tournament.format === 'SOLO'
  const isCompleted  = tournament.status === 'COMPLETED'
  // canManage: global admin always can; organizer can only manage their own tournaments
  const canManage = !!(user?.isAdmin || (user && tournament.creatorId === user.id))
  const isRegistered = !!tournament.myRegistration
  const isInterested = interestedPlayers.some((p: any) => p.userId === user?.id)
  const isWaitlisted = tournament.myRegistration?.status === 'WAITLISTED'
  const isConfirmed = tournament.myRegistration?.status === 'CONFIRMED'
  const isFull = tournament.maxPlayers !== null && tournament.confirmedCount >= tournament.maxPlayers
  const isPaid = tournament.entryFee > 0
  const canRegister = tournament.status === 'UPCOMING' || tournament.status === 'REGISTRATION_OPEN'

  // Check-in state — `now` is a reactive state that ticks every second (see useEffect above)
  const checkInOpenAt    = tournament.checkInOpenAt  ? new Date(tournament.checkInOpenAt)  : null
  const scheduledStartAt = tournament.scheduledStartAt ? new Date(tournament.scheduledStartAt) : null
  // Close = 1 min before start (must match CHECKIN_CLOSE_BUFFER_MIN on the server)
  const checkInCloseAt   = scheduledStartAt ? new Date(scheduledStartAt.getTime() - 1 * 60 * 1000) : null
  // Midpoint: first half = CONFIRMED only; second half = WAITLISTED allowed
  const checkInMidAt     = (checkInOpenAt && checkInCloseAt)
    ? new Date(checkInOpenAt.getTime() + (checkInCloseAt.getTime() - checkInOpenAt.getTime()) / 2)
    : null

  const isCheckInWindowOpen       = !!(checkInOpenAt && checkInCloseAt && now >= checkInOpenAt && now < checkInCloseAt)
  const isCheckInUpcoming         = !!(checkInOpenAt && now < checkInOpenAt)
  const isWaitlistWindowOpen      = !!(isCheckInWindowOpen && checkInMidAt && now >= checkInMidAt)
  const isWaitlistWindowUpcoming  = !!(isCheckInWindowOpen && checkInMidAt && now < checkInMidAt)
  const alreadyCheckedIn          = !!tournament.myRegistration?.checkedIn

  // Check-in full: N check-ins reached (only relevant when maxPlayers is set)
  const checkedInCount  = (tournament as any).checkedInCount ?? 0
  const isCheckInFull   = tournament.maxPlayers !== null && checkedInCount >= tournament.maxPlayers

  const formatLabel = TOURNAMENT_FORMAT_LABELS[tournament.format] ?? tournament.format
  const bracketLabel = BRACKET_LABELS[tournament.type] ?? tournament.type
  const slotsLeft = tournament.maxPlayers !== null ? Math.max(0, tournament.maxPlayers - tournament.confirmedCount) : null

  // Countdown — shown when start is within 7 days and tournament is open
  // Show countdown only when start is within 7 days and registration is open.
  // Checked against Date.now() so the decision doesn't depend on the 30s parent tick.
  const msLeftSnapshot = (scheduledStartAt && canRegister) ? scheduledStartAt.getTime() - Date.now() : null
  const showCountdown  = !!(msLeftSnapshot && msLeftSnapshot > 0 && msLeftSnapshot < 7 * 24 * 3600 * 1000)

  return (
    <div className="space-y-5 max-w-5xl">

      {/* ── Discord requirement banner — hidden ── */}

      {/* ── Hero ─────────────────────────────────────────────────────── */}
      <div className={`group relative rounded-2xl overflow-hidden border border-white/[0.06] ${tournament.bannerImageUrl ? 'min-h-[220px]' : 'min-h-[160px]'}`}>

        {/* Background — desaturated + darkened so it reads as atmosphere, not poster */}
        {tournament.bannerImageUrl ? (
          <>
            {/* Skeleton placeholder — visible until the real image loads */}
            <div className={`absolute inset-0 bg-gradient-to-br from-slate-900 via-slate-800/80 to-slate-950 transition-opacity duration-500 ${bannerLoaded ? 'opacity-0 pointer-events-none' : 'opacity-100'}`} />
            <img src={tournament.bannerImageUrl} alt=""
              className={`absolute inset-0 w-full h-full object-cover scale-[1.02] transition-opacity duration-700 ${bannerLoaded ? 'opacity-100' : 'opacity-0'}`}
              style={{ filter: 'saturate(0.45) brightness(0.42)' }}
              fetchPriority="high"
              decoding="async"
              onLoad={() => setBannerLoaded(true)}
              onError={e => { (e.target as HTMLImageElement).style.opacity = '0'; setBannerLoaded(true) }} />
          </>
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-brand-950/30 to-slate-950" />
        )}

        {/* Cinematic overlay — three layered gradients for depth without muddiness */}
        {/* 1. Directional: dark left (content lives here) → transparent right (artwork breathes) */}
        <div className="absolute inset-0 bg-gradient-to-r from-black/95 via-black/72 to-black/22" />
        {/* 2. Vignette: dark bottom → grounds all text naturally */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/92 via-black/22 to-transparent" />
        {/* 3. Edge shadow: subtle polish */}
        <div className="absolute inset-0 shadow-[inset_0_0_160px_rgba(0,0,0,0.38)]" />
        {/* 4. Ambient brand glow — barely-there hint of warmth in the content zone */}
        <div className="absolute bottom-0 left-0 w-3/5 h-1/2 bg-[radial-gradient(ellipse_at_bottom_left,rgba(6,182,212,0.045),transparent_65%)] pointer-events-none" />

        {/* Trophy — top-right, large, always glowing */}
        {tournament.trophyImageUrl && !isCompleted && (
          <a href={tournament.trophyImageUrl} target="_blank" rel="noopener noreferrer"
            className="hidden md:block absolute top-4 right-4 z-[5] pointer-events-auto">
            <img
              src={tournament.trophyImageUrl} alt=""
              className="w-44 h-44 lg:w-56 lg:h-56 object-contain transition-all duration-500 hover:scale-105 [filter:drop-shadow(0_0_28px_rgba(234,179,8,0.55))] hover:[filter:drop-shadow(0_0_60px_rgba(234,179,8,0.9))]"
              fetchPriority="high"
              decoding="async"
            />
          </a>
        )}

        {/* Ver imagen — whisper-quiet, bottom corner */}
        {tournament.bannerImageUrl && (
          <a href={tournament.bannerImageUrl} target="_blank" rel="noopener noreferrer"
            className="absolute bottom-3 right-4 z-20 text-[8px] font-semibold uppercase tracking-widest text-white/0 group-hover:text-white/28 transition-colors duration-500">
            Ver imagen ↗
          </a>
        )}

        {/* Top-right: admin / navigation actions */}
        <div className="absolute top-4 right-4 flex gap-2 z-20">
          {tournament.status === 'DRAFT' && !isSolo && (
            <Link to={`/tournaments/${id}/draft`}
              className="flex items-center gap-2 text-sm font-bold px-5 py-2.5 rounded-xl bg-[#00b4ff] border border-[#00b4ff]/60 text-white tracking-wide hover:bg-[#22c0ff] hover:shadow-[0_0_32px_rgba(0,180,255,0.35)] active:scale-[0.97] transition-all duration-150">
              <span className="w-2 h-2 rounded-full bg-white/70 animate-pulse shrink-0" />
              {isPremade ? 'Configurar zonas' : 'Sala de Draft'}
            </Link>
          )}
          {isSolo && tournament.status === 'REGISTRATION_OPEN' && canManage && (
            <button onClick={() => startSoloMutation.mutate()} disabled={startSoloMutation.isPending}
              className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-black/65 border border-white/[0.1] text-white/75 hover:bg-black/85 hover:text-white transition-all backdrop-blur-sm disabled:opacity-40">
              {startSoloMutation.isPending ? 'Generando...' : 'Generar Bracket'}
            </button>
          )}
          {(tournament.status === 'ONGOING' || tournament.status === 'COMPLETED') && (
            <div className="flex gap-2">
              <Link to={`/tournaments/${id}/bracket`}
                className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-black/75 border border-white/30 text-white hover:bg-black/90 hover:border-white/55 transition-all backdrop-blur-sm">
                Bracket
              </Link>
              <button onClick={() => setStatsOpen(true)}
                className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-black/75 border border-white/30 text-white hover:bg-black/90 hover:border-white/55 transition-all backdrop-blur-sm">
                Estadísticas
              </button>
            </div>
          )}
        </div>

        {/* ── Hero content — full-width, stacks on mobile, breathes on desktop ── */}
        <div className={`relative z-10 flex flex-col justify-end px-5 sm:px-8 pt-6 sm:pt-8 ${!isCompleted && canRegister ? 'pb-36 sm:pb-8' : 'pb-6 sm:pb-8'} ${tournament.trophyImageUrl && !isCompleted ? 'md:pr-52 lg:pr-64' : (!isCompleted ? 'sm:pr-52' : '')}`}>

          {/* Status badge */}
          <div className="mb-4">
            {(() => {
              const cfg: Record<string, { label: string; cls: string; pulse?: boolean }> = {
                UPCOMING:          { label: 'Próximamente',           cls: 'text-slate-400 border-slate-600/35 bg-black/35' },
                REGISTRATION_OPEN: { label: 'Inscripciones abiertas', cls: 'text-green-400 border-green-500/25 bg-green-500/8', pulse: true },
                DRAFT:             { label: 'En draft',               cls: 'text-brand-400 border-brand-500/25 bg-brand-500/8', pulse: true },
                ONGOING:           { label: '● EN VIVO',              cls: 'text-red-400 border-red-500/25 bg-red-500/8',   pulse: true },
                COMPLETED:         { label: 'Finalizado',             cls: 'text-slate-500 border-slate-700/35 bg-black/35' },
              }
              const c = cfg[tournament.status] ?? { label: tournament.status, cls: 'text-slate-500 border-slate-700/35 bg-black/35' }
              return (
                <span className={`inline-flex items-center gap-2 text-xs font-black uppercase tracking-[0.18em] px-3.5 py-1.5 rounded-full border backdrop-blur-sm ${c.cls}`}>
                  {c.pulse && <span className="w-2 h-2 rounded-full bg-current animate-pulse shrink-0" />}
                  {c.label}
                </span>
              )
            })()}
          </div>

          {/* Tournament name — single dominant focal point */}
          <h1 className="text-3xl sm:text-4xl lg:text-[2.75rem] font-black text-white leading-[1.06] tracking-tight drop-shadow-[0_2px_24px_rgba(0,0,0,1)]"
            style={{ textShadow: '0 1px 3px rgba(0,0,0,0.9), 0 4px 20px rgba(0,0,0,0.7)' }}>
            {tournament.name}
          </h1>

          {/* Completed — info chips: players · format · prize 1st · prize 2nd */}
          {isCompleted && (() => {
            const prize1st = tournament.entryFee > 0
              ? ((tournament as any).actualPrizeWinner ?? Math.floor((tournament.prizePool ?? 0) * (tournament.championPct ?? 0) / 100))
              : (tournament.coinsWinner ?? 0)
            const prize2nd = tournament.entryFee > 0
              ? ((tournament as any).actualPrizeRunnerUp ?? Math.floor((tournament.prizePool ?? 0) * (tournament.runnerUpPct ?? 0) / 100))
              : (tournament.coinsRunnerUp ?? 0)
            const totalPlayers = tournament.confirmedCount + (tournament.waitlistedCount ?? 0)
            // Short bracket label — avoid showing only the first word (e.g. "Fase")
            const bracketShort = ({
              GROUP_STAGE:        'Grupos + PO',
              DIRECT_ELIMINATION: 'Elim. directa',
              DOUBLE_ELIMINATION: 'Doble Elim.',
              SWISS:              'Swiss System',
            } as Record<string,string>)[tournament.type] ?? bracketLabel
            return (
              <div className="flex items-center gap-2 mt-5 flex-wrap">
                {/* Participants */}
                <button
                  type="button"
                  onClick={() => tournament.registrations?.length > 0 && setShowRegistrantsModal(true)}
                  className="bg-black/45 backdrop-blur-sm border border-white/[0.09] px-4 py-2.5 rounded-xl text-center hover:bg-black/60 hover:border-white/[0.15] transition-all"
                >
                  <div className="text-lg font-black text-white tabular-nums leading-none">{totalPlayers}</div>
                  <div className="text-[9px] font-bold uppercase tracking-[0.20em] text-slate-400 mt-1">{isPremade ? 'Equipos' : 'Jugadores'}</div>
                </button>
                {/* Bracket format */}
                <div className="bg-black/45 backdrop-blur-sm border border-white/[0.09] px-4 py-2.5 rounded-xl text-center">
                  <div className="text-base font-black text-white leading-none">{bracketShort}</div>
                  <div className="text-[9px] font-bold uppercase tracking-[0.20em] text-slate-400 mt-1">Formato</div>
                </div>
                {/* 1st place prize */}
                {tournament.useFixedPrizes ? (
                  tournament.coinsWinner > 0 ? (
                    <>
                      <div className="bg-black/45 backdrop-blur-sm border border-green-500/30 px-4 py-2.5 rounded-xl text-center">
                        <div className="text-lg font-black text-green-300 tabular-nums leading-none">
                          ${tournament.coinsWinner.toLocaleString()}
                        </div>
                        <div className="text-[9px] font-bold uppercase tracking-[0.20em] text-slate-400 mt-1">Premio 1° ARS</div>
                      </div>
                      {(tournament.coinsRunnerUp ?? 0) > 0 && (
                        <div className="bg-black/45 backdrop-blur-sm border border-green-500/20 px-4 py-2.5 rounded-xl text-center">
                          <div className="text-lg font-black text-green-400/70 tabular-nums leading-none">
                            ${(tournament.coinsRunnerUp ?? 0).toLocaleString()}
                          </div>
                          <div className="text-[9px] font-bold uppercase tracking-[0.20em] text-slate-400 mt-1">Premio 2° ARS</div>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="bg-black/45 backdrop-blur-sm border border-green-500/30 px-4 py-2.5 rounded-xl text-center">
                      <div className="text-base font-black text-green-300 leading-none">💵 Efectivo</div>
                      <div className="text-[9px] font-bold uppercase tracking-[0.20em] text-slate-400 mt-1">Premio</div>
                    </div>
                  )
                ) : prize1st > 0 && (
                  <div className="bg-black/45 backdrop-blur-sm border border-white/[0.09] px-4 py-2.5 rounded-xl text-center">
                    <div className="text-lg font-black text-yellow-400 tabular-nums leading-none flex items-center justify-center gap-1.5">
                      {prize1st.toLocaleString()} <FaCoins className="w-3 h-3 shrink-0" />
                    </div>
                    <div className="text-[9px] font-bold uppercase tracking-[0.20em] text-slate-400 mt-1">Premio 1°</div>
                  </div>
                )}
                {/* 2nd place prize — only for coin-based tournaments */}
                {!tournament.useFixedPrizes && prize2nd > 0 && (
                  <div className="bg-black/45 backdrop-blur-sm border border-white/[0.09] px-4 py-2.5 rounded-xl text-center">
                    <div className="text-lg font-black tabular-nums leading-none flex items-center justify-center gap-1.5"
                      style={{ color:'#94a3b8' }}>
                      {prize2nd.toLocaleString()} <FaCoins className="w-3 h-3 shrink-0" />
                    </div>
                    <div className="text-[9px] font-bold uppercase tracking-[0.20em] text-slate-400 mt-1">Premio 2°</div>
                  </div>
                )}
              </div>
            )
          })()}

          {/* Prize pool — total (winner + runner-up) */}
          {!isCompleted && tournament.useFixedPrizes && (() => {
            const totalARS = (tournament.coinsWinner ?? 0) + (tournament.coinsRunnerUp ?? 0)
            return totalARS > 0 ? (
              <div className="flex items-baseline gap-3 mt-4">
                <span className="text-[1.65rem] sm:text-[2rem] font-black text-green-300 tabular-nums leading-none drop-shadow-[0_0_22px_rgba(74,222,128,0.4)]">
                  ${totalARS.toLocaleString('es-AR')}
                </span>
                <span className="flex items-center gap-1.5 text-sm font-semibold text-green-500/55">
                  ARS en premios 💵
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2 mt-4">
                <span className="text-lg font-black text-green-300 drop-shadow-[0_0_14px_rgba(74,222,128,0.4)]">💵</span>
                <span className="text-sm font-bold text-green-300">Premio en efectivo</span>
              </div>
            )
          })()}
          {!isCompleted && !tournament.useFixedPrizes && (tournament.coinsWinner > 0 || tournament.prizePool > 0) && (() => {
            const totalCoins = tournament.entryFee > 0
              ? tournament.prizePool
              : (tournament.coinsWinner ?? 0) + (tournament.coinsRunnerUp ?? 0)
            if (!totalCoins) return null
            return (
              <div className="flex items-baseline gap-3 mt-4">
                <span className="text-[1.65rem] sm:text-[2rem] font-black text-yellow-300 tabular-nums leading-none drop-shadow-[0_0_22px_rgba(234,179,8,0.5)]">
                  {totalCoins.toLocaleString('es-AR')}
                </span>
                <span className="flex items-center gap-1.5 text-sm font-semibold text-yellow-500/55">
                  coins en premios <FaCoins className="w-3.5 h-3.5" />
                </span>
              </div>
            )
          })()}

          {/* Countdown — broadcast style, its own dedicated block */}
          {showCountdown && scheduledStartAt && (
            <div className="mt-5 relative">
              <div className="absolute -inset-x-4 -inset-y-2 bg-[radial-gradient(ellipse,rgba(0,0,0,0.3),transparent_70%)] pointer-events-none" />
              <p className="text-[9px] font-semibold uppercase tracking-[0.42em] text-white/65 mb-2 select-none">
                Inicia en
              </p>
              <p className="text-[2.25rem] sm:text-[3.5rem] font-black text-white tabular-nums tracking-[-0.02em] leading-none drop-shadow-[0_2px_24px_rgba(0,0,0,1)]">
                <Countdown to={scheduledStartAt} format="auto" />
              </p>
            </div>
          )}

          {/* Divider — thin accent line between identity and action */}
          {!isCompleted && (
            <div className="w-10 h-px bg-white/[0.1] mt-7 mb-5" />
          )}

          {/* Action row — pills only (CTA moved to absolute bottom-right) */}
          {!isCompleted && (
            <div className="flex items-center gap-3 flex-wrap">

              {/* Players pill */}
              <button
                type="button"
                onClick={() => tournament.registrations?.length > 0 && setShowRegistrantsModal(true)}
                className="text-sm font-semibold text-brand-300/90 bg-brand-500/10 border border-brand-500/25 backdrop-blur-sm px-4 py-2 rounded-full hover:bg-brand-500/20 hover:text-brand-200 hover:border-brand-400/40 hover:shadow-[0_0_14px_rgba(6,182,212,0.2)] transition-all duration-150"
              >
                {tournament.confirmedCount + (tournament.waitlistedCount ?? 0)}{' '}
                {isPremade ? 'equipos' : 'anotados'}
              </button>

              {/* Date pill */}
              {scheduledStartAt && (
                <span className="text-sm font-semibold text-brand-300/80 bg-brand-500/10 border border-brand-500/25 backdrop-blur-sm px-4 py-2 rounded-full">
                  {scheduledStartAt.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })}
                </span>
              )}

              {/* Urgency badges */}
              {isFull && canRegister && (
                <span className={`text-xs font-bold px-3 py-1.5 rounded-full border ${
                  isPaid
                    ? 'text-red-300/80 bg-red-500/12 border-red-500/20'
                    : 'text-yellow-300/80 bg-yellow-500/10 border-yellow-500/20'
                }`}>
                  {isPaid ? 'LLENO' : 'LLENO — lista de espera'}
                </span>
              )}
            </div>
          )}

          {/* Inline errors */}
          {!isCompleted && (registerMutation.isError || unregisterMutation.isError) && (
            <div className="text-xs text-red-400/75 flex items-start gap-1.5 mt-2.5">
              {registerMutation.isError && (() => {
                const errMsg = (registerMutation.error as any)?.response?.data?.error ?? 'Error al inscribirse.'
                const isFaceitIdErr = errMsg.includes('Sincronizar FACEIT')
                return <>
                  <span>⚠ {errMsg}</span>
                  {isFaceitIdErr && <Link to="/profile" className="font-semibold underline underline-offset-2 hover:opacity-80">Ir al perfil →</Link>}
                </>
              })()}
              {unregisterMutation.isError && <span>⚠ {(unregisterMutation.error as any)?.response?.data?.error ?? 'Error'}</span>}
            </div>
          )}

          {/* External community links — FACEIT Hub + Discord */}
          {(tournament.faceitHubUrl || tournament.discordUrl) && (
            <div className="flex items-center gap-2 flex-wrap mt-5">
              {tournament.faceitHubUrl && (
                <a
                  href={tournament.faceitHubUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-bold px-4 py-2 rounded-full border border-orange-500/40 bg-orange-500/15 text-orange-300 hover:bg-orange-500/25 hover:border-orange-400/60 hover:text-orange-200 transition-all backdrop-blur-sm"
                >
                  <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0 fill-[#FF5500]" xmlns="http://www.w3.org/2000/svg"><path d="M23.999 2.705a.167.167 0 0 0-.312-.1 1141.27 1141.27 0 0 0-6.053 9.375H.218c-.221 0-.301.282-.11.352 7.227 2.73 17.667 6.836 23.5 9.134.15.06.39-.08.39-.18z"/></svg>
                  Hub FACEIT
                </a>
              )}
              {tournament.discordUrl && (
                <a
                  href={tournament.discordUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-bold px-4 py-2 rounded-full border border-[#5865F2]/45 bg-[#5865F2]/15 text-[#8b9cf4] hover:bg-[#5865F2]/25 hover:border-[#5865F2]/65 hover:text-[#a5b4fc] transition-all backdrop-blur-sm"
                >
                  <FaDiscord className="w-4 h-4 shrink-0" />
                  Discord
                </a>
              )}
            </div>
          )}

        </div>

        {/* ── CTA — full-width bottom strip on mobile, absolute bottom-right on sm+ ── */}
        {!isCompleted && canRegister && (
          <div className="absolute bottom-0 left-0 right-0 px-5 pb-4 z-20 sm:bottom-6 sm:left-auto sm:right-6 sm:px-0 sm:pb-0">
            {user ? (
              isRegistered ? (
                <div className="flex items-center gap-2.5 flex-wrap">
                  {isWaitlisted ? (
                    <span className="inline-flex items-center gap-2 text-sm font-bold px-4 py-2.5 rounded-xl border border-yellow-500/35 bg-yellow-500/12 text-yellow-300 backdrop-blur-sm">
                      <span className="w-2 h-2 rounded-full bg-yellow-400 animate-pulse shrink-0" />
                      En espera
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-2 text-sm font-bold px-4 py-2.5 rounded-xl border border-green-500/35 bg-green-500/12 text-green-300 backdrop-blur-sm">
                      <span className="w-2 h-2 rounded-full bg-green-400 shrink-0" />
                      Inscripto
                      {isPremade && tournament.myRegistration?.faceitTeamName && (
                        <span className="font-normal text-green-400/60 text-xs">— {tournament.myRegistration.faceitTeamName}</span>
                      )}
                    </span>
                  )}
                  {!alreadyCheckedIn && (
                    <button
                      onClick={() => unregisterMutation.mutate()}
                      disabled={unregisterMutation.isPending}
                      className="text-sm font-semibold px-4 py-2.5 rounded-xl border border-red-700/40 text-red-400/80 bg-black/40 hover:bg-red-900/25 hover:border-red-600/60 hover:text-red-300 transition-all backdrop-blur-sm disabled:opacity-40">
                      {unregisterMutation.isPending ? '...' : 'Desinscribirse'}
                    </button>
                  )}
                  {alreadyCheckedIn && (
                    <span className="text-xs text-green-400/80 font-medium backdrop-blur-sm">✓ Check-in realizado</span>
                  )}
                </div>
              ) : isPremade ? (
                <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap">
                  <button
                    onClick={() => setShowPremadeRegModal(true)}
                    className="flex-1 sm:flex-none font-bold text-base px-10 py-3.5 rounded-2xl bg-brand-500 border border-brand-400/60 text-white tracking-wide hover:bg-brand-400 hover:shadow-[0_0_48px_rgba(6,182,212,0.45)] active:scale-[0.97] transition-all duration-150 backdrop-blur-sm">
                    {isPaid
                      ? <span className="flex items-center gap-2.5">Inscribir equipo <span className="opacity-35">·</span> {tournament.entryFee.toLocaleString()} <FaCoins className="w-3.5 h-3.5 text-yellow-300" /></span>
                      : 'Inscribir equipo →'}
                  </button>

                  {/* "Buscando Team" CTA — tooltip explains the feature */}
                  <div className="relative group/bt shrink-0">
                    <button
                      onClick={() => isInterested ? removeInterestMutation.mutate() : addInterestMutation.mutate()}
                      disabled={addInterestMutation.isPending || removeInterestMutation.isPending}
                      className={`font-semibold text-sm px-4 py-3.5 rounded-2xl border transition-all duration-150 active:scale-[0.97] backdrop-blur-sm disabled:opacity-40 disabled:cursor-not-allowed ${
                        isInterested
                          ? 'bg-amber-600/25 border-amber-500/60 text-amber-200 hover:bg-red-500/15 hover:border-red-500/50 hover:text-red-300'
                          : 'bg-amber-900/40 border-amber-700/60 text-amber-300 hover:bg-amber-800/50 hover:border-amber-600/70 hover:text-amber-200'
                      }`}
                    >
                      {(addInterestMutation.isPending || removeInterestMutation.isPending)
                        ? '...'
                        : isInterested ? 'Buscando Team ✓' : 'Buscando Team'}
                    </button>

                    {/* Tooltip */}
                    <div className="pointer-events-none absolute bottom-full right-0 mb-2.5 w-64 opacity-0 group-hover/bt:opacity-100 transition-opacity duration-150 z-50">
                      <div className="bg-slate-900 border border-slate-700/60 rounded-xl px-3.5 py-2.5 shadow-xl">
                        <p className="text-[11px] font-semibold text-amber-300 mb-1">¿Sin equipo todavía?</p>
                        <p className="text-[11px] text-slate-400 leading-relaxed">
                          Anotate como "Buscando Team" para que otros jugadores en la misma situación puedan encontrarte y coordinar juntos.
                          {isInterested && <span className="block mt-1 text-amber-400/70">Ya estás en la lista. Hacé click para salir.</span>}
                        </p>
                      </div>
                      {/* Arrow */}
                      <div className="absolute bottom-[-5px] right-5 w-2.5 h-2.5 bg-slate-900 border-r border-b border-slate-700/60 rotate-45" />
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => {
                    if (isPaid && (user!.coins ?? 0) < tournament.entryFee) { setShowInsufficientCoinsModal(true); return }
                    setShowRegInfoModal(true)
                  }}
                  disabled={registerMutation.isPending}
                  className="w-full sm:w-auto font-bold text-base px-10 py-3.5 rounded-2xl border tracking-wide transition-all duration-150 active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed backdrop-blur-sm bg-brand-500 border-brand-400/60 text-white hover:bg-brand-400 hover:shadow-[0_0_48px_rgba(6,182,212,0.45)]"
                >
                  {registerMutation.isPending ? '...'
                    : isPaid
                      ? <span className="flex items-center gap-2.5">Inscribirme <span className="opacity-35">·</span> {tournament.entryFee.toLocaleString()} <FaCoins className="w-3.5 h-3.5 text-yellow-300" /></span>
                      : 'Inscribirme →'}
                </button>
              )
            ) : (
              <SteamLoginButton
                className="w-full sm:w-auto font-bold text-base px-10 py-3.5 rounded-2xl bg-brand-500 border border-brand-400/60 text-white tracking-wide hover:bg-brand-400 hover:shadow-[0_0_48px_rgba(6,182,212,0.45)] transition-all duration-150 backdrop-blur-sm">
                Iniciar sesión →
              </SteamLoginButton>
            )}
          </div>
        )}

      </div>

      {/* Start-bracket error banner */}
      {startSoloMutation.isError && (
        <div className="flex items-start gap-3 px-4 py-3 rounded-lg border border-red-500/40 bg-red-500/10 text-red-400 text-sm">
          <span className="shrink-0 mt-0.5">⚠</span>
          <span>{(startSoloMutation.error as any)?.response?.data?.error ?? 'Error al generar el bracket. Intentá de nuevo.'}</span>
        </div>
      )}

      {/* ── Check-in card — above tabs, full prominence when open ─────── */}
      {!isCompleted && tournament.checkInOpenAt && tournament.scheduledStartAt && (isConfirmed || isWaitlisted || canManage) && (() => {
        // Collapsed by default until tournament day arrives
        const tournamentDay = new Date(tournament.scheduledStartAt)
        tournamentDay.setHours(0, 0, 0, 0)
        const isTournamentDay = now >= tournamentDay
        const isExpanded = isCheckInWindowOpen || isTournamentDay || checkInBannerExpanded

        return (
        <div className={`rounded-xl border overflow-hidden transition-all ${
          isCheckInWindowOpen
            ? 'border-green-500/60 bg-green-950/30 shadow-[0_0_24px_rgba(34,197,94,0.12)]'
            : alreadyCheckedIn
              ? 'border-green-700/40 bg-green-950/15'
              : isCheckInUpcoming
                ? 'border-green-800/50 bg-green-950/20'
                : 'border-slate-800/40 bg-slate-900/15'
        }`}>
          {/* Header row — always visible, clickable to expand/collapse */}
          <button
            onClick={() => !isTournamentDay && !isCheckInWindowOpen && setCheckInBannerExpanded(v => !v)}
            className={`w-full flex items-center gap-3 px-4 py-2.5 border-b text-left ${
              isCheckInWindowOpen
                ? 'border-green-600/40'
                : isCheckInUpcoming || alreadyCheckedIn
                  ? 'border-green-800/30'
                  : 'border-slate-800/30'
            } ${!isTournamentDay && !isCheckInWindowOpen ? 'cursor-pointer hover:bg-white/[0.02]' : 'cursor-default'}`}
          >
            {/* Left: lock icon + title */}
            <span className="text-base leading-none">🔒</span>
            <span className={`flex-1 text-[10px] font-black uppercase tracking-[0.18em] ${
              isCheckInWindowOpen ? 'text-green-400'
              : isCheckInUpcoming || alreadyCheckedIn ? 'text-green-600'
              : 'text-slate-500'
            }`}>Check-in Obligatorio</span>

            {/* Right: status badge */}
            {isCheckInWindowOpen
              ? <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-green-500/20 text-green-400 border border-green-500/40 animate-pulse shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-green-400 shrink-0" />Abierto
                </span>
              : isCheckInUpcoming
                ? <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold px-2.5 py-1 rounded-full bg-green-950/60 text-green-400/70 border border-green-700/40 shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-green-500/50 shrink-0" />
                    {tournament.checkInOpenAt
                      ? <>Abre en <Countdown to={new Date(tournament.checkInOpenAt)} format="minutes" /></>
                      : 'Próximamente'
                    }
                  </span>
                : alreadyCheckedIn
                  ? null
                  : <span className="text-[10px] font-semibold text-slate-400 shrink-0">Cerrado</span>
            }

            {/* Collapse caret — only when collapsible */}
            {!isTournamentDay && !isCheckInWindowOpen && (
              <FaChevronDown className={`shrink-0 w-3 h-3 text-slate-400 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`} />
            )}
          </button>

          {/* Body — hidden until tournament day or manually expanded */}
          {isExpanded && <><div className="px-4 py-3 flex items-center gap-4 flex-wrap">
            {(isConfirmed || isWaitlisted) && (
              alreadyCheckedIn ? (
                /* ── Already checked in ── */
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <span className="w-2 h-2 rounded-full bg-green-400 shrink-0" />
                  {isWaitlisted
                    ? <span className="text-yellow-300/90">Check-in hecho — esperando lugar disponible</span>
                    : <span className="text-green-400/90">Asistencia confirmada</span>
                  }
                </div>
              ) : isCheckInFull && !alreadyCheckedIn ? (
                /* ── Tournament full — N check-ins reached ── */
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" />
                  <p className="text-sm font-semibold text-red-400">El torneo está lleno — todos los cupos fueron confirmados.</p>
                </div>
              ) : isCheckInWindowOpen && isWaitlisted && isWaitlistWindowUpcoming ? (
                /* ── Waitlisted, window not yet open for them ── */
                <div className="flex items-center gap-3 flex-wrap flex-1">
                  <button disabled className="font-bold text-base px-10 py-3.5 rounded-2xl bg-slate-700/60 border border-slate-600/40 text-slate-500 tracking-wide cursor-not-allowed">
                    CHECK-IN ✓
                  </button>
                  <p className="text-xs text-amber-400/80 leading-snug">
                    Tu ventana de check-in abre en{' '}
                    <strong className="text-amber-300">
                      <Countdown to={checkInMidAt!} format="seconds" />
                    </strong>
                    {' '}— Los inscriptos tienen prioridad durante la primera mitad.
                  </p>
                </div>
              ) : isCheckInWindowOpen ? (
                /* ── Window open and player can check in ── */
                <div className="flex items-center gap-4 flex-wrap flex-1">
                  <button
                    onClick={() => checkInMutation.mutate()}
                    disabled={checkInMutation.isPending || checkInMutation.isSuccess}
                    className="font-bold text-base px-10 py-3.5 rounded-2xl bg-green-600 border border-green-500/60 text-white tracking-wide hover:bg-green-500 hover:shadow-[0_0_40px_rgba(34,197,94,0.35)] active:scale-[0.97] transition-all duration-150 disabled:opacity-50">
                    {checkInMutation.isPending ? 'Haciendo check-in...' : 'CHECK-IN ✓'}
                  </button>
                  {checkInMutation.isError && (
                    <p className="text-sm font-semibold text-red-400 bg-red-900/20 border border-red-700/30 rounded-lg px-3 py-2">
                      {(checkInMutation.error as any)?.response?.data?.error ?? 'Error al hacer check-in. Intentá de nuevo.'}
                    </p>
                  )}
                  <p className="text-xs text-slate-400 leading-snug">
                    {isWaitlisted
                      ? <>Estás en lista de espera. Hacé check-in — si hay un lugar libre, <strong className="text-yellow-300/80">entrás al instante</strong>.</>
                      : <>Confirmá antes de las <strong className="text-green-300">{checkInCloseAt!.toLocaleTimeString('es-AR', { timeStyle: 'short' })}</strong> <span className="text-slate-500">(1 min antes del inicio)</span> o serás removido.</>
                    }
                  </p>
                </div>
              ) : isCheckInUpcoming ? (
                /* ── Window not open yet ── */
                <div className="flex items-center gap-3">
                  <span className="w-2 h-2 rounded-full bg-green-600 shrink-0" />
                  <p className="text-sm font-semibold text-green-400/80">
                    Abre en <Countdown to={checkInOpenAt!} format="minutes" />
                  </p>
                </div>
              ) : null
            )}

            {/* Admin controls */}
            {canManage && checkInStatus && (
              <div className={`flex items-center gap-3 flex-wrap ml-auto ${isConfirmed && !alreadyCheckedIn && isCheckInWindowOpen ? 'pl-4 border-l border-slate-800/40' : ''}`}>
                <button onClick={() => setCheckInListModal('confirmed')} className="text-[11px] text-green-400/70 font-semibold hover:text-green-300 transition-colors">{checkInStatus.checkedInCount} ✓</button>
                <button onClick={() => setCheckInListModal('pending')} className="text-[11px] text-red-400/60 font-semibold hover:text-red-300 transition-colors">{checkInStatus.pendingCount} pendientes</button>
                <button onClick={() => refetchCheckIn()} className="text-[10px] text-slate-700 hover:text-slate-500">↺</button>
                {checkInStatus.pendingCount > 0 && (
                  <button onClick={() => bulkCheckInMutation.mutate()} disabled={bulkCheckInMutation.isPending}
                    className="text-[10px] px-2 py-0.5 rounded bg-green-900/20 border border-green-700/28 text-green-400/60 hover:bg-green-900/35 transition-colors disabled:opacity-50 font-semibold">
                    🧪 {bulkCheckInMutation.isPending ? '...' : `Forzar (${checkInStatus.pendingCount})`}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* ── Cómo funciona el check-in ── */}
          {tournament.checkInMinutesBefore && (isCheckInUpcoming || isCheckInWindowOpen) && checkInOpenAt && checkInMidAt && checkInCloseAt && (() => {
            const fmtTime = (d: Date) => d.toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hour12: false })
            return (
              <div className="px-4 pb-4 pt-0">
                <div className="border-t border-slate-800/50 pt-3 flex flex-col">
                  {/* Step 1 */}
                  <div className="flex items-stretch gap-3 rounded-lg bg-green-500/5 border border-green-500/15 px-3 py-2.5">
                    <div className="shrink-0 flex items-center justify-center">
                      <span className="w-4 h-4 rounded-full bg-green-500/20 border border-green-500/40 flex items-center justify-center text-[9px] font-bold text-green-400">1</span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-snug py-0.5">
                      <span className="font-semibold text-green-400">Primera mitad — {fmtTime(checkInOpenAt)} a {fmtTime(checkInMidAt)} hs</span>
                      <br />
                      Solo los <span className="text-slate-200 font-medium">inscriptos confirmados</span> pueden hacer check-in y asegurar su lugar.
                    </p>
                  </div>

                  {/* Connector between cards — aligned to the circle badges (px-3 + w-4/2 = 20px center) */}
                  <div className="ml-[19px] w-px h-2.5 bg-gradient-to-b from-green-500/30 to-yellow-500/30" />

                  {/* Step 2 */}
                  <div className="flex items-stretch gap-3 rounded-lg bg-yellow-500/5 border border-yellow-500/15 px-3 py-2.5">
                    <div className="shrink-0 flex items-center justify-center">
                      <span className="w-4 h-4 rounded-full bg-yellow-500/20 border border-yellow-500/40 flex items-center justify-center text-[9px] font-bold text-yellow-400">2</span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-snug py-0.5">
                      <span className="font-semibold text-yellow-400">Segunda mitad — {fmtTime(checkInMidAt)} a {fmtTime(checkInCloseAt)} hs</span>
                      <br />
                      La <span className="text-slate-200 font-medium">lista de espera</span> puede hacer check-in para ocupar los cupos que hayan quedado libres.
                    </p>
                  </div>
                </div>
              </div>
            )
          })()}</>}
        </div>
        )
      })()}

      {/* ── TABS ─────────────────────────────────────────────────────── */}
      {(() => {
        const tabs = [
          { key: 'participants', label: `Participantes${tournament.confirmedCount > 0 ? ` (${tournament.confirmedCount + (tournament.waitlistedCount ?? 0)})` : ''}` },
          { key: 'teams',        label: `Equipos${teamsData.length > 0 ? ` (${teamsData.length})` : ''}`, show: showTeamsTab },
          { key: 'info',         label: 'Info' },
          { key: 'rewards',      label: 'Premios',      show: tournament.coinsWinner > 0 || tournament.prizePool > 0 || tournament.useFixedPrizes },
          { key: 'rules',        label: 'Reglas',       show: !!(tournament.description || tournament.rules) },
        ].filter(t => t.show !== false)
        return (
          <div>
            {/* Tab bar — clicking the active tab collapses the panel */}
            <div className="overflow-x-auto scrollbar-none border-b border-slate-800/45">
              <div className="flex min-w-max">
                {tabs.map(tab => (
                  <button key={tab.key}
                    onClick={() => setActiveTab(prev => prev === tab.key ? null : tab.key as any)}
                    className={`relative px-4 py-3.5 text-[10px] font-bold uppercase tracking-[0.14em] transition-colors whitespace-nowrap
                      ${activeTab === tab.key ? 'text-white' : 'text-slate-500 hover:text-slate-300'}`}>
                    {tab.label}
                    {activeTab === tab.key && (
                      <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-brand-400 rounded-t-sm" />
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* ── Tab content — CSS grid-rows trick for smooth collapse/expand ── */}
            <div style={{ display:'grid', gridTemplateRows: activeTab ? '1fr' : '0fr', transition:'grid-template-rows 0.28s cubic-bezier(0.4,0,0.2,1)' }}>
            <div className="overflow-hidden">
            <div className="pt-5">

            {/* ── Tab: Info ────────────────────────────────────────────── */}
            {activeTab === 'info' && (() => {
              const rows: Array<{ label: string; value: string; accent?: string } | { section: string }> = [
                { label: 'Formato',  value: formatLabel },
                { label: 'Bracket',  value: tournament.type === 'GROUP_STAGE' ? 'Grupos + Playoff' : tournament.type === 'DIRECT_ELIMINATION' ? 'Eliminación directa' : bracketLabel },
                { label: 'Modo',     value: isSolo ? '1v1' : isPremade ? '5v5 Premade' : '5v5 Draft' },
                ...(tournament.maxPlayers ? [{ label: 'Capacidad', value: tournament.minPlayers ? `${tournament.minPlayers}–${tournament.maxPlayers} ${isPremade ? 'equipos' : 'jugadores'}` : `Máx. ${tournament.maxPlayers} ${isPremade ? 'equipos' : 'jugadores'}` }] : []),
                ...(scheduledStartAt ? [{ label: 'Inicio', value: scheduledStartAt.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'long', day: '2-digit', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false }), accent: 'text-brand-300 capitalize' }] : []),
                ...(tournament.registrationDeadline ? [{ label: 'Cierre inscripción', value: new Date(tournament.registrationDeadline).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) }] : []),
                ...(tournament.checkInOpenAt
                  ? [{ label: 'Check-in abre', value: new Date(tournament.checkInOpenAt).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) + ' hs' }]
                  : [{ label: 'Check-in', value: 'No requerido', accent: 'text-slate-400' }]),
                ...((tournament.minFaceitLevel || tournament.maxFaceitLevel) ? [{ label: 'Nivel FACEIT', value: tournament.minFaceitLevel && tournament.maxFaceitLevel ? `Lv. ${tournament.minFaceitLevel}–${tournament.maxFaceitLevel}` : tournament.minFaceitLevel ? `Lv. ${tournament.minFaceitLevel}+` : `Lv. ≤${tournament.maxFaceitLevel}`, accent: 'text-orange-400' }] : []),
              ]

              return (
                <div className="space-y-3">

                  {/* Unified spec list — one cohesive block, no separate sidebar widgets */}
                  <div className="rounded-xl border border-slate-800/40 bg-slate-900/15 overflow-hidden">
                    {rows.map((row: any, i: number) => {
                      if (row.section) {
                        return (
                          <div key={`s-${i}`} className="px-4 pt-2.5 pb-1 border-t border-slate-800/35">
                            <span className="text-[8px] font-black uppercase tracking-[0.25em] text-slate-700">{row.section}</span>
                          </div>
                        )
                      }
                      return (
                        <div key={row.label} className={`flex items-center justify-between px-4 py-2 gap-4 ${i > 0 ? 'border-t border-slate-800/30' : ''}`}>
                          <span className="text-xs text-slate-500 shrink-0">{row.label}</span>
                          <span className={`text-xs font-semibold text-right ${row.accent ?? 'text-slate-300'}`}>{row.value}</span>
                        </div>
                      )
                    })}
                  </div>

                  {/* (check-in card moved above tabs) */}

                  {/* External links */}
                  {(tournament.faceitHubUrl || tournament.discordUrl) && (
                    <div className="rounded-xl border border-slate-800/40 bg-slate-900/15 overflow-hidden divide-y divide-slate-800/30">
                      {tournament.faceitHubUrl && (
                        <a
                          href={tournament.faceitHubUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-between px-4 py-3 gap-4 hover:bg-slate-800/30 transition-colors group"
                        >
                          <span className="flex items-center gap-2.5 text-sm text-slate-400">
                            <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0 fill-[#FF5500] opacity-70 group-hover:opacity-100 transition-opacity" xmlns="http://www.w3.org/2000/svg"><path d="M23.999 2.705a.167.167 0 0 0-.312-.1 1141.27 1141.27 0 0 0-6.053 9.375H.218c-.221 0-.301.282-.11.352 7.227 2.73 17.667 6.836 23.5 9.134.15.06.39-.08.39-.18z"/></svg>
                            Hub de FACEIT
                          </span>
                          <span className="text-xs font-semibold text-orange-400 group-hover:text-orange-300 transition-colors">
                            Unirte →
                          </span>
                        </a>
                      )}
                      {tournament.discordUrl && (
                        <a
                          href={tournament.discordUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-between px-4 py-3 gap-4 hover:bg-slate-800/30 transition-colors group"
                        >
                          <span className="flex items-center gap-2.5 text-sm text-slate-400">
                            <FaDiscord className="w-4 h-4 shrink-0 text-[#5865F2]" />
                            Discord del torneo
                          </span>
                          <span className="text-xs font-semibold text-[#8b9cf4] group-hover:text-[#a5b4fc] transition-colors">
                            Unirte →
                          </span>
                        </a>
                      )}
                    </div>
                  )}

                </div>
              )
            })()}

            {/* ── Tab: Participantes ───────────────────────────────────── */}
            {activeTab === 'participants' && (() => {
              const allRegs = (tournament.registrations as RegistrationWithUser[] ?? [])
                .filter(r => r.status === 'CONFIRMED' || r.status === 'WAITLISTED')
              const checkInStarted = !!(checkInOpenAt && now >= checkInOpenAt)
              const gridCls = isPremade
                ? 'grid grid-cols-1 gap-3'
                : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5'
              const isGroupStage = tournament.type === 'GROUP_STAGE'

              // For completed PREMADE: build placement map keyed by userId (captain)
              const placementByUserId = new Map<string, { label: string; placement: number }>()
              if (isPremade && isCompleted && ceremonyData?.placements) {
                for (const p of (ceremonyData.placements as any[])) {
                  placementByUserId.set(p.captainId, { label: p.label, placement: p.placement })
                }
              }

              const renderCard = (reg: RegistrationWithUser) => isPremade
                ? <PremadeTeamCard key={reg.id} reg={reg} tournamentId={id!} isAdmin={canManage} checkInStarted={checkInStarted}
                    placement={placementByUserId.get(reg.userId) ?? null} />
                : <DraftPlayerCard key={reg.id} reg={reg} tournamentId={id!} isAdmin={canManage} checkInStarted={checkInStarted} />

              if (allRegs.length === 0) {
                return <p className="text-sm text-slate-400 py-8 text-center">Todavía no hay inscriptos.</p>
              }

              // Completed PREMADE: show all teams sorted by final placement
              if (isPremade && isCompleted && placementByUserId.size > 0) {
                const sorted = [...allRegs].sort((a, b) => {
                  const pa = placementByUserId.get(a.userId)?.placement ?? 999
                  const pb = placementByUserId.get(b.userId)?.placement ?? 999
                  return pa - pb
                })
                return <div className={gridCls}>{sorted.map(renderCard)}</div>
              }

              if (!checkInStarted) {
                const confirmed  = allRegs.filter(r => r.status === 'CONFIRMED')
                  .sort((a, b) => new Date(a.registeredAt).getTime() - new Date(b.registeredAt).getTime())
                const waitlisted = allRegs.filter(r => r.status === 'WAITLISTED')
                  .sort((a, b) => new Date(a.registeredAt).getTime() - new Date(b.registeredAt).getTime())
                return (
                  <div className="space-y-6">
                    <div>
                      <div className="flex items-center gap-2 mb-3">
                        <span className="text-[10px] font-black uppercase tracking-widest text-slate-300">Confirmados</span>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-500/10 text-slate-400">{confirmed.length}</span>
                      </div>
                      {confirmed.length > 0
                        ? <div className={gridCls}>{confirmed.map(renderCard)}</div>
                        : <p className="text-xs text-slate-500 py-4 text-center">Todavía no hay inscriptos confirmados.</p>
                      }
                    </div>
                    {waitlisted.length > 0 && (
                      <div>
                        <div className="flex items-center gap-2 mb-3">
                          <span className="text-[10px] font-black uppercase tracking-widest text-yellow-500/80">Lista de espera</span>
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-yellow-500/10 text-yellow-500/80">{waitlisted.length}</span>
                        </div>
                        <div className={`${gridCls} opacity-60`}>{waitlisted.map(renderCard)}</div>
                      </div>
                    )}
                  </div>
                )
              }

              // Check-in is open or closed — split into two sections
              const withCheckIn = allRegs
                .filter(r => r.checkedIn)
                .sort((a, b) => new Date(a.checkedInAt ?? 0).getTime() - new Date(b.checkedInAt ?? 0).getTime())
              const withoutCheckIn = allRegs
                .filter(r => !r.checkedIn)
                .sort((a, b) => new Date(a.registeredAt).getTime() - new Date(b.registeredAt).getTime())

              return (
                <div className="space-y-6">
                  {/* Section: con check-in */}
                  <div>
                    <div className="flex items-center gap-2 mb-3">
                      <span className="text-[10px] font-black uppercase tracking-widest text-green-400">✓ Check-in</span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-green-500/10 text-green-400">{withCheckIn.length}</span>
                    </div>
                    {withCheckIn.length > 0
                      ? <div className={gridCls}>{withCheckIn.map(renderCard)}</div>
                      : <p className="text-xs text-slate-400 py-4 text-center">Ningún jugador hizo check-in todavía.</p>
                    }
                  </div>

                  {/* Section: sin check-in */}
                  {withoutCheckIn.length > 0 && (
                    <div>
                      <div className="flex items-center gap-2 mb-3">
                        <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">✗ Sin check-in</span>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-500/10 text-slate-500">{withoutCheckIn.length}</span>
                      </div>
                      <div className={`${gridCls} opacity-50`}>{withoutCheckIn.map(renderCard)}</div>
                    </div>
                  )}
                </div>
              )
            })()}

            {/* ── "Buscando Team" section (PREMADE only, below participants) ── */}
            {activeTab === 'participants' && isPremade && (
              <div className="mt-8">
                {/* Divider */}
                <div className="flex items-center gap-3 mb-4">
                  <div className="flex-1 h-px bg-slate-800/60" />
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-black uppercase tracking-widest text-amber-400/80">Buscando Team</span>
                    {!isInterestLoading && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500/10 text-amber-400/80">
                        {interestedPlayers.length}
                      </span>
                    )}
                  </div>
                  <div className="flex-1 h-px bg-slate-800/60" />
                </div>

                <p className="text-[11px] text-slate-500 text-center mb-4">
                  Jugadores que buscan unirse a un equipo para este torneo. Visitá su perfil para coordinar.
                </p>

                {/* CTA for eligible logged-in users */}
                {user && !isRegistered && canRegister && isPremade && (
                  <div className="flex justify-center mb-5">
                    {isInterested ? (
                      <button
                        onClick={() => removeInterestMutation.mutate()}
                        disabled={removeInterestMutation.isPending}
                        className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500/10 border border-amber-500/30 text-amber-400 hover:bg-red-500/10 hover:border-red-500/30 hover:text-red-400 transition-colors disabled:opacity-50"
                      >
                        {removeInterestMutation.isPending ? '...' : '✓ Anotado — Salir de la lista'}
                      </button>
                    ) : (
                      <button
                        onClick={() => addInterestMutation.mutate()}
                        disabled={addInterestMutation.isPending}
                        className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500/10 border border-amber-500/30 text-amber-400 hover:bg-amber-500/20 hover:border-amber-500/50 transition-colors disabled:opacity-50"
                      >
                        {addInterestMutation.isPending ? '...' : '🔍 Anotarme como Buscando Team'}
                      </button>
                    )}
                  </div>
                )}

                {/* List */}
                {isInterestLoading ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                    {[0,1,2,3].map(i => (
                      <div key={i} className="animate-pulse rounded-xl border border-slate-800/40 bg-slate-900/15 p-3 h-24" />
                    ))}
                  </div>
                ) : interestedPlayers.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-6">
                    Nadie anotado todavía.
                    {user && !isRegistered && canRegister && ' ¡Sé el primero!'}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                    {interestedPlayers.map((entry: any) => {
                      const u = entry.user
                      const nick = u.faceitNickname || u.steamUsername || 'Jugador'
                      const avatar = u.faceitAvatar || u.steamAvatar || '/default-avatar.png'
                      const isMe = entry.userId === user?.id
                      return (
                        <UserPopover
                          key={entry.id}
                          steamId={u.steamId}
                          steamUsername={u.steamUsername}
                          steamAvatar={u.steamAvatar}
                        >
                          <div className={`group relative flex flex-col items-center gap-2 rounded-xl border p-3 cursor-pointer transition-colors ${
                            isMe
                              ? 'border-amber-500/40 bg-amber-500/5 hover:bg-amber-500/10'
                              : 'border-slate-800/40 bg-slate-900/15 hover:border-slate-700/60 hover:bg-slate-800/20'
                          }`}>
                            <img
                              src={avatar}
                              alt={nick}
                              className="w-10 h-10 rounded-full object-cover ring-1 ring-slate-700/50"
                              onError={e => { (e.target as HTMLImageElement).src = '/default-avatar.png' }}
                            />
                            <div className="text-center min-w-0 w-full">
                              <p className="text-[11px] font-semibold text-slate-200 truncate">{nick}</p>
                              <div className="flex items-center justify-center gap-1 mt-0.5 flex-wrap">
                                {u.faceitLevel && (
                                  <FaceitLevelBadge level={u.faceitLevel} elo={u.faceitElo} size="xs" />
                                )}
                                {u.primaryRole && (
                                  <span className={`text-[9px] font-bold uppercase px-1 py-0.5 rounded ${ROLE_COLORS[u.primaryRole as keyof typeof ROLE_COLORS] || 'bg-slate-700/40 text-slate-400'}`}>
                                    {u.primaryRole}
                                  </span>
                                )}
                              </div>
                              {u.kd && (
                                <p className="text-[9px] text-slate-500 mt-0.5">K/D {Number(u.kd).toFixed(2)}</p>
                              )}
                            </div>
                            {isMe && (
                              <span className="absolute top-1.5 right-1.5 text-[8px] font-bold text-amber-400/80">tú</span>
                            )}
                          </div>
                        </UserPopover>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ── Tab: Equipos ─────────────────────────────────────────── */}
            {activeTab === 'teams' && (() => {
              if (isTeamsLoading) {
                return (
                  <div className="space-y-4">
                    {[0,1,2,3].map(i => (
                      <div key={i} className="animate-pulse rounded-xl border border-slate-800/40 bg-slate-900/15 p-4 space-y-4">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-12 rounded-lg bg-slate-800/60" />
                          <div className="flex-1 space-y-2">
                            <div className="h-4 bg-slate-800/60 rounded w-36" />
                            <div className="h-2.5 bg-slate-800/40 rounded w-24" />
                          </div>
                        </div>
                        <div className="flex gap-3 flex-wrap">
                          {[0,1,2,3,4].map(j => (
                            <div key={j} className="w-24 h-28 rounded-xl bg-slate-800/40" />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )
              }

              if (teamsData.length === 0) {
                return <p className="text-sm text-slate-400 py-8 text-center">Todavía no hay equipos formados.</p>
              }

              // Prize per placement
              const isPaidT    = tournament.entryFee > 0
              const coins1st   = isPaidT ? Math.floor(tournament.prizePool * tournament.championPct / 100) : tournament.coinsWinner
              const coins2nd   = isPaidT ? Math.floor(tournament.prizePool * tournament.runnerUpPct / 100) : tournament.coinsRunnerUp

              // Player stats lookup by steamId
              const statsBySteam = new Map<string, typeof playerStats[0]>()
              for (const s of playerStats) {
                const sid = s.user?.steamId
                if (sid) statsBySteam.set(sid, s)
              }

              const sortedTeams = [...teamsData].sort((a, b) => {
                if (a.placement !== null && b.placement !== null) return a.placement - b.placement
                if (a.placement !== null) return -1
                if (b.placement !== null) return 1
                if (b.wins !== a.wins) return b.wins - a.wins
                return a.losses - b.losses
              })

// Placement badge — uses placementRange ("3-4", "5-8") when available
              const placementBadge = (p: number | null, range: string | null, teamNumber: number) => {
                const isRange  = range?.includes('-') ?? false
                const label    = range
                  ? isRange ? range : `${range}°`
                  : p !== null ? `${p}°` : `#${teamNumber}`
                const cfg =
                  p === 1 ? { color: '#f5d060', border: 'rgba(212,175,55,0.35)', bg: 'rgba(212,175,55,0.10)' }
                  : p === 2 ? { color: '#e2e8f0', border: 'rgba(148,163,184,0.35)', bg: 'rgba(148,163,184,0.08)' }
                  : p === 3 && !isRange ? { color: '#fb923c', border: 'rgba(249,115,22,0.30)', bg: 'rgba(249,115,22,0.08)' }
                  : p !== null ? { color: '#64748b', border: 'rgba(100,116,139,0.20)', bg: 'transparent' }
                  : { color: '#475569', border: 'rgba(71,85,105,0.15)', bg: 'transparent' }
                return (
                  <div className="shrink-0 flex items-center justify-center"
                    style={{ minWidth: 40, height: 40, borderRadius: 10, border: `1px solid ${cfg.border}`, background: cfg.bg, padding: '0 8px' }}>
                    <span className="text-xs font-black tabular-nums leading-none" style={{ color: cfg.color }}>{label}</span>
                  </div>
                )
              }

              return (
                <div className="space-y-4">
                  {sortedTeams.map(team => {
                    const membersSorted = [...team.members].sort((a: any, b: any) => {
                      if (a.isCaptain && !b.isCaptain) return -1
                      if (!a.isCaptain && b.isCaptain) return 1
                      return a.pickOrder - b.pickOrder
                    })
                    const prize = team.placement === 1 ? coins1st : team.placement === 2 ? coins2nd : 0
                    const placementBorder =
                      team.placement === 1 ? 'border-yellow-500/20'
                      : team.placement === 2 ? 'border-slate-500/20'
                      : (team.placement === 3 && !team.placementRange?.includes('-')) ? 'border-orange-500/15'
                      : 'border-slate-800/40'

                    return (
                      <div key={team.id} data-team-card className={`border bg-slate-900/20 overflow-hidden ${placementBorder}`} style={{ borderRadius: 12 }}>
                        {/* Team header — all layout via inline styles for html2canvas compatibility */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: '1px solid rgba(51,65,85,0.30)' }}>
                          {placementBadge(team.placement, team.placementRange ?? null, team.teamNumber)}
                          {team.avatar && (
                            <img src={team.avatar} alt={team.name ?? `Equipo ${team.teamNumber}`}
                              style={{ width: 36, height: 36, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }} />
                          )}
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <p className="truncate" style={{ fontSize: 13, fontWeight: 900, color: '#f1f5f9', textTransform: 'uppercase', letterSpacing: '0.05em', lineHeight: 1.2 }}>
                              {team.name ?? `Equipo ${team.teamNumber}`}
                            </p>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 2 }}>
                              <span style={{ fontSize: 11, color: 'rgba(74,222,128,0.8)', fontWeight: 600 }}>{team.wins}V</span>
                              <span style={{ fontSize: 10, color: '#334155' }}>·</span>
                              <span style={{ fontSize: 11, color: 'rgba(239,68,68,0.7)', fontWeight: 600 }}>{team.losses}D</span>
                            </div>
                          </div>
                          {/* Prize chip */}
                          {prize > 0 && isCompleted && (
                            <div style={{
                              flexShrink: 0,
                              padding: '4px 10px',
                              borderRadius: 9999,
                              background: team.placement === 1 ? 'rgba(212,175,55,0.10)' : 'rgba(148,163,184,0.08)',
                              border: team.placement === 1 ? '1px solid rgba(212,175,55,0.25)' : '1px solid rgba(148,163,184,0.20)',
                            }}>
                              <span style={{ fontSize: 11, fontWeight: 900, color: team.placement === 1 ? '#f5d060' : '#cbd5e1', fontVariantNumeric: 'tabular-nums' }}>
                                {prize.toLocaleString()} coins
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Members row — cards stretch to fill available space */}
                        <div className="flex gap-2 p-4">
                          {membersSorted.map((member: any) => {
                            const stat    = statsBySteam.get(member.steamId)
                            const level   = member.faceitLevel
                            const lColor  = level ? (CARD_LEVEL_COLORS[level] ?? null) : null
                            const [lr, lg, lb] = lColor ? hexToRgb(lColor) : [51, 65, 85]

                            return (
                              <Link
                                key={member.steamId ?? member.id}
                                to={`/profile/${member.steamId}`}
                                className="group flex flex-col items-center gap-2 p-3 rounded-xl transition-all duration-200 flex-1 min-w-0"
                                style={{
                                  background: lColor
                                    ? `linear-gradient(145deg, rgba(${lr},${lg},${lb},0.10) 0%, rgba(10,14,22,0.95) 60%)`
                                    : 'rgba(15,20,30,0.90)',
                                  border: lColor
                                    ? `1px solid rgba(${lr},${lg},${lb},0.22)`
                                    : '1px solid rgba(51,65,85,0.40)',
                                }}
                              >
                                {/* Avatar with glow */}
                                <div className="relative" style={{ width: 52, height: 52, flexShrink: 0 }}>
                                  {lColor && (
                                    <div className="absolute inset-0 rounded-full pointer-events-none"
                                      style={{ inset: '-8px', background: `radial-gradient(circle, rgba(${lr},${lg},${lb},0.22) 0%, transparent 65%)`, filter: 'blur(8px)' }} />
                                  )}
                                  <div className="absolute inset-0 rounded-full pointer-events-none"
                                    style={{ inset: '-2px', border: `1.5px solid rgba(${lr},${lg},${lb},${lColor ? '0.38' : '0.15'})`, borderRadius: '50%' }} />
                                  {member.steamAvatar ? (
                                    <img src={member.steamAvatar} alt={member.steamUsername}
                                      className="w-full h-full rounded-full object-cover relative z-10 transition-transform duration-200 group-hover:scale-105"
                                      style={{ border: `1.5px solid rgba(${lr},${lg},${lb},${lColor ? '0.45' : '0.15'})` }} />
                                  ) : (
                                    <div className="w-full h-full rounded-full bg-slate-800 flex items-center justify-center text-slate-300 font-black text-base relative z-10">
                                      {(member.steamUsername ?? '?').charAt(0).toUpperCase()}
                                    </div>
                                  )}
                                  {level && (
                                    <span className="absolute -bottom-1.5 -right-1.5 z-20">
                                      <FaceitLevelBadge level={level} size="xs" />
                                    </span>
                                  )}
                                </div>

                                {/* Name */}
                                <span className="text-[10px] font-semibold text-slate-400 group-hover:text-slate-100 transition-colors text-center leading-tight w-full truncate"
                                  title={member.faceitNickname ?? member.steamUsername}>
                                  {member.faceitNickname ?? member.steamUsername}
                                </span>

                                {/* Stats — all 4 in one row */}
                                {stat && (() => {
                                  const sc = (v: number, hi: number, lo: number) =>
                                    v >= hi ? 'rgba(52,211,153,0.90)' : v >= lo ? 'rgba(251,191,36,0.80)' : '#64748b'
                                  const avgK = stat.matchesPlayed > 0 ? stat.kills / stat.matchesPlayed : 0
                                  const LBL = 'text-[8px] font-bold uppercase tracking-wider text-slate-400'
                                  const NUM = 'text-[10px] font-black tabular-nums leading-none'
                                  const stats = [
                                    { val: Math.round(avgK).toString(), color: sc(avgK, 18, 13),          label: 'K'   },
                                    { val: stat.kd.toFixed(2),        color: sc(stat.kd, 1.30, 1.00),   label: 'KD'  },
                                    { val: stat.avgAdr.toFixed(0),    color: sc(stat.avgAdr, 90, 72),   label: 'ADR' },
                                    { val: `${stat.avgHs.toFixed(0)}%`, color: sc(stat.avgHs, 58, 42), label: 'HS'  },
                                  ]
                                  return (
                                    <div className="flex items-start justify-between w-full pt-0.5 gap-1">
                                      {stats.map(({ val, color, label }, i) => (
                                        <>
                                          {i > 0 && <div key={`div-${i}`} className="w-px self-stretch bg-slate-800/80 shrink-0" />}
                                          <div key={label} className="flex flex-col items-center gap-0.5 flex-1 min-w-0">
                                            <span className={NUM} style={{ color }}>{val}</span>
                                            <span className={LBL}>{label}</span>
                                          </div>
                                        </>
                                      ))}
                                    </div>
                                  )
                                })()}
                              </Link>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )
            })()}

            {/* ── Tab: Premios ─────────────────────────────────────────── */}
            {activeTab === 'rewards' && (
              <div className="space-y-3">

                {/* Real-money prize banner + amounts */}
                {tournament.useFixedPrizes && (
                  <>
                    <div className="relative overflow-hidden rounded-xl border border-green-500/25 bg-gradient-to-br from-green-950/50 via-green-900/10 to-transparent px-5 py-5">
                      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(74,222,128,0.07),transparent_60%)] pointer-events-none" />
                      <div className="relative flex items-center gap-4">
                        <span className="text-4xl leading-none shrink-0">💵</span>
                        <div>
                          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-green-600/70 mb-1">Premio en efectivo</p>
                          <p className="text-base font-bold text-green-200 leading-snug">El premio será entregado en dinero real</p>
                          <p className="text-xs text-slate-400 mt-1">No se acreditan coins. El organizador entrega el premio manualmente al finalizar.</p>
                        </div>
                      </div>
                    </div>

                    {/* ARS prize amounts — shown when configured */}
                    {tournament.coinsWinner > 0 && (
                      <div className="relative overflow-hidden rounded-xl border border-green-500/20 bg-gradient-to-br from-green-950/50 via-green-900/10 to-transparent px-5 py-5">
                        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(74,222,128,0.07),transparent_60%)] pointer-events-none" />
                        <div className="relative flex items-center justify-between gap-4">
                          <div>
                            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-green-600/70 mb-2">Premio 1° Lugar</p>
                            <div className="flex items-baseline gap-2">
                              <span className="text-4xl font-black text-green-300 tabular-nums leading-none drop-shadow-[0_0_16px_rgba(74,222,128,0.35)]">
                                ${tournament.coinsWinner.toLocaleString()}
                              </span>
                              <span className="text-sm font-semibold text-green-600/70">ARS 💵</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                    {(tournament.coinsRunnerUp ?? 0) > 0 && (
                      <div className="relative overflow-hidden rounded-xl border border-green-500/15 bg-gradient-to-br from-green-950/30 via-green-900/5 to-transparent px-5 py-5">
                        <div className="relative flex items-center justify-between gap-4">
                          <div>
                            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-green-700/70 mb-2">Premio 2° Lugar</p>
                            <div className="flex items-baseline gap-2">
                              <span className="text-3xl font-black text-green-400/70 tabular-nums leading-none">
                                ${(tournament.coinsRunnerUp ?? 0).toLocaleString()}
                              </span>
                              <span className="text-sm font-semibold text-green-700/60">ARS 💵</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                )}

                {/* 1st place — only for coin-based tournaments */}
                {!tournament.useFixedPrizes && (tournament.entryFee > 0 || tournament.coinsWinner > 0) && (
                  <div className="relative overflow-hidden rounded-xl border border-yellow-500/20 bg-gradient-to-br from-yellow-950/50 via-yellow-900/10 to-transparent px-5 py-5">
                    <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(234,179,8,0.07),transparent_60%)] pointer-events-none" />
                    <div className="relative flex items-center justify-between gap-4">
                      <div>
                        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-yellow-600/70 mb-2">
                          {tournament.entryFee > 0 ? 'Prize Pool Acumulado' : 'Premio 1° Lugar'}
                        </p>
                        <div className="flex items-baseline gap-2">
                          <span className="text-4xl font-black text-yellow-300 tabular-nums leading-none drop-shadow-[0_0_16px_rgba(234,179,8,0.4)]">
                            {(tournament.entryFee > 0 ? tournament.prizePool : tournament.coinsWinner).toLocaleString()}
                          </span>
                          <span className="text-sm font-semibold text-yellow-600/70 flex items-center gap-1">coins <FaCoins className="w-3.5 h-3.5" /></span>
                        </div>
                        {tournament.entryFee > 0 && (
                          <p className="text-[11px] text-slate-400 mt-1.5">
                            {tournament.confirmedCount} {isPremade ? `equipo${tournament.confirmedCount !== 1 ? 's' : ''}` : `jugador${tournament.confirmedCount !== 1 ? 'es' : ''}`} × {tournament.entryFee.toLocaleString()} coins
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Trophy showcase card */}
                {tournament.trophyImageUrl && (
                  <div className="relative overflow-hidden rounded-2xl border border-yellow-600/25 bg-gradient-to-br from-yellow-950/40 via-slate-900/60 to-slate-900/80">
                    <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(234,179,8,0.07),transparent_70%)] pointer-events-none" />
                    <div className="relative flex items-center gap-6 px-6 py-5">
                      <button
                        type="button"
                        onClick={() => setTrophyModalOpen(true)}
                        className="shrink-0 flex items-center justify-center group/trophy cursor-zoom-in"
                        title="Ver trofeo en detalle"
                      >
                        <img
                          src={tournament.trophyImageUrl}
                          alt="Trofeo del Campeón"
                          style={{ filter: 'drop-shadow(0 0 28px rgba(234,179,8,0.65))' }}
                          className="w-28 h-28 object-contain transition-transform duration-200 group-hover/trophy:scale-110"
                        />
                      </button>
                      <div className="flex-1 min-w-0 space-y-1.5">
                        <p className="text-[10px] font-black uppercase tracking-[0.22em] text-yellow-600/70">Trofeo del Campeón</p>
                        <p className="text-lg font-black text-yellow-200 leading-snug">{tournament.name}</p>
                        <p className="text-xs text-slate-400 leading-relaxed">
                          El equipo campeón recibirá este trofeo en su{' '}
                          <span className="text-yellow-300/80 font-semibold">Vitrina de Trofeos</span>{' '}
                          — una insignia permanente visible en su perfil público.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Trophy zoom modal */}
                {trophyModalOpen && tournament.trophyImageUrl && createPortal(
                  <div
                    className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
                    onClick={() => setTrophyModalOpen(false)}
                  >
                    <div
                      className="relative max-w-lg w-full flex flex-col items-center gap-4"
                      onClick={e => e.stopPropagation()}
                    >
                      <button
                        onClick={() => setTrophyModalOpen(false)}
                        className="absolute -top-2 -right-2 w-8 h-8 rounded-full bg-slate-700 hover:bg-slate-600 flex items-center justify-center text-slate-300 hover:text-white transition-colors z-10"
                      >✕</button>
                      <img
                        src={tournament.trophyImageUrl}
                        alt="Trofeo del Campeón"
                        style={{ filter: 'drop-shadow(0 0 60px rgba(234,179,8,0.8))' }}
                        className="w-full max-w-xs object-contain"
                      />
                      <p className="text-yellow-300/80 font-bold text-lg text-center">{tournament.name}</p>
                      <p className="text-slate-500 text-xs text-center">Trofeo del Campeón · Vitrina de Trofeos</p>
                    </div>
                  </div>,
                  document.body
                )}

                {/* 2nd place — only for coin-based tournaments */}
                {!tournament.useFixedPrizes && (() => {
                  const runnerUpCoins = tournament.entryFee === 0
                    ? tournament.coinsRunnerUp
                    : (tournament.runnerUpPct > 0 && tournament.prizePool > 0
                        ? Math.floor(tournament.prizePool * tournament.runnerUpPct / 100) : 0)
                  if (runnerUpCoins <= 0) return null
                  return (
                    <div className="relative overflow-hidden rounded-xl border border-slate-600/40 bg-slate-800/40 px-5 py-4">
                      <div className="relative">
                        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 mb-1.5">Premio 2° Lugar</p>
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-2xl font-black text-slate-100 tabular-nums leading-none">{runnerUpCoins.toLocaleString()}</span>
                          <span className="text-sm text-slate-400 flex items-center gap-1">coins <FaCoins className="w-3 h-3 text-slate-400/70" /></span>
                        </div>
                      </div>
                    </div>
                  )
                })()}

                {/* Prize placements (paid, coin-based) */}
                {!tournament.useFixedPrizes && tournament.entryFee > 0 && (
                  <div className="rounded-xl border border-slate-800/60 bg-slate-900/20 overflow-hidden">
                    <div className="px-4 py-2.5 border-b border-slate-800/50 flex items-center justify-between">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400">Distribución del pool</span>
                      <span className="text-[10px] text-slate-700">Crece con cada inscripto</span>
                    </div>
                    <div className="grid grid-cols-2 divide-x divide-slate-800/50">
                      <div className="px-4 py-3 flex items-center gap-3">
                        <span className="text-xl leading-none">🥇</span>
                        <div>
                          <p className="text-[10px] uppercase tracking-wider text-yellow-600/60 font-bold mb-0.5">Campeón</p>
                          <p className="text-base font-black text-yellow-300 tabular-nums leading-none">
                            {Math.floor(tournament.prizePool * tournament.championPct / 100).toLocaleString()}
                          </p>
                          <p className="text-[10px] text-yellow-700/50 mt-0.5">coins · {tournament.championPct}%</p>
                        </div>
                      </div>
                      <div className="px-4 py-3 flex items-center gap-3">
                        <span className="text-xl leading-none">🥈</span>
                        <div>
                          <p className="text-[10px] uppercase tracking-wider text-slate-400 font-bold mb-0.5">Subcampeón</p>
                          <p className="text-base font-black text-slate-100 tabular-nums leading-none">
                            {Math.floor(tournament.prizePool * tournament.runnerUpPct / 100).toLocaleString()}
                          </p>
                          <p className="text-[10px] text-slate-500 mt-0.5">coins · {tournament.runnerUpPct}%</p>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Prize split admin — only for coin-based paid tournaments */}
                {!tournament.useFixedPrizes && tournament.entryFee > 0 && canManage && (
                  <div className="rounded-lg border border-slate-800/40 bg-slate-900/10 overflow-hidden opacity-50 hover:opacity-80 transition-opacity">
                    <div className="px-3 py-2 border-b border-slate-800/30 flex items-center gap-2">
                      <span className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400">Distribución interna</span>
                      <span className="text-[9px] bg-slate-800/60 text-slate-400 px-1.5 py-0.5 rounded font-semibold">ADMIN</span>
                    </div>
                    <div className="grid grid-cols-4 divide-x divide-slate-800/30">
                      {[
                        { label: 'Campeón',     pct: tournament.championPct, color: 'text-yellow-500/60' },
                        { label: 'Subcampeón',  pct: tournament.runnerUpPct, color: 'text-slate-500' },
                        { label: 'Organizador', pct: tournament.creatorPct,  color: 'text-brand-500/60' },
                        { label: 'Plataforma',  pct: 100 - tournament.championPct - tournament.runnerUpPct - tournament.creatorPct, color: 'text-slate-500' },
                      ].map(row => (
                        <div key={row.label} className="px-2 py-2 text-center">
                          <p className={`text-sm font-black tabular-nums ${row.color}`}>{row.pct}%</p>
                          <p className="text-[9px] text-slate-500 mt-0.5 leading-tight">{row.label}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ── Tab: Reglas ──────────────────────────────────────────── */}
            {activeTab === 'rules' && (
              <div className="space-y-4">
                {tournament.description && (
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400 mb-3">Descripción</p>
                    <p className="text-sm text-slate-400 leading-relaxed whitespace-pre-wrap">{tournament.description}</p>
                  </div>
                )}
                {tournament.rules && (
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400 mb-3">Reglamento</p>
                    <p className="text-sm text-slate-400 leading-relaxed whitespace-pre-wrap">{tournament.rules}</p>
                  </div>
                )}
              </div>
            )}

            </div>{/* /pt-5 */}
            </div>{/* /overflow-hidden */}
            </div>{/* /grid collapse */}
          </div>
        )
      })()}

      {/* ── COMPLETED RESULTS ────────────────────────────────────────── */}
      <div className="space-y-5">

          {/* ── COMPLETED: Results showcase ───────────────────────────── */}
          {isCompleted && tournament.winners?.length > 0 && (() => {
            const isPaidT = tournament.entryFee > 0
            const coinsWinner   = isPaidT
              ? ((tournament as any).actualPrizeWinner ?? Math.floor(tournament.prizePool * tournament.championPct / 100))
              : tournament.coinsWinner
            const coinsRunnerUp = isPaidT
              ? ((tournament as any).actualPrizeRunnerUp ?? Math.floor(tournament.prizePool * tournament.runnerUpPct / 100))
              : tournament.coinsRunnerUp
            const winnersCount   = tournament.winners?.length  || 1
            const runnerUpCount  = tournament.runnerUp?.length || 1
            const coinsPerWinner   = coinsWinner   > 0 ? Math.floor(coinsWinner   / winnersCount)  : 0
            const coinsPerRunnerUp = coinsRunnerUp > 0 ? Math.floor(coinsRunnerUp / runnerUpCount) : 0

            // For PREMADE: find the registration to get team avatar + name
            const findReg = (players: any[]) =>
              (tournament.registrations ?? []).find((r: any) =>
                players?.some((p: any) => p.steamId === r.user?.steamId)
              )
            const winnerReg   = isPremade ? findReg(tournament.winners)  : null
            const runnerUpReg = isPremade ? findReg(tournament.runnerUp) : null

            // Ceremony stats — keyed by steamId for reliable lookup
            const cerWinnerPlayers:   any[] = ceremonyData?.winner?.players   ?? []
            const cerRunnerUpPlayers: any[] = ceremonyData?.runnerUp?.players ?? []
            const cerWinnerByPlayer   = new Map<string, any>(cerWinnerPlayers.map((p: any) => [p.steamId, p]))
            const cerRunnerUpByPlayer = new Map<string, any>(cerRunnerUpPlayers.map((p: any) => [p.steamId, p]))

            // ── MERGED CEREMONY BANNER ────────────────────────────────────
            const hasRunnerUp = (tournament.runnerUp?.length ?? 0) > 0
            const isChamp     = ceremonyView === 'champion'

            // Gold theme (champion) vs silver theme (runner-up)
            const acc = isChamp
              ? { r:'212,175,55', hi:'#f5d060', label:'#c9a227', dim:'rgba(212,175,55,0.48)', text:'rgba(253,230,138,0.88)' }
              : { r:'148,163,184', hi:'#e2e8f0', label:'#94a3b8', dim:'rgba(148,163,184,0.55)', text:'rgba(226,232,240,0.80)' }

            const bgStyle = isChamp
              ? { border:`1px solid rgba(212,175,55,0.28)`, background:'linear-gradient(160deg, #1c1200 0%, #100c00 30%, #080600 65%, #030200 100%)' }
              : { border:`1px solid rgba(71,85,105,0.30)`,  background:'linear-gradient(135deg, #0c0f14 0%, #080b0f 70%, #050608 100%)' }

            const abbrPhase = (s: string) =>
              /grupo|group/i.test(s) ? 'Grupos'
              : /cuarto|quarter/i.test(s) ? 'Cuartos'
              : /semi/i.test(s) ? 'Semifinal'
              : /final/i.test(s) ? 'Final'
              : s

            // Active player set.
            // PREMADE: ceremony endpoint returns all 5 players via faceitId-based filtering.
            //   Map ceremony fields → banner shape: nickname→steamUsername, avatar→steamAvatar.
            //   Fall back to registered players (captain only) while ceremony data loads.
            // DRAFT/SOLO: use tournament.winners / tournament.runnerUp (already in banner shape).
            const cerActivePlayers = isChamp ? cerWinnerPlayers : cerRunnerUpPlayers
            const activePlayers: any[] = isPremade && cerActivePlayers.length > 0
              ? cerActivePlayers.map((m: any) => ({
                  steamId:       m.steamId   ?? null,
                  steamUsername: m.nickname  ?? '?',
                  steamAvatar:   m.avatar    ?? null,
                  faceitLevel:   m.faceitLevel ?? null,
                }))
              : isChamp ? tournament.winners : (tournament.runnerUp ?? [])
            const activeByPlayer        = isChamp ? cerWinnerByPlayer : cerRunnerUpByPlayer
            const selectedId            = isChamp ? selectedWinnerId  : selectedRunnerUpId
            const setSelectedId         = isChamp ? setSelectedWinnerId : setSelectedRunnerUpId
            const coinsActive           = isChamp ? coinsWinner : coinsRunnerUp
            const coinsPerActive        = isChamp ? coinsPerWinner : coinsPerRunnerUp
            const activeCount           = isChamp ? winnersCount   : runnerUpCount

            const teamName   = isChamp
              ? (ceremonyData?.winner?.name   ?? winnerReg?.faceitTeamName   ?? null)
              : (ceremonyData?.runnerUp?.name ?? runnerUpReg?.faceitTeamName ?? null)
            const teamAvatar = isChamp
              ? (ceremonyData?.winner?.avatar   ?? winnerReg?.faceitTeamAvatar   ?? null)
              : (ceremonyData?.runnerUp?.avatar ?? runnerUpReg?.faceitTeamAvatar ?? null)

            // null = team view (default); set to steamId = player spotlight
            const selPlayer = selectedId ? (activePlayers.find((p: any) => p.steamId === selectedId) ?? null) : null
            const selStats  = selPlayer?.steamId ? (activeByPlayer.get(selPlayer.steamId) ?? null) : null
            const hasStats  = selStats?.kills != null
            const togglePlayer = (steamId: string) => setSelectedId((prev: string | null) => prev === steamId ? null : steamId)

            // MVP IDs — highest K/D in ceremony stats
            const mvpFromPlayers = (list: any[]) => {
              let best: { id: string; kd: number } | null = null
              for (const p of list) {
                const kd = parseFloat(String(p.kd ?? 0))
                if (!best || kd > best.kd) best = { id: p.steamId, kd }
              }
              return best?.kd && best.kd > 0 ? best.id : null
            }

            return (
              <Fragment>
              <div className="space-y-3">

              {/* ── View toggle — premium segmented control ── */}
              {hasRunnerUp && (
                <div className="flex flex-col items-center gap-2">
                  <span className="text-[8px] font-black uppercase tracking-[0.30em]"
                    style={{ color:'rgba(255,255,255,0.18)' }}>
                    Resultado Final
                  </span>
                  <div className="relative flex items-center rounded-xl p-1"
                    style={{ background:'rgba(0,0,0,0.45)', border:'1px solid rgba(255,255,255,0.07)', backdropFilter:'blur(10px)' }}>

                    {/* Sliding active pill */}
                    <div className="absolute top-1 bottom-1 rounded-lg pointer-events-none transition-all duration-300 ease-out"
                      style={{
                        width:'calc(50% - 4px)',
                        left: isChamp ? 4 : 'calc(50%)',
                        background: isChamp ? 'rgba(212,175,55,0.14)' : 'rgba(71,85,105,0.28)',
                        border: isChamp ? '1px solid rgba(212,175,55,0.28)' : '1px solid rgba(100,116,139,0.40)',
                        boxShadow: isChamp ? '0 0 16px rgba(212,175,55,0.18), inset 0 1px 0 rgba(212,175,55,0.12)' : '0 0 10px rgba(71,85,105,0.18), inset 0 1px 0 rgba(148,163,184,0.08)',
                      }} />

                    {/* Champion option */}
                    <button onClick={() => setCeremonyView('champion')}
                      className="relative z-10 flex flex-col items-center gap-0.5 px-7 py-2.5 transition-all duration-250 rounded-lg">
                      <span className="text-[8px] font-black uppercase tracking-[0.22em] transition-colors duration-250"
                        style={{ color: isChamp ? 'rgba(212,175,55,0.65)' : 'rgba(255,255,255,0.20)' }}>
                        1er Lugar
                      </span>
                      <span className="text-[13px] font-black leading-none transition-all duration-250"
                        style={{ color: isChamp ? '#f5d060' : 'rgba(255,255,255,0.25)', textShadow: isChamp ? '0 0 20px rgba(212,175,55,0.60)' : 'none', letterSpacing:'-0.01em' }}>
                        Campeón
                      </span>
                    </button>

                    {/* Runner-up option */}
                    <button onClick={() => setCeremonyView('runnerUp')}
                      className="relative z-10 flex flex-col items-center gap-0.5 px-7 py-2.5 transition-all duration-250 rounded-lg">
                      <span className="text-[8px] font-black uppercase tracking-[0.22em] transition-colors duration-250"
                        style={{ color: !isChamp ? 'rgba(148,163,184,0.65)' : 'rgba(255,255,255,0.20)' }}>
                        2do Lugar
                      </span>
                      <span className="text-[13px] font-black leading-none transition-all duration-250"
                        style={{ color: !isChamp ? '#e2e8f0' : 'rgba(255,255,255,0.25)', textShadow: !isChamp ? '0 0 20px rgba(148,163,184,0.45)' : 'none', letterSpacing:'-0.01em' }}>
                        Subcampeón
                      </span>
                    </button>

                  </div>
                </div>
              )}

              <div className="relative overflow-hidden rounded-2xl transition-all duration-500" style={bgStyle}>

                {/* ── Atmosphere layer ── */}
                <div className="absolute inset-0 pointer-events-none select-none">
                  {isChamp ? (
                    <>
                      <div style={{ position:'absolute', inset:0, background:`radial-gradient(ellipse 70% 80% at 90% 30%, rgba(${acc.r},0.16) 0%, transparent 60%)` }} />
                      <div style={{ position:'absolute', inset:0, background:`radial-gradient(ellipse 40% 60% at 5% 70%, rgba(180,120,0,0.09) 0%, transparent 55%)` }} />
                      <div style={{ position:'absolute', inset:0, background:'radial-gradient(ellipse 60% 55% at 50% 48%, transparent 40%, rgba(0,0,0,0.45) 100%)' }} />
                    </>
                  ) : (
                    <>
                      <div style={{ position:'absolute', inset:0, background:`radial-gradient(ellipse 65% 70% at 85% 25%, rgba(${acc.r},0.09) 0%, transparent 58%)` }} />
                      <div style={{ position:'absolute', inset:0, background:'radial-gradient(ellipse 60% 55% at 50% 48%, transparent 40%, rgba(0,0,0,0.5) 100%)' }} />
                    </>
                  )}
                  {/* Top accent line */}
                  <div style={{ position:'absolute', top:0, left:0, right:0, height:isChamp ? '2px' : '1px', background:`linear-gradient(90deg, transparent 0%, rgba(${acc.r},${isChamp ? '0.4' : '0.25'}) 30%, rgba(${acc.r},${isChamp ? '0.8' : '0.45'}) 55%, rgba(${acc.r},${isChamp ? '0.4' : '0.25'}) 75%, transparent 100%)` }} />
                  {/* Noise */}
                  <div className="absolute inset-0 opacity-[0.03]"
                    style={{ backgroundImage:'url("data:image/svg+xml,%3Csvg viewBox=\'0 0 200 200\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cfilter id=\'n\'%3E%3CfeTurbulence type=\'fractalNoise\' baseFrequency=\'0.85\' numOctaves=\'4\' stitchTiles=\'stitch\'/%3E%3C/filter%3E%3Crect width=\'100%25\' height=\'100%25\' filter=\'url(%23n)\'/%3E%3C/svg%3E")', backgroundSize:'140px' }} />
                </div>

                {/* ── Header — spotlight view only ── */}
                {selPlayer !== null && (
                  <div className="relative px-5 pt-3.5 pb-3 flex items-center gap-3" style={{ borderBottom:`1px solid rgba(${acc.r},0.10)` }}>
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {teamAvatar && <img src={teamAvatar} className="w-5 h-5 rounded object-cover shrink-0" style={{ opacity: isChamp ? 0.75 : 0.55 }} alt="" />}
                      {teamName && <span className="text-sm font-bold truncate uppercase" style={{ color: acc.text }}>{teamName}</span>}
                    </div>
                    <div className="flex flex-col items-center shrink-0">
                      <span className="text-[11px] font-black uppercase tracking-[0.32em]" style={{ color: acc.label }}>
                        {isChamp ? 'Campeón' : 'Subcampeón'}
                      </span>
                    </div>
                    <div className="flex items-center flex-1 justify-end">
                      {isChamp && ceremonyData?.championPath?.length > 0 && (
                        <button
                          onClick={() => setShowChampionPath(true)}
                          className="shrink-0 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.18em] px-2.5 py-1 rounded-md transition-all"
                          style={{ color:`rgba(${acc.r},0.60)`, background:`rgba(${acc.r},0.07)`, border:`1px solid rgba(${acc.r},0.18)` }}
                          onMouseEnter={e => { (e.currentTarget as HTMLElement).style.color=`rgba(${acc.r},0.90)`; (e.currentTarget as HTMLElement).style.background=`rgba(${acc.r},0.13)` }}
                          onMouseLeave={e => { (e.currentTarget as HTMLElement).style.color=`rgba(${acc.r},0.60)`; (e.currentTarget as HTMLElement).style.background=`rgba(${acc.r},0.07)` }}
                        >
                          Camino al Título
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* ── Banner body — team view / spotlight ── */}
                {(() => {
                  // MVP — player with highest K/D in loaded ceremony stats
                  const mvpId = (() => {
                    let best: { id: string; kd: number } | null = null
                    for (const [id, st] of (activeByPlayer as Map<string,any>).entries()) {
                      const kd = parseFloat(String(st?.kd ?? 0))
                      if (!best || kd > best.kd) best = { id, kd }
                    }
                    return best?.kd && best.kd > 0 ? best.id : null
                  })()

                  // ── Right column: trophy + coins (shared between team/spotlight) ──
                  const RightCol = ({ compact = false }: { compact?: boolean }) => (
                    <div className={`shrink-0 flex flex-col items-center justify-center gap-3 px-5 py-5 border-t md:border-t-0 md:border-l ${compact ? 'w-full md:w-44 lg:w-52' : 'w-full md:w-52 lg:w-64'}`}
                      style={{ borderColor:`rgba(${acc.r},0.08)` }}>

                      {/* Trophy */}
                      {tournament.trophyImageUrl && (
                        <div className="relative flex items-center justify-center">
                          <div className="absolute pointer-events-none"
                            style={{ inset:'-28px', background:`radial-gradient(ellipse 80% 75% at 50% 46%, rgba(${acc.r},${isChamp ? '0.13' : '0.07'}) 0%, transparent 68%)` }} />
                          <div className="absolute bottom-0 left-0 right-0 pointer-events-none"
                            style={{ height:'48%', background:`radial-gradient(ellipse 95% 65% at 50% 100%, rgba(${acc.r},${isChamp ? '0.18' : '0.10'}) 0%, transparent 72%)`, filter:'blur(16px)' }} />
                          <div className="absolute bottom-0 left-1/2 -translate-x-1/2 pointer-events-none"
                            style={{ width:'65%', height:'20px', background:`radial-gradient(ellipse at center, rgba(${acc.r},${isChamp ? '0.22' : '0.12'}) 0%, transparent 70%)`, filter:'blur(10px)' }} />
                          <a href={tournament.trophyImageUrl} target="_blank" rel="noopener noreferrer" className="relative z-10">
                            <img src={tournament.trophyImageUrl} alt=""
                              className={`${compact ? 'w-20 lg:w-28' : 'w-28 lg:w-40'} h-auto object-contain transition-all duration-500`}
                              style={{
                                opacity: isChamp ? 1 : 0.55,
                                filter: isChamp
                                  ? ['drop-shadow(0 0 55px rgba(180,130,0,0.70))','drop-shadow(0 0 25px rgba(150,100,0,0.60))','drop-shadow(0 0 6px rgba(220,180,80,0.35))','drop-shadow(0 8px 16px rgba(0,0,0,0.95))'].join(' ')
                                  : ['drop-shadow(0 0 30px rgba(71,85,105,0.45))','drop-shadow(0 0 12px rgba(100,116,139,0.30))','drop-shadow(0 8px 16px rgba(0,0,0,0.95))'].join(' '),
                              }} />
                          </a>
                        </div>
                      )}

                      {/* Coins prize */}
                      {coinsActive > 0 && (
                        <div className="flex flex-col items-center gap-1">
                          <span className="text-[8px] font-black uppercase tracking-[0.28em] text-center leading-snug"
                            style={{ color:`rgba(${acc.r},0.50)` }}>
                            {isChamp ? 'Premio del Campeón' : 'Premio del Subcampeón'}
                          </span>
                          <div className="flex items-center gap-1.5 mt-1">
                            <FaCoins className="w-4 h-4 shrink-0"
                              style={{ color:`rgba(${acc.r},0.68)`, filter:`drop-shadow(0 0 7px rgba(${acc.r},0.60))` }} />
                            <span className="font-black tabular-nums leading-none"
                              style={{
                                fontSize: compact ? 'clamp(1.4rem,2.5vw,1.9rem)' : 'clamp(1.6rem,3vw,2.2rem)',
                                color: acc.hi,
                                textShadow:`0 0 40px rgba(${acc.r},${isChamp ? '0.75' : '0.40'}), 0 0 18px rgba(${acc.r},${isChamp ? '0.50' : '0.25'}), 0 2px 0 rgba(0,0,0,0.85)`,
                                letterSpacing:'-0.03em',
                              }}>
                              {coinsActive.toLocaleString()}
                            </span>
                            <span className="text-[11px] font-bold self-end mb-0.5" style={{ color:`rgba(${acc.r},0.38)` }}>coins</span>
                          </div>
                          {activeCount > 1 && coinsPerActive > 0 && (
                            <span className="text-[9px] font-semibold text-center leading-snug mt-0.5"
                              style={{ color:`rgba(${acc.r},0.32)` }}>
                              {coinsPerActive.toLocaleString()} por jugador · {activeCount} jugadores
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )

                  return (

                  selPlayer === null ? (
                    /* ══ TEAM VIEW — cinematic roster card ══ */
                    <div className="relative flex flex-col md:flex-row items-stretch">

                        {/* CENTER — title + team name + player lineup */}
                        <div className="flex-1 flex flex-col items-center justify-center px-4 py-5 gap-0">

                          {/* Campeón / Subcampeón label */}
                          <span className="text-[11px] font-black uppercase tracking-[0.40em] mb-2" style={{ color: acc.label }}>
                            {isChamp ? 'Campeón' : 'Subcampeón'}
                          </span>

                          {/* Team name — large */}
                          {teamName ? (
                            <div className="flex items-center gap-2 mb-5">
                              {teamAvatar && <img src={teamAvatar} className="w-6 h-6 rounded object-cover opacity-70 shrink-0" alt="" />}
                              <span className="text-3xl font-black tracking-tight leading-none uppercase" style={{ color: acc.text }}>
                                {teamName}
                              </span>
                            </div>
                          ) : <div className="mb-5" />}

                          {/* Player row — smaller avatars on mobile */}
                          <div className="flex items-end justify-center gap-2 sm:gap-4 md:gap-5 flex-wrap">
                            {activePlayers.map((p: any) => {
                              const isMVP = mvpId === p.steamId
                              return (
                                <button key={p.steamId} onClick={() => togglePlayer(p.steamId)}
                                  className="flex flex-col items-center gap-0 group outline-none">

                                  {/* MVP badge */}
                                  <div className="h-5 flex items-center justify-center mb-1">
                                    {isMVP && (
                                      <span className="flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[8px] font-black uppercase tracking-[0.18em]"
                                        style={{ background:`rgba(${acc.r},0.14)`, border:`1px solid rgba(${acc.r},0.28)`, color: acc.hi }}>
                                        ★ MVP
                                      </span>
                                    )}
                                  </div>

                                  {/* Avatar — 68px mobile, 88px md+ */}
                                  <div className="relative" style={{ width:'clamp(68px,10vw,88px)', height:'clamp(68px,10vw,88px)' }}>
                                    <div className="absolute rounded-full pointer-events-none transition-opacity duration-300"
                                      style={{ inset:'-20px', background:`radial-gradient(circle, rgba(${acc.r},${isMVP ? '0.30' : '0.18'}) 0%, transparent 62%)`, filter:'blur(16px)', opacity: isMVP ? 0.85 : 0.55 }} />
                                    <div className="absolute rounded-full pointer-events-none transition-all duration-300 group-hover:scale-110"
                                      style={{ inset:'-4px', border:`1px solid rgba(${acc.r},${isMVP ? '0.40' : '0.20'})`, borderRadius:'50%' }} />
                                    {isMVP && (
                                      <div className="absolute rounded-full pointer-events-none"
                                        style={{ inset:'-8px', border:`1px solid rgba(${acc.r},0.14)`, borderRadius:'50%' }} />
                                    )}
                                    {p.steamAvatar
                                      ? <img src={p.steamAvatar} alt=""
                                          className="absolute inset-0 w-full h-full rounded-full object-cover transition-all duration-300 group-hover:scale-105 group-hover:brightness-110"
                                          style={{ border:`2px solid rgba(${acc.r},${isMVP ? '0.70' : '0.45'})` }} />
                                      : <div className="absolute inset-0 rounded-full flex items-center justify-center text-2xl font-black"
                                          style={{ background:`rgba(${acc.r},0.12)`, color: acc.hi, border:`2px solid rgba(${acc.r},0.45)` }}>
                                          {(p.steamUsername ?? '?').slice(0,1).toUpperCase()}
                                        </div>
                                    }
                                    {p.faceitLevel && (
                                      <span className="absolute -bottom-1 -right-1 z-20">
                                        <FaceitLevelBadge level={p.faceitLevel} size="sm" />
                                      </span>
                                    )}
                                  </div>

                                  {/* Floor glow */}
                                  <div className="w-12 h-2 mt-1 pointer-events-none"
                                    style={{ background:`radial-gradient(ellipse at center, rgba(${acc.r},${isMVP ? '0.45' : '0.28'}) 0%, transparent 70%)`, filter:'blur(4px)', opacity: isMVP ? 1 : 0.65 }} />

                                  {/* Name — bigger */}
                                  <span className="mt-2 text-[13px] font-bold truncate leading-none transition-colors duration-200 group-hover:text-white"
                                    style={{ maxWidth:88, color: isMVP ? acc.hi : 'rgba(255,255,255,0.70)', textShadow: isMVP ? `0 0 10px rgba(${acc.r},0.30)` : 'none' }}>
                                    {p.steamUsername}
                                  </span>
                                </button>
                              )
                            })}
                          </div>
                        </div>

                        {/* RIGHT — trophy + coins */}
                        <RightCol />
                      </div>
                  ) : (
                    /* ══ PLAYER SPOTLIGHT — after selecting a player ══ */
                    <div className="relative flex flex-col sm:flex-row items-stretch min-h-[220px]">

                      {/* LEFT — compact player list */}
                      <div className="shrink-0 w-full sm:w-36 md:w-40 flex flex-col gap-1.5 p-3 border-b sm:border-b-0 sm:border-r" style={{ borderColor:`rgba(${acc.r},0.08)` }}>
                        {activePlayers.map((p: any) => (
                          <ResultPlayerCard
                            key={p.steamId}
                            p={{ nickname: p.steamUsername, avatar: p.steamAvatar, faceitLevel: p.faceitLevel, coinsPerPlayer: coinsPerActive }}
                            isGold={isChamp}
                            selected={p.steamId === selPlayer?.steamId}
                            onClick={() => togglePlayer(p.steamId)}
                          />
                        ))}
                      </div>

                      {/* CENTER — player spotlight */}
                      <div className="flex-1 min-w-0 flex flex-col items-center justify-center gap-3 px-4 py-5 relative">
                        <div className="absolute bottom-0 left-1/4 right-1/4 h-24 pointer-events-none"
                          style={{ background:`radial-gradient(ellipse at bottom, rgba(${acc.r},0.07) 0%, transparent 70%)` }} />

                        <>
                          <UserPopover steamId={selPlayer.steamId} steamUsername={selPlayer.steamUsername} steamAvatar={selPlayer.steamAvatar}>
                            <div className="relative flex items-center justify-center" style={{ width:96, height:96 }}>
                              <div className="absolute rounded-full pointer-events-none"
                                style={{ inset:'-18px', background:`radial-gradient(circle, rgba(${acc.r},${isChamp ? '0.18' : '0.12'}) 0%, transparent 68%)`, filter:'blur(8px)' }} />
                              <div className="absolute rounded-full pointer-events-none"
                                style={{ inset:'-5px', border:`1px solid rgba(${acc.r},${isChamp ? '0.22' : '0.16'})` }} />
                              {selPlayer.steamAvatar
                                ? <img src={selPlayer.steamAvatar} alt=""
                                    className="w-24 h-24 rounded-full object-cover relative z-10"
                                    style={{ border:`2px solid rgba(${acc.r},${isChamp ? '0.55' : '0.35'})` }} />
                                : <div className="w-24 h-24 rounded-full flex items-center justify-center text-3xl font-black relative z-10"
                                    style={{ background:`rgba(${acc.r},0.10)`, color: acc.hi, border:`2px solid rgba(${acc.r},0.35)` }}>
                                    {(selPlayer.steamUsername ?? '?').slice(0,1).toUpperCase()}
                                  </div>
                              }
                              {selPlayer.faceitLevel && (
                                <span className="absolute -bottom-1 -right-1 z-20">
                                  <FaceitLevelBadge level={selPlayer.faceitLevel} size="sm" />
                                </span>
                              )}
                            </div>
                          </UserPopover>

                          <UserPopover steamId={selPlayer.steamId} steamUsername={selPlayer.steamUsername} steamAvatar={selPlayer.steamAvatar}>
                            <p className="text-base font-black tracking-tight leading-none hover:opacity-80 transition-opacity"
                              style={{ color: acc.hi, textShadow:`0 0 18px rgba(${acc.r},0.35)` }}>
                              {selPlayer.steamUsername}
                            </p>
                          </UserPopover>

                          {hasStats ? (
                            <div className="w-full grid grid-cols-4 rounded-xl overflow-hidden"
                              style={{ border:`1px solid rgba(${acc.r},0.10)` }}>
                              {([
                                { label:'KILLS', value: selStats.kills,           accent:true  },
                                { label:'K/D',   value: selStats.kd,              accent:true  },
                                { label:'HS%',   value:`${selStats.avgHs ?? 0}%`, accent:false },
                                { label:'ADR',   value: selStats.avgAdr ?? 0,     accent:false },
                              ] as { label:string; value:string|number; accent:boolean }[]).map((s, i) => (
                                <div key={s.label}
                                  className="flex flex-col items-center py-3 px-1"
                                  style={{
                                    background: s.accent ? `rgba(${acc.r},0.07)` : 'rgba(0,0,0,0.25)',
                                    borderLeft: i > 0 ? `1px solid rgba(${acc.r},0.07)` : 'none',
                                  }}>
                                  <span className="text-[1.6rem] font-black tabular-nums leading-none"
                                    style={{ color: s.accent ? acc.hi : '#c0cdd9', textShadow: s.accent ? `0 0 18px rgba(${acc.r},0.45)` : 'none' }}>
                                    {s.value}
                                  </span>
                                  <div className="w-5 h-px my-1.5" style={{ background: s.accent ? `rgba(${acc.r},0.45)` : 'rgba(255,255,255,0.08)' }} />
                                  <span className="text-[8px] font-bold uppercase tracking-[0.22em] text-slate-400">{s.label}</span>
                                </div>
                              ))}
                            </div>
                          ) : isCeremonyLoading ? (
                            <div className="w-full grid grid-cols-4 gap-1 rounded-xl overflow-hidden"
                              style={{ border:`1px solid rgba(${acc.r},0.07)` }}>
                              {[0,1,2,3].map(i => (
                                <div key={i} className="flex flex-col items-center gap-1.5 py-3 px-1 animate-pulse"
                                  style={{ background: i < 2 ? `rgba(${acc.r},0.05)` : 'rgba(0,0,0,0.20)', borderLeft: i > 0 ? `1px solid rgba(${acc.r},0.05)` : 'none' }}>
                                  <div className="w-8 h-6 rounded" style={{ background:`rgba(${acc.r},0.10)` }} />
                                  <div className="w-5 h-1.5 rounded" style={{ background:`rgba(${acc.r},0.06)` }} />
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-[11px] text-slate-400">Sin estadísticas importadas</p>
                          )}
                        </>
                      </div>

                      {/* RIGHT — trophy + coins (compact) */}
                      <RightCol compact />
                    </div>
                  )
                  )
                })()}

                {/* ── Bottom — champion path (horizontal strip, scrollable) ── */}
                {isChamp && (isCeremonyLoading || (ceremonyData?.championPath?.length ?? 0) > 0) && (
                  <div className="relative" style={{ borderTop:`1px solid rgba(${acc.r},0.08)` }}>
                    {/* Subtle top glow line */}
                    <div className="absolute top-0 left-[12%] right-[12%] h-px pointer-events-none"
                      style={{ background:`linear-gradient(90deg, transparent, rgba(${acc.r},0.22) 50%, transparent)` }} />

                    <div className="px-5 pt-3 pb-4">
                      {/* Section label */}
                      <p className="text-[8px] font-black uppercase tracking-[0.38em] mb-3 text-center"
                        style={{ color:`rgba(${acc.r},0.38)` }}>
                        Camino al Título
                      </p>

                      {/* Chips row — scrollable */}
                      <div className="overflow-x-auto bracket-scroll">
                        <div className="flex items-stretch gap-2" style={{ width:'max-content', margin:'0 auto' }}>

                        {/* Skeleton while loading */}
                        {isCeremonyLoading ? (
                          [0,1,2,3].map(i => (
                            <Fragment key={i}>
                              <div className="rounded-xl animate-pulse shrink-0"
                                style={{ width:152, height:80, background:`rgba(${acc.r},0.06)`, border:`1px solid rgba(${acc.r},0.08)` }}>
                                <div className="h-full flex flex-col items-center justify-center gap-2 px-3">
                                  <div className="h-2 w-14 rounded-full" style={{ background:`rgba(${acc.r},0.12)` }} />
                                  <div className="h-3 w-24 rounded-full" style={{ background:'rgba(255,255,255,0.06)' }} />
                                  <div className="h-2.5 w-16 rounded-full" style={{ background:'rgba(255,255,255,0.04)' }} />
                                </div>
                              </div>
                              {i < 3 && (
                                <div className="flex items-center">
                                  <FaChevronRight className="w-3 h-3 shrink-0 opacity-15" style={{ color:'rgba(255,255,255,0.15)' }} />
                                </div>
                              )}
                            </Fragment>
                          ))
                        ) : (ceremonyData.championPath as any[]).map((step: any, i: number, arr: any[]) => {
                          const isFinal   = i === arr.length - 1
                          const mapScores = step.score ? (step.score as string).split(' · ') : []
                          const faceitUrl = step.faceitMatchId
                            ? `https://www.faceit.com/en/cs2/room/${step.faceitMatchId}`
                            : null

                          /* External link icon */
                          const ExternalIcon = () => (
                            <svg className="w-2.5 h-2.5 shrink-0 opacity-40 group-hover:opacity-80 transition-opacity"
                              viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
                              strokeLinecap="round" strokeLinejoin="round">
                              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
                              <polyline points="15 3 21 3 21 9"/>
                              <line x1="10" y1="14" x2="21" y2="3"/>
                            </svg>
                          )

                          const chipStyle = {
                            width: 152,
                            minHeight: 80,
                            background: isFinal ? `rgba(${acc.r},0.10)` : 'rgba(255,255,255,0.03)',
                            border: isFinal ? `1px solid rgba(${acc.r},0.24)` : '1px solid rgba(255,255,255,0.07)',
                          }
                          const chipClass = 'group flex flex-col items-center justify-center gap-1 px-3 py-2.5 rounded-xl transition-all duration-200 overflow-hidden'

                          const chipContent = (
                            <>
                              {/* Phase + link icon */}
                              <div className="flex items-center gap-1.5">
                                <span className="text-[9px] font-black uppercase tracking-[0.20em] leading-none"
                                  style={{ color: isFinal ? `rgba(${acc.r},0.90)` : 'rgba(255,255,255,0.32)' }}>
                                  {abbrPhase(step.phase)}
                                </span>
                                {faceitUrl && (
                                  <span style={{ color: isFinal ? `rgba(${acc.r},0.55)` : 'rgba(255,255,255,0.22)' }}>
                                    <ExternalIcon />
                                  </span>
                                )}
                              </div>

                              {/* Opponent — prominent */}
                              {step.opponent && (
                                <span className="text-[12px] font-bold leading-tight text-center w-full truncate"
                                  style={{ color: isFinal ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.60)' }}
                                  title={`vs ${step.opponent}`}>
                                  vs {step.opponent}
                                </span>
                              )}

                              {/* Scores — bigger, glow on final */}
                              {mapScores.length > 0 && (
                                <span className="text-[13px] font-black tabular-nums leading-none"
                                  style={{
                                    color: isFinal ? acc.hi : 'rgba(255,255,255,0.50)',
                                    textShadow: isFinal ? `0 0 18px rgba(${acc.r},0.70), 0 0 8px rgba(${acc.r},0.40)` : 'none',
                                    letterSpacing: '-0.02em',
                                  }}>
                                  {mapScores.join(' · ')}
                                </span>
                              )}
                            </>
                          )

                          return (
                            <Fragment key={i}>
                              {faceitUrl ? (
                                <a href={faceitUrl} target="_blank" rel="noopener noreferrer"
                                  className={chipClass} style={chipStyle}
                                  onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = isFinal ? `rgba(${acc.r},0.18)` : 'rgba(255,255,255,0.07)' }}
                                  onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = isFinal ? `rgba(${acc.r},0.10)` : 'rgba(255,255,255,0.03)' }}>
                                  {chipContent}
                                </a>
                              ) : (
                                <div className={chipClass} style={chipStyle}>{chipContent}</div>
                              )}
                              {i < arr.length - 1 && (
                                <div className="flex items-center self-stretch">
                                  <FaChevronRight className="w-3 h-3 shrink-0" style={{ color:'rgba(255,255,255,0.18)' }} />
                                </div>
                              )}
                            </Fragment>
                          )
                        })}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

              </div>

              </div>
              </Fragment>
            )
          })()}

      </div>

      {/* Admin/organizer panel */}
      {canManage && (
        <AdminPanel tournamentId={id!} tournament={tournament} isGlobalAdmin={!!user?.isAdmin} />
      )}

      <SponsorRails sponsors={tournament.sponsors} />

      {/* Check-in list modal */}
      {checkInListModal && checkInStatus && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={() => setCheckInListModal(null)}>
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-sm max-h-[70vh] flex flex-col" onClick={e => e.stopPropagation()}>
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${checkInListModal === 'confirmed' ? 'bg-green-400' : 'bg-red-400'}`} />
                <h2 className="text-sm font-bold text-slate-100">
                  {checkInListModal === 'confirmed'
                    ? `Confirmados (${checkInStatus.checkedInCount})`
                    : `Sin check-in (${checkInStatus.pendingCount})`}
                </h2>
              </div>
              <button onClick={() => setCheckInListModal(null)} className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors text-lg">×</button>
            </div>
            {/* List */}
            <div className="overflow-y-auto p-4 bracket-scroll">
              {(() => {
                const list = checkInListModal === 'confirmed' ? checkInStatus.checkedIn : checkInStatus.pending
                if (!list || list.length === 0) {
                  return <p className="text-sm text-slate-500 text-center py-6">No hay jugadores en esta categoría.</p>
                }
                return (
                  <div className="space-y-1.5">
                    {list.map((r: any) => {
                      const ts = checkInListModal === 'confirmed' && r.checkedInAt
                        ? new Date(r.checkedInAt).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
                        : r.registeredAt
                          ? new Date(r.registeredAt).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
                          : null
                      return (
                        <div key={r.id} className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors ${
                          checkInListModal === 'confirmed'
                            ? 'bg-green-500/5 border border-green-500/15 hover:bg-green-500/10'
                            : 'bg-red-500/5 border border-red-500/15 hover:bg-red-500/10'
                        }`}>
                          <Link to={`/profile/${r.user.steamId}`} className="shrink-0">
                            {r.user.steamAvatar
                              ? <img src={r.user.faceitAvatar ?? r.user.steamAvatar!} className="w-8 h-8 rounded-full hover:ring-2 hover:ring-brand-500 transition-all" alt="" />
                              : <div className="w-8 h-8 rounded-full bg-slate-700 flex items-center justify-center text-xs font-bold text-slate-400">{((r.user.faceitNickname ?? r.user.steamUsername) ?? '?').slice(0,1)}</div>
                            }
                          </Link>
                          <div className="flex-1 min-w-0">
                            <Link to={`/profile/${r.user.steamId}`} className={`text-sm font-medium block truncate hover:text-brand-400 transition-colors ${checkInListModal === 'confirmed' ? 'text-green-200' : 'text-red-200'}`}>
                              {r.user.faceitNickname ?? r.user.steamUsername}
                            </Link>
                            {ts && (
                              <span className={`text-[10px] ${checkInListModal === 'confirmed' ? 'text-green-500' : 'text-slate-500'}`}>
                                {checkInListModal === 'confirmed' ? `✓ check-in ${ts}` : `📝 inscripto ${ts}`}
                              </span>
                            )}
                          </div>
                          {checkInListModal === 'pending' ? (
                            <button
                              onClick={() => forceCheckInMutation.mutate(r.id)}
                              disabled={forceCheckInMutation.isPending && forceCheckInMutation.variables === r.id}
                              className="shrink-0 text-[10px] font-bold px-2 py-1 rounded border border-green-700/40 text-green-400/70 hover:bg-green-900/30 hover:text-green-300 transition-colors disabled:opacity-40">
                              ✓ Forzar
                            </button>
                          ) : (
                            <span className="shrink-0 text-[10px] font-bold text-green-500">✓</span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )
              })()}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Registrants modal */}
      {showRegistrantsModal && tournament.registrations?.length > 0 && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={() => setShowRegistrantsModal(false)}>
          <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-[95vw] sm:max-w-2xl max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-slate-800 shrink-0">
              <h2 className="text-lg font-bold text-gray-900 dark:text-slate-100">
                {isPremade ? 'Equipos inscriptos' : 'Inscriptos'} ({tournament.registrations.length})
              </h2>
              <button
                onClick={() => setShowRegistrantsModal(false)}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-slate-200 hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors text-xl"
              >
                ×
              </button>
            </div>
            <div className="overflow-y-auto p-5 bracket-scroll">
              <div className={isPremade ? 'grid grid-cols-1 gap-3' : 'grid grid-cols-1 sm:grid-cols-2 gap-2'}>
                {tournament.registrations.map((reg: RegistrationWithUser) =>
                  isPremade
                    ? <PremadeTeamCard key={reg.id} reg={reg} tournamentId={id!} isAdmin={canManage} />
                    : <DraftPlayerCard key={reg.id} reg={reg} tournamentId={id!} isAdmin={canManage} />
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Registration info modal ──────────────────────────────────────────── */}
      {showRegInfoModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={() => setShowRegInfoModal(false)}>
          <div className="bg-slate-900 border border-slate-700/60 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden" onClick={e => e.stopPropagation()}>

            {/* Header */}
            <div className="px-6 pt-6 pb-4 border-b border-slate-800/60">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[0.2em] text-brand-400 mb-1">Antes de inscribirte</p>
                  <h3 className="text-lg font-bold text-slate-100 leading-snug">{tournament.name}</h3>
                </div>
                <button onClick={() => setShowRegInfoModal(false)} className="text-slate-400 hover:text-slate-300 text-xl leading-none mt-0.5 shrink-0">✕</button>
              </div>
            </div>

            {/* Body */}
            <div className="px-6 py-5 space-y-4">

              {/* Check-in warning — solo si el torneo tiene check-in configurado */}
              {checkInOpenAt && scheduledStartAt && (() => {
                const diffMs   = scheduledStartAt.getTime() - checkInOpenAt.getTime()
                const diffMins = Math.round(diffMs / 60_000)
                const timeStr  = diffMins >= 60
                  ? `${Math.round(diffMins / 60)} hora${Math.round(diffMins / 60) !== 1 ? 's' : ''}`
                  : `${diffMins} minuto${diffMins !== 1 ? 's' : ''}`
                return (
                  <>
                    <div className="flex gap-3 p-3.5 rounded-xl border border-yellow-600/30 bg-yellow-950/25">
                      <span className="text-xl shrink-0 mt-0.5">⏰</span>
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-yellow-300">Check-in obligatorio</p>
                        <p className="text-xs text-slate-400 leading-relaxed">
                          El check-in abre <strong className="text-slate-200">{timeStr} antes del inicio</strong>. Si no lo hacés a tiempo, quedás removido del torneo y <strong className="text-slate-200">no podrás jugar</strong>.
                        </p>
                      </div>
                    </div>

                    {/* Early check-in tip */}
                    <div className="flex gap-3 p-3.5 rounded-xl border border-brand-600/30 bg-brand-950/20">
                      <span className="text-xl shrink-0 mt-0.5">⚡</span>
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-brand-300">Hacelo lo antes posible</p>
                        <p className="text-xs text-slate-400 leading-relaxed">
                          Los <strong className="text-slate-200">inscriptos tienen prioridad</strong> de cupo al hacer check-in.{' '}
                          Los lugares restantes se asignan a la lista de espera en orden de check-in.
                        </p>
                      </div>
                    </div>
                  </>
                )
              })()}

              {/* FACEIT Hub */}
              <div className="flex gap-3 p-3.5 rounded-xl border border-orange-600/30 bg-orange-950/20">
                <span className="text-xl shrink-0 mt-0.5">🎮</span>
                <div className="space-y-2">
                  <p className="text-sm font-bold text-orange-300">Hub de FACEIT obligatorio</p>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Todos los torneos se juegan dentro del Hub oficial. <strong className="text-slate-200">Uníte al Hub</strong> antes de inscribirte o no podrás participar.
                  </p>
                  <a
                    href="https://www.faceit.com/en/hub/b13db4cd-aeae-44d4-a2ec-5a873066a3cd/overview"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-[#FF5500] hover:bg-[#e64d00] text-white transition-colors"
                    onClick={e => e.stopPropagation()}
                  >
                    Unirte al Hub →
                  </a>
                </div>
              </div>

              {/* Discord */}
              <div className="flex gap-3 p-3.5 rounded-xl border border-indigo-600/30 bg-indigo-950/20">
                <span className="text-xl shrink-0 mt-0.5">💬</span>
                <div className="space-y-2">
                  <p className="text-sm font-bold text-indigo-300">Discord oficial obligatorio</p>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Toda la coordinación del torneo se hace por Discord. Es <strong className="text-slate-200">obligatorio estar presente</strong> en el servidor durante el evento.
                  </p>
                  <a
                    href="https://discord.gg/gYgMAJtWwn"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white transition-colors"
                    onClick={e => e.stopPropagation()}
                  >
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor"><path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03z"/></svg>
                    Unirte al Discord →
                  </a>
                </div>
              </div>


              {/* Waitlist note — only shown when tournament is full and paid */}
              {isFull && isPaid && (
                <div className="flex gap-3 p-3.5 rounded-xl border border-yellow-600/30 bg-yellow-950/25">
                  <span className="text-xl shrink-0 mt-0.5">⏳</span>
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-yellow-300">El torneo está lleno</p>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Tus coins quedarán reservadas en lista de espera y se devolverán automáticamente si no obtenés un lugar cuando se genere el bracket.
                    </p>
                  </div>
                </div>
              )}

            </div>

            {/* Footer */}
            <div className="px-6 pb-6 space-y-2">
              <button
                onClick={() => { setShowRegInfoModal(false); registerMutation.mutate() }}
                disabled={registerMutation.isPending}
                className="w-full font-bold text-sm py-3 rounded-xl bg-brand-500 border border-brand-400/60 text-white hover:bg-brand-400 hover:shadow-[0_0_32px_rgba(6,182,212,0.35)] active:scale-[0.98] transition-all duration-150 disabled:opacity-50"
              >
                {registerMutation.isPending ? 'Inscribiendo...' : isFull ? 'Entendido, a la lista de espera →' : 'Entendido, inscribirme →'}
              </button>
              <button
                onClick={() => setShowRegInfoModal(false)}
                className="w-full py-2 text-sm text-slate-500 hover:text-slate-400 transition-colors"
              >
                Cancelar
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Insufficient coins modal */}
      {showInsufficientCoinsModal && user && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={() => setShowInsufficientCoinsModal(false)}>
          <div className="bg-slate-900 border border-slate-700/60 rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden" onClick={e => e.stopPropagation()}>

            {/* Header */}
            <div className="px-6 pt-6 pb-4 border-b border-slate-800/60">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[0.2em] text-red-400 mb-1">Saldo insuficiente</p>
                  <h3 className="text-lg font-bold text-slate-100 leading-snug">No tenés suficientes coins</h3>
                </div>
                <button onClick={() => setShowInsufficientCoinsModal(false)} className="text-slate-400 hover:text-slate-300 text-xl leading-none mt-0.5 shrink-0">✕</button>
              </div>
            </div>

            {/* Body */}
            <div className="px-6 py-5 space-y-4">

              {/* Balance vs required */}
              <div className="grid grid-cols-2 gap-3">
                <div className="text-center p-3.5 rounded-xl bg-slate-800/60 border border-slate-700/40">
                  <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Tu balance</p>
                  <p className="text-xl font-black tabular-nums text-red-400 flex items-center justify-center gap-1.5">
                    {(user.coins ?? 0).toLocaleString()} <FaCoins className="w-4 h-4 text-yellow-500" />
                  </p>
                </div>
                <div className="text-center p-3.5 rounded-xl bg-slate-800/60 border border-slate-700/40">
                  <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Entry fee</p>
                  <p className="text-xl font-black tabular-nums text-slate-100 flex items-center justify-center gap-1.5">
                    {tournament.entryFee.toLocaleString()} <FaCoins className="w-4 h-4 text-yellow-500" />
                  </p>
                </div>
              </div>

              {/* Shortfall */}
              <div className="flex items-center gap-3 p-3.5 rounded-xl border border-red-600/30 bg-red-950/25">
                <span className="text-xl shrink-0">💰</span>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Te faltan{' '}
                  <strong className="text-red-300 tabular-nums">
                    {(tournament.entryFee - (user.coins ?? 0)).toLocaleString()} coins
                  </strong>{' '}
                  para inscribirte a este torneo.
                </p>
              </div>

            </div>

            {/* Footer */}
            <div className="px-6 pb-6 space-y-2">
              <Link
                to={`/wallet?tournament=${tournament.id}`}
                className="w-full flex items-center justify-center gap-2 font-bold text-sm py-3 rounded-xl bg-brand-500 border border-brand-400/60 text-white hover:bg-brand-400 hover:shadow-[0_0_32px_rgba(6,182,212,0.35)] active:scale-[0.98] transition-all duration-150 text-center"
                onClick={() => setShowInsufficientCoinsModal(false)}
              >
                Recargar coins para inscribirme →
              </Link>
              <button
                onClick={() => setShowInsufficientCoinsModal(false)}
                className="w-full py-2 text-sm text-slate-500 hover:text-slate-400 transition-colors"
              >
                Cancelar
              </button>
            </div>

          </div>
        </div>
      )}

      {/* PREMADE register modal */}
      {showPremadeRegModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={() => { setShowPremadeRegModal(false); setSelectedTeamId('') }}>
          <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-gray-900 dark:text-slate-100">Inscribir equipo</h2>
              <button
                onClick={() => { setShowPremadeRegModal(false); setSelectedTeamId('') }}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-slate-200 hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors text-xl"
              >
                ×
              </button>
            </div>
            <PremadeRegistration
              isFull={isFull}
              faceitTeams={faceitTeams}
              loadingTeams={loadingTeams}
              selectedTeamId={selectedTeamId}
              onSelectTeam={(tid, name, avatar) => { setSelectedTeamId(tid); setSelectedTeamName(name); setSelectedTeamAvatar(avatar) }}
              onRegister={() => registerMutation.mutate()}
              isPending={registerMutation.isPending}
              error={registerMutation.isError ? (registerMutation.error as any)?.response?.data?.error : null}
              entryFee={tournament.entryFee ?? 0}
              userCoins={user?.coins ?? 0}
              tournamentId={id!}
            />
          </div>
        </div>
      )}

      {/* Alert modal — check-in removed notification */}
      <ConfirmModal
        open={alertModal.open}
        title="Fuiste removido del torneo"
        message={alertModal.message}
        variant="warning"
        confirmLabel="Entendido"
        onConfirm={() => setAlertModal({ open: false, message: '' })}
      />

      {statsOpen && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(4px)' }}
          onClick={() => setStatsOpen(false)}
        >
          <div
            className="w-full max-w-4xl bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden max-h-[85vh] flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-3 border-b border-slate-800 shrink-0">
              <h3 className="font-semibold text-slate-100">Estadísticas del torneo</h3>
              <button onClick={() => setStatsOpen(false)} className="w-6 h-6 flex items-center justify-center rounded text-slate-500 hover:text-slate-200 hover:bg-slate-700 transition-colors">✕</button>
            </div>

            {/* Tabs — only show Equipos for DRAFT/PREMADE */}
            {isTeamFormat && (
              <div className="flex border-b border-slate-800 shrink-0">
                {(['players', 'teams'] as const).map(tab => (
                  <button
                    key={tab}
                    onClick={() => setStatsTab(tab)}
                    className={[
                      'px-5 py-2.5 text-xs font-bold uppercase tracking-widest transition-colors',
                      statsTab === tab
                        ? 'text-brand-400 border-b-2 border-brand-500 -mb-px bg-brand-500/5'
                        : 'text-slate-500 hover:text-slate-300',
                    ].join(' ')}
                  >
                    {tab === 'players' ? 'Jugadores' : 'Equipos'}
                  </button>
                ))}
              </div>
            )}

            {/* Content */}
            <div className="overflow-y-auto p-5">
              {statsTab === 'players' || !isTeamFormat
                ? <PlayerStatsTable stats={playerStats} />
                : <TeamStatsTable stats={teamStats} />
              }
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Champion path modal ── */}
      {showChampionPath && ceremonyData?.championPath?.length > 0 && createPortal(
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.82)', backdropFilter: 'blur(14px)' }}
          onClick={() => setShowChampionPath(false)}
        >
          <div
            className="relative w-full max-w-[95vw] sm:max-w-2xl rounded-2xl overflow-hidden"
            style={{ background: 'linear-gradient(160deg, #14100a 0%, #0a0800 100%)', border: '1px solid rgba(212,175,55,0.22)', boxShadow: '0 32px 80px rgba(0,0,0,0.80)' }}
            onClick={e => e.stopPropagation()}
          >
            {/* Top accent line */}
            <div className="absolute top-0 left-0 right-0 h-px" style={{ background: 'linear-gradient(90deg, transparent, rgba(212,175,55,0.6) 50%, transparent)' }} />

            {/* Header */}
            <div className="px-7 pt-6 pb-4 flex items-center justify-between" style={{ borderBottom: '1px solid rgba(212,175,55,0.10)' }}>
              <div>
                <p className="text-xs font-black uppercase tracking-[0.28em]" style={{ color: 'rgba(212,175,55,0.55)' }}>
                  {ceremonyData.winner?.name ?? tournament.name}
                </p>
                <h2 className="text-2xl font-black text-white leading-tight mt-1">Camino al Título</h2>
              </div>
              <button
                onClick={() => setShowChampionPath(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:text-white transition-colors"
                style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.09)' }}
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>

            {/* Body: timeline + trophy column */}
            <div className="flex">

              {/* Timeline */}
              <div className="flex-1 min-w-0 px-7 py-5">
                {ceremonyData.championPath.map((step: { phase: string; opponent: string; score: string | null; faceitMatchId?: string | null }, i: number) => {
                  const isFinal    = i === ceremonyData.championPath.length - 1
                  const faceitHref = step.faceitMatchId
                    ? `https://www.faceit.com/en/cs2/room/${step.faceitMatchId}`
                    : null
                  // Split per-map scores so each renders on its own line
                  const mapScores  = step.score ? step.score.split(' · ') : []
                  return (
                    <div key={i} className="flex gap-4">

                      {/* Node + connector */}
                      <div className="flex flex-col items-center shrink-0" style={{ width: 32 }}>
                        <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
                          style={{
                            background: isFinal ? 'rgba(212,175,55,0.22)' : 'rgba(255,255,255,0.06)',
                            border: `1.5px solid ${isFinal ? 'rgba(212,175,55,0.60)' : 'rgba(255,255,255,0.14)'}`,
                            boxShadow: isFinal ? '0 0 12px rgba(212,175,55,0.32)' : 'none',
                          }}>
                          {isFinal
                            ? <span className="text-sm leading-none" style={{ color: '#d4af37' }}>★</span>
                            : <span className="text-xs font-black tabular-nums leading-none" style={{ color: 'rgba(148,163,184,0.80)' }}>{i + 1}</span>
                          }
                        </div>
                        {!isFinal && (
                          <div className="w-px flex-1 mt-1.5" style={{ background: 'linear-gradient(to bottom, rgba(212,175,55,0.25), rgba(212,175,55,0.05))', minHeight: 24 }} />
                        )}
                      </div>

                      {/* Content row */}
                      <div className={`flex-1 flex items-start justify-between min-w-0 gap-4 ${!isFinal ? 'pb-5' : 'pb-1'}`}>
                        {/* Phase + opponent */}
                        <div className="min-w-0">
                          <p className="text-[11px] font-bold uppercase tracking-[0.20em] leading-none"
                            style={{ color: isFinal ? 'rgba(212,175,55,0.68)' : 'rgba(148,163,184,0.55)' }}>
                            {step.phase}
                          </p>
                          <p className={`text-base font-bold leading-snug mt-1.5 truncate ${isFinal ? 'text-yellow-300' : 'text-slate-200'}`}>
                            vs {step.opponent}
                          </p>
                        </div>

                        {/* Scores (one per line) + FACEIT icon — centered relative to score column height */}
                        <div className="flex items-center gap-2.5 shrink-0">
                          {mapScores.length > 0 && (
                            <div className="flex flex-col items-end gap-1">
                              {mapScores.map((s, idx) => (
                                <span key={idx} className="text-sm font-black tabular-nums leading-none"
                                  style={{ color: isFinal ? '#d4af37' : 'rgba(148,163,184,0.65)' }}>
                                  {s}
                                </span>
                              ))}
                            </div>
                          )}
                          {faceitHref && (
                            <a href={faceitHref} target="_blank" rel="noopener noreferrer"
                              title="Ver partida en FACEIT"
                              className="shrink-0 text-slate-500 hover:text-orange-400 transition-colors"
                              onClick={e => e.stopPropagation()}
                            >
                              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                                <polyline points="15 3 21 3 21 9" />
                                <line x1="10" y1="14" x2="21" y2="3" />
                              </svg>
                            </a>
                          )}
                        </div>
                      </div>

                    </div>
                  )
                })}
              </div>

              {/* Trophy column */}
              {(ceremonyData.trophyImageUrl ?? tournament.trophyImageUrl) && (
                <div className="shrink-0 flex flex-col items-center justify-center px-6 py-5 relative"
                  style={{ width: 160, borderLeft: '1px solid rgba(212,175,55,0.08)' }}>
                  {/* Ambient glow */}
                  <div className="absolute inset-0 pointer-events-none"
                    style={{ background: 'radial-gradient(ellipse 80% 70% at 50% 50%, rgba(212,175,55,0.07) 0%, transparent 70%)' }} />
                  {/* Floor glow */}
                  <div className="absolute bottom-0 left-1/2 -translate-x-1/2 pointer-events-none"
                    style={{ width: '75%', height: 32, background: 'radial-gradient(ellipse at center, rgba(180,120,0,0.22) 0%, transparent 70%)', filter: 'blur(10px)' }} />
                  <img
                    src={ceremonyData.trophyImageUrl ?? tournament.trophyImageUrl}
                    alt="Trofeo"
                    className="relative z-10 w-28 h-auto object-contain"
                    style={{ filter: 'drop-shadow(0 0 22px rgba(212,175,55,0.65)) drop-shadow(0 6px 12px rgba(0,0,0,0.90))' }}
                  />
                </div>
              )}

            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}

// ── Team stats table ──────────────────────────────────────────────────────────

type TeamSortKey = 'wins' | 'roundDiff' | 'roundsWon' | 'kd' | 'avgAdr' | 'matchesPlayed'

function TeamStatsTable({ stats }: { stats: TournamentTeamStat[] }) {
  const [sort, setSort] = useState<{ key: TeamSortKey; dir: 'asc' | 'desc' }>({ key: 'wins', dir: 'desc' })

  if (!stats.length) {
    return (
      <div className="text-center py-12 text-slate-500 text-sm">
        Sin estadísticas disponibles todavía
      </div>
    )
  }

  const mult = sort.dir === 'desc' ? 1 : -1
  const sorted = [...stats].sort((a, b) => {
    if (sort.key === 'wins')          return (b.wins - a.wins || b.roundDiff - a.roundDiff) * mult
    if (sort.key === 'roundDiff')     return (b.roundDiff - a.roundDiff) * mult
    if (sort.key === 'roundsWon')     return (b.roundsWon - a.roundsWon) * mult
    if (sort.key === 'kd')            return (b.kd - a.kd) * mult
    if (sort.key === 'avgAdr')        return (b.avgAdr - a.avgAdr) * mult
    if (sort.key === 'matchesPlayed') return (b.matchesPlayed - a.matchesPlayed) * mult
    return 0
  })

  const Th = ({ col, label }: { col: TeamSortKey; label: string }) => (
    <th
      className={`px-3 py-2 text-right text-[10px] font-black uppercase tracking-widest cursor-pointer select-none whitespace-nowrap transition-colors ${
        sort.key === col ? 'text-brand-400' : 'text-slate-500 hover:text-slate-300'
      }`}
      onClick={() => setSort(prev => ({ key: col, dir: prev.key === col && prev.dir === 'desc' ? 'asc' : 'desc' }))}
    >
      {label} {sort.key === col ? (sort.dir === 'desc' ? '↓' : '↑') : ''}
    </th>
  )

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm min-w-[560px]">
        <thead>
          <tr className="border-b border-slate-800">
            <th className="px-3 py-2 text-left text-[10px] font-black uppercase tracking-widest text-slate-500 w-6">#</th>
            <th className="px-3 py-2 text-left text-[10px] font-black uppercase tracking-widest text-slate-500">Equipo</th>
            <Th col="matchesPlayed" label="M" />
            <Th col="wins"          label="Record" />
            <Th col="roundsWon"     label="RW" />
            <th className="px-3 py-2 text-right text-[10px] font-black uppercase tracking-widest text-slate-500">RL</th>
            <Th col="roundDiff"     label="RD" />
            <Th col="kd"            label="K/D" />
            <Th col="avgAdr"        label="ADR" />
          </tr>
        </thead>
        <tbody>
          {sorted.map((t, i) => {
            const name = t.name ?? `Team ${t.teamNumber}`
            const rdCls = t.roundDiff > 0 ? 'text-green-400' : t.roundDiff < 0 ? 'text-red-400' : 'text-slate-500'
            return (
              <tr key={t.teamId} className={`border-b border-slate-800/60 hover:bg-slate-800/30 transition-colors ${i === 0 ? 'bg-brand-500/5' : ''}`}>
                <td className="px-3 py-2.5 text-slate-400 text-xs tabular-nums">{i + 1}</td>
                <td className="px-3 py-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {t.faceitTeamAvatar
                      ? <img src={t.faceitTeamAvatar} alt={name} className="w-7 h-7 rounded-full shrink-0 object-cover ring-1 ring-slate-700" />
                      : <div className="w-7 h-7 rounded-full bg-slate-700 flex items-center justify-center text-[9px] font-black text-slate-400 shrink-0">
                          {name.slice(0, 2).toUpperCase()}
                        </div>
                    }
                    <span className="font-semibold text-slate-100 truncate">{name}</span>
                  </div>
                </td>
                <td className="px-3 py-2.5 text-right text-slate-400 tabular-nums">{t.matchesPlayed}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  <span className="text-green-400 font-bold">{t.wins}</span>
                  <span className="text-slate-400 mx-0.5">–</span>
                  <span className="text-red-400">{t.losses}</span>
                </td>
                <td className="px-3 py-2.5 text-right text-slate-400 tabular-nums">{t.roundsWon}</td>
                <td className="px-3 py-2.5 text-right text-slate-400 tabular-nums">{t.roundsLost}</td>
                <td className={`px-3 py-2.5 text-right font-bold tabular-nums ${rdCls}`}>
                  {t.roundDiff > 0 ? '+' : ''}{t.roundDiff}
                </td>
                <td className="px-3 py-2.5 text-right text-slate-300 tabular-nums font-medium">{t.kd.toFixed(2)}</td>
                <td className="px-3 py-2.5 text-right text-slate-300 tabular-nums">{t.avgAdr.toFixed(1)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function PremadeRegistration({
  isFull, faceitTeams, loadingTeams, selectedTeamId, onSelectTeam,
  onRegister, isPending, error, entryFee, userCoins, tournamentId,
}: {
  isFull: boolean
  faceitTeams: { teamId: string; name: string; avatar: string | null }[]
  loadingTeams: boolean
  selectedTeamId: string
  onSelectTeam: (id: string, name: string, avatar: string | null) => void
  onRegister: () => void
  isPending: boolean
  error: string | null
  entryFee: number
  userCoins: number
  tournamentId: string
}) {
  const [step, setStep] = useState<'pick' | 'confirm'>('pick')
  const isPaid = entryFee > 0
  const canAfford = userCoins >= entryFee
  const shortfall = entryFee - userCoins

  // Reset to pick step if team is deselected
  const selectedTeam = faceitTeams.find(t => t.teamId === selectedTeamId)

  return (
    <div className="space-y-4">
      {step === 'pick' ? (
        <>
          <p className="text-slate-300 text-sm">
            {isFull
              ? 'Torneo lleno — podés anotarte a la lista de espera con tu equipo'
              : 'Seleccioná tu equipo de FACEIT para inscribirte'}
          </p>

          <FaceitTeamPicker
            teams={faceitTeams}
            loading={loadingTeams}
            selectedTeamId={selectedTeamId}
            onSelect={(id, name, avatar) => onSelectTeam(id, name, avatar)}
          />

          <p className="text-yellow-600 text-xs">
            Solo los miembros del equipo con cuenta en Strafe Lab recibirán premios en caso de ganar.
          </p>

          <button
            onClick={() => setStep('confirm')}
            disabled={!selectedTeamId}
            className="btn-primary text-sm w-full disabled:opacity-40"
          >
            Siguiente →
          </button>
        </>
      ) : (
        <>
          {/* Selected team summary */}
          <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-800 border border-slate-700">
            {selectedTeam?.avatar
              ? <img src={selectedTeam.avatar} alt={selectedTeam.name} className="w-10 h-10 rounded-lg object-cover shrink-0" />
              : <div className="w-10 h-10 rounded-lg bg-slate-700 shrink-0 flex items-center justify-center text-slate-400 text-sm font-bold">{selectedTeam?.name?.[0] ?? 'T'}</div>
            }
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-slate-100 truncate">{selectedTeam?.name ?? '—'}</p>
              <p className="text-xs text-slate-500">Equipo seleccionado</p>
            </div>
            <button
              onClick={() => { setStep('pick') }}
              className="text-xs text-slate-500 hover:text-brand-400 transition-colors shrink-0"
            >
              Cambiar
            </button>
          </div>

          {/* Fee / balance block */}
          {isPaid && (
            <div className="rounded-xl border border-slate-700 bg-slate-800/50 divide-y divide-slate-700/60">
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-sm text-slate-400">Entry fee</span>
                <span className="font-bold text-slate-100 flex items-center gap-1.5 tabular-nums">
                  {entryFee.toLocaleString()} <FaCoins className="w-3.5 h-3.5 text-yellow-400" />
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-sm text-slate-400">Tu saldo</span>
                <span className={`font-bold flex items-center gap-1.5 tabular-nums ${canAfford ? 'text-green-400' : 'text-red-400'}`}>
                  {userCoins.toLocaleString()} <FaCoins className="w-3.5 h-3.5 text-yellow-400" />
                </span>
              </div>
              {!canAfford && (
                <div className="px-4 py-3 flex items-center gap-2 bg-red-950/30">
                  <span className="text-red-400 text-sm flex-1">
                    Te faltan <strong className="tabular-nums">{shortfall.toLocaleString()} coins</strong>
                  </span>
                  <Link
                    to={`/wallet?tournament=${tournamentId}`}
                    className="text-xs font-semibold text-brand-400 hover:text-brand-300 underline underline-offset-2 shrink-0"
                  >
                    Recargar →
                  </Link>
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="text-red-400 text-sm space-y-0.5">
              <p>{error}</p>
              {error.includes('Sincronizar FACEIT') && (
                <Link to="/profile" className="inline-flex items-center gap-1 text-xs font-semibold underline underline-offset-2 hover:opacity-80">
                  Ir a mi perfil →
                </Link>
              )}
            </div>
          )}

          <div className="flex gap-2">
            <button onClick={() => setStep('pick')} className="btn-secondary text-sm px-4">
              ← Volver
            </button>
            <button
              onClick={onRegister}
              disabled={isPending || (isPaid && !canAfford)}
              className="btn-primary text-sm flex-1 disabled:opacity-40"
            >
              {isPending
                ? '...'
                : isPaid
                  ? isFull
                    ? `Lista de espera · ${entryFee.toLocaleString()} coins`
                    : `Confirmar · ${entryFee.toLocaleString()} coins`
                  : isFull ? 'Anotarme a lista de espera' : 'Confirmar inscripción'}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

type RegistrationWithUser = {
  id: string
  status: string
  faceitTeamId: string | null
  faceitTeamName: string | null
  faceitTeamAvatar: string | null
  faceitTeamAvgElo: number | null
  seed: number | null
  checkedIn: boolean
  registeredAt: string
  checkedInAt: string | null
  user: { steamId: string; steamUsername: string; faceitNickname: string | null; faceitAvatar: string | null; faceitLevel: number | null; faceitElo: number | null; faceitRanking: number | null; steamAvatar: string | null; primaryRole: string | null; secondaryRole: string | null }
}

function RegisteredPlayersList({ registrations, isPremade, tournamentId, isAdmin }: {
  registrations: RegistrationWithUser[]
  isPremade: boolean
  tournamentId: string
  isAdmin: boolean
}) {
  const [open, setOpen] = useState(false)
  const title = isPremade ? 'Equipos inscriptos' : 'Inscriptos'
  return (
    <div className="card">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between font-semibold text-slate-200 text-left"
      >
        <span>{title} ({registrations.length})</span>
        <span className={`text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`}>▼</span>
      </button>
      {open && (
        <div className={`mt-4 ${isPremade ? 'grid grid-cols-1 gap-3' : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2'}`}>
          {registrations.map((reg) =>
            isPremade
              ? <PremadeTeamCard key={reg.id} reg={reg} tournamentId={tournamentId} isAdmin={isAdmin} />
              : <DraftPlayerCard key={reg.id} reg={reg} tournamentId={tournamentId} isAdmin={isAdmin} />
          )}
        </div>
      )}
    </div>
  )
}

function RemoveButton({ tournamentId, registrationId, name }: { tournamentId: string; registrationId: string; name: string }) {
  const queryClient = useQueryClient()
  const [confirm, setConfirm] = useState(false)

  const removeMutation = useMutation({
    mutationFn: () => api.delete(`/tournaments/${tournamentId}/registrations/${registrationId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      setConfirm(false)
    },
  })

  if (confirm) {
    return (
      <div className="flex items-center gap-1 shrink-0">
        <button
          onClick={() => removeMutation.mutate()}
          disabled={removeMutation.isPending}
          className="text-[10px] px-1.5 py-0.5 rounded bg-red-700 text-white font-semibold hover:bg-red-600 disabled:opacity-50"
        >
          {removeMutation.isPending ? '...' : 'Sí'}
        </button>
        <button
          onClick={() => setConfirm(false)}
          className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700 text-slate-300 hover:bg-slate-600"
        >
          No
        </button>
      </div>
    )
  }

  return (
    <button
      onClick={() => setConfirm(true)}
      title={`Eliminar a ${name}`}
      className="shrink-0 w-5 h-5 flex items-center justify-center rounded text-slate-400 hover:text-red-400 hover:bg-red-900/20 transition-colors"
    >
      ✕
    </button>
  )
}

type PlatformUser = { steamId: string; steamUsername: string | null; steamAvatar: string | null; faceitNickname: string | null; faceitLevel: number | null }

function PremadeTeamCard({ reg, tournamentId, isAdmin, checkInStarted = false, placement }: { reg: RegistrationWithUser; tournamentId: string; isAdmin: boolean; checkInStarted?: boolean; placement?: { label: string; placement: number } | null }) {
  const [collapsed, setCollapsed]           = useState(false)
  const [adminModalOpen, setAdminModalOpen] = useState(false)
  const [changingTeam, setChangingTeam]     = useState(false)
  const [selectedNewTeam, setSelectedNewTeam] = useState<{ teamId: string; name: string; avatar: string | null } | null>(null)
  const queryClient = useQueryClient()
  const teamAvatar  = reg.faceitTeamAvatar || reg.user.steamAvatar
  const captainNick = (reg.user.faceitNickname ?? reg.user.steamUsername ?? '').toLowerCase()

  // Members — always fetched so they appear inline in the card
  const { data: members = [], isLoading: loadingMembers } = useQuery<{ playerId: string | null; nickname: string | null; avatar: string | null; faceitLevel: number | null; faceitElo?: number | null; faceitRanking?: number | null; steamId?: string | null; steamUsername?: string | null; steamAvatar?: string | null }[]>({
    queryKey: ['faceit-team-members', reg.faceitTeamId],
    queryFn:  () => api.get(`/faceit/teams/${reg.faceitTeamId}/members`).then(r => r.data),
    enabled:  !!reg.faceitTeamId,
    staleTime: 10 * 60 * 1000,  // keep fresh for 10 min
    gcTime:    30 * 60 * 1000,  // stay in cache 30 min — prevents cancellation on re-mount
  })

  // Captain's FACEIT teams — only when admin opens change-team UI
  const { data: captainTeams = [], isFetching: loadingCaptainTeams } = useQuery<{ teamId: string; name: string; avatar: string | null }[]>({
    queryKey: ['captain-faceit-teams', reg.user.steamId],
    queryFn: () => api.get(`/users/${reg.user.steamId}/faceit-teams`).then(r => r.data),
    enabled: isAdmin && changingTeam,
    staleTime: 5 * 60 * 1000,
  })

  const changeTeamMutation = useMutation({
    mutationFn: (args: { faceitTeamId: string; faceitTeamName: string; faceitTeamAvatar?: string | null }) =>
      api.patch(`/tournaments/${tournamentId}/registrations/${reg.id}/change-team`, args),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      setChangingTeam(false)
      setSelectedNewTeam(null)
      setAdminModalOpen(false)
    },
  })

  const fmtTime = (iso: string) => {
    const d = new Date(iso)
    const hm = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })
    const dm = d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })
    return `${hm} · ${dm}`
  }
  const regTime   = reg.registeredAt ? fmtTime(reg.registeredAt) : null
  const checkTime = reg.checkedInAt  ? fmtTime(reg.checkedInAt)  : null

  // Avg level from members
  const avgLevel = members.length > 0
    ? Math.round(members.reduce((s, m) => s + (m.faceitLevel ?? 0), 0) / members.length)
    : null

  // ELO-based accent color for gradient + left bar
  const avgElo = reg.faceitTeamAvgElo ?? 0
  const eloAccent =
    avgElo >= 2500 ? '234,179,8'   // gold
    : avgElo >= 2000 ? '0,180,255' // brand cyan
    : avgElo >= 1500 ? '139,92,246'// violet
    : avgElo >= 1200 ? '59,130,246'// blue
    : '100,116,139'                // slate

  return (
    <>
      {/* ── Expanded inline card ── */}
      <div
        className="relative rounded-xl border border-slate-700/40 overflow-hidden transition-all hover:border-slate-600/50"
        style={{ background: `linear-gradient(135deg, rgba(${eloAccent},0.11) 0%, rgba(8,12,20,0.85) 55%, rgba(8,12,20,0.95) 100%)` }}
      >
        {/* Left accent bar */}
        <div className="absolute left-0 top-0 bottom-0 w-[3px]" style={{ background: `linear-gradient(to bottom, rgba(${eloAccent},0.9), rgba(${eloAccent},0.2))` }} />

        {/* ── Header ── */}
        <div
          className="flex items-center gap-3 pl-5 pr-3 pt-3.5 pb-2.5 cursor-pointer select-none"
          onClick={() => setCollapsed(v => !v)}
        >
          {/* Team avatar */}
          {teamAvatar
            ? <img src={teamAvatar} className="w-11 h-11 rounded-lg object-cover shrink-0 ring-1 ring-white/10" />
            : <div className="w-11 h-11 rounded-lg shrink-0 flex items-center justify-center text-base font-black"
                   style={{ background: `rgba(${eloAccent},0.15)`, color: `rgb(${eloAccent})` }}>
                {(reg.faceitTeamName ?? '?')[0].toUpperCase()}
              </div>
          }

          {/* Team name + elo */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <p className="font-black text-white text-[15px] leading-tight truncate tracking-tight">{reg.faceitTeamName ?? '—'}</p>
              {placement && (() => {
                const isChamp    = placement.placement === 1
                const isRunnerUp = placement.placement === 2
                const isBronze   = placement.placement === 3
                const color = isChamp    ? '212,175,55'   // gold
                            : isRunnerUp ? '148,163,184'  // silver
                            : isBronze   ? '180,120,60'   // bronze
                            :              '100,116,139'  // slate
                const emoji = isChamp ? '🥇' : isRunnerUp ? '🥈' : isBronze ? '🥉' : null
                return (
                  <span className="inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full shrink-0"
                        style={{ background: `rgba(${color},0.14)`, color: `rgb(${color})`, border: `1px solid rgba(${color},0.30)` }}>
                    {emoji && <span>{emoji}</span>}
                    {placement.label}
                  </span>
                )
              })()}
            </div>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              {avgElo > 0 && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold tabular-nums px-2 py-0.5 rounded-full"
                      style={{ background: `rgba(${eloAccent},0.12)`, color: `rgb(${eloAccent})`, border: `1px solid rgba(${eloAccent},0.25)` }}>
                  {avgElo} ELO
                </span>
              )}
              {reg.faceitTeamId && (
                <a
                  href={`https://www.faceit.com/en/teams/${reg.faceitTeamId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={e => e.stopPropagation()}
                  className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border border-[#FF5500]/30 bg-[#FF5500]/10 text-[#FF5500]/80 hover:text-[#FF5500] hover:border-[#FF5500]/50 hover:bg-[#FF5500]/15 transition-colors"
                >
                  <svg viewBox="0 0 24 24" className="w-2.5 h-2.5 fill-current shrink-0" xmlns="http://www.w3.org/2000/svg"><path d="M23.999 2.705a.167.167 0 0 0-.312-.1 1141.27 1141.27 0 0 0-6.053 9.375H.218c-.221 0-.301.282-.11.352 7.227 2.73 17.667 6.836 23.5 9.134.15.06.39-.08.39-.18z"/></svg>
                  FACEIT
                </a>
              )}
              {reg.status === 'WAITLISTED' && (
                <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-yellow-500/10 text-yellow-400 border border-yellow-500/25">Lista de espera</span>
              )}
              {checkInStarted && reg.checkedIn === true  && <span className="text-[9px] font-bold text-green-400">✓ CI</span>}
              {checkInStarted && reg.checkedIn === false && <span className="text-[9px] font-bold text-red-400/70">Sin CI</span>}
              {isAdmin && (reg as any).coveredByAdmin && (
                <span className="text-[8px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-400/80">ADM ★</span>
              )}
            </div>
          </div>{/* end flex-1 */}

          {/* Admin action buttons + collapse chevron */}
          <div className="flex items-center gap-1.5 shrink-0" onClick={e => e.stopPropagation()}>
            {isAdmin && (
              <button
                onClick={() => setAdminModalOpen(true)}
                className="text-[10px] font-semibold px-2 py-1 rounded-md border border-slate-700/40 text-slate-500 hover:text-amber-300 hover:border-amber-500/30 hover:bg-amber-500/5 transition-all"
              >
                ⚙
              </button>
            )}
            {isAdmin && (
              <RemoveButton tournamentId={tournamentId} registrationId={reg.id} name={reg.faceitTeamName ?? reg.user.steamUsername} />
            )}
            <button
              onClick={e => { e.stopPropagation(); setCollapsed(v => !v) }}
              className="p-1.5 rounded-md text-slate-500 hover:text-slate-300 hover:bg-slate-700/40 transition-all"
              aria-label={collapsed ? 'Expandir equipo' : 'Colapsar equipo'}
            >
              <FaChevronDown className={`w-3 h-3 transition-transform duration-200 ${collapsed ? '-rotate-90' : ''}`} />
            </button>
          </div>
        </div>

        {/* ── Collapsible players section ── */}
        <div className={`overflow-hidden transition-all duration-200 ${collapsed ? 'max-h-0' : 'max-h-[500px]'}`}>
        {/* Divider */}
        <div className="mx-5 h-px" style={{ background: `linear-gradient(to right, rgba(${eloAccent},0.25), rgba(255,255,255,0.04) 60%, transparent)` }} />

        {/* Players row */}
        <div className="px-5 py-3 flex flex-wrap gap-2">
          {loadingMembers
            ? [0,1,2,3,4].map(i => (
                <div key={i} className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 bg-slate-800/50 animate-pulse w-36 h-9" />
              ))
            : members.map((m, i) => {
                const isCaptain = m.nickname != null && m.nickname.toLowerCase() === captainNick
                const chipInner = (
                  <div
                    className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition-colors ${
                      isCaptain
                        ? 'bg-slate-700/60 border border-slate-600/40 hover:bg-slate-700/80'
                        : 'bg-slate-800/50 border border-slate-700/30 hover:bg-slate-800/80'
                    } ${m.steamId ? 'cursor-pointer' : ''}`}
                  >
                    {/* Avatar */}
                    {m.avatar
                      ? <img src={m.avatar} className="w-6 h-6 rounded-full object-cover shrink-0 ring-1 ring-white/10" />
                      : <div className="w-6 h-6 rounded-full bg-slate-700 shrink-0 flex items-center justify-center text-[9px] font-bold text-slate-400">
                          {(m.nickname ?? '?')[0].toUpperCase()}
                        </div>
                    }
                    {/* Nick */}
                    <span className={`text-xs font-semibold max-w-[96px] truncate ${isCaptain ? 'text-slate-100' : 'text-slate-300'}`}>
                      {m.nickname ?? '—'}
                    </span>
                    {isCaptain && (
                      <span className="text-[7px] font-black uppercase tracking-widest text-brand-500/70 shrink-0">C</span>
                    )}
                    {/* Level / Ranking badge */}
                    {m.faceitRanking != null && m.faceitRanking <= 1000
                      ? <span className="shrink-0 scale-90 origin-left"><FaceitRankingBadge ranking={m.faceitRanking} /></span>
                      : m.faceitLevel != null
                        ? <FaceitLevelBadge level={m.faceitLevel} elo={null} size="xs" />
                        : null
                    }
                    {/* ELO */}
                    {m.faceitElo != null && (
                      <span className="text-[10px] font-medium text-slate-400 tabular-nums shrink-0">{m.faceitElo}</span>
                    )}
                  </div>
                )
                return m.steamId
                  ? (
                      <UserPopover
                        key={m.playerId ?? i}
                        steamId={m.steamId}
                        steamUsername={m.steamUsername ?? m.nickname ?? ''}
                        steamAvatar={m.steamAvatar ?? m.avatar}
                      >
                        {chipInner}
                      </UserPopover>
                    )
                  : <div key={m.playerId ?? i}>{chipInner}</div>
              })
          }
        </div>
        </div>{/* end collapsible */}
      </div>

      {/* ── Admin modal (change team + meta) ── */}
      {adminModalOpen && isAdmin && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setAdminModalOpen(false)}>
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
          <div
            className="relative z-10 w-full max-w-[95vw] sm:max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-700/60 bg-slate-950 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-800/60">
              {teamAvatar
                ? <img src={teamAvatar} className="w-9 h-9 rounded-lg object-cover shrink-0 ring-1 ring-slate-700" />
                : <div className="w-9 h-9 rounded-lg bg-slate-800 shrink-0 flex items-center justify-center text-slate-300 font-bold">
                    {(reg.faceitTeamName ?? '?')[0].toUpperCase()}
                  </div>
              }
              <div className="flex-1 min-w-0">
                <p className="font-bold text-white text-sm leading-tight truncate">{reg.faceitTeamName ?? '—'}</p>
                <p className="text-[10px] text-slate-500 mt-0.5">Admin — gestión del equipo</p>
              </div>
              <button onClick={() => setAdminModalOpen(false)} className="text-slate-500 hover:text-slate-300 transition-colors text-lg leading-none shrink-0">✕</button>
            </div>

            {/* Admin meta */}
            {(regTime || checkTime != null || reg.checkedIn === false) && (
              <div className="px-5 py-2.5 flex items-center gap-4 bg-slate-900/40 border-b border-slate-800/40 text-[10px]">
                {regTime && <span className="text-slate-500 flex items-center gap-1"><span>📝</span>{regTime}</span>}
                {checkTime
                  ? <span className="text-green-400 flex items-center gap-1"><span>✓</span>{checkTime}</span>
                  : reg.checkedIn === false && <span className="text-red-400/80">Sin check-in</span>
                }
              </div>
            )}

            {/* Change team */}
            <div className="px-5 py-4 space-y-3">
              {!changingTeam ? (
                <button
                  onClick={() => setChangingTeam(true)}
                  className="w-full text-xs font-semibold px-3 py-2.5 rounded-lg border border-slate-700/50 text-slate-400 hover:text-amber-300 hover:border-amber-500/30 hover:bg-amber-500/5 transition-all text-left"
                >
                  ✏️ Cambiar equipo registrado
                </button>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-semibold text-amber-300">Nuevo equipo de {reg.user.faceitNickname ?? reg.user.steamUsername}</p>
                    <button onClick={() => { setChangingTeam(false); setSelectedNewTeam(null) }} className="text-slate-500 hover:text-slate-300 text-sm">✕</button>
                  </div>
                  {loadingCaptainTeams ? (
                    <p className="text-[11px] text-slate-500">Cargando equipos...</p>
                  ) : captainTeams.length === 0 ? (
                    <p className="text-[11px] text-slate-500">No se encontraron equipos CS2 en FACEIT.</p>
                  ) : (
                    <div className="space-y-1 max-h-48 overflow-y-auto">
                      {captainTeams.map(t => {
                        const isCurrent  = t.teamId === reg.faceitTeamId
                        const isSelected = selectedNewTeam?.teamId === t.teamId
                        return (
                          <button
                            key={t.teamId}
                            onClick={() => !isCurrent && setSelectedNewTeam(isSelected ? null : t)}
                            disabled={isCurrent}
                            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg border text-left transition-all ${
                              isCurrent
                                ? 'border-slate-700/30 bg-slate-800/20 opacity-40 cursor-not-allowed'
                                : isSelected
                                  ? 'border-amber-500/50 bg-amber-500/10 text-amber-200'
                                  : 'border-slate-700/40 bg-slate-800/30 hover:border-slate-600 text-slate-300'
                            }`}
                          >
                            {t.avatar
                              ? <img src={t.avatar} className="w-6 h-6 rounded object-cover shrink-0" />
                              : <div className="w-6 h-6 rounded bg-slate-700 shrink-0 flex items-center justify-center text-[9px] font-bold text-slate-400">{t.name[0]}</div>
                            }
                            <span className="text-xs font-semibold truncate flex-1">{t.name}</span>
                            {isCurrent && <span className="text-[9px] text-slate-500 shrink-0">actual</span>}
                            {isSelected && <span className="text-[9px] text-amber-400 shrink-0">✓</span>}
                          </button>
                        )
                      })}
                    </div>
                  )}
                  {selectedNewTeam && (
                    <button
                      onClick={() => changeTeamMutation.mutate({ faceitTeamId: selectedNewTeam.teamId, faceitTeamName: selectedNewTeam.name, faceitTeamAvatar: selectedNewTeam.avatar })}
                      disabled={changeTeamMutation.isPending}
                      className="w-full text-xs font-bold px-3 py-2 rounded-lg bg-amber-600/20 border border-amber-500/40 text-amber-200 hover:bg-amber-600/30 transition-all disabled:opacity-50"
                    >
                      {changeTeamMutation.isPending ? 'Cambiando...' : `Confirmar — "${selectedNewTeam.name}"`}
                    </button>
                  )}
                  {changeTeamMutation.isError && (
                    <p className="text-[11px] text-red-400">{(changeTeamMutation.error as any)?.response?.data?.error ?? 'Error al cambiar el equipo'}</p>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-3 border-t border-slate-800/40 flex items-center justify-between">
              <a
                href={reg.faceitTeamId ? `https://www.faceit.com/en/teams/${reg.faceitTeamId}` : '#'}
                target="_blank" rel="noopener noreferrer"
                className="text-[11px] text-slate-500 hover:text-brand-400 transition-colors"
              >
                Ver en FACEIT ↗
              </a>
              <button onClick={() => setAdminModalOpen(false)} className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-slate-800/60 border border-slate-700/40 text-slate-400 hover:text-slate-200 transition-all">
                Cerrar
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  )
}

// hex "#RRGGBB" → [r, g, b]
function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  return [parseInt(h.slice(0,2),16), parseInt(h.slice(2,4),16), parseInt(h.slice(4,6),16)]
}

// Primary level colors — define the card's visual identity
const CARD_LEVEL_COLORS: Record<number, string> = {
  10: '#FF0000', // deep red
  9:  '#FF3A3A', // orange-red
  8:  '#FF6309', // orange
  7:  '#F5A623', // warm yellow
  6:  '#06B6D4', // cyan / electric blue (NOT gold — gold is reserved for Top 1000)
}
// Intensity scale per level (how strong the effect is)
const CARD_LEVEL_INTENSITY: Record<number, number> = {
  10: 1.0, 9: 0.85, 8: 0.72, 7: 0.65, 6: 0.60,
}
const GOLD: [number, number, number] = [234, 179, 8]

function DraftPlayerCard({ reg, tournamentId, isAdmin, checkInStarted = false }: { reg: RegistrationWithUser; tournamentId: string; isAdmin: boolean; checkInStarted?: boolean }) {
  const [hovered, setHovered] = useState(false)
  const regTime   = reg.registeredAt ? new Date(reg.registeredAt).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : null
  const checkTime = reg.checkedInAt  ? new Date(reg.checkedInAt).toLocaleString('es-AR',  { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : null
  const profileUrl   = `/profile/${reg.user.steamId}`
  const isWaitlisted = reg.status === 'WAITLISTED'

  // Level is ALWAYS the primary identity
  const level     = reg.user.faceitLevel
  const levelHex  = level ? CARD_LEVEL_COLORS[level] ?? null : null
  const [r, g, b] = levelHex ? hexToRgb(levelHex) : [51, 65, 85]
  const intensity = level ? CARD_LEVEL_INTENSITY[level] ?? 0 : 0
  const hasLevel  = !!levelHex

  // Elite = secondary gold layer on top of level color
  const isElite   = reg.user.faceitRanking != null && reg.user.faceitRanking > 1 && reg.user.faceitRanking <= 1000
  const hv        = hovered ? 1 : 0

  const cardStyle: React.CSSProperties = {
    background: hasLevel
      ? `linear-gradient(135deg, rgba(${r},${g},${b},${0.09 * intensity + hv * 0.025}) 0%, rgba(10,14,22,0.97) 55%)`
      : 'rgba(18,24,36,0.9)',
    borderColor: hasLevel
      ? `rgba(${r},${g},${b},${(0.20 + hv * 0.10) * intensity})`
      : 'rgba(51,65,85,0.55)',
    boxShadow: [
      `0 ${2 + hv * 2}px ${8 + hv * 4}px rgba(0,0,0,0.45)`,
      hasLevel  ? `0 0 ${10 + hv * 8}px rgba(${r},${g},${b},${(0.06 + hv * 0.05) * intensity})` : '',
      // Gold secondary layer for elite — inner glow only, never dominates
      isElite   ? `inset 0 0 0 1px rgba(${GOLD[0]},${GOLD[1]},${GOLD[2]},${0.18 + hv * 0.08})` : '',
      isElite   ? `inset 0 0 10px rgba(${GOLD[0]},${GOLD[1]},${GOLD[2]},0.05)` : '',
    ].filter(Boolean).join(', '),
    transform: hovered ? 'translateY(-1px)' : 'translateY(0)',
  }

  return (
    <div
      className="relative flex items-center gap-2.5 px-2.5 py-2 rounded-xl border transition-all duration-200 group"
      style={cardStyle}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* Level top accent line (uses level color, not gold) */}
      {hasLevel && (
        <div
          className="absolute top-0 left-5 right-5 h-px rounded-full pointer-events-none"
          style={{ background: `linear-gradient(90deg, transparent, rgba(${r},${g},${b},${0.45 * intensity}), transparent)` }}
        />
      )}
      {/* Elite: additional thin gold top edge — sits ON TOP of level accent */}
      {isElite && (
        <div
          className="absolute top-0 left-0 right-0 h-px rounded-t-xl pointer-events-none"
          style={{ background: `linear-gradient(90deg, transparent 10%, rgba(${GOLD[0]},${GOLD[1]},${GOLD[2]},0.55) 40%, rgba(${GOLD[0]},${GOLD[1]},${GOLD[2]},0.55) 60%, transparent 90%)` }}
        />
      )}

      {/* Avatar + level radial glow */}
      <Link to={profileUrl} className="relative shrink-0 z-10">
        {hasLevel && (
          <div
            className="absolute inset-0 rounded-full pointer-events-none"
            style={{
              background: `radial-gradient(circle, rgba(${r},${g},${b},${0.28 * intensity}) 0%, transparent 70%)`,
              transform: 'scale(1.8)',
              filter: 'blur(4px)',
            }}
          />
        )}
        {(reg.user.faceitAvatar ?? reg.user.steamAvatar)
          ? <img src={(reg.user.faceitAvatar ?? reg.user.steamAvatar)!} alt={reg.user.faceitNickname ?? reg.user.steamUsername} className="relative w-9 h-9 rounded-full z-10" />
          : <div className="relative w-9 h-9 rounded-full bg-slate-700 z-10 flex items-center justify-center text-xs font-bold text-slate-400">{(reg.user.faceitNickname ?? reg.user.steamUsername).slice(0,1).toUpperCase()}</div>
        }
      </Link>

      {/* Info */}
      <div className="flex-1 min-w-0">
        {/* Row 1: Level badge + name + elite chip */}
        <div className="flex items-center gap-1.5 min-w-0">
          {level ? (
            <span className="shrink-0"><FaceitLevelBadge level={level} size="sm" /></span>
          ) : null}
          <Link
            to={profileUrl}
            className="text-[12px] font-bold truncate leading-tight transition-colors duration-150"
            style={{ color: hovered && hasLevel ? `rgba(${r},${g},${b},0.95)` : '#e2e8f0' }}
          >
            {reg.user.faceitNickname ?? reg.user.steamUsername}
          </Link>
          {isElite && (
            <span
              className="shrink-0 inline-flex items-center gap-0.5 text-[9px] font-black px-1.5 py-0.5 rounded tabular-nums"
              style={{
                color:       'rgba(248,113,113,0.92)',
                background:  'rgba(127,29,29,0.35)',
                border:      '1px solid rgba(185,28,28,0.45)',
              }}
            >
              #{reg.user.faceitRanking}
            </span>
          )}
        </div>

        {/* Row 2: Steam username (always) + ELO */}
        <div className="flex items-center justify-between gap-1 mt-0.5">
          <div className="text-[10px] text-slate-500 leading-none truncate">
            {reg.user.steamUsername ?? '—'}
          </div>
          {reg.user.faceitElo && (
            <span className="shrink-0 text-[10px] font-semibold tabular-nums text-slate-400">
              ELO {reg.user.faceitElo}
            </span>
          )}
        </div>

        {/* Row 3: Roles + timestamps + status */}
        <div className="flex items-center gap-1 flex-wrap mt-1.5">
          {reg.user.primaryRole && (
            <span className={`text-[8px] font-bold uppercase tracking-wide px-1 py-px rounded border ${ROLE_COLORS[reg.user.primaryRole as keyof typeof ROLE_COLORS] ?? 'bg-slate-500/10 text-slate-400 border-slate-500/20'}`}>
              {reg.user.primaryRole}
            </span>
          )}
          {reg.user.secondaryRole && (
            <span className={`text-[8px] font-semibold uppercase tracking-wide px-1 py-px rounded border opacity-60 ${ROLE_COLORS[reg.user.secondaryRole as keyof typeof ROLE_COLORS] ?? 'bg-slate-500/10 text-slate-400 border-slate-500/20'}`}>
              {reg.user.secondaryRole}
            </span>
          )}
          {isAdmin && regTime && <span className="text-[9px] text-slate-500">{regTime}</span>}
          {isAdmin && (checkTime
            ? <span className="text-[9px] text-green-500/70 font-medium">✓ {checkTime}</span>
            : (checkInStarted && reg.checkedIn === false) && <span className="text-[9px] text-red-500/70 font-medium">Sin check-in</span>
          )}
          {isWaitlisted && <span className="text-[9px] text-yellow-500/80 font-bold">Espera</span>}
          {isAdmin && (reg as any).coveredByAdmin && (
            <span className="text-[8px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-400/80">ADM ★</span>
          )}
        </div>
      </div>

      {/* Admin controls — single gear dropdown so the card layout is never broken */}
      {isAdmin && (
        <AdminGearDropdown
          tournamentId={tournamentId}
          registrationId={reg.id}
          currentStatus={reg.status}
          name={reg.user.faceitNickname ?? reg.user.steamUsername}
          checkInStarted={checkInStarted}
          checkedIn={!!reg.checkedIn}
        />
      )}
    </div>
  )
}

function AdminGearDropdown({
  tournamentId,
  registrationId,
  currentStatus,
  name,
  checkInStarted,
  checkedIn,
}: {
  tournamentId: string
  registrationId: string
  currentStatus: string
  name: string
  checkInStarted: boolean
  checkedIn: boolean
}) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [confirmAction, setConfirmAction] = useState<'remove' | 'waitlist' | null>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const dropRef = useRef<HTMLDivElement>(null)
  const [dropPos, setDropPos] = useState({ top: 0, right: 0 })

  // Close dropdown on outside click — must exclude both the button AND the portal div
  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      const t = e.target as Node
      if (btnRef.current?.contains(t)) return
      if (dropRef.current?.contains(t)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  const isConfirmed = currentStatus === 'CONFIRMED'
  const showCheckin = checkInStarted && !checkedIn

  const removeMutation = useMutation({
    mutationFn: () => api.delete(`/tournaments/${tournamentId}/registrations/${registrationId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      setOpen(false); setConfirmAction(null)
    },
  })

  const waitlistMutation = useMutation({
    mutationFn: () => api.patch(
      isConfirmed
        ? `/tournaments/${tournamentId}/registrations/${registrationId}/to-waitlist`
        : `/tournaments/${tournamentId}/registrations/${registrationId}/promote`
    ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      setOpen(false); setConfirmAction(null)
    },
  })

  const checkinMutation = useMutation({
    mutationFn: () => api.post(`/tournaments/${tournamentId}/registrations/${registrationId}/force-checkin`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      queryClient.invalidateQueries({ queryKey: ['checkin-status', tournamentId] })
      setOpen(false)
    },
  })

  const handleGearClick = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (!open && btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect()
      setDropPos({ top: rect.bottom + 4, right: window.innerWidth - rect.right })
    }
    setOpen(o => !o)
  }

  return (
    <div className="shrink-0">
      <button
        ref={btnRef}
        onClick={handleGearClick}
        title="Acciones admin"
        className={`w-5 h-5 flex items-center justify-center rounded transition-colors text-[13px] ${
          open ? 'text-slate-200 bg-slate-700/60' : 'text-slate-500 hover:text-slate-300 hover:bg-slate-700/60'
        }`}
      >
        &#9881;
      </button>

      {/* Dropdown via portal — escapes transform stacking context of the card */}
      {open && createPortal(
        <div
          ref={dropRef}
          style={{ position: 'fixed', top: dropPos.top, right: dropPos.right, zIndex: 9999 }}
          className="w-44 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden py-1"
        >
          {showCheckin && (
            <button
              onClick={() => checkinMutation.mutate()}
              disabled={checkinMutation.isPending || checkinMutation.isSuccess}
              className="w-full text-left px-3 py-1.5 text-xs text-green-400 hover:bg-slate-800 transition-colors disabled:opacity-40 flex items-center gap-2"
            >
              &#10003; {checkinMutation.isPending ? 'Guardando...' : 'Forzar check-in'}
            </button>
          )}
          <button
            onClick={() => { setOpen(false); setConfirmAction('waitlist') }}
            className={`w-full text-left px-3 py-1.5 text-xs hover:bg-slate-800 transition-colors flex items-center gap-2 ${isConfirmed ? 'text-yellow-400' : 'text-green-400'}`}
          >
            {isConfirmed ? 'Mover a espera' : 'Confirmar'}
          </button>
          <div className="my-1 border-t border-slate-800" />
          <button
            onClick={() => { setOpen(false); setConfirmAction('remove') }}
            className="w-full text-left px-3 py-1.5 text-xs text-red-400 hover:bg-slate-800 transition-colors flex items-center gap-2"
          >
            Eliminar
          </button>
        </div>,
        document.body
      )}

      {/* Modals via portal — fixed inside a transform ancestor breaks without this */}
      {confirmAction === 'waitlist' && createPortal(
        <div
          className="fixed inset-0 flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', zIndex: 9999 }}
          onClick={() => setConfirmAction(null)}
        >
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl max-w-sm w-full p-5 space-y-4" onClick={e => e.stopPropagation()}>
            <h3 className="font-bold text-slate-100 text-base">
              {isConfirmed ? 'Mover a lista de espera' : 'Confirmar participante'}
            </h3>
            <p className="text-sm text-slate-400">
              {isConfirmed
                ? <>Mover a <span className="font-semibold text-slate-200">{name}</span> a lista de espera?</>
                : <>Confirmar a <span className="font-semibold text-slate-200">{name}</span>?</>
              }
            </p>
            <div className="flex gap-2">
              <button onClick={() => waitlistMutation.mutate()} disabled={waitlistMutation.isPending}
                className={`btn-primary text-sm flex-1 ${isConfirmed ? 'bg-yellow-600 hover:bg-yellow-700' : ''}`}>
                {waitlistMutation.isPending ? '...' : 'Confirmar'}
              </button>
              <button onClick={() => setConfirmAction(null)} className="btn-secondary text-sm">Cancelar</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {confirmAction === 'remove' && createPortal(
        <div
          className="fixed inset-0 flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', zIndex: 9999 }}
          onClick={() => setConfirmAction(null)}
        >
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl max-w-sm w-full p-5 space-y-4" onClick={e => e.stopPropagation()}>
            <h3 className="font-bold text-slate-100 text-base">Eliminar participante</h3>
            <p className="text-sm text-slate-400">
              Eliminar a <span className="font-semibold text-slate-200">{name}</span> del torneo?
            </p>
            <div className="flex gap-2">
              <button onClick={() => removeMutation.mutate()} disabled={removeMutation.isPending}
                className="btn-primary text-sm flex-1 !bg-red-600 hover:!bg-red-700">
                {removeMutation.isPending ? '...' : 'Eliminar'}
              </button>
              <button onClick={() => setConfirmAction(null)} className="btn-secondary text-sm">Cancelar</button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}

function ForceCheckInButton({ tournamentId, registrationId }: { tournamentId: string; registrationId: string }) {
  const queryClient = useQueryClient()
  const mutation = useMutation({
    mutationFn: () => api.post(`/tournaments/${tournamentId}/registrations/${registrationId}/force-checkin`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      queryClient.invalidateQueries({ queryKey: ['checkin-status', tournamentId] })
    },
  })
  return (
    <button
      onClick={e => { e.stopPropagation(); mutation.mutate() }}
      disabled={mutation.isPending || mutation.isSuccess}
      title="Forzar check-in"
      className="text-[9px] font-bold px-1.5 py-0.5 rounded border border-green-700/40 text-green-400/70 hover:bg-green-900/30 hover:text-green-300 transition-colors disabled:opacity-40"
    >
      {mutation.isPending ? '…' : '✓'}
    </button>
  )
}

function WaitlistToggleButton({
  tournamentId,
  registrationId,
  currentStatus,
  name,
}: {
  tournamentId: string
  registrationId: string
  currentStatus: string
  name: string
}) {
  const queryClient = useQueryClient()
  const [showConfirm, setShowConfirm] = useState(false)

  const isConfirmed = currentStatus === 'CONFIRMED'
  const endpoint = isConfirmed
    ? `/tournaments/${tournamentId}/registrations/${registrationId}/to-waitlist`
    : `/tournaments/${tournamentId}/registrations/${registrationId}/promote`

  const mutation = useMutation({
    mutationFn: () => api.patch(endpoint),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      setShowConfirm(false)
    },
  })

  return (
    <>
      <button
        onClick={e => { e.stopPropagation(); setShowConfirm(true) }}
        title={isConfirmed ? 'Mover a lista de espera' : 'Confirmar participante'}
        className={`text-[9px] font-bold px-1.5 py-0.5 rounded border transition-colors ${
          isConfirmed
            ? 'border-yellow-700/40 text-yellow-500/70 hover:bg-yellow-900/20 hover:text-yellow-400'
            : 'border-green-700/40 text-green-500/70 hover:bg-green-900/20 hover:text-green-400'
        }`}
      >
        {isConfirmed ? '↓' : '↑'}
      </button>

      {/* Confirmation modal */}
      {showConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }}
          onClick={() => setShowConfirm(false)}
        >
          <div
            className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl max-w-sm w-full p-5 space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <h3 className="font-bold text-slate-100 text-base">
              {isConfirmed ? 'Mover a lista de espera' : 'Confirmar participante'}
            </h3>
            <p className="text-sm text-slate-400">
              {isConfirmed
                ? <>¿Mover a <span className="font-semibold text-slate-200">{name}</span> de <span className="text-green-400">confirmado</span> a <span className="text-yellow-400">lista de espera</span>?</>
                : <>¿Confirmar a <span className="font-semibold text-slate-200">{name}</span> desde <span className="text-yellow-400">lista de espera</span> a <span className="text-green-400">confirmado</span>?</>
              }
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => mutation.mutate()}
                disabled={mutation.isPending}
                className={`btn-primary text-sm flex-1 ${isConfirmed ? 'bg-yellow-600 hover:bg-yellow-700' : ''}`}
              >
                {mutation.isPending ? '...' : 'Confirmar'}
              </button>
              <button
                onClick={() => setShowConfirm(false)}
                className="btn-secondary text-sm"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

// ─── SeedingPanel — drag-and-drop seed assignment for PREMADE GROUP_STAGE ─────
function SortableTeamRow({ reg }: { reg: any }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: reg.id })
  const style = { transform: CSS.Transform.toString(transform), transition }
  const teamName   = reg.faceitTeamName ?? reg.user?.steamUsername ?? '—'
  const teamAvatar = reg.faceitTeamAvatar ?? reg.user?.steamAvatar ?? null

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg border transition-colors select-none ${
        isDragging
          ? 'border-brand-500/50 bg-brand-950/20 shadow-lg z-10'
          : 'border-slate-800/60 bg-slate-900/40 hover:border-slate-700/50'
      }`}
    >
      {/* Drag handle */}
      <span
        {...attributes}
        {...listeners}
        className="text-slate-600 hover:text-slate-400 cursor-grab active:cursor-grabbing shrink-0 text-sm leading-none px-0.5"
        title="Arrastrar para reordenar"
      >
        ⠿
      </span>

      {/* Team avatar */}
      {teamAvatar
        ? <img src={teamAvatar} className="w-7 h-7 rounded-lg object-cover shrink-0" alt="" />
        : <div className="w-7 h-7 rounded-lg bg-slate-800 shrink-0 flex items-center justify-center text-xs font-bold text-slate-500">
            {teamName.slice(0, 1).toUpperCase()}
          </div>
      }

      {/* Team name */}
      <span className="flex-1 text-sm font-semibold text-slate-200 truncate">{teamName}</span>

      {/* Seed badge */}
      {reg.seed != null && (
        <span className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/25 text-amber-400/80 tabular-nums">
          S#{reg.seed}
        </span>
      )}
    </div>
  )
}

function SeedingPanel({ tournamentId, registrations }: { tournamentId: string; registrations: any[] }) {
  const queryClient = useQueryClient()

  const confirmed = [...registrations]
    .filter((r: any) => r.status === 'CONFIRMED')
    .sort((a: any, b: any) => {
      if (a.seed != null && b.seed != null) return a.seed - b.seed
      if (a.seed != null) return -1
      if (b.seed != null) return 1
      return new Date(a.registeredAt ?? 0).getTime() - new Date(b.registeredAt ?? 0).getTime()
    })

  const [items, setItems] = useState<any[]>(confirmed)
  const [dirty, setDirty] = useState(false)

  // Sync when registrations change externally
  useEffect(() => {
    setItems(
      [...registrations]
        .filter((r: any) => r.status === 'CONFIRMED')
        .sort((a: any, b: any) => {
          if (a.seed != null && b.seed != null) return a.seed - b.seed
          if (a.seed != null) return -1
          if (b.seed != null) return 1
          return new Date(a.registeredAt ?? 0).getTime() - new Date(b.registeredAt ?? 0).getTime()
        })
    )
    setDirty(false)
  }, [registrations])

  const saveMut = useMutation({
    mutationFn: (seeds: { registrationId: string; seed: number }[]) =>
      api.patch(`/tournaments/${tournamentId}/registrations/seeds`, { seeds }),
    onSuccess: () => {
      setDirty(false)
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
    },
  })

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor),
  )

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id) return
    setItems(prev => {
      const oldIdx = prev.findIndex(r => r.id === active.id)
      const newIdx = prev.findIndex(r => r.id === over.id)
      return arrayMove(prev, oldIdx, newIdx)
    })
    setDirty(true)
  }, [])

  const handleSave = () => {
    saveMut.mutate(items.map((r, i) => ({ registrationId: r.id, seed: i + 1 })))
  }

  const handleClear = () => {
    saveMut.mutate(items.map(r => ({ registrationId: r.id, seed: null as any })))
  }

  if (confirmed.length === 0) return null

  return (
    <div className="px-4 py-4 space-y-2.5">
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">Seeding</p>
        {dirty && (
          <span className="text-[9px] font-semibold text-amber-400/80 uppercase tracking-wide">Sin guardar</span>
        )}
      </div>

      <p className="text-[11px] text-slate-500 leading-relaxed">
        Arrastrá los equipos para definir el orden. La posición = seed (1 = mejor).
      </p>

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={items.map(r => r.id)} strategy={verticalListSortingStrategy}>
          <div className="space-y-1.5">
            {items.map(reg => (
              <SortableTeamRow key={reg.id} reg={reg} />
            ))}
          </div>
        </SortableContext>
      </DndContext>

      <div className="flex gap-2 pt-1">
        <button
          onClick={handleSave}
          disabled={!dirty || saveMut.isPending}
          className="flex-1 px-3 py-2 rounded-lg text-xs font-semibold bg-brand-500/15 border border-brand-500/30 text-brand-300 hover:bg-brand-500/22 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {saveMut.isPending ? 'Guardando...' : 'Guardar seeds'}
        </button>
        <button
          onClick={handleClear}
          disabled={saveMut.isPending}
          className="px-3 py-2 rounded-lg text-xs font-semibold bg-slate-800/60 border border-slate-700/50 text-slate-400 hover:text-slate-200 hover:bg-slate-700/60 transition-all disabled:opacity-40"
          title="Limpiar todos los seeds"
        >
          Limpiar
        </button>
      </div>

      {saveMut.isError && (
        <p className="text-xs text-red-400">
          {(saveMut.error as any)?.response?.data?.error ?? 'Error al guardar'}
        </p>
      )}
    </div>
  )
}

function AdminPanel({ tournamentId, tournament, isGlobalAdmin }: { tournamentId: string; tournament: any; isGlobalAdmin: boolean }) {
  const queryClient = useQueryClient()
  const [collapsed, setCollapsed] = useState(true)
  const [editOpen, setEditOpen] = useState(false)
  const [editTab, setEditTab] = useState<'info' | 'estructura' | 'calendario'>('info')
  const [showCloseConfirm, setShowCloseConfirm] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  type AdminSearchUser = { id: string; steamUsername: string; steamAvatar: string | null; faceitNickname: string | null; registrationStatus: string | null; coins: number }
  const [addPlayerQuery, setAddPlayerQuery] = useState('')
  const [addPlayerResults, setAddPlayerResults] = useState<AdminSearchUser[]>([])
  const [addPlayerLoading, setAddPlayerLoading] = useState(false)
  // Premade team registration state
  const [addTeamQuery, setAddTeamQuery] = useState('')
  const [addTeamResults, setAddTeamResults] = useState<(AdminSearchUser & { steamId: string })[]>([])
  const [addTeamLoading, setAddTeamLoading] = useState(false)
  const [addTeamSelectedUser, setAddTeamSelectedUser] = useState<(AdminSearchUser & { steamId: string }) | null>(null)
  const [addTeamSelectedFaceit, setAddTeamSelectedFaceit] = useState<{ teamId: string; name: string; avatar: string | null } | null>(null)
  const [addTeamResult, setAddTeamResult] = useState<string | null>(null)
  // Payment choice state — shown before confirming admin registration
  const [paymentChoice, setPaymentChoice] = useState<{
    type: 'player' | 'team'
    user: AdminSearchUser & { steamId?: string }
    teamArgs?: { faceitTeamId: string; faceitTeamName: string; faceitTeamAvatar?: string | null }
  } | null>(null)

  // FACEIT teams for the admin-selected captain (fetched automatically on captain selection)
  const { data: captainFaceitTeams = [], isFetching: loadingCaptainTeams } = useQuery<{ teamId: string; name: string; avatar: string | null }[]>({
    queryKey: ['admin-captain-faceit-teams', addTeamSelectedUser?.steamId],
    queryFn: () => api.get(`/users/${addTeamSelectedUser!.steamId}/faceit-teams`).then(r => r.data),
    enabled: !!addTeamSelectedUser,
    staleTime: 2 * 60 * 1000,
  })
  const [championshipInput, setChampionshipInput] = useState(tournament.faceitChampionshipId ?? '')
  const [championshipResult, setChampionshipResult] = useState<{ name: string; status: string } | null>(null)
  // Converts a UTC ISO string → "YYYY-MM-DDTHH:mm" in Argentina time (UTC-3, no DST)
  // so the datetime-local input always shows the correct local hour regardless of browser timezone.
  const toDatetimeLocal = (iso: string | null | undefined): string => {
    if (!iso) return ''
    const d = new Date(iso)
    // Shift to ART (UTC-3) by subtracting 3h, then read as UTC
    const ar = new Date(d.getTime() - 3 * 60 * 60 * 1000)
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${ar.getUTCFullYear()}-${pad(ar.getUTCMonth() + 1)}-${pad(ar.getUTCDate())}T${pad(ar.getUTCHours())}:${pad(ar.getUTCMinutes())}`
  }

  // Converts a datetime-local string (interpreted as Argentina time, UTC-3) → UTC ISO string
  // e.g. "2026-05-17T15:00" → "2026-05-17T18:00:00.000Z"
  const toUTC = (local: string | null | undefined): string | null => {
    if (!local) return null
    return new Date(local + ':00-03:00').toISOString()
  }

  const [editForm, setEditForm] = useState({
    name: tournament.name ?? '',
    bannerImageUrl: tournament.bannerImageUrl ?? '',
    trophyImageUrl: tournament.trophyImageUrl ?? '',
    description: tournament.description ?? '',
    rules: tournament.rules ?? '',
    format: tournament.format ?? 'DRAFT',
    type: tournament.type ?? 'GROUP_STAGE',
    minPlayers: tournament.minPlayers ?? 10,
    maxPlayers: tournament.maxPlayers ?? '',
    coinsWinner: tournament.coinsWinner ?? 0,
    coinsRunnerUp: tournament.coinsRunnerUp ?? 0,
    discordWebhookUrl: tournament.discordWebhookUrl ?? '',
    faceitHubUrl: tournament.faceitHubUrl ?? '',
    hubQueueIds: (tournament.hubQueueIds ?? []) as string[],
    moderatorIds: (tournament.moderatorIds ?? []) as string[],
    discordUrl: tournament.discordUrl ?? '',
    minFaceitLevel: tournament.minFaceitLevel ?? '',
    maxFaceitLevel: tournament.maxFaceitLevel ?? '',
    isOfficial: tournament.isOfficial ?? false,
    useFixedPrizes: tournament.useFixedPrizes ?? false,
    entryFee: String(tournament.entryFee ?? 0),
    creatorPct: String(tournament.creatorPct ?? 10),
    championPct: String(tournament.championPct ?? 60),
    runnerUpPct: String(tournament.runnerUpPct ?? 20),
    swissWinsToAdvance: String(tournament.swissWinsToAdvance ?? 3),
    swissLossesToEliminate: String(tournament.swissLossesToEliminate ?? 3),
    swissFormatRegular: (tournament.swissFormatRegular ?? 'BO1') as 'BO1' | 'BO3' | 'BO5',
    swissFormatDeciding: (tournament.swissFormatDeciding ?? 'BO3') as 'BO1' | 'BO3' | 'BO5',
    testMode: tournament.testMode ?? false,
    registrationDeadline: toDatetimeLocal(tournament.registrationDeadline),
    scheduledStartAt: toDatetimeLocal(tournament.scheduledStartAt),
    checkInMinutesBefore: tournament.checkInMinutesBefore ?? 0,
    sponsors: ((tournament.sponsors ?? []) as any[]).map((s) => ({ imageUrl: s.imageUrl ?? '', linkUrl: s.linkUrl ?? '' })),
  })

  const openRegistrationMutation = useMutation({
    mutationFn: () => api.put(`/tournaments/${tournamentId}`, { status: 'REGISTRATION_OPEN' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] }),
  })

  const adminRegisterMutation = useMutation({
    mutationFn: ({ userId, coveredByAdmin }: { userId: string; coveredByAdmin: boolean }) =>
      api.post(`/tournaments/${tournamentId}/admin/register`, { userId, coveredByAdmin }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      setAddPlayerQuery('')
      setAddPlayerResults([])
      setPaymentChoice(null)
    },
  })

  const adminRegisterTeamMutation = useMutation({
    mutationFn: ({ userId, faceitTeamId, faceitTeamName, faceitTeamAvatar, coveredByAdmin }: {
      userId: string; faceitTeamId: string; faceitTeamName: string; faceitTeamAvatar?: string | null; coveredByAdmin: boolean
    }) => api.post(`/tournaments/${tournamentId}/admin/register-team`, { userId, faceitTeamId, faceitTeamName, faceitTeamAvatar, coveredByAdmin }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      setAddTeamQuery('')
      setAddTeamResults([])
      setAddTeamSelectedUser(null)
      setAddTeamSelectedFaceit(null)
      setAddTeamResult('✓ Equipo registrado')
      setPaymentChoice(null)
      setTimeout(() => setAddTeamResult(null), 3000)
    },
    onError: (err: any) => {
      setAddTeamResult(`Error: ${err?.response?.data?.error ?? 'No se pudo registrar'}`)
      setPaymentChoice(null)
    },
  })

  // Debounced user search (single player)
  useEffect(() => {
    if (addPlayerQuery.length < 2) { setAddPlayerResults([]); return }
    setAddPlayerLoading(true)
    const t = setTimeout(() => {
      api.get(`/tournaments/${tournamentId}/admin/search-users?q=${encodeURIComponent(addPlayerQuery)}`)
        .then(r => setAddPlayerResults(r.data))
        .catch(() => setAddPlayerResults([]))
        .finally(() => setAddPlayerLoading(false))
    }, 300)
    return () => clearTimeout(t)
  }, [addPlayerQuery, tournamentId])

  // Debounced user search for premade team registration
  useEffect(() => {
    if (addTeamQuery.length < 2) { setAddTeamResults([]); return }
    setAddTeamLoading(true)
    const t = setTimeout(() => {
      api.get(`/tournaments/${tournamentId}/admin/search-users?q=${encodeURIComponent(addTeamQuery)}`)
        .then(r => setAddTeamResults(r.data))
        .catch(() => setAddTeamResults([]))
        .finally(() => setAddTeamLoading(false))
    }, 300)
    return () => clearTimeout(t)
  }, [addTeamQuery, tournamentId])

  const closeTournamentMutation = useMutation({
    mutationFn: () => api.post(`/tournaments/${tournamentId}/close`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      // Refresh coin balance for whoever is currently logged in (may be a participant)
      queryClient.invalidateQueries({ queryKey: ['me'] })
    },
  })

  const deleteTournamentMutation = useMutation({
    mutationFn: () => api.delete(`/tournaments/${tournamentId}`),
    onSuccess: () => { window.location.href = '/tournaments' },
  })

  const [cloneResult, setCloneResult] = useState<{ id: string; name: string; registrationsCopied: number } | null>(null)
  const cloneMutation = useMutation({
    mutationFn: () => api.post(`/tournaments/${tournamentId}/clone`).then(r => r.data),
    onSuccess: (data) => setCloneResult(data),
  })

  const editMutation = useMutation({
    mutationFn: (data: Record<string, any>) => api.put(`/tournaments/${tournamentId}`, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      setEditOpen(false)
    },
  })

  const championshipMutation = useMutation({
    mutationFn: (faceitChampionshipId: string | null) =>
      api.patch(`/tournaments/${tournamentId}/championship`, { faceitChampionshipId }),
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] })
      setChampionshipResult(data?.championship ?? null)
    },
  })

  const isStarted = !['UPCOMING', 'REGISTRATION_OPEN'].includes(tournament.status)
  const isPremade = editForm.format === 'PREMADE'
  const isEditSolo = editForm.format === 'SOLO'
  const isEditSwiss = editForm.type === 'SWISS'
  const isEditPaid = Number(editForm.entryFee) > 0
  const editPctSum = Number(editForm.creatorPct) + Number(editForm.championPct) + Number(editForm.runnerUpPct)

  function handleEditSubmit(e: React.FormEvent) {
    e.preventDefault()
    const payload: Record<string, any> = {
      name: editForm.name,
      bannerImageUrl: editForm.bannerImageUrl.trim() || null,
      trophyImageUrl: editForm.trophyImageUrl.trim() || null,
      description: editForm.description.trim() || null,
      rules: editForm.rules.trim() || null,
      format: editForm.format,
      type: editForm.type,
      minPlayers: Number(editForm.minPlayers),
      maxPlayers: editForm.maxPlayers !== '' ? Number(editForm.maxPlayers) : null,
      coinsWinner: Number(editForm.coinsWinner),
      coinsRunnerUp: Number(editForm.coinsRunnerUp),
      discordWebhookUrl: editForm.discordWebhookUrl.trim() || null,
      faceitHubUrl: editForm.faceitHubUrl.trim() || null,
      hubQueueIds: editForm.hubQueueIds.filter(Boolean),
      moderatorIds: editForm.moderatorIds,
      discordUrl: editForm.discordUrl.trim() || null,
      minFaceitLevel: editForm.minFaceitLevel !== '' ? Number(editForm.minFaceitLevel) : null,
      maxFaceitLevel: editForm.maxFaceitLevel !== '' ? Number(editForm.maxFaceitLevel) : null,
      isOfficial: editForm.isOfficial,
      useFixedPrizes: editForm.useFixedPrizes,
      entryFee: Number(editForm.entryFee),
      creatorPct: Number(editForm.creatorPct),
      championPct: Number(editForm.championPct),
      runnerUpPct: Number(editForm.runnerUpPct),
      swissWinsToAdvance: Number(editForm.swissWinsToAdvance),
      swissLossesToEliminate: Number(editForm.swissLossesToEliminate),
      swissFormatRegular: editForm.swissFormatRegular,
      swissFormatDeciding: editForm.swissFormatDeciding,
      testMode: editForm.testMode,
      registrationDeadline: toUTC(editForm.registrationDeadline),
      scheduledStartAt: toUTC(editForm.scheduledStartAt),
      checkInMinutesBefore: Number(editForm.checkInMinutesBefore) || null,
      sponsors: editForm.sponsors
        .map((s) => ({ imageUrl: s.imageUrl.trim(), linkUrl: (s.linkUrl || '').trim() || null }))
        .filter((s) => s.imageUrl),
    }
    editMutation.mutate(payload)
  }

  return (
    <div className="rounded-xl border border-amber-800/50 bg-amber-950/20 overflow-hidden">

      {/* ── Header — always visible ── */}
      <button
        onClick={() => setCollapsed(v => !v)}
        className="w-full flex items-center justify-between px-4 py-3 hover:bg-white/[0.02] transition-colors"
      >
        <div className="flex items-center gap-2.5">
          <span className="text-base leading-none">⚙</span>
          <span className="font-bold text-amber-400 text-sm uppercase tracking-wider">
            {isGlobalAdmin ? 'Panel Admin' : 'Panel Organizador'}
          </span>
          {tournament.testMode && (
            <span className="text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-400 border border-orange-500/25">
              TEST
            </span>
          )}
        </div>
        <FaChevronDown className={`text-amber-600/60 w-3 h-3 transition-transform duration-200 ${collapsed ? '' : 'rotate-180'}`} />
      </button>

      {!collapsed && (
        <div className="border-t border-amber-800/40 divide-y divide-slate-800/40">

          {/* ──────────── Section: Acciones ──────────── */}
          <div className="px-4 py-4 space-y-2.5">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">Acciones</p>

            {tournament.status === 'UPCOMING' && (
              <button
                onClick={() => openRegistrationMutation.mutate()}
                disabled={openRegistrationMutation.isPending}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold bg-brand-500/15 border border-brand-500/30 text-brand-300 hover:bg-brand-500/22 hover:border-brand-400/45 transition-all disabled:opacity-50"
              >
                {openRegistrationMutation.isPending && <Spinner size="xs" />}
                {openRegistrationMutation.isPending ? 'Abriendo...' : 'Abrir inscripciones'}
              </button>
            )}
            {tournament.status === 'REGISTRATION_OPEN' && tournament.format !== 'SOLO' && (
              <Link
                to={`/tournaments/${tournamentId}/draft`}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-bold bg-brand-500 border border-brand-400/60 text-white hover:bg-brand-400 hover:shadow-[0_0_20px_rgba(6,182,212,0.3)] transition-all"
              >
                {tournament.format === 'PREMADE' ? '→ Configurar zonas' : '→ Ir al Draft'}
              </Link>
            )}
            {tournament.status === 'ONGOING' && (
              <button
                onClick={() => setShowCloseConfirm(true)}
                className="w-full px-4 py-2.5 rounded-lg text-sm font-semibold border border-amber-700/50 text-amber-300/90 bg-amber-900/15 hover:bg-amber-900/30 hover:border-amber-600/60 transition-all"
              >
                Cerrar torneo
              </button>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => {
                  setEditForm({
                    name: tournament.name ?? '',
                    bannerImageUrl: tournament.bannerImageUrl ?? '',
                    trophyImageUrl: tournament.trophyImageUrl ?? '',
                    description: tournament.description ?? '',
                    rules: tournament.rules ?? '',
                    format: tournament.format ?? 'DRAFT',
                    type: tournament.type ?? 'GROUP_STAGE',
                    minPlayers: tournament.minPlayers ?? 10,
                    maxPlayers: tournament.maxPlayers ?? '',
                    coinsWinner: tournament.coinsWinner ?? 0,
                    coinsRunnerUp: tournament.coinsRunnerUp ?? 0,
                    discordWebhookUrl: tournament.discordWebhookUrl ?? '',
                    faceitHubUrl: tournament.faceitHubUrl ?? '',
                    hubQueueIds: (tournament.hubQueueIds ?? []) as string[],
                    moderatorIds: (tournament.moderatorIds ?? []) as string[],
                    discordUrl: tournament.discordUrl ?? '',
                    minFaceitLevel: tournament.minFaceitLevel ?? '',
                    maxFaceitLevel: tournament.maxFaceitLevel ?? '',
                    isOfficial: tournament.isOfficial ?? false,
                    useFixedPrizes: tournament.useFixedPrizes ?? false,
                    entryFee: String(tournament.entryFee ?? 0),
                    creatorPct: String(tournament.creatorPct ?? 10),
                    championPct: String(tournament.championPct ?? 60),
                    runnerUpPct: String(tournament.runnerUpPct ?? 20),
                    swissWinsToAdvance: String(tournament.swissWinsToAdvance ?? 3),
                    swissLossesToEliminate: String(tournament.swissLossesToEliminate ?? 3),
                    swissFormatRegular: (tournament.swissFormatRegular ?? 'BO1') as 'BO1' | 'BO3' | 'BO5',
                    swissFormatDeciding: (tournament.swissFormatDeciding ?? 'BO3') as 'BO1' | 'BO3' | 'BO5',
                    testMode: tournament.testMode ?? false,
                    registrationDeadline: toDatetimeLocal(tournament.registrationDeadline),
                    scheduledStartAt: toDatetimeLocal(tournament.scheduledStartAt),
                    checkInMinutesBefore: tournament.checkInMinutesBefore ?? 0,
                    sponsors: ((tournament.sponsors ?? []) as any[]).map((s) => ({ imageUrl: s.imageUrl ?? '', linkUrl: s.linkUrl ?? '' })),
                  })
                  setEditOpen(v => !v)
                }}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-800/60 border border-slate-700/50 text-slate-300 hover:bg-slate-700/60 hover:text-white hover:border-slate-600/60 transition-all"
              >
                {editOpen ? 'Cancelar' : 'Editar'}
              </button>
              <button
                onClick={() => { setCloneResult(null); cloneMutation.mutate() }}
                disabled={cloneMutation.isPending}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-800/60 border border-slate-700/50 text-slate-300 hover:bg-slate-700/60 hover:text-white hover:border-slate-600/60 transition-all disabled:opacity-50"
              >
                {cloneMutation.isPending ? 'Clonando...' : 'Duplicar'}
              </button>
            </div>

            {cloneMutation.isError && <p className="text-xs text-red-400">Error al clonar el torneo.</p>}
            {cloneResult && (
              <div className="rounded-lg border border-emerald-600/30 bg-emerald-500/8 px-3 py-2.5 space-y-1">
                <p className="text-xs font-semibold text-emerald-300">✓ Copia creada</p>
                <p className="text-xs text-slate-300 truncate">{cloneResult.name}</p>
                <p className="text-xs text-slate-500">
                  {cloneResult.registrationsCopied} participante{cloneResult.registrationsCopied !== 1 ? 's' : ''} copiado{cloneResult.registrationsCopied !== 1 ? 's' : ''} · modo test · sin cobros
                </p>
                <Link to={`/tournaments/${cloneResult.id}`} className="text-xs text-brand-400 hover:text-brand-300 underline underline-offset-2">
                  Abrir copia →
                </Link>
              </div>
            )}
          </div>

          {/* ──────────── Section: Inscribir participantes ──────────── */}
          <div className="px-4 py-4 space-y-2.5">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">
              {tournament.format === 'PREMADE' ? 'Inscribir equipo' : 'Agregar jugador'}
            </p>

            {/* Add player — DRAFT / SOLO */}
            {tournament.format !== 'PREMADE' && (
              <>
                <div className="relative">
                  <input
                    type="text"
                    value={addPlayerQuery}
                    onChange={e => setAddPlayerQuery(e.target.value)}
                    placeholder="Buscar por nombre de Steam..."
                    className="input w-full text-sm pr-8"
                  />
                  {addPlayerLoading && (
                    <div className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 border border-slate-400 border-t-transparent rounded-full animate-spin" />
                  )}
                </div>
                {addPlayerResults.length > 0 && (
                  <div className="rounded-lg border border-slate-700 bg-slate-900 overflow-hidden divide-y divide-slate-800">
                    {addPlayerResults.map(u => (
                      <div key={u.id} className="flex items-center gap-2.5 px-3 py-2">
                        {u.steamAvatar
                          ? <img src={u.steamAvatar} alt="" className="w-7 h-7 rounded-full shrink-0" />
                          : <div className="w-7 h-7 rounded-full bg-slate-700 shrink-0 flex items-center justify-center text-xs font-bold text-slate-400">{u.steamUsername[0]}</div>
                        }
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-slate-200 truncate">{u.steamUsername}</p>
                          {u.faceitNickname && <p className="text-[10px] text-slate-500 truncate">{u.faceitNickname}</p>}
                        </div>
                        {u.registrationStatus === 'CONFIRMED'
                          ? <span className="text-[10px] font-bold text-green-400 shrink-0">Ya inscripto</span>
                          : u.registrationStatus === 'WAITLISTED'
                            ? <button
                                onClick={() => adminRegisterMutation.mutate({ userId: u.id, coveredByAdmin: false })}
                                disabled={adminRegisterMutation.isPending}
                                className="text-xs font-semibold px-3 py-1 rounded-lg bg-brand-500/15 text-brand-400 hover:bg-brand-500/25 border border-brand-500/25 transition-colors disabled:opacity-50 shrink-0"
                              >
                                {adminRegisterMutation.isPending ? '...' : 'Promover'}
                              </button>
                            : tournament.entryFee > 0
                              ? <button
                                  onClick={() => setPaymentChoice({ type: 'player', user: u })}
                                  className="text-xs font-semibold px-3 py-1 rounded-lg bg-brand-500/15 text-brand-400 hover:bg-brand-500/25 border border-brand-500/25 transition-colors shrink-0"
                                >
                                  Registrar
                                </button>
                              : <button
                                  onClick={() => adminRegisterMutation.mutate({ userId: u.id, coveredByAdmin: false })}
                                  disabled={adminRegisterMutation.isPending}
                                  className="text-xs font-semibold px-3 py-1 rounded-lg bg-brand-500/15 text-brand-400 hover:bg-brand-500/25 border border-brand-500/25 transition-colors disabled:opacity-50 shrink-0"
                                >
                                  {adminRegisterMutation.isPending ? '...' : 'Registrar'}
                                </button>
                        }
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {/* Add team — PREMADE */}
            {tournament.format === 'PREMADE' && (
              <div className="space-y-2">
                {!addTeamSelectedUser ? (
                  <>
                    <div className="relative">
                      <input
                        type="text"
                        value={addTeamQuery}
                        onChange={e => setAddTeamQuery(e.target.value)}
                        placeholder="Buscar capitán por nombre de Steam..."
                        className="input w-full text-sm pr-8"
                      />
                      {addTeamLoading && (
                        <div className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 border border-slate-400 border-t-transparent rounded-full animate-spin" />
                      )}
                    </div>
                    {addTeamResults.length > 0 && (
                      <div className="rounded-lg border border-slate-700 bg-slate-900 overflow-hidden divide-y divide-slate-800">
                        {addTeamResults.map(u => (
                          <button
                            key={u.id}
                            onClick={() => { setAddTeamSelectedUser(u); setAddTeamQuery(''); setAddTeamResults([]) }}
                            className="w-full flex items-center gap-2.5 px-3 py-2 hover:bg-slate-800 transition-colors text-left"
                          >
                            {u.steamAvatar
                              ? <img src={u.steamAvatar} alt="" className="w-7 h-7 rounded-full shrink-0" />
                              : <div className="w-7 h-7 rounded-full bg-slate-700 shrink-0 flex items-center justify-center text-xs font-bold text-slate-400">{u.steamUsername[0]}</div>
                            }
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-semibold text-slate-200 truncate">{u.steamUsername}</p>
                              {u.faceitNickname && <p className="text-[10px] text-slate-500 truncate">{u.faceitNickname}</p>}
                            </div>
                            {u.registrationStatus === 'CONFIRMED' && (
                              <span className="text-[10px] font-bold text-amber-400 shrink-0">Ya inscripto</span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 p-2 rounded-lg bg-slate-800/60 border border-slate-700">
                      {addTeamSelectedUser.steamAvatar
                        ? <img src={addTeamSelectedUser.steamAvatar} alt="" className="w-7 h-7 rounded-full shrink-0" />
                        : <div className="w-7 h-7 rounded-full bg-slate-700 shrink-0 flex items-center justify-center text-xs font-bold text-slate-400">{addTeamSelectedUser.steamUsername[0]}</div>
                      }
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-slate-200 truncate">{addTeamSelectedUser.steamUsername}</p>
                        {addTeamSelectedUser.faceitNickname && <p className="text-[10px] text-slate-500 truncate">{addTeamSelectedUser.faceitNickname}</p>}
                      </div>
                      <button
                        onClick={() => { setAddTeamSelectedUser(null); setAddTeamSelectedFaceit(null) }}
                        className="text-xs text-slate-500 hover:text-slate-300 shrink-0 px-1"
                      >
                        ✕
                      </button>
                    </div>
                    <p className="text-[10px] text-slate-500 uppercase tracking-wider font-semibold">Seleccioná el equipo</p>
                    <FaceitTeamPicker
                      teams={captainFaceitTeams}
                      loading={loadingCaptainTeams}
                      selectedTeamId={addTeamSelectedFaceit?.teamId ?? ''}
                      onSelect={(teamId, name, avatar) => setAddTeamSelectedFaceit({ teamId, name, avatar })}
                    />
                    {addTeamSelectedFaceit && (
                      <button
                        onClick={() => {
                          const teamArgs = {
                            faceitTeamId: addTeamSelectedFaceit.teamId,
                            faceitTeamName: addTeamSelectedFaceit.name,
                            faceitTeamAvatar: addTeamSelectedFaceit.avatar,
                          }
                          if (tournament.entryFee > 0) {
                            setPaymentChoice({ type: 'team', user: addTeamSelectedUser, teamArgs })
                          } else {
                            adminRegisterTeamMutation.mutate({ userId: addTeamSelectedUser.id, coveredByAdmin: false, ...teamArgs })
                          }
                        }}
                        disabled={adminRegisterTeamMutation.isPending}
                        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold bg-brand-500/15 border border-brand-500/30 text-brand-300 hover:bg-brand-500/22 transition-all disabled:opacity-50"
                      >
                        {adminRegisterTeamMutation.isPending && <span className="w-3.5 h-3.5 border border-brand-400 border-t-transparent rounded-full animate-spin shrink-0" />}
                        {adminRegisterTeamMutation.isPending ? 'Registrando...' : `Registrar "${addTeamSelectedFaceit.name}"`}
                      </button>
                    )}
                  </div>
                )}
                {addTeamResult && (
                  <p className={`text-xs font-semibold ${addTeamResult.startsWith('✓') ? 'text-green-400' : 'text-red-400'}`}>
                    {addTeamResult}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* ──────────── Section: Seeding (PREMADE + GROUP_STAGE only) ──────────── */}
          {tournament.format === 'PREMADE' && tournament.type === 'GROUP_STAGE' && (
            <SeedingPanel
              tournamentId={tournamentId}
              registrations={tournament.registrations ?? []}
            />
          )}

          {/* ──────────── Section: Zona peligrosa ──────────── */}
          <div className="px-4 py-3">
            <button
              onClick={() => setShowDeleteConfirm(true)}
              disabled={deleteTournamentMutation.isPending}
              className="w-full px-4 py-2.5 rounded-lg text-sm font-semibold border border-red-900/50 text-red-500/75 bg-transparent hover:bg-red-950/40 hover:border-red-800/60 hover:text-red-400 transition-all disabled:opacity-50"
            >
              {deleteTournamentMutation.isPending ? 'Eliminando...' : 'Eliminar torneo'}
            </button>
          </div>

          {/* ──────────── Edit form (inline, collapsible) ──────────── */}
          {editOpen && (
            <div className="px-4 pb-5 pt-4 border-t border-brand-800/50">
              <form onSubmit={handleEditSubmit} className="space-y-4">

          {/* ── Tab bar ─────────────────────────────────────────────────── */}
          <div className="flex gap-1 bg-slate-800/60 rounded-xl p-1">
            {([
              { key: 'info',       label: 'Información' },
              { key: 'estructura', label: 'Estructura'  },
              { key: 'calendario', label: 'Calendario'  },
            ] as const).map(t => (
              <button
                key={t.key}
                type="button"
                onClick={() => setEditTab(t.key)}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  editTab === t.key
                    ? 'bg-slate-700 text-slate-100 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* ── Tab: Información ────────────────────────────────────────── */}
          {editTab === 'info' && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Nombre</label>
                <input
                  className="input w-full text-sm"
                  value={editForm.name}
                  onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))}
                  required
                />
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">Descripción <span className="text-slate-400 text-[10px] uppercase tracking-wide">Opcional</span></label>
                <textarea
                  className="input w-full text-sm resize-none"
                  rows={3}
                  value={editForm.description}
                  onChange={e => setEditForm(f => ({ ...f, description: e.target.value }))}
                />
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">Reglas <span className="text-slate-400 text-[10px] uppercase tracking-wide">Opcional</span></label>
                <textarea
                  className="input w-full text-sm resize-none"
                  rows={5}
                  value={editForm.rules}
                  onChange={e => setEditForm(f => ({ ...f, rules: e.target.value }))}
                />
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">Banner (URL) <span className="text-slate-400 text-[10px] uppercase tracking-wide">Opcional</span></label>
                <input
                  type="url"
                  className="input w-full text-sm"
                  placeholder="https://..."
                  value={editForm.bannerImageUrl}
                  onChange={e => setEditForm(f => ({ ...f, bannerImageUrl: e.target.value }))}
                />
                {editForm.bannerImageUrl && (
                  <img
                    src={editForm.bannerImageUrl}
                    alt="Preview banner"
                    className="mt-1 w-full h-20 object-cover rounded-lg border border-slate-700"
                    onError={e => { (e.target as HTMLImageElement).style.display = 'none' }}
                  />
                )}
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">Imagen del trofeo (URL) <span className="text-slate-400 text-[10px] uppercase tracking-wide">Opcional</span></label>
                <input
                  type="url"
                  className="input w-full text-sm"
                  placeholder="https://..."
                  value={editForm.trophyImageUrl}
                  onChange={e => setEditForm(f => ({ ...f, trophyImageUrl: e.target.value }))}
                />
                {editForm.trophyImageUrl && (
                  <div className="mt-1 flex items-center gap-3 p-2 rounded-lg border border-slate-700 bg-slate-800/50">
                    <img
                      src={editForm.trophyImageUrl}
                      alt="Preview trofeo"
                      className="w-12 h-12 object-contain drop-shadow-[0_0_8px_rgba(234,179,8,0.5)]"
                      onError={e => { (e.target as HTMLImageElement).style.display = 'none' }}
                    />
                    <span className="text-xs text-slate-500">Preview del trofeo</span>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <label className="block text-xs text-zinc-400 mb-1">Sponsors <span className="text-slate-400 text-[10px] uppercase tracking-wide">Opcional</span></label>
                <p className="text-[11px] text-slate-500">Logos/banners que se muestran a los costados de la página. El link es opcional.</p>
                {editForm.sponsors.map((s, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <div className="w-11 h-11 rounded-lg bg-slate-800/60 border border-slate-700 flex items-center justify-center overflow-hidden shrink-0">
                      {s.imageUrl ? (
                        <img src={s.imageUrl} alt="" className="w-full h-full object-contain" onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
                      ) : (
                        <span className="text-slate-600 text-sm">🏷️</span>
                      )}
                    </div>
                    <div className="flex-1 space-y-1.5">
                      <input
                        className="input w-full text-sm"
                        placeholder="Imagen (URL)"
                        value={s.imageUrl}
                        onChange={e => setEditForm(f => ({ ...f, sponsors: f.sponsors.map((x, idx) => idx === i ? { ...x, imageUrl: e.target.value } : x) }))}
                      />
                      <input
                        className="input w-full text-sm"
                        placeholder="Link (opcional)"
                        value={s.linkUrl}
                        onChange={e => setEditForm(f => ({ ...f, sponsors: f.sponsors.map((x, idx) => idx === i ? { ...x, linkUrl: e.target.value } : x) }))}
                      />
                    </div>
                    <button type="button" onClick={() => setEditForm(f => ({ ...f, sponsors: f.sponsors.filter((_, idx) => idx !== i) }))} className="text-slate-500 hover:text-red-400 text-sm mt-1">✕</button>
                  </div>
                ))}
                <button type="button" onClick={() => setEditForm(f => ({ ...f, sponsors: [...f.sponsors, { imageUrl: '', linkUrl: '' }] }))} className="text-xs text-brand-400 hover:text-brand-300">
                  + Agregar sponsor
                </button>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">Canal de Discord (Webhook) <span className="text-slate-400 text-[10px] uppercase tracking-wide">Opcional</span></label>
                <input
                  type="url"
                  className="input w-full text-sm font-mono"
                  placeholder="https://discord.com/api/webhooks/..."
                  value={editForm.discordWebhookUrl}
                  onChange={e => setEditForm(f => ({ ...f, discordWebhookUrl: e.target.value }))}
                />
                <p className="text-xs text-slate-500 mt-1">
                  Los eventos del torneo se publicarán automáticamente en ese canal.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Hub de FACEIT <span className="text-slate-400 text-[10px] uppercase tracking-wide">Opcional</span></label>
                  <input
                    className="input w-full text-sm"
                    placeholder="https://www.faceit.com/en/hub/..."
                    value={editForm.faceitHubUrl}
                    onChange={e => setEditForm(f => ({ ...f, faceitHubUrl: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Discord del torneo <span className="text-slate-400 text-[10px] uppercase tracking-wide">Opcional</span></label>
                  <input
                    className="input w-full text-sm"
                    placeholder="https://discord.gg/..."
                    value={editForm.discordUrl}
                    onChange={e => setEditForm(f => ({ ...f, discordUrl: e.target.value }))}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-400">Hub Queue IDs <span className="text-slate-400">(opcional)</span></label>
                <div className="space-y-2">
                  {editForm.hubQueueIds.map((qid: string, idx: number) => (
                    <div key={idx} className="flex gap-2">
                      <input
                        className="input text-sm flex-1 font-mono"
                        placeholder="893f5be2-4ee6-4896-a82e-3dc054fe2c5f"
                        value={qid}
                        onChange={e => {
                          const next = [...editForm.hubQueueIds]
                          next[idx] = e.target.value.trim()
                          setEditForm((f: any) => ({ ...f, hubQueueIds: next }))
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => setEditForm((f: any) => ({ ...f, hubQueueIds: editForm.hubQueueIds.filter((_: string, i: number) => i !== idx) }))}
                        className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-red-900/40 text-slate-400 hover:text-red-400 border border-slate-700 transition-colors text-xs"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setEditForm((f: any) => ({ ...f, hubQueueIds: [...editForm.hubQueueIds, ''] }))}
                    className="text-xs text-brand-400 hover:text-brand-300 flex items-center gap-1"
                  >
                    + Agregar queue ID
                  </button>
                </div>
                <p className="text-xs text-slate-500 mt-1">UUID del queue del hub de FACEIT para sync de resultados.</p>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-400">Moderadores <span className="text-slate-400">(opcional)</span></label>
                <ModeratorPicker
                  value={editForm.moderatorIds}
                  onChange={ids => setEditForm((f: any) => ({ ...f, moderatorIds: ids }))}
                />
                <p className="text-xs text-slate-500">Pueden editar resultados y hacer sync de hub. No pueden gestionar inscripciones ni editar el torneo.</p>
              </div>
            </div>
          )}

          {/* ── Tab: Estructura ─────────────────────────────────────────── */}
          {editTab === 'estructura' && (
            <div className="space-y-3">
              {isStarted && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/8 px-3 py-2">
                  <span className="text-amber-400 text-sm shrink-0 mt-0.5">⚠</span>
                  <p className="text-xs text-amber-300/80 leading-snug">
                    El torneo ya inició. Modificar formato, tipo de bracket, cupos o fees puede afectar el bracket y las inscripciones activas.
                  </p>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Formato</label>
                  <select
                    className="input w-full text-sm"
                    value={editForm.format}
                    onChange={e => setEditForm(f => ({
                      ...f,
                      format: e.target.value,
                      type: e.target.value === 'SOLO' ? 'DIRECT_ELIMINATION' : f.type,
                    }))}
                  >
                    <option value="DRAFT">Draft</option>
                    <option value="PREMADE">Premade</option>
                    <option value="SOLO">1v1 Solo</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Tipo de bracket</label>
                  {isEditSolo ? (
                    <p className="input w-full text-sm bg-slate-800/50 text-slate-500 cursor-default">
                      Eliminación directa (fijo)
                    </p>
                  ) : (
                    <select
                      className="input w-full text-sm"
                      value={editForm.type}
                      onChange={e => setEditForm(f => ({ ...f, type: e.target.value }))}
                    >
                      <option value="GROUP_STAGE">Grupos + Playoff</option>
                      <option value="DIRECT_ELIMINATION">Eliminación directa</option>
                      <option value="DOUBLE_ELIMINATION">Doble Eliminación</option>
                      <option value="SWISS">Swiss System</option>
                    </select>
                  )}
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">{isPremade ? 'Mín. equipos' : 'Mín. jugadores'}</label>
                  <NumberInput value={editForm.minPlayers} min={2} onChange={v => setEditForm(f => ({ ...f, minPlayers: Number(v) }))} />
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">{isPremade ? 'Máx. equipos' : 'Máx. jugadores'} <span className="text-slate-400 text-[10px] uppercase tracking-wide">Opcional</span></label>
                  <NumberInput value={editForm.maxPlayers} min={2} allowEmpty placeholder="Sin límite" onChange={v => setEditForm(f => ({ ...f, maxPlayers: v }))} />
                </div>
              </div>

              {/* Entry fee */}
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Fee de entrada (coins)</label>
                <NumberInput
                  value={editForm.entryFee} min={0} step={100}
                  placeholder="0 = torneo gratis"
                  onChange={v => setEditForm(f => ({ ...f, entryFee: v }))}
                />
                <p className="text-xs text-slate-500 mt-1">
                  {isEditPaid ? 'Torneo de pago — el prize pool crece con cada inscripción.' : 'Torneo gratis. Podés definir un prize pool fijo abajo.'}
                </p>
              </div>

              {/* Real-money prize toggle */}
              <button
                type="button"
                onClick={() => setEditForm(f => ({ ...f, useFixedPrizes: !f.useFixedPrizes }))}
                className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border-2 transition-all ${
                  editForm.useFixedPrizes
                    ? 'border-green-500/60 bg-green-500/8 text-green-300'
                    : 'border-slate-700/60 bg-slate-800/40 text-slate-400 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center gap-3 text-left">
                  <span className="text-xl shrink-0">💵</span>
                  <div>
                    <p className={`text-sm font-semibold ${editForm.useFixedPrizes ? 'text-green-300' : 'text-slate-300'}`}>
                      Premio en dinero real
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      No se acreditan coins al finalizar. El premio se entrega manualmente.
                    </p>
                  </div>
                </div>
                <div className={`shrink-0 w-5 h-5 rounded border-2 flex items-center justify-center transition-all ${
                  editForm.useFixedPrizes
                    ? 'bg-green-500 border-green-500 text-white'
                    : 'border-slate-600 bg-slate-800'
                }`}>
                  {editForm.useFixedPrizes && (
                    <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12"/>
                    </svg>
                  )}
                </div>
              </button>

              {/* Prize amounts */}
              {(!isEditPaid || editForm.useFixedPrizes) && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">
                      {editForm.useFixedPrizes ? 'Premio 1° (ARS $)' : 'Coins ganador'}
                    </label>
                    <NumberInput value={editForm.coinsWinner} min={0} step={100} onChange={v => setEditForm(f => ({ ...f, coinsWinner: Number(v) }))} />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">
                      {editForm.useFixedPrizes ? 'Premio 2° (ARS $)' : 'Coins runner-up'}
                    </label>
                    <NumberInput value={editForm.coinsRunnerUp} min={0} step={100} onChange={v => setEditForm(f => ({ ...f, coinsRunnerUp: Number(v) }))} />
                  </div>
                </div>
              )}

              {/* Percentage distribution for paid tournaments */}
              {isEditPaid && !editForm.useFixedPrizes && (
                <div className={`space-y-2 rounded-xl border p-3 ${editPctSum !== 90 ? 'border-amber-500/40 bg-amber-500/5' : 'border-brand-500/30 bg-brand-500/5'}`}>
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-300">Distribución del prize pool</p>
                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${editPctSum === 90 ? 'bg-green-500/20 text-green-400' : 'bg-amber-500/20 text-amber-400'}`}>
                      {editPctSum} / 90%
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {([
                      { key: 'creatorPct'  as const, label: '🎯 Organizador', color: 'text-blue-400'   },
                      { key: 'championPct' as const, label: '🏆 Campeón',     color: 'text-yellow-400' },
                      { key: 'runnerUpPct' as const, label: '🥈 Subcampeón',  color: 'text-slate-300'  },
                    ] as const).map(({ key, label, color }) => (
                      <div key={key} className="space-y-1">
                        <label className="block text-[10px] text-zinc-400">{label}</label>
                        <div className="flex items-baseline gap-0.5">
                          <input
                            type="number" inputMode="numeric"
                            className={`input w-full text-sm font-bold text-center ${color}`}
                            value={editForm[key]} min={0} max={90}
                            onChange={e => setEditForm(f => ({ ...f, [key]: e.target.value }))}
                          />
                          <span className={`text-xs font-semibold ${color} opacity-70 ml-0.5`}>%</span>
                        </div>
                      </div>
                    ))}
                  </div>
                  {editPctSum !== 90 && (
                    <p className="text-xs text-amber-400">Los % deben sumar exactamente 90.</p>
                  )}
                </div>
              )}

              {/* FACEIT level filter */}
              {editForm.format !== 'PREMADE' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs text-zinc-400">Filtro de nivel FACEIT <span className="text-slate-400 text-[10px] uppercase tracking-wide">Opcional</span></label>
                    {(Number(editForm.minFaceitLevel) !== 1 || Number(editForm.maxFaceitLevel || 10) !== 10) && (
                      <button
                        type="button"
                        onClick={() => setEditForm(f => ({ ...f, minFaceitLevel: '1', maxFaceitLevel: '10' }))}
                        className="text-xs text-slate-400 hover:text-slate-200 transition-colors"
                      >
                        Restablecer
                      </button>
                    )}
                  </div>
                  <RangeSlider
                    min={1} max={10}
                    value={[Number(editForm.minFaceitLevel) || 1, Number(editForm.maxFaceitLevel || 10) || 10]}
                    onChange={([lo, hi]) => setEditForm(f => ({ ...f, minFaceitLevel: String(lo), maxFaceitLevel: String(hi) }))}
                  />
                  <p className="text-xs text-slate-500">
                    {Number(editForm.minFaceitLevel) <= 1 && Number(editForm.maxFaceitLevel || 10) >= 10
                      ? 'Sin restricción de nivel.'
                      : `Solo jugadores de nivel ${editForm.minFaceitLevel} al ${editForm.maxFaceitLevel}.`}
                  </p>
                </div>
              )}

              {/* Swiss match formats — only shown for Swiss tournaments */}
              {isEditSwiss && (
                <div>
                  <p className="text-xs text-zinc-500 uppercase tracking-wider mb-2">Formatos de partidos</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">Partidos normales</label>
                      <select className="input w-full text-sm" value={editForm.swissFormatRegular} onChange={e => setEditForm(f => ({ ...f, swissFormatRegular: e.target.value as 'BO1' | 'BO3' | 'BO5' }))}>
                        <option value="BO1">BO1</option><option value="BO3">BO3</option><option value="BO5">BO5</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">Partidos decisivos</label>
                      <select className="input w-full text-sm" value={editForm.swissFormatDeciding} onChange={e => setEditForm(f => ({ ...f, swissFormatDeciding: e.target.value as 'BO1' | 'BO3' | 'BO5' }))}>
                        <option value="BO1">BO1</option><option value="BO3">BO3</option><option value="BO5">BO5</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">Victorias para avanzar</label>
                      <NumberInput value={editForm.swissWinsToAdvance} min={1} max={5} onChange={v => setEditForm(f => ({ ...f, swissWinsToAdvance: v }))} />
                    </div>
                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">Derrotas para eliminar</label>
                      <NumberInput value={editForm.swissLossesToEliminate} min={1} max={5} onChange={v => setEditForm(f => ({ ...f, swissLossesToEliminate: v }))} />
                    </div>
                  </div>
                </div>
              )}

              {/* isOfficial toggle — admin only */}
              {isGlobalAdmin && (
                <button
                  type="button"
                  onClick={() => setEditForm(f => ({ ...f, isOfficial: !f.isOfficial }))}
                  className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border-2 transition-all ${
                    editForm.isOfficial
                      ? 'border-yellow-500/60 bg-yellow-500/8 text-yellow-300'
                      : 'border-slate-700/60 bg-slate-800/40 text-slate-400 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center gap-3 text-left">
                    <span className="text-xl shrink-0">🏅</span>
                    <div>
                      <p className={`text-sm font-semibold ${editForm.isOfficial ? 'text-yellow-300' : 'text-slate-300'}`}>
                        Torneo Oficial de la Plataforma
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Las estadísticas se acumulan en el Leaderboard global.
                      </p>
                    </div>
                  </div>
                  <div className={`shrink-0 w-5 h-5 rounded border-2 flex items-center justify-center transition-all ${editForm.isOfficial ? 'bg-yellow-500 border-yellow-500 text-white' : 'border-slate-600 bg-slate-800'}`}>
                    {editForm.isOfficial && <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>}
                  </div>
                </button>
              )}

              {/* testMode toggle — admin only */}
              {isGlobalAdmin && (
                <button
                  type="button"
                  onClick={() => setEditForm(f => ({ ...f, testMode: !f.testMode }))}
                  className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border-2 transition-all ${
                    editForm.testMode
                      ? 'border-orange-500/60 bg-orange-500/8 text-orange-300'
                      : 'border-slate-700/60 bg-slate-800/40 text-slate-400 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center gap-3 text-left">
                    <span className="text-xl shrink-0">🧪</span>
                    <div>
                      <p className={`text-sm font-semibold ${editForm.testMode ? 'text-orange-300' : 'text-slate-300'}`}>
                        Modo Test
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        El torneo solo es visible para el admin.
                      </p>
                    </div>
                  </div>
                  <div className={`shrink-0 w-5 h-5 rounded border-2 flex items-center justify-center transition-all ${editForm.testMode ? 'bg-orange-500 border-orange-500 text-white' : 'border-slate-600 bg-slate-800'}`}>
                    {editForm.testMode && <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>}
                  </div>
                </button>
              )}
            </div>
          )}

          {/* ── Tab: Calendario ─────────────────────────────────────────── */}
          {editTab === 'calendario' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Cierre de inscripción <span className="text-slate-400 text-[10px] uppercase tracking-wide">Opcional</span></label>
                  <input
                    type="datetime-local"
                    className="input w-full text-sm"
                    value={editForm.registrationDeadline}
                    onChange={e => setEditForm(f => ({ ...f, registrationDeadline: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Inicio programado <span className="text-slate-400 text-[10px] uppercase tracking-wide">Opcional</span></label>
                  <input
                    type="datetime-local"
                    className="input w-full text-sm"
                    value={editForm.scheduledStartAt}
                    onChange={e => setEditForm(f => ({ ...f, scheduledStartAt: e.target.value }))}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">Check-in <span className="text-slate-400 text-[10px] uppercase tracking-wide">Opcional</span></label>
                <select
                  className="input w-full text-sm"
                  value={editForm.checkInMinutesBefore}
                  onChange={e => setEditForm(f => ({ ...f, checkInMinutesBefore: Number(e.target.value) }))}
                >
                  <option value={0}>Sin check-in</option>
                  <option value={10}>10 min antes</option>
                  <option value={30}>30 min antes</option>
                  <option value={60}>60 min antes</option>
                  <option value={90}>90 min antes</option>
                  <option value={120}>120 min antes</option>
                </select>
                {editForm.checkInMinutesBefore > 0 && editForm.scheduledStartAt && (() => {
                  const start = new Date(editForm.scheduledStartAt + ':00-03:00')
                  const opensAt = new Date(start.getTime() - (editForm.checkInMinutesBefore + 15) * 60000)
                  const closesAt = new Date(start.getTime() - 15 * 60000)
                  const fmt = (d: Date) => d.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
                  return <p className="text-xs text-yellow-400 mt-1">⏰ Abre {fmt(opensAt)} · Cierra {fmt(closesAt)}</p>
                })()}
              </div>
            </div>
          )}


                <button
                  type="submit"
                  disabled={editMutation.isPending}
                  className="btn-primary text-sm w-full"
                >
                  {editMutation.isPending ? 'Guardando...' : 'Guardar cambios'}
                </button>
                {editMutation.isError && (
                  <p className="text-xs text-red-400">Error al guardar. Intentá de nuevo.</p>
                )}
            </form>
            </div>
          )}

        </div>
      )}

      {/* ── Payment choice modal ── */}
      {paymentChoice && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setPaymentChoice(null)}>
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
          <div className="relative z-10 w-full max-w-sm rounded-2xl border border-slate-700/60 bg-slate-950 shadow-2xl p-5 space-y-4" onClick={e => e.stopPropagation()}>
            <div>
              <p className="text-sm font-bold text-white">¿Quién cubre el fee de entrada?</p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {paymentChoice.type === 'team'
                  ? `Registrando equipo "${paymentChoice.teamArgs?.faceitTeamName}" — capitán: ${paymentChoice.user.steamUsername}`
                  : `Registrando a ${paymentChoice.user.steamUsername}`}
              </p>
            </div>

            <div className="space-y-2">
              {(paymentChoice.user.coins ?? 0) >= tournament.entryFee ? (
                <button
                  onClick={() => {
                    if (paymentChoice.type === 'player') {
                      adminRegisterMutation.mutate({ userId: paymentChoice.user.id, coveredByAdmin: false })
                    } else if (paymentChoice.teamArgs) {
                      adminRegisterTeamMutation.mutate({ userId: paymentChoice.user.id, coveredByAdmin: false, ...paymentChoice.teamArgs })
                    }
                  }}
                  disabled={adminRegisterMutation.isPending || adminRegisterTeamMutation.isPending}
                  className="w-full flex items-center justify-between px-4 py-3 rounded-xl border border-slate-700/50 bg-slate-900/60 hover:border-brand-500/40 hover:bg-brand-500/5 transition-all text-left disabled:opacity-50"
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-200">Cobrar al usuario</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {paymentChoice.user.steamUsername} tiene <span className="text-yellow-300 font-medium">{(paymentChoice.user.coins ?? 0).toLocaleString()} coins</span>
                    </p>
                  </div>
                  <FaCoins className="w-4 h-4 text-yellow-400/60 shrink-0" />
                </button>
              ) : (
                <div className="w-full flex items-center justify-between px-4 py-3 rounded-xl border border-slate-800/40 bg-slate-900/20 opacity-50 cursor-not-allowed">
                  <div>
                    <p className="text-sm font-semibold text-slate-400 line-through">Cobrar al usuario</p>
                    <p className="text-[11px] text-red-400/80 mt-0.5">
                      Saldo insuficiente — tiene {(paymentChoice.user.coins ?? 0).toLocaleString()} / {tournament.entryFee.toLocaleString()} coins
                    </p>
                  </div>
                  <FaCoins className="w-4 h-4 text-slate-400 shrink-0" />
                </div>
              )}

              <button
                onClick={() => {
                  if (paymentChoice.type === 'player') {
                    adminRegisterMutation.mutate({ userId: paymentChoice.user.id, coveredByAdmin: true })
                  } else if (paymentChoice.teamArgs) {
                    adminRegisterTeamMutation.mutate({ userId: paymentChoice.user.id, coveredByAdmin: true, ...paymentChoice.teamArgs })
                  }
                }}
                disabled={adminRegisterMutation.isPending || adminRegisterTeamMutation.isPending}
                className="w-full flex items-center justify-between px-4 py-3 rounded-xl border border-amber-700/40 bg-amber-900/10 hover:border-amber-600/50 hover:bg-amber-900/20 transition-all text-left disabled:opacity-50"
              >
                <div>
                  <p className="text-sm font-semibold text-amber-200">Cubrir como admin</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Se descuenta de tu cuenta — <span className="text-amber-300/80 font-medium">{tournament.entryFee.toLocaleString()} coins</span>. Sin reembolso si se desregistra.
                  </p>
                </div>
                <FaCoins className="w-4 h-4 text-amber-500/60 shrink-0" />
              </button>
            </div>

            {(adminRegisterMutation.isPending || adminRegisterTeamMutation.isPending) && (
              <p className="text-xs text-slate-500 text-center">Registrando...</p>
            )}
            {(adminRegisterMutation.isError || adminRegisterTeamMutation.isError) && (
              <p className="text-xs text-red-400 text-center">
                {((adminRegisterMutation.error || adminRegisterTeamMutation.error) as any)?.response?.data?.error ?? 'Error al registrar'}
              </p>
            )}

            <button onClick={() => setPaymentChoice(null)} className="w-full text-xs text-slate-400 hover:text-slate-300 transition-colors pt-1">
              Cancelar
            </button>
          </div>
        </div>,
        document.body
      )}

      {/* Close tournament confirm modal */}
      <ConfirmModal
        open={showCloseConfirm}
        title="¿Cerrar el torneo?"
        message="Se otorgarán los premios a los ganadores y el torneo quedará marcado como completado. Esta acción no se puede deshacer."
        variant="warning"
        confirmLabel="Cerrar torneo"
        onCancel={() => setShowCloseConfirm(false)}
        onConfirm={() => {
          setShowCloseConfirm(false)
          closeTournamentMutation.mutate()
        }}
        loading={closeTournamentMutation.isPending}
      />

      {/* Delete tournament confirm modal */}
      <ConfirmModal
        open={showDeleteConfirm}
        title={`¿Eliminar "${tournament.name}"?`}
        message="Se eliminarán permanentemente todos los partidos, equipos e inscripciones asociados a este torneo. Esta acción no se puede deshacer."
        variant="danger"
        confirmLabel="Eliminar torneo"
        onCancel={() => setShowDeleteConfirm(false)}
        onConfirm={() => {
          setShowDeleteConfirm(false)
          deleteTournamentMutation.mutate()
        }}
        loading={deleteTournamentMutation.isPending}
      />
    </div>
  )
}
