import { useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import { FaceitLevelBadge, FaceitRankingBadge } from '../components/FaceitBadge'

const FORMAT_LABELS: Record<string, string> = { BO1: 'BO1', BO3: 'BO3', BO5: 'BO5' }

const BRACKET_LABELS: Record<string, string> = {
  GROUP_STAGE: 'Fase de grupos + Playoff',
  DIRECT_ELIMINATION: 'Eliminación directa',
}

const TOURNAMENT_FORMAT_LABELS: Record<string, string> = {
  DRAFT: 'Draft',
  PREMADE: 'Premade',
}

export function TournamentDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { user } = useAuth()
  const queryClient = useQueryClient()

  const [selectedTeamId, setSelectedTeamId] = useState('')
  const [selectedTeamName, setSelectedTeamName] = useState('')

  const { data: tournament, isLoading } = useQuery({
    queryKey: ['tournament', id],
    queryFn: () => api.get(`/tournaments/${id}`).then(r => r.data),
  })

  // Cargar equipos FACEIT del usuario solo para torneos premade
  const { data: faceitTeams = [], isLoading: loadingTeams } = useQuery({
    queryKey: ['faceit-teams'],
    queryFn: () => api.get('/faceit/my-teams').then(r => r.data),
    enabled: !!user && tournament?.format === 'PREMADE',
    retry: false,
  })

  const registerMutation = useMutation({
    mutationFn: () => {
      const body = tournament?.format === 'PREMADE'
        ? { faceitTeamId: selectedTeamId, faceitTeamName: selectedTeamName }
        : {}
      return api.post(`/tournaments/${id}/register`, body)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['tournament', id] }),
  })

  const unregisterMutation = useMutation({
    mutationFn: () => api.delete(`/tournaments/${id}/register`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['tournament', id] }),
  })

  if (isLoading) return <div className="animate-pulse card h-64" />
  if (!tournament) return <div className="text-slate-400">Torneo no encontrado.</div>

  const isPremade = tournament.format === 'PREMADE'
  const isRegistered = !!tournament.myRegistration
  const isWaitlisted = tournament.myRegistration?.status === 'WAITLISTED'
  const isFull = tournament.confirmedCount >= tournament.maxPlayers
  const canRegister = tournament.status === 'UPCOMING' || tournament.status === 'REGISTRATION_OPEN'

  const formatLabel = TOURNAMENT_FORMAT_LABELS[tournament.format] ?? tournament.format
  const bracketLabel = BRACKET_LABELS[tournament.type] ?? tournament.type

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">{tournament.name}</h1>
          <p className="text-slate-400 mt-1">
            {formatLabel} — {bracketLabel}
          </p>
        </div>
        <div className="shrink-0 flex gap-2">
          {tournament.status === 'DRAFT' && (
            <Link to={`/tournaments/${id}/draft`} className="btn-primary">
              {tournament.format === 'PREMADE' ? 'Configuración de zonas' : 'Sala de Draft'}
            </Link>
          )}
          {(tournament.status === 'ONGOING' || tournament.status === 'COMPLETED') && (
            <Link to={`/tournaments/${id}/bracket`} className="btn-secondary">
              Ver Bracket
            </Link>
          )}
        </div>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          {
            label: isPremade ? 'Equipos' : 'Inscriptos',
            value: isPremade
              ? `${tournament.confirmedCount}/${tournament.maxPlayers} eq.`
              : `${tournament.confirmedCount}/${tournament.maxPlayers}`,
          },
          { label: 'Lista espera', value: tournament.waitlistedCount || '—' },
          { label: 'Premio 1°', value: `${tournament.coinsWinner.toLocaleString()} C` },
          { label: 'Premio 2°', value: `${tournament.coinsRunnerUp.toLocaleString()} C` },
        ].map(({ label, value }) => (
          <div key={label} className="card text-center">
            <div className="text-xl font-bold text-brand-400">{value}</div>
            <div className="text-xs text-slate-500 mt-0.5">{label}</div>
          </div>
        ))}
      </div>

      {/* Lista de inscriptos */}
      {tournament.registrations && tournament.registrations.length > 0 && (
        <RegisteredPlayersList registrations={tournament.registrations} isPremade={isPremade} />
      )}

      {/* Format */}
      <div className="card space-y-2">
        <h2 className="font-semibold text-slate-200">Formato</h2>
        <div className="grid grid-cols-2 gap-2 text-sm text-slate-400">
          {tournament.formatGroupStage && (
            <div className="flex justify-between">
              <span>Fase de grupos</span>
              <span className="text-slate-200">{FORMAT_LABELS[tournament.formatGroupStage]}</span>
            </div>
          )}
          {tournament.registrationDeadline && (
            <div className="flex justify-between col-span-2">
              <span>Cierre de inscripción</span>
              <span className="text-slate-200">
                {new Date(tournament.registrationDeadline).toLocaleString('es-AR', {
                  dateStyle: 'medium', timeStyle: 'short',
                })}
              </span>
            </div>
          )}
          <div className="flex justify-between">
            <span>Semifinales</span>
            <span className="text-slate-200">{FORMAT_LABELS[tournament.formatSemiFinal]}</span>
          </div>
          <div className="flex justify-between">
            <span>Final</span>
            <span className="text-slate-200">{FORMAT_LABELS[tournament.formatFinal]}</span>
          </div>
        </div>
      </div>

      {/* Registration */}
      {canRegister && user && (
        <div className="card space-y-3">
          {isRegistered ? (
            <div className="flex items-center justify-between">
              <div>
                {isWaitlisted ? (
                  <p className="text-yellow-400 text-sm">Estás en lista de espera</p>
                ) : (
                  <>
                    <p className="text-green-400 text-sm">Inscripto</p>
                    {isPremade && tournament.myRegistration?.faceitTeamName && (
                      <p className="text-slate-400 text-xs mt-0.5">
                        Equipo: {tournament.myRegistration.faceitTeamName}
                      </p>
                    )}
                  </>
                )}
              </div>
              <button
                onClick={() => unregisterMutation.mutate()}
                disabled={unregisterMutation.isPending}
                className="btn-secondary text-sm"
              >
                {unregisterMutation.isPending ? '...' : 'Desinscribirse'}
              </button>
            </div>
          ) : isPremade ? (
            <PremadeRegistration
              isFull={isFull}
              faceitTeams={faceitTeams}
              loadingTeams={loadingTeams}
              selectedTeamId={selectedTeamId}
              onSelectTeam={(id, name) => { setSelectedTeamId(id); setSelectedTeamName(name) }}
              onRegister={() => registerMutation.mutate()}
              isPending={registerMutation.isPending}
              error={registerMutation.isError ? (registerMutation.error as any)?.response?.data?.error : null}
            />
          ) : (
            <div className="flex items-center justify-between">
              <p className="text-slate-300 text-sm">
                {isFull
                  ? 'Torneo lleno — podés anotarte a la lista de espera'
                  : `${tournament.maxPlayers - tournament.confirmedCount} lugar(es) disponible(s)`}
              </p>
              <button
                onClick={() => registerMutation.mutate()}
                disabled={registerMutation.isPending}
                className="btn-primary text-sm"
              >
                {registerMutation.isPending ? '...' : isFull ? 'Anotarme a espera' : 'Inscribirme'}
              </button>
            </div>
          )}
        </div>
      )}

      {!user && canRegister && (
        <div className="card text-center">
          <a href="/auth/steam" className="btn-primary">
            Iniciar sesión con Steam para inscribirse
          </a>
        </div>
      )}

      {/* Admin panel */}
      {user?.isAdmin && (
        <AdminPanel tournamentId={id!} tournament={tournament} />
      )}
    </div>
  )
}

