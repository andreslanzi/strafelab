import React, { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import { socket } from '../lib/socket'
import { MODE_LABELS, type QueueMode, type LobbyPublic } from '@drxft/shared'
import { FaceitLevelBadge } from '../components/FaceitBadge'
import { NumberInput } from '../components/NumberInput'
import { RangeSlider } from '../components/RangeSlider'
import { FaceitTeamPicker } from '../components/FaceitTeamPicker'
import { Spinner } from '../components/Spinner'
import { SteamLoginButton } from '../components/SteamLoginButton'
import { FaCoins } from 'react-icons/fa6'
import { IoClose } from 'react-icons/io5'

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatScheduledAt(iso: string): string {
  return new Date(iso).toLocaleString('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    weekday: 'short',
    day:     'numeric',
    month:   'short',
    hour:    '2-digit',
    minute:  '2-digit',
    hour12:  false,
  }).replace(',', ' ·') + ' ARG'
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Returns today's date at the next round hour as a datetime-local string (YYYY-MM-DDTHH:MM). */
function nextRoundHour(): string {
  const d = new Date()
  d.setMinutes(0, 0, 0)
  d.setHours(d.getHours() + 1)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`
}

// ── Constants ─────────────────────────────────────────────────────────────────

const PRESET_FEES = [500, 1000, 2000, 5000]

const LOBBY_MODES: { mode: QueueMode; label: string; tag: string; desc: string; gradient: string }[] = [
  { mode: 'PREMADE_5V5', label: 'Team PCW',  tag: 'EQUIPO VS EQUIPO', desc: 'Tu equipo de FACEIT contra otro. Elegí formato BO1, BO3 o BO5.',  gradient: 'bg-gradient-to-r from-black from-[70%] to-blue-900'   },
  { mode: 'SOLO_5V5',    label: '5v5 Draft', tag: '5 VS 5',           desc: '10 jugadores entran al lobby — los capitanes eligen su equipo.', gradient: 'bg-gradient-to-r from-black from-[70%] to-yellow-800'  },
  { mode: 'SOLO_1V1',    label: '1v1 Solo',  tag: '1 VS 1',           desc: 'Duelo mano a mano — gana quien supere la entry fee del rival.',   gradient: 'bg-gradient-to-r from-black from-[70%] to-green-900'  },
]

// ── LobbyCard ─────────────────────────────────────────────────────────────────

function LobbyCard({ lobby, onJoin, isJoining, disabled, isMine, onLeave, isLeaving }: {
  lobby: LobbyPublic
  onJoin: () => void
  isJoining: boolean
  disabled: boolean
  isMine: boolean
  onLeave: () => void
  isLeaving: boolean
}) {
  const filledSlots = lobby.members.length
  const totalSlots = lobby.maxPlayers
  const isFull = filledSlots >= totalSlots
  const pct = totalSlots > 0 ? filledSlots / totalSlots : 0

  return (
    <div className={`card flex flex-col gap-2 !p-3 transition-all duration-150 hover:border-slate-300 dark:hover:border-white/[0.12] hover:shadow-sm ${isFull ? 'opacity-50' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            {lobby.mode === 'PREMADE_5V5' && (
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-purple-500/15 text-purple-600 dark:text-purple-400 border border-purple-400/30 uppercase tracking-wider shrink-0">Premade</span>
            )}
            <p className="text-sm font-bold text-gray-900 dark:text-slate-100 truncate">{lobby.title}</p>
          </div>
          <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">{MODE_LABELS[lobby.mode]}</p>
          {lobby.scheduledAt && (
            <p className="text-[11px] text-amber-500 dark:text-amber-400/90 mt-0.5 flex items-center gap-1">
              <span>📅</span>
              <span>{formatScheduledAt(lobby.scheduledAt)}</span>
            </p>
          )}
        </div>
        <div className="text-right shrink-0">
          {lobby.entryFee > 0 ? (
            <p className="text-sm font-bold text-brand-600 dark:text-brand-400 flex items-center gap-0.5 justify-end">
              <FaCoins className="w-3 h-3" />{lobby.entryFee.toLocaleString()}
            </p>
          ) : (
            <p className="text-sm font-bold text-green-600 dark:text-green-400">Gratis</p>
          )}
        </div>
      </div>

      {/* Fill bar */}
      <div className="space-y-1">
        <div className="flex justify-between text-[11px] text-gray-400 dark:text-slate-500">
          <span>{filledSlots} / {totalSlots}</span>
          {lobby.minLevel != null && <span>Nv mín {lobby.minLevel}</span>}
        </div>
        <div className="h-1 bg-gray-100 dark:bg-slate-800 rounded-full overflow-hidden">
          <div className="h-full bg-brand-500 rounded-full transition-all duration-500" style={{ width: `${pct * 100}%` }} />
        </div>
      </div>

      {/* Members */}
      {lobby.members.length > 0 && (
        lobby.mode === 'PREMADE_5V5' ? (
          /* PREMADE: show team logos side by side */
          <div className="flex items-center gap-2">
            {lobby.members.map(m => {
              const teamAvatar = m.userId === lobby.creatorId ? lobby.faceitTeamAvatar : m.faceitTeamAvatar
              const teamName   = m.userId === lobby.creatorId ? lobby.faceitTeamName  : (m.faceitTeamName ?? m.user.steamUsername)
              return teamAvatar
                ? <img key={m.userId} src={teamAvatar} className="w-7 h-7 rounded object-cover border border-slate-700" alt={teamName ?? ''} title={teamName ?? ''} />
                : <div key={m.userId} className="w-7 h-7 rounded bg-slate-700 border border-slate-600 flex items-center justify-center text-[10px] font-bold text-slate-300" title={teamName ?? ''}>{(teamName ?? '?')[0].toUpperCase()}</div>
            })}
          </div>
        ) : (
          /* Regular: stack user avatars */
          <div className="flex -space-x-1.5">
            {lobby.members.slice(0, 8).map(m => (
              m.user.steamAvatar
                ? <img key={m.userId} src={m.user.steamAvatar} className="w-5 h-5 rounded-full border-2 border-white dark:border-slate-900 object-cover" alt="" />
                : <div key={m.userId} className="w-5 h-5 rounded-full border-2 border-white dark:border-slate-900 bg-slate-600 flex items-center justify-center text-[7px] font-bold text-slate-300">{(m.user.steamUsername ?? '?')[0].toUpperCase()}</div>
            ))}
            {lobby.members.length > 8 && (
              <div className="w-5 h-5 rounded-full border-2 border-white dark:border-slate-900 bg-slate-600 flex items-center justify-center text-[7px] font-bold text-slate-300">+{lobby.members.length - 8}</div>
            )}
          </div>
        )
      )}

      {/* Action */}
      {isMine ? (
        <button
          onClick={onLeave}
          disabled={isLeaving}
          className="w-full py-1.5 rounded-lg text-xs font-semibold border border-red-200 dark:border-red-800/50 text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors disabled:opacity-50"
        >
          {isLeaving ? <Spinner size="xs" /> : 'Salir del lobby'}
        </button>
      ) : isFull ? (
        <button disabled className="w-full py-1.5 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed">Lleno</button>
      ) : (
        <button
          onClick={onJoin}
          disabled={disabled || isJoining || isFull}
          className="w-full py-1.5 rounded-lg text-xs font-bold bg-brand-500 hover:bg-brand-400 text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
        >
          {isJoining ? <Spinner size="xs" /> : 'Unirse'}
        </button>
      )}
    </div>
  )
}

// ── CreateLobbyModal ──────────────────────────────────────────────────────────

function CreateLobbyModal({ onClose, onCreated }: { onClose: () => void; onCreated: (lobby: LobbyPublic) => void }) {
  const { user } = useAuth()
  const [mode, setMode] = useState<QueueMode>('PREMADE_5V5')
  const [entryFee, setEntryFee] = useState(1000)
  const [customFee, setCustomFee] = useState('')
  const [isCustomFee, setIsCustomFee] = useState(false)
  const [minLevel, setMinLevel] = useState<number | null>(null)
  const [maxLevel, setMaxLevel] = useState<number | null>(null)
  const [faceitTeamId, setFaceitTeamId] = useState('')
  const [faceitTeamName, setFaceitTeamName] = useState('')
  const [faceitTeamAvatar, setFaceitTeamAvatar] = useState<string | null>(null)
  const [format, setFormat] = useState<'BO1' | 'BO3' | 'BO5'>('BO1')
  const [scheduleEnabled, setScheduleEnabled] = useState(false)
  const [scheduledAt, setScheduledAt] = useState<string>(nextRoundHour)  // datetime-local string (PREMADE only)
  const [error, setError] = useState<string | null>(null)

  const effectiveFee = isCustomFee ? (parseInt(customFee, 10) || 0) : entryFee
  const maxFee = 200000

  const { data: faceitTeams = [], isLoading: loadingTeams } = useQuery<{ teamId: string; name: string; avatar: string | null }[]>({
    queryKey: ['faceit-teams'],
    queryFn: () => api.get('/faceit/my-teams').then(r => r.data),
    enabled: !!user && mode === 'PREMADE_5V5',
    retry: false,
  })

  const createMutation = useMutation({
    mutationFn: () => api.post('/matchmaking/lobbies', {
      mode, entryFee: effectiveFee,
      minLevel: minLevel || null, maxLevel: maxLevel || null,
      faceitTeamId:     mode === 'PREMADE_5V5' ? faceitTeamId     : null,
      faceitTeamName:   mode === 'PREMADE_5V5' ? faceitTeamName   : null,
      faceitTeamAvatar: mode === 'PREMADE_5V5' ? faceitTeamAvatar : null,
      format: mode === 'PREMADE_5V5' ? format : null,
      scheduledAt: mode === 'PREMADE_5V5' && scheduleEnabled && scheduledAt ? new Date(scheduledAt).toISOString() : null,
    }),
    onSuccess: (res) => onCreated(res.data),
    onError: (e: any) => setError(e.response?.data?.error ?? 'Error al crear el lobby'),
  })

  const handleSubmit = () => {
    if (isCustomFee && (!customFee || effectiveFee < 500)) { setError('La entrada mínima es 500 coins'); return }
    if (isCustomFee && effectiveFee > maxFee) { setError(`La entrada máxima es ${maxFee.toLocaleString()} coins`); return }
    setError(null)
    createMutation.mutate()
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700/80 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-gray-100 dark:border-slate-800">
          <h2 className="text-xl font-bold text-gray-900 dark:text-slate-100" style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif' }}>
            Crear Lobby
          </h2>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-slate-200 hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors">
            <IoClose className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Mode selection — 3 rows */}
          <div className="flex flex-col gap-2">
            {LOBBY_MODES.map(m => {
              const isSelected = mode === m.mode
              return (
                <button
                  key={m.mode}
                  onClick={() => { setMode(m.mode); setFaceitTeamId(''); setFaceitTeamName(''); setFaceitTeamAvatar(null); setScheduledAt(nextRoundHour()); if (m.mode === 'PREMADE_5V5') { setMinLevel(null); setMaxLevel(null) } }}
                  className={`relative overflow-hidden rounded-xl border-2 text-left transition-all duration-200 h-[76px] w-full ${m.gradient} ${
                    isSelected
                      ? 'border-brand-500 shadow-[0_0_14px_rgba(0,180,255,0.18)]'
                      : 'border-gray-200 dark:border-slate-700/60 hover:border-gray-300 dark:hover:border-slate-500'
                  }`}
                >
                  {/* Subtle selected tint */}
                  {isSelected && <div className="absolute inset-0 bg-brand-500/10" />}

                  {/* Radio dot */}
                  <div className={`absolute top-2.5 right-3 w-4 h-4 rounded-full border-2 flex items-center justify-center z-10 transition-colors ${
                    isSelected ? 'border-brand-400 bg-brand-500' : 'border-white/30 bg-black/20'
                  }`}>
                    {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                  </div>

                  {/* Text */}
                  <div className="relative z-10 h-full flex flex-col justify-center px-4 pr-10">
                    <p className="text-[9px] font-bold text-white/50 uppercase tracking-[0.2em] leading-none">{m.tag}</p>
                    <p className="text-[17px] font-black text-white leading-none mt-0.5" style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif' }}>{m.label}</p>
                    <p className="text-[11px] text-white/60 mt-0.5 leading-snug">{m.desc}</p>
                  </div>
                </button>
              )
            })}
          </div>

          {/* PREMADE team picker */}
          {mode === 'PREMADE_5V5' && (
            <div className="space-y-2">
              <p className="label">Seleccioná tu equipo de FACEIT</p>
              <FaceitTeamPicker
                teams={faceitTeams}
                loading={loadingTeams}
                selectedTeamId={faceitTeamId}
                onSelect={(id, name, avatar) => { setFaceitTeamId(id); setFaceitTeamName(name); setFaceitTeamAvatar(avatar ?? null) }}
              />
              <div className="space-y-1">
                <p className="label">Formato</p>
                <div className="flex gap-2">
                  {(['BO1', 'BO3', 'BO5'] as const).map(f => (
                    <button key={f} onClick={() => setFormat(f)}
                      className={`flex-1 py-2 rounded-lg text-xs font-bold border transition-colors ${format === f ? 'bg-brand-500 border-brand-500 text-white' : 'border-gray-200 dark:border-slate-700 text-gray-600 dark:text-slate-400 hover:border-brand-400'}`}
                    >{f}</button>
                  ))}
                </div>
              </div>

              {/* Scheduled time — toggle + conditional input */}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    setScheduleEnabled(v => {
                      if (!v) setScheduledAt(nextRoundHour())
                      return !v
                    })
                  }}
                  className="flex items-center justify-between w-full group"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-medium text-gray-700 dark:text-slate-300 group-hover:text-gray-900 dark:group-hover:text-slate-100 transition-colors">Programar horario</span>
                    <span className="text-[10px] text-gray-400 dark:text-slate-500 font-normal">(opcional)</span>
                  </div>
                  {/* Pill toggle */}
                  <div className={`relative w-9 h-5 rounded-full transition-colors duration-200 shrink-0 ${scheduleEnabled ? 'bg-brand-500' : 'bg-gray-300 dark:bg-slate-600'}`}>
                    <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow-sm transition-transform duration-200 ${scheduleEnabled ? 'translate-x-4' : 'translate-x-0.5'}`} />
                  </div>
                </button>

                {scheduleEnabled && (
                  <div className="space-y-1.5">
                    <input
                      type="datetime-local"
                      className="input w-full text-sm"
                      value={scheduledAt}
                      min={new Date(Date.now() + 60 * 1000).toISOString().slice(0, 16)}
                      onChange={e => setScheduledAt(e.target.value)}
                    />
                    <p className="text-[11px] text-brand-400 dark:text-brand-300/80 flex items-center gap-1">
                      📅 Se anunciará en Discord con la fecha y hora del partido
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Entry fee */}
          <div className="space-y-2">
            <p className="label">Entrada (coins)</p>
            <div className="flex gap-2 flex-wrap">
              {PRESET_FEES.map(fee => (
                <button key={fee} onClick={() => { setEntryFee(fee); setIsCustomFee(false) }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${!isCustomFee && entryFee === fee ? 'bg-brand-500 border-brand-500 text-white' : 'border-gray-200 dark:border-slate-700 text-gray-600 dark:text-slate-400 hover:border-brand-400'}`}
                >
                  {fee.toLocaleString()}
                </button>
              ))}
              <button onClick={() => setIsCustomFee(true)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${isCustomFee ? 'bg-brand-500 border-brand-500 text-white' : 'border-gray-200 dark:border-slate-700 text-gray-600 dark:text-slate-400 hover:border-brand-400'}`}
              >Otro</button>
            </div>
            {isCustomFee && (
              <NumberInput value={parseInt(customFee, 10) || 0} onChange={v => setCustomFee(String(v))} min={500} max={maxFee} step={500} />
            )}
          </div>

          {/* Level filter — hidden for PREMADE (teams self-regulate) */}
          {mode !== 'PREMADE_5V5' && (
            <div className="space-y-2">
              <p className="label">Filtro de nivel (opcional)</p>
              <RangeSlider min={1} max={10}
                value={[minLevel ?? 1, maxLevel ?? 10]}
                onChange={([lo, hi]) => {
                  setMinLevel(lo === 1 && hi === 10 ? null : lo)
                  setMaxLevel(lo === 1 && hi === 10 ? null : hi)
                }}
              />
            </div>
          )}

          {error && <p className="text-sm text-red-500 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/40 rounded-lg px-3 py-2">{error}</p>}

          <button onClick={handleSubmit} disabled={createMutation.isPending || (mode === 'PREMADE_5V5' && !faceitTeamId)}
            className="btn-primary w-full py-3 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {createMutation.isPending ? <Spinner size="sm" /> : 'Crear lobby'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── LobbiesPage ───────────────────────────────────────────────────────────────

export function LobbiesPage() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [joiningId, setJoiningId] = useState<string | null>(null)
  const [joinPremadeTarget, setJoinPremadeTarget] = useState<LobbyPublic | null>(null)

  const { data: lobbies = [], refetch: refetchLobbies } = useQuery<LobbyPublic[]>({
    queryKey: ['lobbies'],
    queryFn: () => api.get('/matchmaking/lobbies').then(r => r.data),
    refetchInterval: 8000,
    enabled: !!user,
  })

  const { data: myLobby, refetch: refetchMyLobby } = useQuery<LobbyPublic | null>({
    queryKey: ['my-lobby'],
    queryFn: () => api.get('/matchmaking/lobbies/me').then(r => r.data),
    refetchInterval: 5000,
    enabled: !!user,
  })

  const leaveMutation = useMutation({
    mutationFn: (lobbyId: string) => api.delete(`/matchmaking/lobbies/${lobbyId}/leave`),
    onSuccess: () => { refetchMyLobby(); refetchLobbies() },
  })

  const joinMutation = useMutation({
    mutationFn: (lobbyId: string) => api.post(`/matchmaking/lobbies/${lobbyId}/join`, {}),
    onSuccess: (_, lobbyId) => {
      setJoiningId(null)
      queryClient.setQueryData(['my-lobby'], lobbies.find(l => l.id === lobbyId) ?? null)
      refetchLobbies()
      refetchMyLobby()
    },
    onError: () => setJoiningId(null),
  })

  const handleJoin = (lobbyId: string) => {
    setJoiningId(lobbyId)
    joinMutation.mutate(lobbyId)
  }

  // Socket: real-time lobby updates
  useEffect(() => {
    if (!user) return
    const onCreated = () => refetchLobbies()
    const onUpdated = () => { refetchLobbies(); refetchMyLobby() }
    const onDeleted = () => { refetchLobbies(); refetchMyLobby() }
    socket.on('lobby:created', onCreated)
    socket.on('lobby:updated', onUpdated)
    socket.on('lobby:deleted', onDeleted)
    return () => {
      socket.off('lobby:created', onCreated)
      socket.off('lobby:updated', onUpdated)
      socket.off('lobby:deleted', onDeleted)
    }
  }, [user])

  const customLobbies = lobbies.filter(l => !l.isQuickPlay)
  const inLobby = !!myLobby
  const cantJoin = inLobby

  if (!user) {
    return (
      <div className="max-w-lg mx-auto py-20 text-center space-y-4">
        <p className="text-2xl font-black text-slate-700 dark:text-slate-300" style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif' }}>
          Iniciá sesión para ver los lobbies
        </p>
        <SteamLoginButton />
      </div>
    )
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto py-6 px-3 sm:px-4">

      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 mb-0.5">
            <Link to="/matchmaking" className="text-xs text-slate-400 hover:text-slate-200 transition-colors flex items-center gap-1">
              ← Quick Play
            </Link>
          </div>
          <h1 className="text-2xl font-black text-slate-100 leading-tight"
            style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '-0.01em' }}>
            Lobbies Custom
          </h1>
          <p className="text-sm text-slate-400 mt-0.5">Creá o unite a partidas personalizadas</p>
        </div>
        {!inLobby && (
          <button
            onClick={() => setShowCreateModal(true)}
            className="btn-primary inline-flex items-center gap-1.5 shrink-0"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <line x1="6" y1="1" x2="6" y2="11" /><line x1="1" y1="6" x2="11" y2="6" />
            </svg>
            Crear lobby
          </button>
        )}
      </div>

      {/* In-lobby status */}
      {inLobby && myLobby && (
        <div className="rounded-xl border-2 border-brand-500/40 bg-brand-950/20 dark:bg-brand-500/5 px-5 py-3.5 flex items-center justify-between gap-4 flex-wrap">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-brand-400 animate-pulse shrink-0" />
              <p className="font-bold text-brand-300 text-sm">En lobby: {myLobby.title}</p>
            </div>
            <p className="text-xs text-slate-400 mt-0.5 ml-4">
              {myLobby.members.length}/{myLobby.maxPlayers} jugadores · {MODE_LABELS[myLobby.mode]}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link to="/matchmaking" className="btn-primary text-sm px-4 py-1.5">
              Ver partida →
            </Link>
            <button
              onClick={() => leaveMutation.mutate(myLobby.id)}
              disabled={leaveMutation.isPending}
              className="text-sm font-semibold text-red-400 hover:text-red-300 px-3 py-1.5 rounded-lg border border-red-500/30 hover:bg-red-900/20 transition-colors disabled:opacity-50"
            >
              Salir
            </button>
          </div>
        </div>
      )}

      {/* Lobby list */}
      {customLobbies.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 py-16 text-center space-y-3">
          <div className="text-4xl opacity-60">🚀</div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">No hay lobbies activos</p>
            <p className="text-xs text-slate-400 max-w-xs mx-auto leading-relaxed">
              Sé el primero en crear un lobby. Elegí modo, fee y formato.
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
                if (lobby.mode === 'PREMADE_5V5') setJoinPremadeTarget(lobby)
                else handleJoin(lobby.id)
              }}
              isJoining={joiningId === lobby.id}
              disabled={cantJoin || (user.coins ?? 0) < lobby.entryFee}
              isMine={myLobby?.id === lobby.id}
              onLeave={() => leaveMutation.mutate(lobby.id)}
              isLeaving={leaveMutation.isPending && myLobby?.id === lobby.id}
            />
          ))}
        </div>
      )}

      {/* Premade join modal (simple) */}
      {joinPremadeTarget && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={() => setJoinPremadeTarget(null)}>
          <div className="bg-white dark:bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-sm p-5 space-y-4" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-100">Unirse con equipo</h3>
              <button onClick={() => setJoinPremadeTarget(null)} className="text-slate-400 hover:text-slate-200"><IoClose className="w-5 h-5" /></button>
            </div>
            <p className="text-sm text-slate-400">Para unirte a un lobby Premade necesitás ir a <Link to="/matchmaking" className="text-brand-400 underline">Quick Play</Link> donde podés seleccionar tu equipo de FACEIT.</p>
            <div className="flex gap-2">
              <Link to="/matchmaking" className="flex-1 btn-primary text-center text-sm">Ir a Quick Play</Link>
              <button onClick={() => setJoinPremadeTarget(null)} className="flex-1 btn-secondary text-sm">Cancelar</button>
            </div>
          </div>
        </div>
      )}

      {/* Create modal */}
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
    </div>
  )
}
