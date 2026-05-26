import React, { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import { socket } from '../lib/socket'
import {
  MODE_LABELS, ACCEPT_TIMEOUT_MS,
  type QueueMode, type MatchmakingTier, type MatchmakingParticipant,
  ROLE_LABELS, ROLE_COLORS, type PlayerRole,
  type LobbyPublic,
  type MatchmakingDraftState,
} from '@drxft/shared'
import { FaceitLevelBadge } from '../components/FaceitBadge'
import { NumberInput } from '../components/NumberInput'
import { UserPopover } from '../components/UserPopover'
import { RangeSlider } from '../components/RangeSlider'
import { Spinner } from '../components/Spinner'
import { SteamLoginButton } from '../components/SteamLoginButton'
import { FaceitTeamPicker } from '../components/FaceitTeamPicker'
import { FaCoins, FaLock, FaUserGroup, FaVolumeHigh, FaVolumeXmark } from 'react-icons/fa6'
import { IoAddCircle, IoClose } from 'react-icons/io5'
import { MdOutlineSportsEsports } from 'react-icons/md'
import { TIER_COLORS, TIER_LABELS } from '@drxft/shared'
import { sounds, isSoundMuted, setSoundMuted } from '../lib/sounds'

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Returns a profile-link action when the error is a "FACEIT ID not found" message */
function faceitIdAction(error: string | null) {
  if (!error) return undefined
  if (error.includes('Sincronizar FACEIT')) return { to: '/profile', label: 'Ir a mi perfil' }
  return undefined
}

function getTierFromLevel(level: number): MatchmakingTier {
  if (level <= 4) return 'LOW'
  if (level <= 7) return 'MID'
  return 'HIGH'
}

// ── Role badge ────────────────────────────────────────────────────────────────

function RoleBadge({ role }: { role: string | null }) {
  if (!role) return null
  return (
    <span className={`text-[10px] px-1.5 py-0 rounded-full border font-medium ${ROLE_COLORS[role as PlayerRole]}`}>
      {ROLE_LABELS[role as PlayerRole] ?? role}
    </span>
  )
}

// ── Participant row ───────────────────────────────────────────────────────────

function ParticipantRow({ p, isCaptain }: { p: MatchmakingParticipant; isCaptain: boolean }) {
  const inner = (
    <div className={`flex items-center gap-2 px-3 py-2 rounded-lg ${isCaptain ? 'bg-brand-900/40 border border-brand-700/40' : 'bg-slate-800/60'}`}>
      {p.user.steamAvatar
        ? <img src={p.user.steamAvatar} className="w-7 h-7 rounded-full shrink-0" alt="" />
        : <div className="w-7 h-7 rounded-full bg-slate-700 shrink-0" />
      }
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-slate-100 truncate hover:text-brand-400 transition-colors">
          {isCaptain && <span className="text-brand-400 text-xs mr-1">C</span>}
          {p.user.steamUsername}
        </p>
        {p.user.faceitNickname && <p className="text-xs text-slate-500 truncate">{p.user.faceitNickname}</p>}
        <RoleBadge role={p.user.primaryRole} />
      </div>
      {p.user.faceitLevel && <FaceitLevelBadge level={p.user.faceitLevel} elo={p.user.faceitElo} size="sm" />}
      {p.accepted !== undefined && (
        <span className={`text-xs font-bold ${p.accepted ? 'text-green-400' : 'text-slate-400'}`}>
          {p.accepted ? '✓' : '…'}
        </span>
      )}
    </div>
  )
  if (!p.user.steamId) return inner
  return (
    <UserPopover steamId={p.user.steamId} steamUsername={p.user.steamUsername} steamAvatar={p.user.steamAvatar}>
      {inner}
    </UserPopover>
  )
}

// ── Match Found Modal ─────────────────────────────────────────────────────────

function MatchFoundModal({
  matchId, team1, team2, prizePool, entryFee, acceptedCount, totalCount,
  onAccept, onDecline, isPending, alreadyAccepted,
}: {
  matchId: string
  team1: MatchmakingParticipant[]
  team2: MatchmakingParticipant[]
  prizePool: number
  entryFee: number
  acceptedCount: number
  totalCount: number
  onAccept: () => void
  onDecline: () => void
  isPending: boolean
  alreadyAccepted: boolean
}) {
  const [timeLeft, setTimeLeft] = useState(Math.floor(ACCEPT_TIMEOUT_MS / 1000))

  useEffect(() => {
    const interval = setInterval(() => {
      setTimeLeft(t => { if (t <= 1) { clearInterval(interval); return 0 } return t - 1 })
    }, 1000)
    return () => clearInterval(interval)
  }, [])

  const teamElo = (team: MatchmakingParticipant[]) =>
    team.length > 0 ? Math.round(team.reduce((s, p) => s + (p.user.faceitElo ?? 0), 0) / team.length) : 0

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="bg-slate-900 border border-brand-700 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto space-y-4 p-4 sm:p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold text-brand-400">¡Partida encontrada!</h2>
          <div className="text-center">
            <div className={`text-2xl font-bold tabular-nums ${timeLeft <= 10 ? 'text-red-400' : 'text-slate-200'}`}>
              {timeLeft}s
            </div>
            <div className="text-xs text-slate-500">para aceptar</div>
          </div>
        </div>

        <div className="flex gap-4 text-center bg-slate-800 rounded-lg px-4 py-2">
          <div>
            <div className="text-xs text-slate-500">Entrada</div>
            <div className="text-yellow-400 font-bold">{entryFee.toLocaleString()} <FaCoins className="inline w-3 h-3" /></div>
          </div>
          <div className="flex-1">
            <div className="text-xs text-slate-500">Premio total</div>
            <div className="text-green-400 font-bold text-lg">{prizePool.toLocaleString()} <FaCoins className="inline w-3 h-3" /></div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Aceptaron</div>
            <div className="text-slate-200 font-bold">{acceptedCount}/{totalCount}</div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-400 px-1">
              <span className="font-semibold uppercase tracking-wider">Equipo 1</span>
              <span className="text-slate-500">ELO avg {teamElo(team1).toLocaleString()}</span>
            </div>
            {team1.map((p, i) => <ParticipantRow key={p.userId} p={p} isCaptain={i === 0} />)}
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-400 px-1">
              <span className="font-semibold uppercase tracking-wider">Equipo 2</span>
              <span className="text-slate-500">ELO avg {teamElo(team2).toLocaleString()}</span>
            </div>
            {team2.map((p, i) => <ParticipantRow key={p.userId} p={p} isCaptain={i === 0} />)}
          </div>
        </div>

        {alreadyAccepted ? (
          <div className="flex items-center justify-center gap-3 pt-2 py-3 rounded-xl bg-green-900/20 border border-green-700/40">
            <span className="text-green-400 text-lg">✓</span>
            <div>
              <p className="text-sm font-semibold text-green-300">Aceptaste — esperando a los demás</p>
              <p className="text-xs text-slate-500">{totalCount - acceptedCount} jugador{totalCount - acceptedCount !== 1 ? 'es' : ''} sin confirmar</p>
            </div>
          </div>
        ) : (
          <div className="flex gap-3 pt-2">
            <button
              onClick={onAccept}
              disabled={isPending || timeLeft === 0}
              className="flex-1 btn-primary text-base py-3 disabled:opacity-50"
            >
              {isPending ? 'Aceptando...' : 'Aceptar'}
            </button>
            <button
              onClick={onDecline}
              disabled={isPending}
              className="px-6 btn-secondary border-red-700 text-red-400 hover:bg-red-900/20"
            >
              Rechazar
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

// ── Active match view ─────────────────────────────────────────────────────────

const FACEIT_QUEUE_URLS: Record<string, string> = {
  SOLO_1V1: 'https://www.faceit.com/en/club/b13db4cd-aeae-44d4-a2ec-5a873066a3cd/queue/301e2793-a607-41c4-8d5f-1f7a94497e88/chat',
  SOLO_5V5: 'https://www.faceit.com/en/club/b13db4cd-aeae-44d4-a2ec-5a873066a3cd/queue/71b5a63d-5897-49e9-a08e-d800ac97fcb3/chat',
  PREMADE_5V5: 'https://www.faceit.com/en/club/b13db4cd-aeae-44d4-a2ec-5a873066a3cd/queue/b54265a1-ba70-47e5-a56f-8bbf9f37939c/chat',
}

function AbandonConfirmModal({ match, onConfirm, onCancel, isAbandoning, abandonError }: {
  match: any; onConfirm: () => void; onCancel: () => void; isAbandoning: boolean; abandonError?: string | null
}) {
  const totalPlayers = match.mode === 'SOLO_1V1' ? 2 : 10
  const otherPlayers = totalPlayers - 1
  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-slate-900 border border-red-800/60 rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-full bg-red-500/15 flex items-center justify-center shrink-0">
            <span className="text-xl">⚠️</span>
          </div>
          <div>
            <h2 className="font-bold text-gray-900 dark:text-slate-100">¿Seguro que querés abandonar?</h2>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">Esta acción no se puede deshacer.</p>
          </div>
        </div>

        <div className="space-y-2 text-sm">
          <p className="text-gray-600 dark:text-slate-300">
            {otherPlayers === 1
              ? <>Tu rival recibirá su entrada de <span className="text-yellow-600 dark:text-yellow-400 font-bold">{match.entryFee?.toLocaleString()} coins</span> de vuelta.</>
              : <>Los otros <span className="font-semibold text-gray-800 dark:text-slate-200">{otherPlayers} jugadores</span> recibirán su entrada de <span className="text-yellow-600 dark:text-yellow-400 font-bold">{match.entryFee?.toLocaleString()} coins</span> de vuelta.</>
            }
          </p>
          <p className="text-gray-500 dark:text-slate-400">
            Tus <span className="text-red-500 dark:text-red-400 font-semibold">{match.entryFee?.toLocaleString()} coins</span> quedan en la plataforma como penalidad.
          </p>
          <p className="text-yellow-600 dark:text-yellow-500 text-xs font-medium">⏱ Quedás bloqueado del matchmaking por 10 minutos.</p>
        </div>

        {abandonError && (
          <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
            {abandonError}
          </p>
        )}

        <div className="flex gap-2 pt-1">
          <button
            onClick={onCancel}
            disabled={isAbandoning}
            className="flex-1 btn-secondary text-sm"
          >
            Volver
          </button>
          <button
            onClick={onConfirm}
            disabled={isAbandoning}
            className="flex-1 py-2 px-4 rounded-lg text-sm font-semibold bg-red-600 hover:bg-red-500 text-white transition-colors disabled:opacity-50"
          >
            {isAbandoning ? 'Abandonando...' : 'Sí, abandonar'}
          </button>
        </div>
      </div>
    </div>
  )
}

function ActiveMatchView({ match, userId, isAdmin, onAbandon, isAbandoning, abandonError, onReportQueue }: {
  match: any; userId: string; isAdmin: boolean; onAbandon: () => void; isAbandoning: boolean; abandonError?: string | null; onReportQueue: () => void
}) {
  const queryClient = useQueryClient()
  const [confirmAbandon, setConfirmAbandon] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)

  const cancelMatchMutation = useMutation({
    mutationFn: () => api.post('/matchmaking/admin/cancel-match', { matchId: match.id }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['matchmaking-status'] })
      queryClient.invalidateQueries({ queryKey: ['me'] })
      queryClient.invalidateQueries({ queryKey: ['coin-history'] })
    },
    onError: (e: any) => setCancelError(e.response?.data?.error ?? 'Error al cancelar'),
  })
  const [reportCount, setReportCount] = useState(0)
  const [iReported, setIReported] = useState(false)
  const [isReporting, setIsReporting] = useState(false)
  const [dispute, setDispute] = useState(false)
  // Track whether the FACEIT match has started (locks the abandon button)
  const [faceitStarted, setFaceitStarted] = useState<boolean>(!!match.faceitStartedAt)

  const team1 = match.participants.filter((p: any) => p.team === 1)
  const team2 = match.participants.filter((p: any) => p.team === 2)
  const myTeam: 1 | 2 | null = match.participants.find((p: any) => p.userId === userId)?.team ?? null
  const opposingTeamSize = myTeam ? match.participants.filter((p: any) => p.team !== myTeam).length : 0
  const perOpponent = opposingTeamSize > 0 ? Math.floor(match.prizePool / opposingTeamSize) : 0
  const faceitUrl = FACEIT_QUEUE_URLS[match.mode]

  useEffect(() => {
    socket.on('matchmaking:result_reported', ({ matchId, reportCount: rc }: { matchId: string; reportCount: number; totalTeams: number }) => {
      if (matchId === match.id) setReportCount(rc)
    })
    socket.on('matchmaking:dispute', ({ matchId }: { matchId: string }) => {
      if (matchId === match.id) setDispute(true)
    })
    socket.on('matchmaking:faceit_started', ({ matchId }: { matchId: string }) => {
      if (matchId === match.id) {
        setFaceitStarted(true)
        setConfirmAbandon(false) // close confirm dialog if open
      }
    })
    return () => {
      socket.off('matchmaking:result_reported')
      socket.off('matchmaking:dispute')
      socket.off('matchmaking:faceit_started')
    }
  }, [match.id])

  const handleReportResult = async (result: 'WIN' | 'LOSS') => {
    setIsReporting(true)
    try {
      await api.post(`/matchmaking/matches/${match.id}/request-finish`, { result })
      setIReported(true)
    } catch { } finally { setIsReporting(false) }
  }

  return (
    <div className="card space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-gray-900 dark:text-slate-200">Partido en curso</h2>
        <span className={`text-xs px-2 py-0.5 rounded-full border ${
          match.status === 'WAITING_ACCEPT'
            ? 'text-yellow-600 dark:text-yellow-400 border-yellow-500/30 bg-yellow-500/10'
            : 'text-green-600 dark:text-green-400 border-green-500/30 bg-green-500/10'
        }`}>
          {match.status === 'WAITING_ACCEPT' ? 'Esperando aceptación' : 'En juego'}
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider px-1">Equipo 1</p>
          {team1.map((p: any, i: number) => <ParticipantRow key={p.userId} p={p} isCaptain={i === 0} />)}
        </div>
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider px-1">Equipo 2</p>
          {team2.map((p: any, i: number) => <ParticipantRow key={p.userId} p={p} isCaptain={i === 0} />)}
        </div>
      </div>

      <div className="border-t border-gray-200 dark:border-slate-700 pt-3 space-y-3">
        {/* Critical pick warning — SOLO_5V5 / DRAFT_5V5 only (captains pick from pool; not applicable in 1v1 or premade) */}
        {(match.mode === 'SOLO_5V5' || match.mode === 'DRAFT_5V5') && <div className="rounded-xl border-2 border-amber-500/60 bg-amber-500/10 px-4 py-3 space-y-1.5">
          <p className="text-sm font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
            ⚠️ Importante — leé antes de entrar al HUB
          </p>
          <p className="text-xs font-semibold text-gray-800 dark:text-slate-200 leading-snug">
            Los capitanes <span className="text-amber-600 dark:text-amber-400">deben pickear exactamente a los jugadores de esta partida</span>. Si se pickea un jugador incorrecto, las coins <strong>no serán acreditadas</strong>.
          </p>
          <p className="text-xs text-gray-600 dark:text-slate-400 leading-snug">
            Si te equivocaste al pickear: <span className="font-medium text-gray-700 dark:text-slate-300">no entres a la partida</span>, cancela desde el HUB (no hay ban en FACEIT) y esperá a que el sistema reinicie el proceso automáticamente.
          </p>
        </div>}

        <div className="text-center">
          <p className="text-sm text-gray-600 dark:text-slate-400">Jugá en el HUB de FACEIT. El resultado se importará automáticamente.</p>
          <p className="text-xs text-gray-500 dark:text-slate-500 mt-1">Premio: <span className="text-green-600 dark:text-green-400 font-bold">{match.prizePool?.toLocaleString()} coins</span></p>
        </div>

        {/* ── Action bar — 3 columns ── */}
        {match.status === 'IN_PROGRESS' && faceitStarted ? (
          <div className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-green-500/10 border border-green-500/30">
            <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-green-600 dark:text-green-400">Partida en curso en FACEIT</p>
              <p className="text-[11px] text-gray-500 dark:text-slate-500">El resultado se importará automáticamente al finalizar.</p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-[2fr_1fr_1fr] gap-2">
            {faceitUrl ? (
              <a href={faceitUrl} target="_blank" rel="noopener noreferrer" className="btn-primary text-sm text-center py-2.5">
                Ir al HUB de FACEIT
              </a>
            ) : <div />}
            {match.status === 'IN_PROGRESS' ? (
              <button
                onClick={() => setConfirmAbandon(true)}
                className="btn-secondary text-xs border-red-800/60 text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 py-2.5"
              >
                Abandonar
              </button>
            ) : <div />}
            <div className="relative group">
              <button
                onClick={onReportQueue}
                className="w-full text-xs font-semibold py-2.5 px-2 rounded-lg border border-orange-700/60 bg-orange-900/20 text-orange-400 hover:bg-orange-900/40 transition-colors"
              >
                🚨 Reportar
              </button>
              <div className="absolute bottom-full mb-2 right-0 w-56 z-20 hidden group-hover:block pointer-events-none">
                <div className="bg-slate-800 border border-slate-600 rounded-xl shadow-xl px-3 py-2.5 text-[11px] text-slate-300 leading-relaxed">
                  <p className="font-semibold text-white mb-1">¿Cuándo reportar?</p>
                  <p>Si hay un jugador inactivo en la queue que impide que la partida empiece, avisale al admin para que la resetee.</p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Admin cancel button */}
      {isAdmin && (
        <div className="border-t border-slate-800 pt-3 space-y-2">
          {cancelError && (
            <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{cancelError}</p>
          )}
          <button
            onClick={() => { setCancelError(null); cancelMatchMutation.mutate() }}
            disabled={cancelMatchMutation.isPending}
            className="w-full flex items-center justify-center gap-2 py-2 px-4 rounded-lg text-xs font-semibold border border-red-700/50 bg-red-900/10 text-red-400 hover:bg-red-900/30 transition-colors disabled:opacity-50"
          >
            {cancelMatchMutation.isPending ? 'Cancelando...' : '🛠 Admin — cancelar partida y devolver coins'}
          </button>
        </div>
      )}

      {/* Abandon confirm modal */}
      {confirmAbandon && (
        <AbandonConfirmModal
          match={match}
          onConfirm={onAbandon}
          onCancel={() => setConfirmAbandon(false)}
          isAbandoning={isAbandoning}
          abandonError={abandonError}
        />
      )}
    </div>
  )
}

// ── Matchmaking Draft Room ────────────────────────────────────────────────────

type DraftPlayer = MatchmakingDraftState['pool'][0]

// Avatar con iniciales cuando no hay imagen de Steam
const AVATAR_COLORS = [
  'bg-violet-700', 'bg-blue-700', 'bg-emerald-700', 'bg-amber-700',
  'bg-rose-700', 'bg-cyan-700', 'bg-fuchsia-700', 'bg-orange-700',
]
function DraftAvatar({ player, size = 'md' }: { player: DraftPlayer; size?: 'sm' | 'md' }) {
  const px = size === 'sm' ? 'w-8 h-8 text-[11px]' : 'w-9 h-9 text-xs'
  const name = player.faceitNickname ?? player.steamUsername ?? ''
  const initials = name.slice(0, 2).toUpperCase()
  const colorIdx = name.charCodeAt(0) % AVATAR_COLORS.length
  if (player.steamAvatar) {
    return <img src={player.steamAvatar} className={`${px} rounded-full object-cover`} alt="" />
  }
  return (
    <div className={`${px} ${AVATAR_COLORS[colorIdx]} rounded-full flex items-center justify-center font-bold text-white leading-none select-none`}>
      {initials}
    </div>
  )
}

function DraftPoolCard({
  player,
  isMe,
  canPick,
  onPick,
}: {
  player: DraftPlayer
  isMe: boolean
  canPick: boolean
  onPick: () => void
}) {
  return (
    <button
      onClick={canPick ? onPick : undefined}
      disabled={!canPick}
      className={`w-full text-left rounded-xl border px-3 py-2.5 space-y-2 transition-all duration-150
        ${canPick
          ? 'border-slate-700 bg-slate-800/60 hover:border-brand-500 hover:bg-brand-900/20 cursor-pointer active:scale-[0.98]'
          : 'border-slate-700/40 bg-slate-800/30 opacity-50 cursor-default'}
        ${isMe ? 'ring-1 ring-brand-400/40' : ''}
      `}
    >
      {/* Header: avatar + name/ELO + level badge */}
      <div className="flex items-center gap-2.5">
        <div className="relative shrink-0">
          <DraftAvatar player={player} size="md" />
          {isMe && (
            <span className="absolute -bottom-0.5 -right-0.5 text-[8px] font-bold bg-brand-500 text-white rounded-full w-3.5 h-3.5 flex items-center justify-center leading-none">V</span>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-slate-100 truncate leading-tight">
            {player.faceitNickname ?? player.steamUsername}
          </p>
          {player.faceitElo != null && (
            <p className="text-xs text-slate-400 leading-tight">{player.faceitElo.toLocaleString()} ELO</p>
          )}
        </div>
        {player.faceitLevel && (
          <div className="shrink-0">
            <FaceitLevelBadge level={player.faceitLevel} size="sm" />
          </div>
        )}
      </div>

      {/* Stats row: 4 cells identical to the pick confirmation modal */}
      <div className="grid grid-cols-4 gap-1 pt-1.5 border-t border-slate-700/50">
        {([
          { label: 'K/D',  value: player.kd        != null ? Number(player.kd).toFixed(2)              : '—', green: (player.kd ?? 0) >= 1 },
          { label: 'WR%',  value: player.winRate    != null ? `${Number(player.winRate).toFixed(0)}%`   : '—' },
          { label: 'HS%',  value: player.hsPercent  != null ? `${Number(player.hsPercent).toFixed(0)}%` : '—' },
          { label: 'ADR',  value: player.adr        != null ? Number(player.adr).toFixed(0)             : '—' },
        ] as const).map(s => (
          <div key={s.label} className="flex flex-col items-center text-center">
            <p className={`text-sm font-bold tabular-nums leading-tight ${'green' in s && s.green ? 'text-green-400' : 'text-slate-100'}`}>{s.value}</p>
            <p className="text-[10px] text-slate-500 leading-tight">{s.label}</p>
          </div>
        ))}
      </div>
    </button>
  )
}

function DraftTeamCard({ player, isCaptain, isMe }: { player: DraftPlayer; isCaptain: boolean; isMe: boolean }) {
  return (
    <div className={`flex overflow-hidden rounded-lg border transition-all
      ${isCaptain ? 'border-yellow-500/40 bg-yellow-500/5' : 'border-slate-700/50 bg-slate-800/40'}
      ${isMe ? 'ring-1 ring-brand-400/30' : ''}
    `}>
      {/* Left: avatar + nickname */}
      <div className="flex flex-col items-center justify-center gap-1 px-2 py-2 bg-slate-800/40 w-[78px] shrink-0 border-r border-slate-700/30">
        <div className="relative">
          <DraftAvatar player={player} size="sm" />
          {isCaptain && (
            <span className="absolute -top-1 -right-1 text-[9px] font-bold bg-yellow-500 text-black rounded-full w-3.5 h-3.5 flex items-center justify-center leading-none">C</span>
          )}
          {isMe && (
            <span className="absolute -bottom-0.5 -right-0.5 text-[8px] font-bold bg-brand-500 text-white rounded-full w-3 h-3 flex items-center justify-center leading-none">V</span>
          )}
        </div>
        <p className="text-[9px] font-semibold text-slate-200 text-center w-full truncate leading-none px-0.5">
          {player.faceitNickname ?? player.steamUsername}
        </p>
      </div>

      {/* Right: compact stat row */}
      <div className="flex-1 flex items-center justify-around px-2 py-2 gap-1">
        {[
          { label: 'Nivel', node: player.faceitLevel ? <FaceitLevelBadge level={player.faceitLevel} size="xs" /> : <span className="text-[11px] font-bold text-slate-400">—</span> },
          { label: 'ELO',  value: player.faceitElo != null ? String(player.faceitElo) : '—' },
          { label: 'K/D',  value: player.kd != null ? Number(player.kd).toFixed(2) : '—', kd: player.kd },
          { label: 'WR',   value: player.winRate != null ? `${Number(player.winRate).toFixed(0)}%` : '—' },
        ].map(({ label, value, node, kd }) => (
          <div key={label} className="flex flex-col items-center text-center">
            <p className="text-[7px] text-slate-500 leading-none uppercase tracking-wide">{label}</p>
            <div className="mt-0.5">
              {node ?? (
                <p className={`text-[11px] font-bold leading-none ${kd != null && kd >= 1 ? 'text-green-400' : 'text-slate-100'}`}>
                  {value}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

const PICK_TIMEOUT_S = 30

function MatchmakingDraftRoom({
  state,
  matchId,
  userId,
  isAdmin,
  onDraftComplete,
}: {
  state: MatchmakingDraftState
  matchId: string
  userId: string
  isAdmin: boolean
  onDraftComplete: () => void
}) {
  const isCaptain1 = state.captain1.userId === userId
  const isCaptain2 = state.captain2.userId === userId
  const isMyTurn = (isCaptain1 && state.currentTurn === 1) || (isCaptain2 && state.currentTurn === 2)
  // Admin can always pick (for testing): show buttons for all pool players
  const canPick = isAdmin || isMyTurn

  // 30-second countdown — synced to server's pickTurnStartedAt so refreshing the page
  // resumes from the correct remaining time instead of resetting to 30s.
  const [timeLeft, setTimeLeft] = useState(() => {
    const elapsed = Math.floor((Date.now() - state.pickTurnStartedAt) / 1000)
    return Math.max(0, PICK_TIMEOUT_S - elapsed)
  })
  useEffect(() => {
    if (state.complete) return
    const elapsed = Math.floor((Date.now() - state.pickTurnStartedAt) / 1000)
    setTimeLeft(Math.max(0, PICK_TIMEOUT_S - elapsed))
    const iv = setInterval(() => setTimeLeft(t => Math.max(0, t - 1)), 1000)
    return () => clearInterval(iv)
  }, [state.pickIndex, state.complete])

  const [pendingPick, setPendingPick] = useState<DraftPlayer | null>(null)

  const confirmPick = () => {
    if (!pendingPick) return
    socket.emit('matchmaking:draft:pick', { matchId, pickedUserId: pendingPick.userId })
    setPendingPick(null)
  }

  // Auto-pick highest ELO player when timer hits 0
  useEffect(() => {
    if (timeLeft !== 0 || state.complete || !canPick || state.pool.length === 0) return
    const best = [...state.pool].sort((a, b) => (b.faceitElo ?? 0) - (a.faceitElo ?? 0))[0]
    socket.emit('matchmaking:draft:pick', { matchId, pickedUserId: best.userId })
    setPendingPick(null)
  }, [timeLeft])

  const currentCaptainName = state.currentTurn === 1
    ? (state.captain1.faceitNickname ?? state.captain1.steamUsername)
    : (state.captain2.faceitNickname ?? state.captain2.steamUsername)

  const timerPct = (timeLeft / PICK_TIMEOUT_S) * 100
  const timerColor = timeLeft <= 5 ? 'bg-red-500' : timeLeft <= 10 ? 'bg-yellow-400' : 'bg-brand-500'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 overflow-y-auto">
      <div className="w-full max-w-2xl bg-slate-900 border border-brand-700/40 rounded-2xl shadow-2xl overflow-hidden my-auto">

        {/* Header */}
        <div className="px-5 py-3.5 bg-gradient-to-r from-brand-950/70 to-slate-900 border-b border-slate-800">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-base text-slate-100">🎯 Draft 5v5</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {state.complete
                  ? '✅ Draft completado — el partido arranca'
                  : isMyTurn
                  ? <span className="text-brand-300 font-semibold">✨ Tu turno — elegí un jugador</span>
                  : isAdmin
                  ? <span className="text-yellow-400 font-semibold">🛠 Admin — podés pickear por cualquier equipo</span>
                  : `Turno de ${currentCaptainName}`
                }
              </p>
            </div>

            {/* Timer */}
            {!state.complete && (
              <div className="shrink-0 flex flex-col items-center">
                <span className={`text-2xl font-black tabular-nums ${timeLeft <= 5 ? 'text-red-400 animate-pulse' : timeLeft <= 10 ? 'text-yellow-400' : 'text-slate-200'}`}>
                  {timeLeft}s
                </span>
                <div className="w-12 h-1 bg-slate-700 rounded-full overflow-hidden mt-0.5">
                  <div
                    className={`h-full rounded-full transition-all duration-1000 ease-linear ${timerColor}`}
                    style={{ width: `${timerPct}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Snake order bar */}
          {!state.complete && (
            <div className="flex items-center gap-1 mt-2.5">
              {([1, 2, 2, 1, 1, 2, 2, 1] as (1 | 2)[]).map((team, i) => (
                <div
                  key={i}
                  title={`Pick ${i + 1} — Equipo ${team}`}
                  className={`h-2 rounded-full transition-all ${
                    i < state.pickIndex
                      ? team === 1 ? 'bg-brand-600/40 w-5' : 'bg-red-600/40 w-5'
                      : i === state.pickIndex
                      ? team === 1 ? 'bg-brand-400 w-7 shadow-[0_0_6px_#818cf8]' : 'bg-red-400 w-7 shadow-[0_0_6px_#f87171]'
                      : 'bg-slate-700 w-5'
                  }`}
                />
              ))}
              <span className="text-[9px] text-slate-400 ml-1 uppercase tracking-wide">serpiente</span>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="p-4 space-y-4">

          {/* Teams — top row */}
          <div className="grid grid-cols-2 gap-3">
            {/* Team 1 */}
            <div className="space-y-1.5">
              <div className={`flex items-center justify-between px-2 py-1 rounded-lg ${!state.complete && state.currentTurn === 1 ? 'bg-brand-500/10 border border-brand-500/20' : ''}`}>
                <p className={`text-xs font-bold uppercase tracking-wider ${!state.complete && state.currentTurn === 1 ? 'text-brand-400' : 'text-slate-500'}`}>
                  {!state.complete && state.currentTurn === 1 ? '← Equipo 1' : 'Equipo 1'}
                </p>
                <span className="text-[10px] text-slate-400">{state.team1.length}/5</span>
              </div>
              <div className="space-y-1">
                {state.team1.map(p => (
                  <DraftTeamCard
                    key={p.userId}
                    player={p}
                    isCaptain={p.userId === state.captain1.userId}
                    isMe={p.userId === userId}
                  />
                ))}
              </div>
            </div>

            {/* Team 2 */}
            <div className="space-y-1.5">
              <div className={`flex items-center justify-between px-2 py-1 rounded-lg ${!state.complete && state.currentTurn === 2 ? 'bg-red-500/10 border border-red-500/20' : ''}`}>
                <p className={`text-xs font-bold uppercase tracking-wider ${!state.complete && state.currentTurn === 2 ? 'text-red-400' : 'text-slate-500'}`}>
                  {!state.complete && state.currentTurn === 2 ? 'Equipo 2 →' : 'Equipo 2'}
                </p>
                <span className="text-[10px] text-slate-400">{state.team2.length}/5</span>
              </div>
              <div className="space-y-1">
                {state.team2.map(p => (
                  <DraftTeamCard
                    key={p.userId}
                    player={p}
                    isCaptain={p.userId === state.captain2.userId}
                    isMe={p.userId === userId}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Pool */}
          {!state.complete && state.pool.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <div className="flex-1 h-px bg-slate-800" />
                <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider px-1">
                  {canPick ? '👇 Elegí un jugador' : 'Disponibles'}
                </p>
                <div className="flex-1 h-px bg-slate-800" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {state.pool.map(p => (
                  <DraftPoolCard
                    key={p.userId}
                    player={p}
                    isMe={p.userId === userId}
                    canPick={canPick}
                    onPick={() => setPendingPick(p)}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Draft complete */}
          {state.complete && (
            <div className="text-center py-3 space-y-2">
              <p className="text-3xl">🎮</p>
              <p className="font-bold text-slate-100">¡Equipos definidos! El partido arranca en instantes.</p>
              <button onClick={onDraftComplete} className="btn-primary px-8 mt-1">Ver partida</button>
            </div>
          )}

          {/* Spectator */}
          {!isCaptain1 && !isCaptain2 && !isAdmin && !state.complete && (
            <p className="text-center text-xs text-slate-400">👁 Observando el draft</p>
          )}
        </div>
      </div>

      {/* Pick confirmation modal */}
      {pendingPick && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setPendingPick(null)}
        >
          <div
            className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-xs p-5 space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <h3 className="font-bold text-slate-100 text-center">Confirmar pick</h3>

            {/* Player card preview */}
            <div className="bg-slate-800/60 border border-slate-700 rounded-xl px-3 py-3 space-y-2.5">
              <div className="flex items-center gap-3">
                <div className="shrink-0">
                  <DraftAvatar player={pendingPick} size="md" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-100 truncate">
                    {pendingPick.faceitNickname ?? pendingPick.steamUsername}
                  </p>
                  {pendingPick.faceitElo != null && (
                    <p className="text-xs text-slate-400">{pendingPick.faceitElo.toLocaleString()} ELO</p>
                  )}
                </div>
                {pendingPick.faceitLevel && (
                  <FaceitLevelBadge level={pendingPick.faceitLevel} size="sm" />
                )}
              </div>

              {/* Stats row */}
              <div className="grid grid-cols-4 gap-1.5 pt-1 border-t border-slate-700/60">
                {([
                  { label: 'K/D',  value: pendingPick.kd        != null ? Number(pendingPick.kd).toFixed(2)              : '—', green: (pendingPick.kd ?? 0) >= 1 },
                  { label: 'WR%',  value: pendingPick.winRate    != null ? `${Number(pendingPick.winRate).toFixed(0)}%`   : '—' },
                  { label: 'HS%',  value: pendingPick.hsPercent  != null ? `${Number(pendingPick.hsPercent).toFixed(0)}%` : '—' },
                  { label: 'ADR',  value: pendingPick.adr        != null ? Number(pendingPick.adr).toFixed(0)             : '—' },
                ] as const).map(s => (
                  <div key={s.label} className="text-center bg-slate-900/60 rounded-lg py-1.5">
                    <p className={`text-sm font-bold tabular-nums ${'green' in s && s.green ? 'text-green-400' : 'text-slate-100'}`}>{s.value}</p>
                    <p className="text-[10px] text-slate-500 mt-0.5">{s.label}</p>
                  </div>
                ))}
              </div>
            </div>

            <p className="text-xs text-slate-500 text-center">
              ¿Querés agregar este jugador a tu equipo?
            </p>

            <div className="flex gap-2">
              <button
                onClick={confirmPick}
                className="flex-1 btn-primary text-sm"
              >
                ✓ Confirmar
              </button>
              <button
                onClick={() => setPendingPick(null)}
                className="flex-1 btn-secondary text-sm"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ── In-Lobby View ─────────────────────────────────────────────────────────────

function InLobbyView({ lobby, userId, onLeave, isLeaving }: {
  lobby: LobbyPublic
  userId: string
  onLeave: () => void
  isLeaving: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const filledSlots = lobby.members.length
  const totalSlots = lobby.maxPlayers
  const isCreator = lobby.creatorId === userId
  const isFull = filledSlots >= totalSlots

  const avgLevel = filledSlots > 0
    ? Math.round(lobby.members.reduce((sum, m) => sum + (m.user.faceitLevel ?? 5), 0) / filledSlots)
    : null

  return (
    <div className="rounded-xl overflow-hidden border-2 border-brand-500/60 dark:border-brand-400/50 shadow-lg shadow-brand-500/10 dark:shadow-brand-400/10 bg-gradient-to-br from-brand-500/10 via-brand-400/5 to-transparent dark:from-brand-500/15 dark:via-brand-400/8 dark:to-slate-900">

      {/* Top label strip */}
      <div className="flex items-center gap-2 px-4 pt-2.5 pb-1">
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isFull ? 'bg-yellow-400 animate-pulse' : 'bg-green-400 animate-pulse'}`} />
        <span className="text-[10px] font-black uppercase tracking-widest text-brand-600 dark:text-brand-400">
          {isCreator ? '🎮 Tu lobby' : '🎮 En lobby'}
        </span>
        {isFull && (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-yellow-400/20 text-yellow-600 dark:text-yellow-300 border border-yellow-400/30 leading-none animate-pulse">
            ¡LLENO!
          </span>
        )}
        {avgLevel !== null && (
          <span className="ml-auto flex items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
            <svg className="w-3 h-3 opacity-60" fill="currentColor" viewBox="0 0 20 20">
              <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
            </svg>
            Nivel prom. <span className="font-black text-brand-600 dark:text-brand-400">{avgLevel}</span>
          </span>
        )}
      </div>

      {/* Main header row */}
      <div className="flex items-center gap-3 px-4 pb-3">
        {/* Lobby info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            {lobby.isQuickPlay && (
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-brand-500/20 text-brand-600 dark:text-brand-400 border border-brand-500/30 leading-none">
                QUICK PLAY
              </span>
            )}
            <span className="font-bold text-gray-900 dark:text-white text-sm truncate">{lobby.title}</span>
          </div>
          <p className="text-xs text-brand-600/70 dark:text-brand-300/70 truncate font-medium">
            {isFull
              ? '¡Lobby completo! Iniciando partida...'
              : lobby.mode === 'PREMADE_5V5'
              ? 'Esperando equipo rival...'
              : `${totalSlots - filledSlots} lugar${totalSlots - filledSlots !== 1 ? 'es' : ''} disponible${totalSlots - filledSlots !== 1 ? 's' : ''}`
            }
          </p>
        </div>

        {/* Avatars */}
        <div className="flex items-center -space-x-1.5 shrink-0">
          {lobby.members.slice(0, 5).map(m => (
            m.user.steamAvatar
              ? <img key={m.userId} src={m.user.steamAvatar} className="w-7 h-7 rounded-full border-2 border-white dark:border-brand-900 shrink-0" alt="" />
              : <div key={m.userId} className="w-7 h-7 rounded-full bg-brand-100 dark:bg-brand-900 border-2 border-white dark:border-brand-900 shrink-0" />
          ))}
          {lobby.members.length > 5 && (
            <div className="w-7 h-7 rounded-full bg-brand-100 dark:bg-brand-900 border-2 border-white dark:border-brand-900 flex items-center justify-center shrink-0">
              <span className="text-[10px] font-bold text-brand-600 dark:text-brand-400">+{lobby.members.length - 5}</span>
            </div>
          )}
        </div>

        {/* Slot counter */}
        <span className="text-sm font-black tabular-nums text-brand-600 dark:text-brand-300 shrink-0">
          {filledSlots}{lobby.mode !== 'PREMADE_5V5' && <span className="font-normal text-brand-400/60 dark:text-brand-500/60">/{totalSlots}</span>}
        </span>

        {/* Expand toggle */}
        <button
          onClick={() => setExpanded(v => !v)}
          className="shrink-0 p-1 rounded-lg text-brand-400 dark:text-brand-500 hover:text-brand-600 dark:hover:text-brand-300 hover:bg-brand-100 dark:hover:bg-brand-900/40 transition-colors"
          title={expanded ? 'Colapsar' : 'Ver detalle'}
        >
          <svg className={`w-4 h-4 transition-transform ${expanded ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </button>

        {/* Leave button */}
        <button
          onClick={onLeave}
          disabled={isLeaving}
          className="shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-500/10 border border-red-400/40 text-red-500 dark:text-red-400 hover:bg-red-500/20 disabled:opacity-50 transition-colors"
        >
          {isLeaving ? '...' : 'Salir'}
        </button>
      </div>

      {/* Progress bar */}
      {lobby.mode !== 'PREMADE_5V5' && (
        <div className="w-full bg-brand-200/30 dark:bg-brand-900/40 h-1">
          <div
            className={`h-1 transition-all duration-500 ${isFull ? 'bg-yellow-400' : 'bg-brand-500'}`}
            style={{ width: `${(filledSlots / totalSlots) * 100}%` }}
          />
        </div>
      )}

      {/* Expanded detail */}
      {expanded && (
        <div className="px-4 pb-4 pt-3 border-t border-gray-100 dark:border-slate-800 space-y-3">
          {lobby.mode === 'PREMADE_5V5' ? (
            <div className="flex items-stretch gap-3">
              <div className="flex-1 space-y-1.5">
                <p className="text-[10px] font-bold text-brand-500 dark:text-brand-400 uppercase tracking-widest text-center">Tu equipo</p>
                <div className="flex flex-col items-center gap-1.5 px-3 py-3 rounded-xl bg-brand-50 dark:bg-brand-900/30 border border-brand-200 dark:border-brand-700/40">
                  <div className="w-10 h-10 rounded-full overflow-hidden bg-gray-200 dark:bg-slate-700 border-2 border-brand-400/40">
                    {lobby.faceitTeamAvatar
                      ? <img src={lobby.faceitTeamAvatar} className="w-full h-full object-cover" alt="" />
                      : <div className="w-full h-full flex items-center justify-center font-black text-gray-400 dark:text-slate-500">{(lobby.faceitTeamName ?? '?').charAt(0).toUpperCase()}</div>
                    }
                  </div>
                  <p className="text-sm font-bold text-gray-900 dark:text-slate-100 truncate text-center">{lobby.faceitTeamName ?? 'Tu equipo'}</p>
                  {lobby.members[0]?.user.faceitLevel && <FaceitLevelBadge level={lobby.members[0].user.faceitLevel} elo={lobby.members[0].user.faceitElo} size="sm" />}
                </div>
              </div>
              <div className="flex items-center justify-center shrink-0">
                <span className="text-base font-black text-gray-300 dark:text-slate-400">VS</span>
              </div>
              <div className="flex-1 space-y-1.5">
                <p className="text-[10px] font-bold text-red-400 uppercase tracking-widest text-center">Rival</p>
                {lobby.members[1] ? (
                  <div className="flex flex-col items-center gap-1.5 px-3 py-3 rounded-xl bg-gray-50 dark:bg-slate-800/60">
                    <div className="w-10 h-10 rounded-full overflow-hidden bg-gray-200 dark:bg-slate-700 border-2 border-red-400/30">
                      {lobby.members[1].faceitTeamAvatar
                        ? <img src={lobby.members[1].faceitTeamAvatar} className="w-full h-full object-cover" alt="" />
                        : <div className="w-full h-full flex items-center justify-center font-black text-gray-400 dark:text-slate-500">{(lobby.members[1].faceitTeamName ?? lobby.members[1].user.steamUsername).charAt(0).toUpperCase()}</div>
                      }
                    </div>
                    <p className="text-sm font-bold text-gray-900 dark:text-slate-100 truncate text-center">{lobby.members[1].faceitTeamName ?? lobby.members[1].user.steamUsername}</p>
                    {lobby.members[1].user.faceitLevel && <FaceitLevelBadge level={lobby.members[1].user.faceitLevel} elo={lobby.members[1].user.faceitElo} size="sm" />}
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2 px-3 py-3 rounded-xl border-2 border-dashed border-gray-200 dark:border-slate-700 min-h-[100px] justify-center">
                    <FaUserGroup className="w-5 h-5 text-gray-300 dark:text-slate-400" />
                    <p className="text-xs text-gray-400 dark:text-slate-500 text-center leading-snug">Esperando<br/>equipo rival...</p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {lobby.members.map(m => (
                <div key={m.userId} className={`flex items-center gap-2 px-3 py-2 rounded-lg ${m.userId === userId ? 'bg-brand-50 dark:bg-brand-900/30 border border-brand-200 dark:border-brand-700/40' : 'bg-gray-50 dark:bg-slate-800/60'}`}>
                  {m.user.steamAvatar
                    ? <img src={m.user.steamAvatar} className="w-7 h-7 rounded-full shrink-0" alt="" />
                    : <div className="w-7 h-7 rounded-full bg-gray-200 dark:bg-slate-700 shrink-0" />
                  }
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 dark:text-slate-100 truncate">
                      {m.userId === lobby.creatorId && !lobby.isQuickPlay && <span className="text-brand-500 text-xs mr-1">👑</span>}
                      {m.user.steamUsername}
                      {m.userId === userId && <span className="text-gray-400 dark:text-slate-500 text-xs ml-1">(vos)</span>}
                    </p>
                    {m.user.faceitNickname && <p className="text-xs text-gray-400 dark:text-slate-500 truncate">{m.user.faceitNickname}</p>}
                  </div>
                  {m.user.faceitLevel && <FaceitLevelBadge level={m.user.faceitLevel} elo={m.user.faceitElo} size="sm" />}
                </div>
              ))}
              {Array.from({ length: totalSlots - filledSlots }).map((_, i) => (
                <div key={`empty-${i}`} className="flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-gray-200 dark:border-slate-700">
                  <div className="w-7 h-7 rounded-full bg-gray-100 dark:bg-slate-800 shrink-0" />
                  <p className="text-sm text-gray-300 dark:text-slate-400">Esperando jugador...</p>
                </div>
              ))}
            </div>
          )}
          <p className="text-xs text-gray-400 dark:text-slate-500 flex items-center gap-1.5">
            <FaCoins className="w-3 h-3 text-yellow-500" />
            {lobby.entryFee.toLocaleString()} entrada · {MODE_LABELS[lobby.mode]}
          </p>
        </div>
      )}
    </div>
  )
}

// ── Lobby Card ────────────────────────────────────────────────────────────────

function LobbyCard({ lobby, onJoin, isJoining, disabled, onLeave, isLeaving, isMine }: {
  lobby: LobbyPublic
  onJoin: () => void
  isJoining: boolean
  disabled: boolean
  onLeave?: () => void
  isLeaving?: boolean
  isMine?: boolean
}) {
  const filledSlots = lobby.members.length
  const totalSlots = lobby.maxPlayers
  const isFull = filledSlots >= totalSlots
  const pct = filledSlots / totalSlots

  return (
    <div className={`card flex flex-col gap-2 !p-3 transition-all duration-150 hover:border-slate-300 dark:hover:border-white/[0.12] hover:shadow-sm ${isFull ? 'opacity-50' : ''}`}>
      {/* Top row: title + badge */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            {lobby.isQuickPlay && (
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-brand-500/15 text-brand-600 dark:text-brand-400 border border-brand-400/30 uppercase tracking-wider shrink-0">
                Quick Play
              </span>
            )}
            {lobby.mode === 'PREMADE_5V5' && (
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-purple-500/15 text-purple-600 dark:text-purple-400 border border-purple-400/30 uppercase tracking-wider shrink-0">
                Premade
              </span>
            )}
            <p className="text-sm font-bold text-gray-900 dark:text-slate-100 truncate">{lobby.title}</p>
          </div>
          <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">{MODE_LABELS[lobby.mode]}</p>
        </div>
        <div className="text-right shrink-0">
          {lobby.mode === 'PREMADE_5V5' ? (
            <p className="text-sm font-bold text-gray-500 dark:text-slate-400 tabular-nums">
              {filledSlots}<span className="font-normal">/{totalSlots} equipos</span>
            </p>
          ) : (
            <p className="text-base font-black tabular-nums text-gray-900 dark:text-slate-100">
              {filledSlots}<span className="text-gray-400 dark:text-slate-400 text-xs font-normal">/{totalSlots}</span>
            </p>
          )}
        </div>
      </div>

      {/* Progress bar */}
      <div className="w-full bg-gray-100 dark:bg-slate-700/60 rounded-full h-[3px]">
        <div
          className={`h-[3px] rounded-full transition-all duration-300 ${isFull ? 'bg-red-400' : pct > 0.7 ? 'bg-yellow-400' : 'bg-brand-500'}`}
          style={{ width: `${Math.max(pct * 100, 3)}%` }}
        />
      </div>

      {/* Player avatars — for PREMADE show FACEIT team avatar vs rival slot */}
      {lobby.mode === 'PREMADE_5V5' ? (
        <div className="flex items-center gap-2">
          {/* Creator's team */}
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="w-8 h-8 rounded-full overflow-hidden bg-gray-200 dark:bg-slate-700 border border-brand-400/40 shrink-0">
              {lobby.faceitTeamAvatar
                ? <img src={lobby.faceitTeamAvatar} className="w-full h-full object-cover" alt="" />
                : <div className="w-full h-full flex items-center justify-center text-xs font-black text-gray-400 dark:text-slate-500">
                    {(lobby.faceitTeamName ?? '?').charAt(0).toUpperCase()}
                  </div>
              }
            </div>
            <span className="text-xs font-semibold text-gray-700 dark:text-slate-300 truncate max-w-[80px]" title={lobby.faceitTeamName ?? undefined}>
              {lobby.faceitTeamName ?? 'Team 1'}
            </span>
          </div>
          <span className="text-xs font-black text-gray-300 dark:text-slate-400 shrink-0">VS</span>
          {/* Rival team */}
          {lobby.members[1] ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="w-8 h-8 rounded-full overflow-hidden bg-gray-200 dark:bg-slate-700 border border-red-400/30 shrink-0">
                {lobby.members[1].faceitTeamAvatar
                  ? <img src={lobby.members[1].faceitTeamAvatar} className="w-full h-full object-cover" alt="" />
                  : <div className="w-full h-full flex items-center justify-center text-xs font-black text-gray-400 dark:text-slate-500">
                      {(lobby.members[1].faceitTeamName ?? lobby.members[1].user.steamUsername).charAt(0).toUpperCase()}
                    </div>
                }
              </div>
              <span className="text-xs font-semibold text-gray-700 dark:text-slate-300 truncate max-w-[80px]">
                {lobby.members[1].faceitTeamName ?? lobby.members[1].user.steamUsername}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <div className="w-8 h-8 rounded-full border-2 border-dashed border-gray-300 dark:border-slate-600 flex items-center justify-center shrink-0">
                <FaUserGroup className="w-3 h-3 text-gray-300 dark:text-slate-400" />
              </div>
              <span className="text-xs text-gray-400 dark:text-slate-500 truncate">Esperando...</span>
            </div>
          )}
        </div>
      ) : lobby.members.length > 0 ? (
        <div className="flex items-center gap-1.5 flex-wrap">
          {lobby.members.slice(0, 8).map(m => (
            <div key={m.userId} className="relative" title={m.user.steamUsername ?? undefined}>
              {m.user.steamAvatar
                ? <img src={m.user.steamAvatar} className="w-6 h-6 rounded-full border border-gray-200 dark:border-slate-700" alt={m.user.steamUsername ?? ''} />
                : <div className="w-6 h-6 rounded-full bg-gray-200 dark:bg-slate-700 border border-gray-200 dark:border-slate-700" />
              }
              {m.user.faceitLevel && (
                <div className="absolute -bottom-1 -right-1 pointer-events-none">
                  <FaceitLevelBadge level={m.user.faceitLevel} size="xs" />
                </div>
              )}
            </div>
          ))}
          {lobby.members.length > 8 && (
            <span className="text-xs text-gray-400 dark:text-slate-500">+{lobby.members.length - 8}</span>
          )}
        </div>
      ) : null}

      {/* Meta row */}
      <div className="flex items-center gap-3 text-xs text-gray-500 dark:text-slate-500">
        <span className="flex items-center gap-1">
          <FaCoins className="w-3 h-3 text-yellow-500" />
          {lobby.entryFee.toLocaleString()}
        </span>
        {(lobby.minLevel || lobby.maxLevel) && (
          <span className="flex items-center gap-1">
            <FaLock className="w-3 h-3" />
            {lobby.minLevel && lobby.maxLevel
              ? `Nv. ${lobby.minLevel}–${lobby.maxLevel}`
              : lobby.minLevel
              ? `Nv. ${lobby.minLevel}+`
              : `Nv. ≤${lobby.maxLevel}`}
          </span>
        )}
      </div>

      {isMine && onLeave ? (
        <button
          onClick={onLeave}
          disabled={isLeaving}
          className="text-xs font-semibold py-1.5 px-3 rounded-lg border border-red-300 dark:border-red-700/60 text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors duration-100 disabled:opacity-40 mt-auto"
        >
          {isLeaving ? 'Saliendo…' : 'Salir del lobby'}
        </button>
      ) : (
        <button
          onClick={onJoin}
          disabled={isFull || disabled || isJoining}
          className={`text-xs font-bold py-1.5 px-3 rounded-lg border transition-all duration-100 disabled:opacity-30 disabled:cursor-not-allowed mt-auto
            ${isFull || disabled
              ? 'border-slate-200 dark:border-white/[0.07] text-slate-400 dark:text-slate-400'
              : 'border-brand-500/50 text-brand-400 hover:text-brand-300 hover:border-brand-400/70 hover:bg-brand-500/10 hover:shadow-[0_0_8px_rgba(6,182,212,0.15)] active:scale-[0.97]'
            }`}
        >
          {isJoining ? '…' : isFull ? 'Lleno' : 'Unirse'}
        </button>
      )}
    </div>
  )
}

// ── Join Premade Modal ────────────────────────────────────────────────────────

function JoinPremadeModal({ lobby, onClose, onJoin, isJoining }: {
  lobby: LobbyPublic
  onClose: () => void
  onJoin: (teamId: string, teamName: string, teamAvatar: string | null) => void
  isJoining: boolean
}) {
  const { user } = useAuth()
  const [selectedTeamId, setSelectedTeamId] = useState('')
  const [selectedTeamName, setSelectedTeamName] = useState('')
  const [selectedTeamAvatar, setSelectedTeamAvatar] = useState<string | null>(null)

  const { data: faceitTeams = [], isLoading } = useQuery<{ teamId: string; name: string; avatar: string | null }[]>({
    queryKey: ['faceit-teams'],
    queryFn: () => api.get('/faceit/my-teams').then(r => r.data),
    enabled: !!user,
    retry: false,
  })

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-md">
        <div className="p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-gray-900 dark:text-slate-100">Unirse al lobby</h2>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-slate-200 text-2xl leading-none">
              <IoClose />
            </button>
          </div>

          {/* Lobby info */}
          <div className="flex items-center gap-3 rounded-xl bg-gray-50 dark:bg-slate-800 px-4 py-3 border border-gray-200 dark:border-slate-700">
            <div className="w-10 h-10 rounded-full overflow-hidden bg-gray-200 dark:bg-slate-700 border border-brand-400/40 shrink-0">
              {lobby.faceitTeamAvatar
                ? <img src={lobby.faceitTeamAvatar} className="w-full h-full object-cover" alt="" />
                : <div className="w-full h-full flex items-center justify-center text-sm font-black text-gray-400 dark:text-slate-500">
                    {(lobby.faceitTeamName ?? '?').charAt(0).toUpperCase()}
                  </div>
              }
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-gray-800 dark:text-slate-100 truncate">{lobby.title}</p>
              <p className="text-xs text-gray-400 dark:text-slate-500">
                {lobby.faceitTeamName} · {lobby.entryFee.toLocaleString()} coins entrada
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <p className="label">Seleccioná tu equipo de FACEIT</p>
            <FaceitTeamPicker
              teams={faceitTeams}
              loading={isLoading}
              selectedTeamId={selectedTeamId}
              onSelect={(id, name, avatar) => { setSelectedTeamId(id); setSelectedTeamName(name); setSelectedTeamAvatar(avatar ?? null) }}
            />
          </div>

          <button
            onClick={() => onJoin(selectedTeamId, selectedTeamName, selectedTeamAvatar)}
            disabled={!selectedTeamId || isJoining}
            className="btn-primary w-full py-3 text-base disabled:opacity-50"
          >
            {isJoining ? 'Uniéndote...' : selectedTeamName ? `Entrar con ${selectedTeamName}` : 'Seleccioná un equipo'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Create Lobby Modal ────────────────────────────────────────────────────────

const PRESET_FEES = [500, 1000, 2000, 5000]

const LOBBY_MODES: {
  mode: QueueMode
  label: string
  tag: string
  headline: string
  desc: string
  features: string[]
  image: string
  accentColor: string
}[] = [
  {
    mode: 'SOLO_1V1',
    label: '1v1 Solo',
    tag: '1 VS 1',
    headline: 'El duelo definitivo',
    desc: 'Enfrentate cara a cara contra un rival. Sin aliados, sin excusas — solo vos y tu mecánica.',
    features: ['Resultado en 1 mapa', 'Ranking individual'],
    image: '/images/roles/entry.jpg',
    accentColor: 'from-red-900/80',
  },
  {
    mode: 'SOLO_5V5',
    label: '5v5 Mix',
    tag: '5 VS 5',
    headline: 'Armá tu squad al instante',
    desc: 'Unite o creá un lobby abierto. Los equipos se balancean automáticamente por ELO de FACEIT.',
    features: ['10 jugadores', 'Balance por ELO'],
    image: '/team-photo-1.jpg',
    accentColor: 'from-brand-900/80',
  },
  {
    mode: 'PREMADE_5V5',
    label: 'TEAM PCW',
    tag: 'EQUIPO VS EQUIPO',
    headline: 'Tu equipo contra el mundo',
    desc: 'Retá a otra organización de FACEIT. Elegí el formato y demostrá de qué está hecha tu alineación.',
    features: ['BO1 · BO3 · BO5', 'Stats de equipo', 'Equipo vs Equipo'],
    image: '/team-photo-4.jpg',
    accentColor: 'from-purple-900/80',
  },
]

function CreateLobbyModal({ onClose, onCreated }: { onClose: () => void; onCreated: (lobby: LobbyPublic) => void }) {
  const { user } = useAuth()
  const [mode, setMode] = useState<QueueMode>('SOLO_5V5')
  const [entryFee, setEntryFee] = useState(1000)
  const [customFee, setCustomFee] = useState('')
  const [isCustomFee, setIsCustomFee] = useState(false)
  const [minLevel, setMinLevel] = useState<number | null>(null)
  const [maxLevel, setMaxLevel] = useState<number | null>(null)
  const [faceitTeamId, setFaceitTeamId] = useState('')
  const [faceitTeamName, setFaceitTeamName] = useState('')
  const [faceitTeamAvatar, setFaceitTeamAvatar] = useState<string | null>(null)
  const [format, setFormat] = useState<'BO1' | 'BO3' | 'BO5'>('BO1')
  const [error, setError] = useState<string | null>(null)

  const effectiveFee = isCustomFee ? (parseInt(customFee, 10) || 0) : entryFee

  // Internal lobby name (used server-side, not shown to user)
  const _lobbyName = (() => {
    if (mode === 'SOLO_1V1') return `1v1 vs ${user?.steamUsername ?? '...'}`
    if (mode === 'PREMADE_5V5') return `${format} vs ${faceitTeamName || '...'}`
    return `MIX 10 por ${effectiveFee} coins`
  })()
  void _lobbyName // suppress unused warning

  const { data: faceitTeams = [], isLoading: loadingTeams } = useQuery<{ teamId: string; name: string; avatar: string | null }[]>({
    queryKey: ['faceit-teams'],
    queryFn: () => api.get('/faceit/my-teams').then(r => r.data),
    enabled: !!user && mode === 'PREMADE_5V5',
    retry: false,
  })

  const createMutation = useMutation({
    mutationFn: () => api.post('/matchmaking/lobbies', {
      mode,
      entryFee: effectiveFee,
      minLevel: minLevel || null,
      maxLevel: maxLevel || null,
      faceitTeamId:     mode === 'PREMADE_5V5' ? faceitTeamId     : null,
      faceitTeamName:   mode === 'PREMADE_5V5' ? faceitTeamName   : null,
      faceitTeamAvatar: mode === 'PREMADE_5V5' ? faceitTeamAvatar : null,
      format: mode === 'PREMADE_5V5' ? format : null,
    }),
    onSuccess: (res) => onCreated(res.data),
    onError: (e: any) => setError(e.response?.data?.error ?? 'Error al crear el lobby'),
  })

  const maxFee = mode === 'PREMADE_5V5' ? 100000 : 20000

  const handleSubmit = () => {
    if (isCustomFee && (!customFee || effectiveFee < 500))
      { setError('La entrada mínima es 500 coins'); return }
    if (isCustomFee && effectiveFee > maxFee)
      { setError(`La entrada máxima es ${maxFee.toLocaleString()} coins`); return }
    setError(null)
    createMutation.mutate()
  }

  const selectedMode = LOBBY_MODES.find(m => m.mode === mode)!
  const prizePool = Math.floor(effectiveFee * 2 * 0.9)

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700/80 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto bracket-scroll">

        {/* ── Header ── */}
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-gray-100 dark:border-slate-800">
          <h2
            className="text-xl font-bold text-gray-900 dark:text-slate-100"
            style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif' }}
          >
            Crear Lobby
          </h2>
          <button
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-slate-200 hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors"
          >
            <IoClose className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">

          {/* ── Mode cards — 3 column grid ── */}
          <div className="grid grid-cols-3 gap-3">
            {LOBBY_MODES.map(m => {
              const isSelected = mode === m.mode
              return (
                <button
                  key={m.mode}
                  onClick={() => { setMode(m.mode); setFaceitTeamId(''); setFaceitTeamName(''); setFaceitTeamAvatar(null) }}
                  className={`relative overflow-hidden rounded-xl border-2 text-left transition-all duration-200 h-36 ${
                    isSelected
                      ? 'border-brand-500 shadow-[0_0_20px_rgba(0,180,255,0.2)]'
                      : 'border-gray-200 dark:border-slate-700/60 hover:border-gray-300 dark:hover:border-slate-500'
                  }`}
                >
                  {/* Background image */}
                  <div
                    className="absolute inset-0 bg-cover bg-center scale-105 transition-transform duration-500"
                    style={{ backgroundImage: `url(${m.image})` }}
                  />
                  {/* Gradient overlays */}
                  <div className={`absolute inset-0 bg-gradient-to-t ${m.accentColor} via-slate-900/50 to-transparent`} />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-900/80 via-slate-900/30 to-transparent" />

                  {/* Selection dot — top right */}
                  <div className={`absolute top-2 right-2 w-4 h-4 rounded-full border-2 flex items-center justify-center transition-all z-10 ${
                    isSelected ? 'border-brand-400 bg-brand-500' : 'border-white/40 bg-black/20'
                  }`}>
                    {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                  </div>

                  {/* Content — pinned to bottom */}
                  <div className="absolute bottom-0 inset-x-0 z-10 px-3 py-3">
                    <div className="flex items-end justify-between gap-1">
                      <div className="min-w-0">
                        <span className={`text-[10px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded border inline-block mb-1 ${
                          isSelected
                            ? 'bg-brand-500/30 border-brand-400/60 text-brand-200'
                            : 'bg-black/30 border-white/30 text-white/80'
                        }`}>
                          {m.tag}
                        </span>
                        <p
                          className={`text-base font-bold uppercase leading-tight tracking-wide ${isSelected ? 'text-brand-200' : 'text-white'}`}
                          style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', textShadow: '0 1px 4px rgba(0,0,0,0.8)' }}
                        >
                          {m.label}
                        </p>
                        <p className="text-[11px] font-medium text-white/75 leading-tight mt-0.5 line-clamp-1" style={{ textShadow: '0 1px 3px rgba(0,0,0,0.9)' }}>
                          {m.headline}
                        </p>
                      </div>
                    </div>
                    {/* Feature dots */}
                    <div className="flex items-center gap-2 mt-2 flex-wrap">
                      {m.features.map(f => (
                        <span key={f} className="flex items-center gap-1 text-[10px] font-medium text-white/70">
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isSelected ? 'bg-brand-400' : 'bg-white/50'}`} />
                          {f}
                        </span>
                      ))}
                    </div>
                  </div>
                </button>
              )
            })}
          </div>

          {/* ── Premade: FACEIT team picker + BO format ── */}
          {mode === 'PREMADE_5V5' && (
            <>
              <div className="space-y-2">
                <p className="label">Tu equipo de FACEIT</p>
                <FaceitTeamPicker
                  teams={faceitTeams}
                  loading={loadingTeams}
                  selectedTeamId={faceitTeamId}
                  onSelect={(id, name, avatar) => { setFaceitTeamId(id); setFaceitTeamName(name); setFaceitTeamAvatar(avatar ?? null) }}
                />
              </div>
              <div className="space-y-2">
                <p className="label">Formato de la serie</p>
                <div className="flex gap-2">
                  {(['BO1', 'BO3', 'BO5'] as const).map(f => (
                    <button
                      key={f}
                      onClick={() => setFormat(f)}
                      className={`flex-1 py-2.5 rounded-lg text-sm font-bold border transition-colors ${
                        format === f
                          ? 'border-purple-500 bg-purple-500/10 text-purple-400'
                          : 'border-gray-200 dark:border-slate-700 text-gray-500 dark:text-slate-500 hover:border-slate-500 hover:text-slate-300'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* ── Fee de entrada ── */}
          <div className="space-y-2">
            <div className="flex items-baseline justify-between">
              <label className="label">Fee de entrada</label>
              <span className="text-[11px] text-yellow-500 font-semibold flex items-center gap-1">
                <FaCoins className="w-3 h-3" />
                El ganador se lleva el 90%
              </span>
            </div>

            <div className="flex gap-2 flex-wrap">
              {PRESET_FEES.map(fee => (
                <button
                  key={fee}
                  onClick={() => { setEntryFee(fee); setIsCustomFee(false) }}
                  className={`flex-1 min-w-[60px] py-2 rounded-lg text-sm font-bold border transition-colors ${
                    !isCustomFee && entryFee === fee
                      ? 'border-yellow-400 bg-yellow-500/10 text-yellow-300'
                      : 'border-gray-200 dark:border-slate-700 text-gray-500 dark:text-slate-500 hover:border-slate-500 hover:text-slate-300'
                  }`}
                >
                  {fee >= 1000 ? `${fee / 1000}k` : fee}
                </button>
              ))}
              <button
                onClick={() => setIsCustomFee(true)}
                className={`flex-1 min-w-[60px] py-2 rounded-lg text-sm font-bold border transition-colors ${
                  isCustomFee
                    ? 'border-yellow-400 bg-yellow-500/10 text-yellow-300'
                    : 'border-gray-200 dark:border-slate-700 text-gray-500 dark:text-slate-500 hover:border-slate-500 hover:text-slate-300'
                }`}
              >
                Custom
              </button>
            </div>

            {isCustomFee && (
              <div className="flex items-center gap-2">
                <NumberInput
                  value={customFee}
                  min={500}
                  max={maxFee}
                  step={100}
                  placeholder="Ej: 2500"
                  className="flex-1"
                  onChange={v => setCustomFee(v)}
                />
                <span className="text-sm text-slate-500 flex items-center gap-1 shrink-0">
                  <FaCoins className="w-3 h-3 text-yellow-500" /> coins
                </span>
              </div>
            )}

            {/* Prize pool summary */}
            {effectiveFee > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-yellow-500/5 border border-yellow-500/15">
                  <span className="text-xs text-slate-400">Fee por lado: <span className="text-slate-300 font-semibold">{effectiveFee.toLocaleString()} coins</span></span>
                  <div className="flex items-center gap-1 text-xs font-bold text-yellow-300">
                    <FaCoins className="w-3 h-3" />
                    Pozo: {prizePool.toLocaleString()} coins
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 text-right">10% de comisión de plataforma ya descontado</p>
              </div>
            )}

            {isCustomFee && (
              <p className="text-[11px] text-slate-400 leading-snug">
                Mínimo 500 · máximo {maxFee.toLocaleString()} coins por lado
              </p>
            )}
          </div>

          {/* ── Level filter (Mix only) ── */}
          {mode === 'SOLO_5V5' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="label mb-0">
                  Filtro de nivel FACEIT{' '}
                  <span className="text-gray-400 dark:text-slate-500 font-normal text-xs">(opcional)</span>
                </label>
                {((minLevel ?? 1) !== 1 || (maxLevel ?? 10) !== 10) && (
                  <button
                    type="button"
                    onClick={() => { setMinLevel(null); setMaxLevel(null) }}
                    className="text-xs text-slate-400 hover:text-slate-200 transition-colors"
                  >
                    Restablecer
                  </button>
                )}
              </div>
              <RangeSlider
                min={1} max={10}
                value={[minLevel ?? 1, maxLevel ?? 10]}
                onChange={([lo, hi]) => {
                  setMinLevel(lo === 1 && hi === 10 ? null : lo)
                  setMaxLevel(lo === 1 && hi === 10 ? null : hi)
                }}
              />
              <p className="text-xs text-slate-500">
                {(minLevel ?? 1) === 1 && (maxLevel ?? 10) === 10
                  ? 'Sin restricción — cualquier nivel puede entrar.'
                  : `Solo niveles ${minLevel ?? 1} al ${maxLevel ?? 10}.`}
              </p>
            </div>
          )}

          {error && (
            <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2 space-y-1">
              <p>{error}</p>
              {faceitIdAction(error) && (
                <Link
                  to="/profile"
                  className="inline-flex items-center gap-1 font-semibold underline underline-offset-2 hover:opacity-80"
                >
                  Ir a mi perfil →
                </Link>
              )}
            </div>
          )}

          <button
            onClick={handleSubmit}
            disabled={createMutation.isPending || (mode === 'PREMADE_5V5' && !faceitTeamId) || (isCustomFee && (effectiveFee < 500 || effectiveFee > (mode === 'PREMADE_5V5' ? 500000 : 50000)))}
            className="btn-primary w-full py-3 text-base font-bold uppercase tracking-wide disabled:opacity-50"
            style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif' }}
          >
            {createMutation.isPending
              ? 'Creando...'
              : `Crear lobby · ${selectedMode.label}`}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Lobby inactivity warning modal ───────────────────────────────────────────

function LobbyInactivityWarning({
  secondsLeft: initialSeconds,
  onKeepAlive,
  onLeave,
}: {
  secondsLeft: number
  onKeepAlive: () => Promise<void>
  onLeave: () => void
}) {
  const [secs, setSecs] = useState(initialSeconds)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setSecs(initialSeconds)
  }, [initialSeconds])

  useEffect(() => {
    if (secs <= 0) return
    const t = setInterval(() => setSecs(s => Math.max(0, s - 1)), 1000)
    return () => clearInterval(t)
  }, [])

  const mins = Math.floor(secs / 60)
  const displaySecs = secs % 60

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm px-4">
      <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-2xl shadow-2xl max-w-sm w-full p-6 space-y-4 text-center">
        <div className="text-4xl">⏳</div>
        <div>
          <h2 className="text-lg font-bold text-gray-900 dark:text-slate-100">¿Seguís en el lobby?</h2>
          <p className="text-sm text-gray-500 dark:text-slate-400 mt-1">
            Llevás un rato inactivo. Confirmá que seguís presente o te removemos automáticamente en{' '}
            <span className="font-bold tabular-nums text-[#FF5500]">
              {mins > 0 ? `${mins}m ` : ''}{String(displaySecs).padStart(2, '0')}s
            </span>
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              await onKeepAlive()
              setBusy(false)
            }}
            className="btn-primary w-full disabled:opacity-60"
          >
            {busy ? 'Confirmando...' : 'Sí, seguir esperando'}
          </button>
          <button
            disabled={busy}
            onClick={onLeave}
            className="btn-secondary w-full text-sm"
          >
            Salir del lobby
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Matchmaking ban banner ────────────────────────────────────────────────────

function BanCountdownBanner({ bannedUntil }: { bannedUntil: string }) {
  const calcLeft = () => Math.max(0, Math.floor((new Date(bannedUntil).getTime() - Date.now()) / 1000))
  const [secondsLeft, setSecondsLeft] = useState(calcLeft)

  useEffect(() => {
    if (secondsLeft <= 0) return
    const t = setInterval(() => setSecondsLeft(calcLeft), 1000)
    return () => clearInterval(t)
  }, [bannedUntil])

  const mins = Math.floor(secondsLeft / 60)
  const secs = secondsLeft % 60

  if (secondsLeft <= 0) return null

  return (
    <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-red-500/40 bg-red-500/10 text-sm">
      <span className="text-xl shrink-0">🚫</span>
      <div className="flex-1">
        <p className="font-semibold text-red-400">Bloqueado por abandono</p>
        <p className="text-xs text-slate-400 mt-0.5">
          Podés volver a jugar en{' '}
          <span className="font-bold tabular-nums text-red-300">
            {mins > 0 ? `${mins}m ` : ''}{String(secs).padStart(2, '0')}s
          </span>
        </p>
      </div>
    </div>
  )
}

// ── Auto-dismiss info/warn banner ────────────────────────────────────────────

const BANNER_DURATION = 20 // seconds

function AutoDismissBanner({
  type,
  text,
  onDismiss,
  action,
}: {
  type: 'info' | 'warn' | 'error'
  text: string
  onDismiss: () => void
  action?: { to: string; label: string }
}) {
  const [countdown, setCountdown] = useState(BANNER_DURATION)

  useEffect(() => {
    setCountdown(BANNER_DURATION)
    const iv = setInterval(() => {
      setCountdown(prev => {
        if (prev <= 1) { onDismiss(); return BANNER_DURATION }
        return prev - 1
      })
    }, 1000)
    return () => clearInterval(iv)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text])

  const pct = (countdown / BANNER_DURATION) * 100

  const colorCls =
    type === 'info'
      ? 'border-brand-400/40 bg-brand-50 dark:bg-brand-950/30 text-brand-700 dark:text-brand-300'
      : type === 'warn'
      ? 'border-yellow-400/40 bg-yellow-50 dark:bg-yellow-900/20 text-yellow-700 dark:text-yellow-400'
      : 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/10 text-red-600 dark:text-red-400'

  return (
    <div className={`relative flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-sm overflow-hidden ${colorCls}`}>
      {/* shrinking progress bar along the bottom */}
      <div
        className="absolute bottom-0 left-0 h-0.5 bg-current opacity-30 transition-[width] duration-1000 ease-linear"
        style={{ width: `${pct}%` }}
      />
      <div className="flex-1 flex flex-col gap-1">
        <span>{text}</span>
        {action && (
          <Link
            to={action.to}
            className="inline-flex items-center gap-1 text-xs font-semibold underline underline-offset-2 hover:opacity-80"
          >
            {action.label} →
          </Link>
        )}
      </div>
      <div className="flex items-center gap-2 shrink-0 opacity-60">
        <span className="text-xs tabular-nums font-mono">{countdown}s</span>
        <button onClick={onDismiss} className="hover:opacity-100 text-lg leading-none">×</button>
      </div>
    </div>
  )
}

// ── Post-match completed banner ───────────────────────────────────────────────

type MatchCompletedInfo = {
  matchId: string
  winnerTeam: 1 | 2
  coinsWon: number
  faceitMatchId: string | null
}

function MatchCompletedBanner({
  info,
  userId,
  onDismiss,
}: {
  info: MatchCompletedInfo
  userId: string
  onDismiss: () => void
}) {
  const { data: summary, isLoading } = useQuery<any>({
    queryKey: ['match-summary', info.matchId],
    queryFn: () => api.get(`/matchmaking/matches/${info.matchId}/summary`).then(r => r.data),
    staleTime: Infinity,
    retry: 2,
  })

  const myParticipant = summary?.participants?.find((p: any) => p.userId === userId)
  const myTeam: 1 | 2 | undefined = myParticipant?.team
  const isWinner = myTeam === info.winnerTeam
  const entryFee: number = summary?.entryFee ?? 0
  const coinsChange = isWinner ? info.coinsWon : -entryFee

  const faceit = summary?.faceit
  const mapName: string | undefined = faceit?.mapName
  const score: string | undefined = faceit?.score
  const matchUrl: string | undefined = faceit?.matchUrl ?? (info.faceitMatchId ? `https://www.faceit.com/en/cs2/room/${info.faceitMatchId}` : undefined)

  return (
    <div className={`rounded-2xl border overflow-hidden shadow-xl ${
      isWinner
        ? 'border-green-500/40 bg-gradient-to-br from-green-950/60 to-slate-900'
        : 'border-red-500/30 bg-gradient-to-br from-red-950/40 to-slate-900'
    }`}>
      {/* Header stripe */}
      <div className={`px-5 py-3 flex items-center justify-between ${isWinner ? 'bg-green-900/40' : 'bg-red-900/30'}`}>
        <div className="flex items-center gap-3">
          <span className="text-2xl">{isWinner ? '🏆' : '💀'}</span>
          <div>
            <p className={`font-bold text-lg leading-tight ${isWinner ? 'text-green-300' : 'text-red-300'}`}>
              {isWinner ? '¡Victoria!' : 'Derrota'}
            </p>
            {summary && (
              <p className="text-xs text-slate-400">{MODE_LABELS[summary.mode as QueueMode]}</p>
            )}
          </div>
        </div>
        <button
          onClick={onDismiss}
          className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-200 hover:bg-slate-700/60 transition-colors text-lg leading-none"
          aria-label="Cerrar"
        >
          ×
        </button>
      </div>

      {/* Body */}
      <div className="px-5 py-4">
        {isLoading ? (
          <div className="flex items-center gap-2 text-slate-400 text-sm py-2">
            <span className="w-4 h-4 border-2 border-slate-600 border-t-slate-300 rounded-full animate-spin" />
            Cargando resumen...
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            {/* Coins change */}
            <div className="flex flex-col items-center min-w-[80px]">
              <span className="text-xs text-slate-500 uppercase tracking-wide mb-0.5">Coins</span>
              <span className={`text-2xl font-bold tabular-nums ${coinsChange > 0 ? 'text-green-400' : 'text-red-400'}`}>
                {coinsChange > 0 ? '+' : ''}{coinsChange.toLocaleString()}
              </span>
            </div>

            {/* Divider */}
            <div className="w-px h-10 bg-slate-700/60 hidden sm:block" />

            {/* Map */}
            {mapName && (
              <div className="flex flex-col items-center min-w-[80px]">
                <span className="text-xs text-slate-500 uppercase tracking-wide mb-0.5">Mapa</span>
                <span className="text-base font-semibold text-slate-200">{mapName}</span>
              </div>
            )}

            {/* Score */}
            {score && (
              <>
                <div className="w-px h-10 bg-slate-700/60 hidden sm:block" />
                <div className="flex flex-col items-center min-w-[80px]">
                  <span className="text-xs text-slate-500 uppercase tracking-wide mb-0.5">Resultado</span>
                  <span className="text-base font-semibold text-slate-200 tabular-nums">{score}</span>
                </div>
              </>
            )}

            {/* FACEIT link */}
            {matchUrl && (
              <a
                href={matchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`ml-auto flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-lg border transition-colors ${
                  isWinner
                    ? 'border-green-700/50 bg-green-900/30 text-green-300 hover:bg-green-900/50'
                    : 'border-red-700/40 bg-red-900/20 text-red-300 hover:bg-red-900/30'
                }`}
              >
                Ver en FACEIT
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                </svg>
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

// ── Rival abandoned banner ────────────────────────────────────────────────────

function RivalAbandonedBanner({ coinsAwarded, abandonerName, onDismiss }: {
  coinsAwarded: number
  abandonerName: string
  onDismiss: () => void
}) {
  return (
    <div className="rounded-2xl border border-yellow-500/30 bg-gradient-to-br from-yellow-950/30 to-slate-900 overflow-hidden shadow-xl">
      <div className="px-5 py-3 flex items-center justify-between bg-yellow-900/20">
        <div className="flex items-center gap-3">
          <span className="text-2xl shrink-0">⚠️</span>
          <div>
            <p className="font-bold text-base leading-tight text-yellow-300">Partida cancelada</p>
            <p className="text-xs text-slate-400 mt-0.5">
              <span className="font-semibold text-slate-200">{abandonerName}</span> abandonó la partida
            </p>
          </div>
        </div>
        <button
          onClick={onDismiss}
          className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-200 hover:bg-slate-700/60 transition-colors text-lg leading-none shrink-0"
          aria-label="Cerrar"
        >
          ×
        </button>
      </div>
      <div className="px-5 py-4 flex items-center gap-4">
        <div className="flex flex-col items-center min-w-[80px] shrink-0">
          <span className="text-xs text-slate-500 uppercase tracking-wide mb-0.5">Reembolso</span>
          <span className="text-2xl font-bold tabular-nums text-green-400">+{coinsAwarded.toLocaleString()}</span>
        </div>
        <div className="w-px h-10 bg-slate-700/60 hidden sm:block shrink-0" />
        <p className="text-sm text-slate-400 flex-1">
          Tu entrada de <span className="text-slate-200 font-semibold">{coinsAwarded.toLocaleString()} coins</span> fue reintegrada a tu cuenta.{' '}
          <span className="text-yellow-500/80">{abandonerName} pierde su entrada y queda bloqueado 10 minutos.</span>
        </p>
      </div>
    </div>
  )
}

// ── History shortcut (replaced by /wallet page) ───────────────────────────────

function HistoryShortcut() {
  return (
    <Link
      to="/wallet"
      className="card flex items-center justify-between gap-3 hover:bg-gray-50 dark:hover:bg-slate-800/60 transition-colors group"
    >
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-yellow-50 dark:bg-yellow-500/10 border border-yellow-200 dark:border-yellow-500/20 flex items-center justify-center shrink-0">
          <FaCoins className="w-4 h-4 text-yellow-500" />
        </div>
        <div>
          <p className="text-sm font-semibold text-gray-800 dark:text-slate-200">Historial de coins</p>
          <p className="text-xs text-gray-400 dark:text-slate-500">Partidas, pagos y movimientos</p>
        </div>
      </div>
      <svg className="w-4 h-4 text-gray-400 dark:text-slate-500 group-hover:text-gray-600 dark:group-hover:text-slate-300 transition-colors shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
      </svg>
    </Link>
  )
}

// ── Admin Test Panel ──────────────────────────────────────────────────────────

// ── Report Blocked Queue ─────────────────────────────────────────────────────

const QUEUES_BY_MODE: Record<string, string[]> = {
  SOLO_1V1:    ['1v1 Solo'],
  SOLO_5V5:    ['5v5 Solo BO1'],
  DRAFT_5V5:   ['5v5 Solo BO1'],
  PREMADE_5V5: ['5v5 Premade BO1-A', '5v5 Premade BO1-B', '5v5 Premade BO3', '5v5 Premade BO5'],
}

function ReportQueueModal({ onClose, matchMode }: { onClose: () => void; matchMode?: string }) {
  const queues: string[] = (matchMode && QUEUES_BY_MODE[matchMode]) || Object.values(QUEUES_BY_MODE).flat()
  const [queue,   setQueue]   = useState(queues[0])
  const [comment, setComment] = useState('')
  const [sent,    setSent]    = useState(false)

  const mutation = useMutation({
    mutationFn: () => api.post('/matchmaking/report-queue', { queue, comment: comment.trim() || null }),
    onSuccess: () => setSent(true),
  })

  if (sent) {
    return (
      <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
        <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-sm p-6 text-center space-y-3">
          <p className="text-3xl">✅</p>
          <p className="font-semibold text-gray-900 dark:text-slate-100">Reporte enviado</p>
          <p className="text-sm text-gray-500 dark:text-slate-400">
            El admin fue notificado. Intentá de nuevo en unos minutos.
          </p>
          <button onClick={onClose} className="btn-primary w-full">Cerrar</button>
        </div>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={onClose}>
      <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-gray-900 dark:text-slate-100">🚨 Reportar queue bloqueada</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-slate-200 text-xl leading-none">×</button>
        </div>

        <p className="text-sm text-gray-500 dark:text-slate-400">
          Si hay un jugador inactivo trabando la queue, reportalo y el admin puede cerrara y reabrirla para sacarlo.
        </p>

        <div className="space-y-3">
          <div>
            <label className="text-xs font-semibold text-gray-600 dark:text-slate-400 uppercase tracking-wide block mb-1">
              Queue afectada
            </label>
            {queues.length === 1 ? (
              <div className="px-3 py-2 rounded-lg border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800/60 text-gray-700 dark:text-slate-300 text-sm font-medium">
                {queue}
              </div>
            ) : (
              <select
                value={queue}
                onChange={e => setQueue(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
              >
                {queues.map(q => <option key={q} value={q}>{q}</option>)}
              </select>
            )}
          </div>

          <div>
            <label className="text-xs font-semibold text-gray-600 dark:text-slate-400 uppercase tracking-wide block mb-1">
              Comentario <span className="text-gray-400 font-normal normal-case">(opcional)</span>
            </label>
            <textarea
              value={comment}
              onChange={e => setComment(e.target.value)}
              maxLength={200}
              rows={2}
              placeholder="Ej: llevamos 10 min esperando, somos 9/10..."
              className="w-full px-3 py-2 rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-brand-500 placeholder:text-gray-400 dark:placeholder:text-slate-500"
            />
          </div>
        </div>

        {mutation.isError && (
          <p className="text-xs text-red-400">{(mutation.error as any)?.response?.data?.error ?? 'Error al enviar'}</p>
        )}

        <button
          onClick={() => mutation.mutate()}
          disabled={mutation.isPending}
          className="btn-primary w-full disabled:opacity-50"
        >
          {mutation.isPending ? 'Enviando...' : 'Enviar reporte'}
        </button>
      </div>
    </div>
  )
}

// ── FACEIT Queue Control ──────────────────────────────────────────────────────

// Default queue list — real API queue IDs (not IHL IDs).
// Editable in the panel; changes persist to localStorage.
const DEFAULT_FACEIT_QUEUES = [
  { name: '1v1 Solo',          id: '69de92452c2a5ada5f6efa54' },
  { name: '5v5 Solo BO1',      id: '69de93967044ecf1df43c109' },
  { name: '5v5 Premade BO1-A', id: '69de93d13078dc98c7950cfd' },
  { name: '5v5 Premade BO1-B', id: '69fb96b6ab4ff4eff9b7a9dc' },
  { name: '5v5 Premade BO3',   id: '69fb7f7aab4ff4eff9b7a61f' },
  { name: '5v5 Premade BO5',   id: '69fb9d1ef78c8726ba766d87' },
]

const STORAGE_KEY = 'admin_faceit_queues'

function loadQueues(): typeof DEFAULT_FACEIT_QUEUES {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored) return JSON.parse(stored)
  } catch { /* ignore */ }
  return DEFAULT_FACEIT_QUEUES
}

function FaceitQueuePanel() {
  const [cookie,    setCookie]   = useState('')
  const [queues,    setQueues]   = useState(loadQueues)
  const [editing,   setEditing]  = useState(false)
  const [statuses,  setStatuses] = useState<Record<string, boolean | null>>({})
  const [loading,   setLoading]  = useState<Record<string, boolean>>({})
  const [results,   setResults]  = useState<Record<string, string>>({})

  const saveQueues = (next: typeof queues) => {
    setQueues(next)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  }

  const fetchStatuses = async (ck: string) => {
    for (const q of queues) {
      if (!q.id.trim()) continue
      try {
        const res = await api.get(`/matchmaking/admin/faceit-queue/${q.id.trim()}`, {
          headers: { 'x-faceit-cookie': ck },
        })
        setStatuses(prev => ({ ...prev, [q.id]: res.data?.open ?? null }))
      } catch (e: any) {
        const msg = e.response?.data?.error ?? '?'
        setStatuses(prev => ({ ...prev, [q.id]: null }))
        setResults(prev => ({ ...prev, [q.id]: `❌ ${msg}` }))
      }
    }
  }

  const toggle = async (queueId: string, open: boolean) => {
    if (!cookie.trim() || !queueId.trim()) return
    setLoading(prev => ({ ...prev, [queueId]: true }))
    setResults(prev => ({ ...prev, [queueId]: '' }))
    try {
      const res = await api.put(`/matchmaking/admin/faceit-queue/${queueId.trim()}`, { open, cookieString: cookie.trim() })
      const newState = res.data?.open ?? open
      setStatuses(prev => ({ ...prev, [queueId]: newState }))
      setResults(prev => ({ ...prev, [queueId]: open ? '✅ Abierta' : '🔒 Cerrada' }))
    } catch (e: any) {
      const msg = e.response?.data?.error ?? e.message ?? 'Error'
      const faceitStatus = e.response?.data?.faceitStatus
      setResults(prev => ({
        ...prev,
        [queueId]: `❌ ${faceitStatus ? `${faceitStatus} — ` : ''}${msg}`,
      }))
    } finally {
      setLoading(prev => ({ ...prev, [queueId]: false }))
    }
  }

  const hasCookie = cookie.trim().length > 0

  return (
    <div className="space-y-3 border-t border-gray-100 dark:border-slate-800 pt-4">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">
          🎯 Control de Queues FACEIT
        </h3>
        <button
          onClick={() => setEditing(e => !e)}
          className="text-[10px] text-slate-400 hover:text-brand-400 transition-colors"
        >
          {editing ? 'Listo' : '✏ Editar IDs'}
        </button>
      </div>

      {/* Queue ID editor */}
      {editing && (
        <div className="space-y-1.5 p-3 rounded-lg bg-slate-800/60 border border-slate-700/40">
          <p className="text-[10px] text-amber-400 mb-2">
            ⚠ Los IDs del IHL y los IDs de la queue API son distintos. Para obtener el ID correcto:
            andá a FACEIT → tu club → configuración → IHL → abrí/cerrá una queue → F12 → Network →
            el PUT a <code className="bg-slate-900 px-1 rounded">/api/queue/v1/queue/<strong>ESTE-ID</strong></code>
          </p>
          {queues.map((q, i) => (
            <div key={i} className="flex gap-2 items-center">
              <input
                value={q.name}
                onChange={e => saveQueues(queues.map((x, j) => j === i ? { ...x, name: e.target.value } : x))}
                className="w-32 px-2 py-1 text-[11px] rounded border border-slate-600 bg-slate-900 text-slate-200 focus:outline-none focus:border-brand-500"
                placeholder="Nombre"
              />
              <input
                value={q.id}
                onChange={e => saveQueues(queues.map((x, j) => j === i ? { ...x, id: e.target.value } : x))}
                className="flex-1 px-2 py-1 text-[11px] font-mono rounded border border-slate-600 bg-slate-900 text-slate-200 focus:outline-none focus:border-brand-500"
                placeholder="Queue ID (del PUT /api/queue/v1/queue/…)"
              />
            </div>
          ))}
        </div>
      )}

      {/* Cookie input */}
      <div className="space-y-1.5">
        <div className="flex gap-2">
          <input
            type="password"
            value={cookie}
            onChange={e => setCookie(e.target.value)}
            placeholder="Cookie string de FACEIT (F12 → Network → Request Headers → cookie)"
            className="flex-1 px-3 py-1.5 text-xs font-mono rounded border border-slate-600 bg-slate-800 text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-brand-500"
          />
          <button
            disabled={!hasCookie}
            onClick={() => fetchStatuses(cookie.trim())}
            className="px-3 py-1.5 text-[11px] font-bold rounded border border-slate-600 text-slate-300 hover:border-brand-500 hover:text-brand-300 disabled:opacity-40 transition-colors"
          >
            Actualizar
          </button>
        </div>
        <p className="text-[10px] text-amber-500/70">
          ⚠ No compartás este valor — contiene tu sesión de FACEIT. Solo vive en memoria, no se guarda.
        </p>
      </div>

      {/* Queue rows */}
      <div className="space-y-1.5">
        {queues.map((q, i) => {
          const qid       = q.id.trim()
          const isOpen    = statuses[qid]
          const isLoading = loading[qid]
          const result    = results[qid]
          return (
            <div key={i}
              className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-slate-800/40 border border-slate-700/30"
            >
              {/* Left: status dot + name + id */}
              <div className="flex items-center gap-2 min-w-0">
                <div className={`w-2 h-2 rounded-full shrink-0 transition-colors ${
                  isOpen === true  ? 'bg-green-400 shadow-[0_0_4px_#4ade80]' :
                  isOpen === false ? 'bg-red-400' :
                  'bg-slate-600'
                }`} />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-200 leading-tight">{q.name}</p>
                  <p className="text-[10px] text-slate-500 font-mono truncate">
                    {qid || <span className="text-amber-600/70 italic">Sin ID — editá con ✏</span>}
                  </p>
                </div>
              </div>

              {/* Right: result + buttons */}
              <div className="flex items-center gap-1.5 shrink-0">
                {result && (
                  <span className={`text-[10px] font-mono ${
                    result.startsWith('✅') || result.startsWith('🔒') ? 'text-green-400' : 'text-red-400'
                  }`}>
                    {result}
                  </span>
                )}
                <button
                  disabled={isLoading || !hasCookie || !qid}
                  onClick={() => toggle(qid, true)}
                  title={`Abrir queue: ${q.name}`}
                  className="px-2.5 py-1 text-[11px] font-bold rounded border transition-colors disabled:opacity-40
                    bg-green-900/40 border-green-700/60 text-green-300 hover:bg-green-800/60"
                >
                  {isLoading ? '…' : 'Abrir'}
                </button>
                <button
                  disabled={isLoading || !hasCookie || !qid}
                  onClick={() => toggle(qid, false)}
                  title={`Cerrar queue: ${q.name}`}
                  className="px-2.5 py-1 text-[11px] font-bold rounded border transition-colors disabled:opacity-40
                    bg-red-900/40 border-red-700/60 text-red-300 hover:bg-red-800/60"
                >
                  {isLoading ? '…' : 'Cerrar'}
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Queue Reports Panel (admin) ───────────────────────────────────────────────

type QueueReport = {
  id: string
  queue: string
  comment: string | null
  reporter: string
  reporterSteamId: string
  createdAt: string
}

function QueueReportsPanel() {
  const { data: reports = [], refetch } = useQuery<QueueReport[]>({
    queryKey: ['admin-queue-reports'],
    queryFn: () => api.get('/matchmaking/admin/queue-reports').then(r => r.data),
    refetchInterval: 30_000,
  })

  const dismissMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/matchmaking/admin/queue-reports/${id}`),
    onSuccess: () => refetch(),
  })

  if (reports.length === 0) return (
    <div className="border-t border-gray-100 dark:border-slate-800 pt-4">
      <h3 className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider mb-1">
        🚨 Reportes de Queue
      </h3>
      <p className="text-[11px] text-slate-500">Sin reportes recientes.</p>
    </div>
  )

  return (
    <div className="border-t border-gray-100 dark:border-slate-800 pt-4 space-y-2">
      <div className="flex items-center gap-2">
        <h3 className="text-xs font-semibold text-red-400 uppercase tracking-wider">
          🚨 Reportes de Queue
        </h3>
        <span className="text-[10px] font-bold bg-red-500 text-white rounded-full px-1.5 py-0.5 leading-none">
          {reports.length}
        </span>
      </div>
      <div className="space-y-1.5">
        {reports.map(r => (
          <div key={r.id} className="flex items-start justify-between gap-3 px-3 py-2 rounded-lg bg-red-900/10 border border-red-800/30">
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-semibold text-red-300">{r.queue}</p>
              {r.comment && <p className="text-xs text-slate-400 italic">"{r.comment}"</p>}
              <p className="text-[10px] text-slate-500">
                por <span className="text-slate-300">{r.reporter}</span>
                {' · '}{new Date(r.createdAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
              </p>
            </div>
            <button
              onClick={() => dismissMutation.mutate(r.id)}
              disabled={dismissMutation.isPending}
              className="shrink-0 text-[10px] text-slate-500 hover:text-slate-300 transition-colors px-2 py-1 rounded border border-slate-700 hover:border-slate-500"
            >
              ✓ Visto
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

function AdminTestPanel() {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<QueueMode>('SOLO_1V1')
  const [selected, setSelected] = useState<string[]>([])
  const [autoAccept, setAutoAccept] = useState(false)
  const [vsBot, setVsBot] = useState(false)
  const [result, setResult] = useState<string | null>(null)

  const expectedCount = mode === 'SOLO_1V1' ? 2 : 10
  // vsBot: select between 1 and expectedCount-1 real users, bots fill the rest
  const needed = vsBot ? expectedCount - 1 : expectedCount

  const { data: debugData, isLoading } = useQuery<{
    activeMatches: any[]
    usersWithFaceitId: { id: string; steamUsername: string; faceitId: string | null; faceitNickname: string | null }[]
  }>({
    queryKey: ['admin-debug'],
    queryFn: () => api.get('/matchmaking/admin/debug').then(r => r.data),
    enabled: open,
    refetchInterval: open ? 5000 : false,
  })

  const users = debugData?.usersWithFaceitId ?? []
  const activeMatches = debugData?.activeMatches ?? []

  const forceMatchMutation = useMutation({
    mutationFn: () => api.post('/matchmaking/admin/force-match', { mode, userIds: selected, autoAccept, vsBot }),
    onSuccess: (res) => {
      const d = res.data
      setResult(`✅ Partida creada: ${d.matchId.slice(-6)} | ${d.team1.join(', ')} vs ${d.team2.join(', ')}`)
      setSelected([])
      queryClient.invalidateQueries({ queryKey: ['admin-debug'] })
    },
    onError: (e: any) => setResult(`❌ ${e.response?.data?.error ?? 'Error'}`),
  })

  const resolveMutation = useMutation({
    mutationFn: ({ matchId, winnerTeam }: { matchId: string; winnerTeam: 1 | 2 }) =>
      api.post('/matchmaking/admin/resolve', { matchId, winnerTeam }),
    onSuccess: (res) => {
      setResult(`✅ Partida resuelta — ganó equipo ${res.data.winnerTeam ?? ''}`)
      queryClient.invalidateQueries({ queryKey: ['admin-debug'] })
      queryClient.invalidateQueries({ queryKey: ['matchmaking-status'] })
    },
    onError: (e: any) => setResult(`❌ ${e.response?.data?.error ?? 'Error'}`),
  })

  const seedBotStatsMutation = useMutation({
    mutationFn: () => api.post('/matchmaking/admin/seed-bot-stats'),
    onSuccess: (res) => {
      setResult(`✅ Stats fake asignadas a ${res.data.updated} bots`)
      queryClient.invalidateQueries({ queryKey: ['admin-debug'] })
    },
    onError: (e: any) => setResult(`❌ ${e.response?.data?.error ?? 'Error'}`),
  })

  const toggleUser = (id: string) => {
    setSelected(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : prev.length < needed ? [...prev, id] : prev
    )
  }

  return (
    <div className="card border-yellow-700/40 bg-yellow-50 dark:bg-yellow-900/5">
      <button onClick={() => setOpen(o => !o)} className="w-full flex items-center justify-between text-left">
        <span className="text-sm font-semibold text-yellow-600 dark:text-yellow-400">🛠 Panel de Testing (Admin)</span>
        <span className="text-gray-400 dark:text-slate-500 text-xs">{open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div className="mt-4 space-y-5">
          {/* Seed bot stats */}
          <div className="flex items-center gap-3">
            <button
              onClick={() => { setResult(null); seedBotStatsMutation.mutate() }}
              disabled={seedBotStatsMutation.isPending}
              className="px-3 py-1.5 rounded text-xs font-semibold border border-slate-600 bg-slate-800/60 text-slate-300 hover:border-slate-500 hover:text-slate-100 transition-colors disabled:opacity-50"
            >
              {seedBotStatsMutation.isPending ? 'Asignando...' : '🎲 Asignar stats fake a bots'}
            </button>
            <p className="text-[11px] text-slate-500">Asigna ELO y nivel FACEIT aleatorio a todos los usuarios sin cuenta real vinculada.</p>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Forzar Partida</h3>
            <div className="flex gap-2 flex-wrap">
              {(['SOLO_1V1', 'SOLO_5V5', 'PREMADE_5V5', 'DRAFT_5V5'] as QueueMode[]).map(m => (
                <button
                  key={m}
                  onClick={() => { setMode(m); setSelected([]) }}
                  className={`px-3 py-1 rounded text-xs font-semibold border transition-colors ${
                    mode === m ? 'border-yellow-500 bg-yellow-900/30 text-yellow-300' : 'border-gray-300 dark:border-slate-700 text-gray-500 dark:text-slate-400 hover:border-gray-400 dark:hover:border-slate-500'
                  }`}
                >
                  {MODE_LABELS[m]}
                </button>
              ))}
            </div>
            <div className="flex gap-4 flex-wrap">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={autoAccept} onChange={e => setAutoAccept(e.target.checked)} className="accent-yellow-400" />
                <span className="text-xs text-gray-500 dark:text-slate-400">Auto-aceptar (IN_PROGRESS)</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={vsBot} onChange={e => { setVsBot(e.target.checked); setSelected([]) }} className="accent-yellow-400" />
                <span className="text-xs text-gray-500 dark:text-slate-400">
                  🤖 vs Bot {mode === 'SOLO_1V1' ? '(selecciono 1, el rival es bot)' : `(selecciono hasta ${expectedCount - 1} reales, bots llenan el resto)`}
                </span>
              </label>
            </div>
            <div className="space-y-1 text-xs">
              <p className="text-gray-500 dark:text-slate-500">
                {vsBot
                  ? `Seleccioná los usuarios reales (${selected.length}/${needed} máx, mín 1 — bots llenan el resto):`
                  : `Seleccioná ${needed} jugadores (${selected.length}/${needed}):`}
              </p>
              {isLoading && <p className="text-gray-400 dark:text-slate-400 py-2 text-center">Cargando usuarios...</p>}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 max-h-48 overflow-y-auto pr-1">
                {users.map(u => {
                  const isSel = selected.includes(u.id)
                  const isDisabled = !isSel && selected.length >= needed
                  return (
                    <label key={u.id} className={`flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer transition-colors select-none ${
                      isSel ? 'bg-yellow-900/30 border border-yellow-700/40' : isDisabled ? 'opacity-40 cursor-not-allowed bg-gray-100 dark:bg-slate-800/40' : 'bg-gray-50 dark:bg-slate-800/40 hover:bg-gray-100 dark:hover:bg-slate-800 border border-transparent'
                    }`}>
                      <input type="checkbox" checked={isSel} disabled={isDisabled} onChange={() => toggleUser(u.id)} className="accent-yellow-400 shrink-0" />
                      <span className="truncate text-gray-800 dark:text-slate-200">{u.steamUsername}</span>
                      <span className="text-gray-400 dark:text-slate-500 truncate ml-auto shrink-0">{u.faceitNickname ?? '—'}</span>
                    </label>
                  )
                })}
                {!isLoading && users.length === 0 && (
                  <p className="text-gray-400 dark:text-slate-400 col-span-2 py-2 text-center">No hay usuarios con FACEIT vinculado</p>
                )}
              </div>
            </div>
            <button
              onClick={() => { setResult(null); forceMatchMutation.mutate() }}
              disabled={(vsBot ? selected.length < 1 : selected.length !== needed) || forceMatchMutation.isPending}
              className="btn-primary text-sm w-full disabled:opacity-50"
            >
              {forceMatchMutation.isPending
                ? 'Creando...'
                : vsBot
                  ? `⚡ Forzar Partida (${selected.length} real${selected.length !== 1 ? 'es' : ''} + ${expectedCount - selected.length} bot${expectedCount - selected.length !== 1 ? 's' : ''})`
                  : `⚡ Forzar Partida (${selected.length}/${needed})`}
            </button>
          </div>

          {activeMatches.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Partidas Activas ({activeMatches.length})</h3>
              <div className="space-y-2">
                {activeMatches.map((m: any) => (
                  <div key={m.id} className="bg-gray-50 dark:bg-slate-800/60 rounded-lg px-3 py-2 space-y-2">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="space-y-0.5">
                        <p className="text-xs font-semibold text-gray-800 dark:text-slate-200">
                          {MODE_LABELS[m.mode as QueueMode] ?? m.mode}
                          <span className="text-gray-400 dark:text-slate-500 font-normal ml-2">#{m.id.slice(-6)}</span>
                        </p>
                        <p className="text-[10px] text-gray-400 dark:text-slate-500">{m.status} · {new Date(m.createdAt).toLocaleTimeString('es-AR')}</p>
                      </div>
                      <div className="flex gap-1.5 flex-wrap">
                        <button onClick={() => resolveMutation.mutate({ matchId: m.id, winnerTeam: 1 })} disabled={resolveMutation.isPending} className="text-[10px] px-2 py-1 rounded bg-blue-50 dark:bg-blue-900/40 border border-blue-300 dark:border-blue-700/40 text-blue-600 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 disabled:opacity-50">
                          Equipo 1 gana
                        </button>
                        <button onClick={() => resolveMutation.mutate({ matchId: m.id, winnerTeam: 2 })} disabled={resolveMutation.isPending} className="text-[10px] px-2 py-1 rounded bg-purple-50 dark:bg-purple-900/40 border border-purple-300 dark:border-purple-700/40 text-purple-600 dark:text-purple-300 hover:bg-purple-100 dark:hover:bg-purple-900/60 disabled:opacity-50">
                          Equipo 2 gana
                        </button>
                        <button
                          onClick={() => api.post('/matchmaking/admin/cancel-match', { matchId: m.id })
                            .then(() => { setResult('✅ Partida cancelada — coins devueltas'); queryClient.invalidateQueries({ queryKey: ['admin-debug'] }) })
                            .catch((e: any) => setResult(`❌ ${e.response?.data?.error ?? 'Error'}`))}
                          className="text-[10px] px-2 py-1 rounded bg-red-50 dark:bg-red-900/20 border border-red-300 dark:border-red-700/40 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/40"
                        >
                          🗑 Cancelar
                        </button>
                      </div>
                    </div>
                    <div className="flex gap-3 text-[10px] text-gray-500 dark:text-slate-400 flex-wrap">
                      {[1, 2].map(team => (
                        <div key={team} className="space-y-0.5">
                          <p className="font-semibold text-gray-700 dark:text-slate-300">Equipo {team}</p>
                          {m.participants.filter((p: any) => p.team === team).map((p: any) => (
                            <p key={p.id}>{p.user.steamUsername}</p>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Queue reports */}
          <QueueReportsPanel />

          {/* Seed lobbies */}
          <SeedLobbiesPanel queryClient={queryClient} setResult={setResult} />

          {/* FACEIT Queue Control */}
          <FaceitQueuePanel />

          {result && (
            <p className={`text-xs px-3 py-2 rounded ${
              result.startsWith('✅') ? 'bg-green-50 dark:bg-green-900/20 border border-green-300 dark:border-green-800/40 text-green-700 dark:text-green-400' : 'bg-red-50 dark:bg-red-900/20 border border-red-300 dark:border-red-800/40 text-red-600 dark:text-red-400'
            }`}>
              {result}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export function MatchmakingPage() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [matchFound, setMatchFound] = useState<any | null>(null)
  const [acceptedCount, setAcceptedCount] = useState(0)
  const [accepted, setAccepted] = useState(false)
  const [cancelledMsg, setCancelledMsg] = useState<{ text: string; type: 'info' | 'warn' } | null>(null)
  const [lobbyWarning, setLobbyWarning] = useState<{ secondsLeft: number } | null>(null)
  const [joiningLobbyId, setJoiningLobbyId] = useState<string | null>(null)
  const [joinError, setJoinError] = useState<string | null>(null)
  const [joinPremadeTarget, setJoinPremadeTarget] = useState<LobbyPublic | null>(null)
  const [matchCompleted, setMatchCompleted] = useState<MatchCompletedInfo | null>(null)
  const [rivalAbandoned, setRivalAbandoned] = useState<{ matchId: string; coinsAwarded: number; abandonerName: string } | null>(null)
  const [soundMuted, setSoundMutedState] = useState(isSoundMuted)
  const [reportMode, setReportMode] = useState<string | undefined>(undefined)
  const [draftState, setDraftState] = useState<{ matchId: string; state: MatchmakingDraftState } | null>(null)
  const [onboardingDismissed, setOnboardingDismissed] = useState<boolean>(
    () => !!localStorage.getItem('mm-onboarding-ok')
  )
  const dismissOnboarding = () => {
    localStorage.setItem('mm-onboarding-ok', '1')
    setOnboardingDismissed(true)
  }

  const toggleSound = () => {
    const next = !soundMuted
    setSoundMuted(next)
    setSoundMutedState(next)
  }

  // Active lobbies list
  const { data: lobbies = [], refetch: refetchLobbies } = useQuery<LobbyPublic[]>({
    queryKey: ['lobbies'],
    queryFn: () => api.get('/matchmaking/lobbies').then(r => r.data),
    refetchInterval: 8000,
    enabled: !!user,
  })

  // User's current lobby
  const { data: myLobby, refetch: refetchMyLobby } = useQuery<LobbyPublic | null>({
    queryKey: ['my-lobby'],
    queryFn: () => api.get('/matchmaking/lobbies/me').then(r => r.data),
    refetchInterval: 5000,
    enabled: !!user,
  })

  // Active match (in match or waiting accept)
  const { data: matchStatus } = useQuery({
    queryKey: ['matchmaking-status'],
    queryFn: () => api.get('/matchmaking/status').then(r => r.data),
    refetchInterval: 5000,
    enabled: !!user,
  })

  const activeMatch = matchStatus && 'activeMatch' in matchStatus ? matchStatus.activeMatch : null

  // Restore draft state after page refresh if there's an IN_DRAFT active match
  useEffect(() => {
    if (!activeMatch || activeMatch.status !== 'IN_DRAFT' || draftState) return
    api.get(`/matchmaking/matches/${activeMatch.id}/draft-state`)
      .then(r => setDraftState(r.data))
      .catch(() => {}) // server may have restarted — draft lost, nothing to show
  }, [activeMatch?.id, activeMatch?.status])

  const leaveMutation = useMutation({
    mutationFn: (lobbyId: string) => api.delete(`/matchmaking/lobbies/${lobbyId}/leave`),
    onSuccess: () => { refetchMyLobby(); refetchLobbies() },
  })

  const acceptMutation = useMutation({
    mutationFn: (matchId: string) => api.post(`/matchmaking/matches/${matchId}/accept`),
    onSuccess: () => setAccepted(true),
  })

  const declineMutation = useMutation({
    mutationFn: (matchId: string) => api.post(`/matchmaking/matches/${matchId}/decline`),
    onSuccess: () => { setMatchFound(null); queryClient.invalidateQueries({ queryKey: ['matchmaking-status'] }) },
  })

  const [abandonError, setAbandonError] = useState<string | null>(null)
  const abandonMutation = useMutation({
    mutationFn: (matchId: string) => api.post(`/matchmaking/matches/${matchId}/abandon`),
    onSuccess: () => {
      setAbandonError(null)
      queryClient.invalidateQueries({ queryKey: ['matchmaking-status'] })
      queryClient.invalidateQueries({ queryKey: ['me'] })
      queryClient.invalidateQueries({ queryKey: ['coin-history'] })
    },
    onError: (e: any) => {
      setAbandonError(e.response?.data?.error ?? 'No se pudo abandonar la partida')
    },
  })

  const handleJoinLobby = async (
    lobbyId: string,
    teamParams?: { faceitTeamId: string; faceitTeamName: string; faceitTeamAvatar: string | null },
  ) => {
    setJoiningLobbyId(lobbyId)
    setJoinError(null)
    try {
      await api.post(`/matchmaking/lobbies/${lobbyId}/join`, teamParams ?? {})
      setJoinPremadeTarget(null)
      await refetchMyLobby()
      await refetchLobbies()
    } catch (e: any) {
      setJoinError(e.response?.data?.error ?? 'Error al unirse al lobby')
    } finally {
      setJoiningLobbyId(null)
    }
  }

  // Socket events
  useEffect(() => {
    if (!socket.connected) socket.connect()

    socket.on('matchmaking:match_found', (payload) => {
      sounds.matchFound()
      setMatchFound(payload)
      setAcceptedCount(0)
      setAccepted(false)
      queryClient.invalidateQueries({ queryKey: ['matchmaking-status'] })
    })
    socket.on('matchmaking:accept_update', ({ accepted: n }) => {
      sounds.acceptUpdate()
      setAcceptedCount(n)
    })
    socket.on('matchmaking:match_start', () => {
      sounds.matchStart()
      setMatchFound(null)
      setDraftState(null)
      queryClient.invalidateQueries({ queryKey: ['matchmaking-status'] })
      queryClient.refetchQueries({ queryKey: ['me'] })
    })
    socket.on('matchmaking:match_cancelled', ({ reason, requeued }: { reason: string; requeued?: boolean }) => {
      sounds.cancelled()
      setMatchFound(null)
      setAccepted(false)
      queryClient.invalidateQueries({ queryKey: ['matchmaking-status'] })
      queryClient.invalidateQueries({ queryKey: ['me'] })
      if (reason === 'timeout') {
        setCancelledMsg(requeued
          ? { text: 'Tiempo agotado — tu lugar en el lobby se mantuvo.', type: 'info' }
          : { text: 'No aceptaste a tiempo. Volvé a buscar partida cuando quieras.', type: 'warn' })
      } else if (reason === 'player_declined') {
        setCancelledMsg(requeued
          ? { text: 'Un jugador rechazó la partida — seguís en el lobby.', type: 'info' }
          : { text: 'La partida fue rechazada por otro jugador.', type: 'warn' })
      } else if (reason === 'player_abandoned') {
        setCancelledMsg({ text: 'Abandonaste la partida. Coins de entrada no reembolsadas. Bloqueado 10 minutos.', type: 'warn' })
      }
    })
    socket.on('matchmaking:match_completed', (payload: { matchId: string; winnerTeam: 1 | 2; coinsWon: number; faceitMatchId?: string | null }) => {
      if (payload.coinsWon > 0) sounds.win()
      else sounds.lose()
      setMatchCompleted({
        matchId: payload.matchId,
        winnerTeam: payload.winnerTeam,
        coinsWon: payload.coinsWon,
        faceitMatchId: payload.faceitMatchId ?? null,
      })
      queryClient.invalidateQueries({ queryKey: ['matchmaking-status'] })
      queryClient.invalidateQueries({ queryKey: ['matchmaking-history'] })
      queryClient.invalidateQueries({ queryKey: ['profile'] })
      queryClient.invalidateQueries({ queryKey: ['me'] })
      queryClient.invalidateQueries({ queryKey: ['coin-history'] })
    })
    socket.on('matchmaking:rival_abandoned', (payload: { matchId: string; coinsAwarded: number; abandonerName: string }) => {
      sounds.cancelled()
      setRivalAbandoned(payload)
      queryClient.invalidateQueries({ queryKey: ['matchmaking-status'] })
      queryClient.invalidateQueries({ queryKey: ['me'] })
      queryClient.invalidateQueries({ queryKey: ['coin-history'] })
    })
    socket.on('lobby:update', ({ lobby }: { lobby: LobbyPublic }) => {
      queryClient.setQueryData(['my-lobby'], lobby)
      refetchLobbies()
    })
    socket.on('lobby:cancelled', ({ reason }: { lobbyId: string; reason: string }) => {
      sounds.cancelled()
      setLobbyWarning(null)
      queryClient.setQueryData(['my-lobby'], null)
      refetchLobbies()
      if (reason === 'inactivity') {
        setCancelledMsg({ text: 'Fuiste removido del lobby por inactividad. Volvé a unirte cuando quieras.', type: 'warn' })
      } else {
        setCancelledMsg({ text: 'El lobby fue cancelado.', type: 'warn' })
      }
    })
    socket.on('lobby:inactivity_warning', ({ secondsLeft }: { secondsLeft: number }) => {
      sounds.warning()
      setLobbyWarning({ secondsLeft })
    })
    // Global list refresh — fires when any lobby is created, joined, cancelled or expired
    socket.on('lobby:list_changed', () => {
      refetchLobbies()
    })
    socket.on('matchmaking:draft:start', (payload: { matchId: string; state: MatchmakingDraftState }) => {
      sounds.matchFound()
      setMatchFound(null)
      setDraftState(payload)
      queryClient.invalidateQueries({ queryKey: ['matchmaking-status'] })
    })
    socket.on('matchmaking:draft:state', (payload: { matchId: string; state: MatchmakingDraftState }) => {
      setDraftState(payload)
      if (payload.state.complete) {
        // Draft done → match transitions to IN_PROGRESS shortly after
        queryClient.invalidateQueries({ queryKey: ['matchmaking-status'] })
        queryClient.invalidateQueries({ queryKey: ['me'] })
      }
    })
    return () => {
      socket.off('matchmaking:match_found')
      socket.off('matchmaking:accept_update')
      socket.off('matchmaking:match_start')
      socket.off('matchmaking:match_cancelled')
      socket.off('matchmaking:match_completed')
      socket.off('matchmaking:rival_abandoned')
      socket.off('matchmaking:result_reported')
      socket.off('matchmaking:dispute')
      socket.off('lobby:update')
      socket.off('lobby:cancelled')
      socket.off('lobby:inactivity_warning')
      socket.off('lobby:list_changed')
      socket.off('matchmaking:draft:start')
      socket.off('matchmaking:draft:state')
    }
  }, [queryClient, refetchLobbies])

  // Lobby keepalive — ping every 2 min while in an open lobby to avoid inactivity kick
  useEffect(() => {
    if (!myLobby) return
    const ping = () => api.post('/matchmaking/lobbies/me/keepalive').catch(() => {})
    ping() // immediate on join
    const t = setInterval(ping, 2 * 60 * 1000) // every 2 min — resets lastSeenAt while user is active
    return () => clearInterval(t)
  }, [myLobby?.id])

  if (!user) {
    return (
      <div className="text-center py-16">
        <p className="text-gray-500 dark:text-slate-400 mb-4">Iniciá sesión para acceder al matchmaking.</p>
        <SteamLoginButton className="btn-primary" />
      </div>
    )
  }

  const totalInMatch = matchFound ? matchFound.team1.length + matchFound.team2.length : 0
  const inLobby = !!myLobby
  const hasActiveMatch = !!activeMatch

  // Separate quick play from custom lobbies
  const quickPlay1v1   = lobbies.find(l => l.isQuickPlay && l.mode === 'SOLO_1V1')
  const quickPlay5v5   = lobbies.find(l => l.isQuickPlay && l.mode === 'SOLO_5V5')
  const quickPlayDraft = lobbies.find(l => l.isQuickPlay && l.mode === 'DRAFT_5V5')
  const quickPlayLobbies = [quickPlay1v1, quickPlay5v5, quickPlayDraft].filter(Boolean) as LobbyPublic[]
  const customLobbies = lobbies.filter(l => !l.isQuickPlay)

  // Don't show join buttons if user is already in a lobby or match
  const cantJoin = inLobby || hasActiveMatch

  const tier = user.faceitLevel ? getTierFromLevel(user.faceitLevel) : null

  return (
    <div className="space-y-8">
      {/* Lobby inactivity warning modal */}
      {lobbyWarning && myLobby && (
        <LobbyInactivityWarning
          secondsLeft={lobbyWarning.secondsLeft}
          onKeepAlive={async () => {
            await api.post('/matchmaking/lobbies/me/keepalive').catch(() => {})
            setLobbyWarning(null)
          }}
          onLeave={() => {
            setLobbyWarning(null)
            leaveMutation.mutate(myLobby.id)
          }}
        />
      )}

      {/* Match found modal */}
      {matchFound && (
        <MatchFoundModal
          matchId={matchFound.matchId}
          team1={matchFound.team1}
          team2={matchFound.team2}
          prizePool={matchFound.prizePool}
          entryFee={matchFound.entryFee}
          acceptedCount={acceptedCount}
          totalCount={totalInMatch}
          onAccept={() => acceptMutation.mutate(matchFound.matchId)}
          onDecline={() => declineMutation.mutate(matchFound.matchId)}
          isPending={acceptMutation.isPending || declineMutation.isPending}
          alreadyAccepted={accepted}
        />
      )}

      {/* Draft room — DRAFT_5V5 captain pick phase */}
      {draftState && (
        <MatchmakingDraftRoom
          state={draftState.state}
          matchId={draftState.matchId}
          userId={user.id}
          isAdmin={user.isAdmin ?? false}
          onDraftComplete={() => setDraftState(null)}
        />
      )}

      {/* Join PREMADE modal */}
      {joinPremadeTarget && (
        <JoinPremadeModal
          lobby={joinPremadeTarget}
          onClose={() => setJoinPremadeTarget(null)}
          onJoin={(teamId, teamName, teamAvatar) =>
            handleJoinLobby(joinPremadeTarget.id, { faceitTeamId: teamId, faceitTeamName: teamName, faceitTeamAvatar: teamAvatar })
          }
          isJoining={joiningLobbyId === joinPremadeTarget.id}
        />
      )}

      {/* Create lobby modal */}
      {showCreateModal && (
        <CreateLobbyModal
          onClose={() => setShowCreateModal(false)}
          onCreated={(lobby) => {
            setShowCreateModal(false)
            queryClient.setQueryData(['my-lobby'], lobby)
            refetchLobbies()
          }}
        />
      )}

      {/* Ban banner — permanent, no close button, auto-disappears when timer hits 0 */}
      {user.matchmakingBannedUntil && new Date(user.matchmakingBannedUntil) > new Date() && (
        <BanCountdownBanner bannedUntil={user.matchmakingBannedUntil} />
      )}

      {/* ── Hero (compact) ───────────────────────────────────────────────── */}
      <div className="relative overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800/50">
        {/* Atmospheric glows */}
        <div className="absolute top-0 right-0 w-80 h-20 bg-brand-500/6 dark:bg-brand-500/12 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-48 h-16 bg-purple-500/5 dark:bg-purple-500/10 rounded-full blur-2xl pointer-events-none" />

        <div className="relative z-10 px-5 py-4 md:py-5">
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-2.5">
              {/* Title */}
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.3em] text-brand-500 dark:text-brand-400 mb-1">StrafeLab · Matchmaking</p>
                <h1
                  className="text-3xl md:text-4xl font-black uppercase text-slate-900 dark:text-white leading-none"
                  style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '-0.02em' }}
                >
                  MATCHMAKING
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-500 mt-1">
                  Compite, subí tu nivel y ganá coins.
                </p>
              </div>

              {/* Live stats — pill row */}
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 bg-slate-200/80 dark:bg-slate-800/80 rounded-full px-2.5 py-1">
                  <span className="relative flex h-1.5 w-1.5 shrink-0">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-green-400" />
                  </span>
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                    {lobbies.reduce((s, l) => s + l.members.length, 0)} online
                  </span>
                </div>
                {lobbies.length > 0 && (
                  <span className="text-[11px] text-slate-400 dark:text-slate-600">
                    · {lobbies.length} lobby{lobbies.length !== 1 ? 's' : ''} activo{lobbies.length !== 1 ? 's' : ''}
                  </span>
                )}
              </div>

              {/* CTAs */}
              {!hasActiveMatch && !inLobby && (
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    onClick={() => {
                      const qp = quickPlay5v5 || quickPlay1v1 || quickPlayDraft
                      if (qp && !cantJoin) handleJoinLobby(qp.id)
                    }}
                    disabled={!quickPlay5v5 && !quickPlay1v1 && !quickPlayDraft}
                    className="group inline-flex items-center gap-1.5 bg-brand-500 hover:bg-brand-400 text-white font-black text-[13px] uppercase tracking-wide px-4 py-2 rounded-lg transition-all duration-150 disabled:opacity-40 disabled:cursor-not-allowed hover:shadow-[0_0_16px_rgba(6,182,212,0.4)] active:scale-[0.97]"
                    style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif' }}
                  >
                    Quick Play
                    <span className="transition-transform duration-150 group-hover:translate-x-0.5">→</span>
                  </button>
                  <button
                    onClick={() => setShowCreateModal(true)}
                    className="inline-flex items-center gap-1 text-[13px] font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 border border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500 px-4 py-2 rounded-lg transition-all duration-150 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                  >
                    + Crear lobby
                  </button>
                </div>
              )}
            </div>

            {/* Sound toggle */}
            <button
              onClick={toggleSound}
              title={soundMuted ? 'Activar sonidos' : 'Silenciar sonidos'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700/60 bg-white/80 dark:bg-slate-800/60 text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors self-start shrink-0"
            >
              {soundMuted ? <FaVolumeXmark className="w-4 h-4" /> : <FaVolumeHigh className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Cancelled match notice */}
      {cancelledMsg && (
        <AutoDismissBanner
          type={cancelledMsg.type}
          text={cancelledMsg.text}
          onDismiss={() => setCancelledMsg(null)}
        />
      )}

      {/* Post-match summary banner */}
      {!hasActiveMatch && matchCompleted && (
        <MatchCompletedBanner
          info={matchCompleted}
          userId={user.id}
          onDismiss={() => setMatchCompleted(null)}
        />
      )}

      {/* Rival abandoned banner */}
      {!hasActiveMatch && rivalAbandoned && (
        <RivalAbandonedBanner
          coinsAwarded={rivalAbandoned.coinsAwarded}
          abandonerName={rivalAbandoned.abandonerName}
          onDismiss={() => setRivalAbandoned(null)}
        />
      )}

      {/* Active match */}
      {activeMatch && (
        <ActiveMatchView
          match={activeMatch}
          userId={user.id}
          isAdmin={user.isAdmin ?? false}
          onAbandon={() => { setAbandonError(null); abandonMutation.mutate(activeMatch.id) }}
          isAbandoning={abandonMutation.isPending}
          abandonError={abandonError}
          onReportQueue={() => setReportMode(activeMatch.mode)}
        />
      )}

      {/* In-lobby banner — always visible while in lobby */}
      {!hasActiveMatch && inLobby && myLobby && (
        <InLobbyView
          lobby={myLobby}
          userId={user.id}
          onLeave={() => leaveMutation.mutate(myLobby.id)}
          isLeaving={leaveMutation.isPending}
        />
      )}

      {/* ── Game content ───────────────────────────────────────────────────── */}
      {!hasActiveMatch && (
        <div className="space-y-6">

          {/* Join error */}
          {joinError && (
            <AutoDismissBanner
              type="error"
              text={joinError}
              onDismiss={() => setJoinError(null)}
              action={faceitIdAction(joinError)}
            />
          )}

          {/* First-timer onboarding banner */}
          {!onboardingDismissed && !inLobby && (
            <div className="flex items-start justify-between gap-3 bg-brand-50 dark:bg-brand-950/20 border border-brand-200/60 dark:border-brand-800/30 rounded-xl px-4 py-3">
              <div className="flex items-start gap-2.5">
                <span className="text-base shrink-0">💡</span>
                <div>
                  <p className="text-sm font-semibold text-slate-800 dark:text-brand-200">¿Primera vez acá?</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Elegí un modo y empezá una partida en segundos. Es gratis.</p>
                </div>
              </div>
              <button
                onClick={dismissOnboarding}
                className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 shrink-0 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700/60 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                Entendido
              </button>
            </div>
          )}

          {/* ── Mode selection ──────────────────────────────────────────── */}
          <div className="space-y-3">
            <p className="text-[9px] font-black uppercase tracking-[0.25em] text-slate-400 dark:text-slate-600 px-0.5">
              Seleccioná un modo
            </p>

            {/* Asymmetric grid — 5v5 MIX full width, 1v1 + Draft split */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">

              {/* ── FEATURED: 5v5 MIX ── */}
              {(() => {
                const qp = quickPlay5v5
                const isInThis = myLobby?.id === qp?.id
                const isFull = qp ? qp.members.length >= qp.maxPlayers : false
                const canJoin = !!qp && !cantJoin && !isFull && (user.coins ?? 0) >= (qp.entryFee ?? 0)
                return (
                  <div
                    key="5v5mix"
                    onClick={() => { if (!isInThis && canJoin && qp) handleJoinLobby(qp.id) }}
                    className={[
                      'md:col-span-2 relative overflow-hidden rounded-2xl transition-all duration-300',
                      'bg-gradient-to-br from-indigo-50 via-purple-50 to-slate-100',
                      'dark:from-indigo-900/40 dark:via-purple-900/30 dark:to-slate-900',
                      'border border-indigo-100 dark:border-indigo-800/30',
                      canJoin && !isInThis ? 'cursor-pointer hover:scale-[1.002] dark:hover:shadow-[0_0_60px_rgba(99,102,241,0.22)] hover:border-indigo-200 dark:hover:border-indigo-700/50' : '',
                      isInThis ? 'ring-2 ring-indigo-500/60 dark:ring-indigo-500/50' : '',
                      !qp ? 'opacity-60' : '',
                    ].join(' ')}
                  >
                    {/* Glow layers */}
                    <div className="absolute inset-0 bg-gradient-to-br from-indigo-500/8 via-purple-500/4 to-transparent pointer-events-none" />
                    <div className="absolute -top-20 right-10 w-80 h-80 bg-indigo-400/6 dark:bg-indigo-500/12 rounded-full blur-3xl pointer-events-none" />
                    <div className="absolute bottom-0 left-1/3 w-48 h-32 bg-purple-400/5 dark:bg-purple-500/8 rounded-full blur-2xl pointer-events-none" />

                    <div className="relative z-10 p-6 md:p-7">
                      <div className="flex items-end justify-between gap-4 flex-wrap">
                        {/* Left */}
                        <div className="space-y-4 flex-1 min-w-0">
                          <span className="inline-flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.18em] bg-indigo-100 dark:bg-indigo-500/15 border border-indigo-200/70 dark:border-indigo-500/20 text-indigo-600 dark:text-indigo-300 px-3 py-1 rounded-full">
                            🔥 MOST PLAYED
                          </span>
                          <div>
                            <h3
                              className="text-4xl md:text-5xl font-black uppercase text-indigo-900 dark:text-white leading-none"
                              style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '-0.02em' }}
                            >
                              5V5 MIX
                            </h3>
                            <p className="text-sm text-indigo-600/70 dark:text-indigo-200/45 mt-2">
                              Equipos balanceados por ELO. Sin premade necesario.
                            </p>
                          </div>

                          {qp ? (
                            <div className="space-y-2">
                              <div className="flex items-center gap-3 flex-wrap">
                                {qp.members.length > 0 && (
                                  <div className="flex -space-x-2">
                                    {qp.members.slice(0, 8).map(m => (
                                      m.user.steamAvatar
                                        ? <img key={m.userId} src={m.user.steamAvatar} className="w-6 h-6 rounded-full border-2 border-white dark:border-slate-900 object-cover" alt="" />
                                        : <div key={m.userId} className="w-6 h-6 rounded-full border-2 border-white dark:border-slate-900 bg-indigo-700 flex items-center justify-center text-[8px] font-bold text-indigo-200">
                                            {(m.user.steamUsername ?? '?')[0].toUpperCase()}
                                          </div>
                                    ))}
                                    {qp.members.length > 8 && (
                                      <div className="w-6 h-6 rounded-full border-2 border-white dark:border-slate-900 bg-slate-600 flex items-center justify-center text-[8px] font-bold text-slate-300">
                                        +{qp.members.length - 8}
                                      </div>
                                    )}
                                  </div>
                                )}
                                <span className="text-sm font-bold text-indigo-600 dark:text-indigo-300 tabular-nums">
                                  {qp.members.length} <span className="font-normal text-indigo-400/70 dark:text-indigo-500">/ {qp.maxPlayers}</span>
                                </span>
                                {isFull
                                  ? <span className="text-[10px] font-black text-red-500 uppercase tracking-widest">LLENO</span>
                                  : qp.members.length > 0
                                    ? <span className="flex items-center gap-1.5 text-[11px] text-indigo-500 dark:text-indigo-400">
                                        <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-pulse" />
                                        en cola
                                      </span>
                                    : null
                                }
                              </div>
                              <div className="w-full max-w-[240px] h-1.5 bg-indigo-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 rounded-full transition-all duration-500"
                                  style={{ width: `${qp.maxPlayers > 0 ? (qp.members.length / qp.maxPlayers) * 100 : 0}%` }}
                                />
                              </div>
                            </div>
                          ) : (
                            <p className="text-xs text-indigo-400/60 dark:text-indigo-600 italic">Sin lobby activo ahora mismo.</p>
                          )}
                        </div>

                        {/* Right: CTA */}
                        <div className="shrink-0">
                          {isInThis ? (
                            <div className="flex flex-col items-end gap-2">
                              <span className="flex items-center gap-1.5 text-xs text-indigo-500 dark:text-indigo-400 font-semibold">
                                <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-pulse" />
                                En cola
                              </span>
                              <button
                                onClick={e => { e.stopPropagation(); if (qp) leaveMutation.mutate(qp.id) }}
                                disabled={leaveMutation.isPending}
                                className="text-xs font-semibold text-red-500 dark:text-red-400 border border-red-200 dark:border-red-500/30 px-3 py-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors disabled:opacity-40"
                              >
                                {leaveMutation.isPending ? '…' : 'Salir'}
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={e => { e.stopPropagation(); if (canJoin && qp) handleJoinLobby(qp.id) }}
                              disabled={!canJoin || joiningLobbyId === qp?.id}
                              className="group inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-500 text-white font-black text-base uppercase tracking-wide px-7 py-3 rounded-xl transition-all duration-150 hover:shadow-[0_0_24px_rgba(99,102,241,0.5)] disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.97]"
                              style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '0.05em' }}
                            >
                              {joiningLobbyId === qp?.id ? '…' : !qp ? 'Sin lobby' : isFull ? 'Lleno' : 'PLAY NOW'}
                              {canJoin && qp && !isFull && (
                                <span className="transition-transform duration-150 group-hover:translate-x-1">→</span>
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })()}

              {/* ── 1v1 SOLO ── */}
              {(() => {
                const qp = quickPlay1v1
                const isInThis = myLobby?.id === qp?.id
                const isFull = qp ? qp.members.length >= qp.maxPlayers : false
                const canJoin = !!qp && !cantJoin && !isFull && (user.coins ?? 0) >= (qp.entryFee ?? 0)
                return (
                  <div
                    key="1v1"
                    onClick={() => { if (!isInThis && canJoin && qp) handleJoinLobby(qp.id) }}
                    className={[
                      'relative overflow-hidden rounded-2xl transition-all duration-300',
                      'bg-gradient-to-br from-orange-50 via-red-50 to-slate-100',
                      'dark:from-red-900/35 dark:via-orange-900/20 dark:to-slate-900',
                      'border border-orange-100 dark:border-red-800/30',
                      canJoin && !isInThis ? 'cursor-pointer hover:scale-[1.005] dark:hover:shadow-[0_0_40px_rgba(239,68,68,0.2)] hover:border-orange-200 dark:hover:border-red-700/50' : '',
                      isInThis ? 'ring-2 ring-orange-500/60' : '',
                      !qp ? 'opacity-60' : '',
                    ].join(' ')}
                  >
                    <div className="absolute inset-0 bg-gradient-to-br from-red-500/8 to-transparent pointer-events-none" />
                    <div className="absolute -top-10 right-6 w-40 h-40 bg-orange-400/6 dark:bg-red-500/15 rounded-full blur-2xl pointer-events-none" />

                    <div className="relative z-10 p-5 space-y-4">
                      <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-[0.15em] bg-orange-100 dark:bg-red-500/10 border border-orange-200/60 dark:border-red-500/15 text-orange-600 dark:text-red-300 px-2.5 py-0.5 rounded-full">
                        ⚡ FAST MATCH
                      </span>
                      <div>
                        <h3
                          className="text-3xl font-black uppercase text-orange-900 dark:text-white leading-none"
                          style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '-0.02em' }}
                        >
                          1V1 SOLO
                        </h3>
                        <p className="text-xs text-orange-600/60 dark:text-orange-200/35 mt-1.5">Duelo directo. Sin excusas.</p>
                      </div>

                      {qp ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="text-orange-600 dark:text-red-400 tabular-nums font-semibold">
                              {qp.members.length} / {qp.maxPlayers}
                            </span>
                            {isFull
                              ? <span className="text-red-500 font-black uppercase tracking-widest">LLENO</span>
                              : qp.members.length > 0
                                ? <span className="flex items-center gap-1 text-orange-500 dark:text-red-400">
                                    <span className="w-1 h-1 rounded-full bg-orange-400 dark:bg-red-400 animate-pulse" />
                                    buscando...
                                  </span>
                                : null
                            }
                          </div>
                          <div className="h-1 bg-orange-100 dark:bg-slate-800 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-orange-500 to-red-500 rounded-full transition-all duration-500"
                              style={{ width: `${qp.maxPlayers > 0 ? (qp.members.length / qp.maxPlayers) * 100 : 0}%` }}
                            />
                          </div>
                        </div>
                      ) : (
                        <p className="text-[10px] text-orange-400/60 dark:text-red-600 italic">Sin lobby activo.</p>
                      )}

                      {isInThis ? (
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-[11px] text-orange-600 dark:text-orange-400 font-semibold">
                            <span className="w-1.5 h-1.5 rounded-full bg-orange-400 animate-pulse" />
                            En cola
                          </span>
                          <button
                            onClick={e => { e.stopPropagation(); if (qp) leaveMutation.mutate(qp.id) }}
                            disabled={leaveMutation.isPending}
                            className="text-[10px] font-semibold text-red-500 dark:text-red-400 border border-red-200 dark:border-red-500/30 px-2 py-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors disabled:opacity-40"
                          >
                            {leaveMutation.isPending ? '…' : 'Salir'}
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={e => { e.stopPropagation(); if (canJoin && qp) handleJoinLobby(qp.id) }}
                          disabled={!canJoin || joiningLobbyId === qp?.id}
                          className="group w-full inline-flex items-center justify-center gap-1.5 bg-orange-600 hover:bg-orange-500 dark:bg-red-700 dark:hover:bg-red-600 disabled:bg-slate-500 text-white font-black text-sm uppercase tracking-wide py-2.5 rounded-xl transition-all duration-150 hover:shadow-[0_0_20px_rgba(234,88,12,0.45)] dark:hover:shadow-[0_0_20px_rgba(239,68,68,0.4)] disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.97]"
                          style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '0.06em' }}
                        >
                          {joiningLobbyId === qp?.id ? '…' : !qp ? 'Sin lobby' : isFull ? 'Lleno' : 'PLAY'}
                          {canJoin && qp && !isFull && (
                            <span className="transition-transform duration-150 group-hover:translate-x-1">→</span>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })()}

              {/* ── DRAFT 5v5 ── */}
              {(() => {
                const qp = quickPlayDraft
                const isInThis = myLobby?.id === qp?.id
                const isFull = qp ? qp.members.length >= qp.maxPlayers : false
                const canJoin = !!qp && !cantJoin && !isFull && (user.coins ?? 0) >= (qp.entryFee ?? 0)
                return (
                  <div
                    key="draft"
                    onClick={() => { if (!isInThis && canJoin && qp) handleJoinLobby(qp.id) }}
                    className={[
                      'relative overflow-hidden rounded-2xl transition-all duration-300',
                      'bg-gradient-to-br from-amber-50 via-yellow-50 to-slate-100',
                      'dark:from-amber-900/35 dark:via-yellow-900/15 dark:to-slate-900',
                      'border border-amber-100 dark:border-amber-800/30',
                      canJoin && !isInThis ? 'cursor-pointer hover:scale-[1.005] dark:hover:shadow-[0_0_40px_rgba(245,158,11,0.18)] hover:border-amber-200 dark:hover:border-amber-700/50' : '',
                      isInThis ? 'ring-2 ring-amber-500/60' : '',
                      !qp ? 'opacity-60' : '',
                    ].join(' ')}
                  >
                    <div className="absolute inset-0 bg-gradient-to-br from-amber-500/8 to-transparent pointer-events-none" />
                    <div className="absolute -top-10 right-6 w-40 h-40 bg-amber-400/6 dark:bg-amber-500/12 rounded-full blur-2xl pointer-events-none" />

                    <div className="relative z-10 p-5 space-y-4">
                      <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-[0.15em] bg-amber-100 dark:bg-amber-500/10 border border-amber-200/60 dark:border-amber-500/15 text-amber-700 dark:text-amber-300 px-2.5 py-0.5 rounded-full">
                        👑 CAPTAIN MODE
                      </span>
                      <div>
                        <h3
                          className="text-3xl font-black uppercase text-amber-900 dark:text-white leading-none"
                          style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '-0.02em' }}
                        >
                          DRAFT 5V5
                        </h3>
                        <p className="text-xs text-amber-600/60 dark:text-amber-200/35 mt-1.5">Capitanes arman equipos.</p>
                      </div>

                      {qp ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="text-amber-700 dark:text-amber-400 tabular-nums font-semibold">
                              {qp.members.length} / {qp.maxPlayers}
                            </span>
                            {isFull
                              ? <span className="text-red-500 font-black uppercase tracking-widest">LLENO</span>
                              : qp.members.length > 0
                                ? <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400">
                                    <span className="w-1 h-1 rounded-full bg-amber-400 animate-pulse" />
                                    buscando...
                                  </span>
                                : null
                            }
                          </div>
                          <div className="h-1 bg-amber-100 dark:bg-slate-800 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-amber-500 to-yellow-400 rounded-full transition-all duration-500"
                              style={{ width: `${qp.maxPlayers > 0 ? (qp.members.length / qp.maxPlayers) * 100 : 0}%` }}
                            />
                          </div>
                        </div>
                      ) : (
                        <p className="text-[10px] text-amber-400/60 dark:text-amber-700 italic">Sin lobby activo.</p>
                      )}

                      {isInThis ? (
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-400 font-semibold">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
                            En cola
                          </span>
                          <button
                            onClick={e => { e.stopPropagation(); if (qp) leaveMutation.mutate(qp.id) }}
                            disabled={leaveMutation.isPending}
                            className="text-[10px] font-semibold text-red-500 dark:text-red-400 border border-red-200 dark:border-red-500/30 px-2 py-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors disabled:opacity-40"
                          >
                            {leaveMutation.isPending ? '…' : 'Salir'}
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={e => { e.stopPropagation(); if (canJoin && qp) handleJoinLobby(qp.id) }}
                          disabled={!canJoin || joiningLobbyId === qp?.id}
                          className="group w-full inline-flex items-center justify-center gap-1.5 bg-amber-600 hover:bg-amber-500 disabled:bg-slate-500 text-white font-black text-sm uppercase tracking-wide py-2.5 rounded-xl transition-all duration-150 hover:shadow-[0_0_20px_rgba(245,158,11,0.45)] disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.97]"
                          style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '0.06em' }}
                        >
                          {joiningLobbyId === qp?.id ? '…' : !qp ? 'Sin lobby' : isFull ? 'Lleno' : 'PLAY'}
                          {canJoin && qp && !isFull && (
                            <span className="transition-transform duration-150 group-hover:translate-x-1">→</span>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })()}
            </div>
          </div>

          {/* ── Custom lobbies ──────────────────────────────────────────── */}
          <div className="space-y-3">
            <div className="flex items-center justify-between px-0.5">
              <div className="flex items-center gap-2">
                <p className="text-[9px] font-black uppercase tracking-[0.25em] text-slate-400 dark:text-slate-600">
                  Lobbies custom
                </p>
                {customLobbies.length > 0 && (
                  <span className="text-[10px] text-slate-400 dark:text-slate-600 tabular-nums font-mono">({customLobbies.length})</span>
                )}
              </div>
              {!inLobby && !hasActiveMatch && (
                <button onClick={() => setShowCreateModal(true)} className="btn-primary text-sm flex items-center gap-1.5">
                  <svg className="w-3 h-3 shrink-0" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <line x1="6" y1="1" x2="6" y2="11" /><line x1="1" y1="6" x2="11" y2="6" />
                  </svg>
                  Crear lobby
                </button>
              )}
            </div>

            {customLobbies.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 py-12 text-center space-y-3">
                <div className="text-3xl opacity-60">🚀</div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">Sé el primero en crear un lobby</p>
                  <p className="text-[11px] text-slate-400 max-w-xs mx-auto leading-relaxed">
                    Elegí modo, fee y formato. En segundos está activo.
                  </p>
                </div>
                {!inLobby && (
                  <button onClick={() => setShowCreateModal(true)} className="btn-primary text-sm inline-flex items-center gap-1.5 mt-1">
                    + Crear mi lobby
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {customLobbies.map(lobby => (
                  <LobbyCard
                    key={lobby.id}
                    lobby={lobby}
                    onJoin={() => {
                      if (lobby.mode === 'PREMADE_5V5') { setJoinPremadeTarget(lobby) }
                      else { handleJoinLobby(lobby.id) }
                    }}
                    isJoining={joiningLobbyId === lobby.id}
                    disabled={cantJoin || (user.coins ?? 0) < lobby.entryFee}
                    isMine={myLobby?.id === lobby.id}
                    onLeave={() => leaveMutation.mutate(lobby.id)}
                    isLeaving={leaveMutation.isPending && myLobby?.id === lobby.id}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}


      {/* Admin test panel */}
      {user?.isAdmin && <AdminTestPanel />}

      {/* Report modal */}
      {reportMode !== undefined && (
        <ReportQueueModal matchMode={reportMode} onClose={() => setReportMode(undefined)} />
      )}
    </div>
  )
}

function SeedLobbiesPanel({ queryClient, setResult }: { queryClient: any; setResult: (r: string) => void }) {
  const [loadingN, setLoadingN] = useState<number | null>(null)
  const [clearing, setClearing] = useState(false)

  return (
    <div className="space-y-2 border-t border-gray-100 dark:border-slate-800 pt-4">
      <h3 className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Lobbies de Prueba</h3>
      <div className="flex gap-2 flex-wrap">
        {[3, 5, 8].map(n => (
          <button
            key={n}
            disabled={loadingN !== null || clearing}
            onClick={async () => {
              setLoadingN(n)
              try {
                await api.post('/matchmaking/admin/seed-lobbies', { count: n })
                setResult(`✅ ${n} lobbies fake creados`)
                queryClient.invalidateQueries({ queryKey: ['lobbies'] })
              } catch (e: any) {
                setResult(`❌ ${e.response?.data?.error ?? 'Error'}`)
              } finally {
                setLoadingN(null)
              }
            }}
            className="flex items-center gap-1.5 px-3 py-1 rounded text-xs font-semibold border border-gray-300 dark:border-slate-700 text-gray-500 dark:text-slate-400 hover:border-gray-400 dark:hover:border-slate-500 transition-colors disabled:opacity-50"
          >
            {loadingN === n && <Spinner size="xs" />}
            Seed {n} lobbies
          </button>
        ))}
        <button
          disabled={loadingN !== null || clearing}
          onClick={async () => {
            setClearing(true)
            try {
              await api.delete('/matchmaking/admin/clear-lobbies')
              setResult('🗑️ Lobbies fake eliminados')
              queryClient.invalidateQueries({ queryKey: ['lobbies'] })
            } catch {
              setResult('❌ Error al limpiar lobbies')
            } finally {
              setClearing(false)
            }
          }}
          className="flex items-center gap-1.5 px-3 py-1 rounded text-xs font-semibold border border-red-300 dark:border-red-800/60 text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors disabled:opacity-50"
        >
          {clearing && <Spinner size="xs" />}
          {clearing ? 'Limpiando...' : 'Limpiar lobbies fake'}
        </button>
      </div>
    </div>
  )
}