function PremadeRegistration({
  isFull,
  faceitTeams,
  loadingTeams,
  selectedTeamId,
  onSelectTeam,
  onRegister,
  isPending,
  error,
}: {
  isFull: boolean
  faceitTeams: { teamId: string; name: string; avatar: string | null }[]
  loadingTeams: boolean
  selectedTeamId: string
  onSelectTeam: (id: string, name: string) => void
  onRegister: () => void
  isPending: boolean
  error: string | null
}) {
  return (
    <div className="space-y-3">
      <p className="text-slate-300 text-sm">
        {isFull
          ? 'Torneo lleno — podés anotarte a la lista de espera con tu equipo'
          : 'Seleccioná tu equipo de FACEIT para inscribirte'}
      </p>

      {loadingTeams ? (
        <p className="text-slate-500 text-sm">Cargando equipos...</p>
      ) : faceitTeams.length === 0 ? (
        <p className="text-slate-500 text-sm">
          No tenés equipos de CS2 en FACEIT, o tu cuenta FACEIT no está vinculada.
        </p>
      ) : (
        <select
          className="input"
          value={selectedTeamId}
          onChange={e => {
            const team = faceitTeams.find(t => t.teamId === e.target.value)
            if (team) onSelectTeam(team.teamId, team.name)
          }}
        >
          <option value="">— Elegir equipo —</option>
          {faceitTeams.map(t => (
            <option key={t.teamId} value={t.teamId}>{t.name}</option>
          ))}
        </select>
      )}

      <p className="text-yellow-600 text-xs">
        Solo los miembros del equipo con cuenta en drxft recibirán premios en caso de ganar.
      </p>

      {error && <p className="text-red-400 text-sm">{error}</p>}

      <button
        onClick={onRegister}
        disabled={isPending || !selectedTeamId}
        className="btn-primary text-sm"
      >
        {isPending ? '...' : isFull ? 'Anotarme a espera' : 'Inscribir equipo'}
      </button>
    </div>
  )
}

type RegistrationWithUser = {
  id: string
  status: string
  faceitTeamName: string | null
  faceitTeamAvgElo: number | null
  user: { steamUsername: string; faceitLevel: number | null; faceitRanking: number | null; steamAvatar: string | null }
}

function RegisteredPlayersList({ registrations, isPremade }: { registrations: RegistrationWithUser[]; isPremade: boolean }) {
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
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {registrations.map((reg) =>
            isPremade
              ? <PremadeTeamCard key={reg.id} reg={reg} />
              : <DraftPlayerCard key={reg.id} reg={reg} />
          )}
        </div>
      )}
    </div>
  )
}

function PremadeTeamCard({ reg }: { reg: RegistrationWithUser }) {
  return (
    <div className="flex items-center gap-3 p-3 rounded-lg bg-slate-800 border border-slate-700">
      {/* Avatar del capitán como icono del equipo */}
      {reg.user.steamAvatar ? (
        <img src={reg.user.steamAvatar} alt={reg.faceitTeamName ?? reg.user.steamUsername} className="w-10 h-10 rounded-full shrink-0" />
      ) : (
        <div className="w-10 h-10 rounded-full bg-slate-700 shrink-0 flex items-center justify-center text-slate-500 text-lg">🛡</div>
      )}

      <div className="flex-1 min-w-0">
        {/* Nombre del equipo como elemento principal */}
        <p className="font-semibold text-slate-100 truncate leading-tight">
          {reg.faceitTeamName ?? '—'}
        </p>
        {/* Capitán en segundo plano */}
        <p className="text-xs text-slate-500 truncate">cap. {reg.user.steamUsername}</p>
        {reg.status === 'WAITLISTED' && (
          <p className="text-xs text-yellow-500">Lista de espera</p>
        )}
      </div>

      {/* ELO promedio del equipo */}
      {reg.faceitTeamAvgElo != null && (
        <div className="shrink-0 text-right">
          <div className="text-sm font-bold text-brand-400 leading-none">{reg.faceitTeamAvgElo}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">avg elo</div>
        </div>
      )}
    </div>
  )
}

function DraftPlayerCard({ reg }: { reg: RegistrationWithUser }) {
  return (
    <div className="flex items-center gap-3 p-3 rounded-lg bg-slate-800 border border-slate-700">
      {reg.user.steamAvatar ? (
        <img src={reg.user.steamAvatar} alt={reg.user.steamUsername} className="w-10 h-10 rounded-full shrink-0" />
      ) : (
        <div className="w-10 h-10 rounded-full bg-slate-700 shrink-0" />
      )}
      <div className="flex-1 min-w-0">
        <p className="font-medium text-slate-100 truncate">{reg.user.steamUsername}</p>
        {reg.status === 'WAITLISTED' && (
          <p className="text-xs text-yellow-500">Lista de espera</p>
        )}
      </div>
      {reg.user.faceitRanking != null && reg.user.faceitRanking <= 1000 ? (
        <FaceitRankingBadge ranking={reg.user.faceitRanking} />
      ) : reg.user.faceitLevel ? (
        <FaceitLevelBadge level={reg.user.faceitLevel} size="sm" />
      ) : null}
    </div>
  )
}

function AdminPanel({ tournamentId, tournament }: { tournamentId: string; tournament: any }) {
  const queryClient = useQueryClient()

  const openRegistrationMutation = useMutation({
    mutationFn: () => api.put(`/tournaments/${tournamentId}`, { status: 'REGISTRATION_OPEN' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] }),
  })

  const closeTournamentMutation = useMutation({
    mutationFn: () => api.post(`/tournaments/${tournamentId}/close`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['tournament', tournamentId] }),
  })

  return (
    <div className="card border-brand-700 space-y-3">
      <h2 className="font-semibold text-brand-400 text-sm uppercase tracking-wider">Panel Admin</h2>
      <div className="flex flex-wrap gap-2">
        {tournament.status === 'UPCOMING' && (
          <button
            onClick={() => openRegistrationMutation.mutate()}
            className="btn-secondary text-sm"
          >
            Abrir inscripciones
          </button>
        )}
        {tournament.status === 'REGISTRATION_OPEN' && (
          <Link to={`/tournaments/${tournamentId}/draft`} className="btn-primary text-sm">
            {tournament.format === 'PREMADE' ? 'Configurar zonas' : 'Ir al Draft'}
          </Link>
        )}
        {tournament.status === 'ONGOING' && (
          <button
            onClick={() => {
              if (confirm('¿Cerrar el torneo y otorgar premios?')) {
                closeTournamentMutation.mutate()
              }
            }}
            className="btn-secondary text-sm"
          >
            Cerrar torneo
          </button>
        )}
      </div>
    </div>
  )
}
