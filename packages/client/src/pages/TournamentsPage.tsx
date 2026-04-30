import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { FaCoins } from 'react-icons/fa6'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import type { Tournament, TournamentStatus } from '@drxft/shared'

const TYPE_LABELS: Record<string, string> = {
  GROUP_STAGE: 'Grupos + Playoff',
  DIRECT_ELIMINATION: 'Eliminación directa',
  SWISS: 'Swiss System',
}

const TYPE_COLORS: Record<string, string> = {
  GROUP_STAGE:        'bg-blue-100   text-blue-700   dark:bg-blue-900/50   dark:text-blue-300',
  DIRECT_ELIMINATION: 'bg-orange-100 text-orange-700 dark:bg-orange-900/50 dark:text-orange-300',
  SWISS:              'bg-brand-100  text-brand-700  dark:bg-brand-900/50  dark:text-brand-300',
}

const FORMAT_LABELS: Record<string, string> = {
  DRAFT: 'Draft',
  PREMADE: 'Premade',
}

const FORMAT_COLORS: Record<string, string> = {
  DRAFT:   'bg-purple-100 text-purple-700 dark:bg-purple-900/50 dark:text-purple-300',
  PREMADE: 'bg-teal-100   text-teal-700   dark:bg-teal-900/50   dark:text-teal-300',
}

const STATUS_LABELS: Record<TournamentStatus, string> = {
  UPCOMING: 'Próximamente',
  REGISTRATION_OPEN: 'Inscripciones abiertas',
  DRAFT: 'En draft',
  ONGOING: 'En curso',
  COMPLETED: 'Finalizado',
}

const STATUS_COLORS: Record<TournamentStatus, string> = {
  UPCOMING:          'bg-slate-700 text-slate-300',
  REGISTRATION_OPEN: 'bg-green-100  text-green-700  dark:bg-green-900  dark:text-green-300',
  DRAFT:             'bg-purple-100 text-purple-700 dark:bg-purple-900 dark:text-purple-300',
  ONGOING:           'bg-blue-100   text-blue-700   dark:bg-blue-900   dark:text-blue-300',
  COMPLETED:         'bg-slate-800 text-slate-500',
}

type TournamentWithCounts = Tournament & { confirmedCount: number; waitlistedCount: number }

export function TournamentsPage() {
  const { user } = useAuth()
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming')

  const { data: tournaments = [], isLoading } = useQuery<TournamentWithCounts[]>({
    queryKey: ['tournaments', tab],
    queryFn: () => api.get(`/tournaments?tab=${tab}`).then(r => r.data),
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Torneos</h1>
        <div className="flex items-center gap-2">
          {(user?.isAdmin || user?.canOrganize) && (
            <Link to="/tournaments/new" className="btn-primary text-sm px-3 py-1.5">
              + Torneo
            </Link>
          )}
          <div className="flex rounded-lg overflow-hidden border border-slate-700">
          {(['upcoming', 'past'] as const).map(t => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-3 py-2 text-sm transition-colors ${
                tab === t ? 'bg-brand-600 text-white' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {t === 'upcoming' ? 'Próximos' : 'Historial'}
            </button>
          ))}
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="card animate-pulse h-40" />
          ))}
        </div>
      ) : tournaments.length === 0 ? (
        <div className="text-center py-16 text-slate-500">
          {tab === 'upcoming' ? 'No hay torneos próximos.' : 'No hay torneos finalizados.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {tournaments.map(t => (
            <TournamentCard key={t.id} tournament={t} />
          ))}
        </div>
      )}
    </div>
  )
}

function PlayerAvatarList({ players, label }: { players: { steamUsername: string; steamAvatar: string | null }[]; label: string }) {
  return (
    <div className="mt-3 pt-3 border-t border-slate-700/50">
      <p className="text-[10px] text-slate-500 uppercase tracking-wide mb-1.5">{label}</p>
      <div className="flex flex-wrap gap-1">
        {players.map(p => (
          <div key={p.steamUsername} className="flex items-center gap-1 bg-slate-800 rounded px-1.5 py-0.5">
            {p.steamAvatar && (
              <img src={p.steamAvatar} alt="" className="w-4 h-4 rounded-full" />
            )}
            <span className="text-[11px] text-slate-200">{p.steamUsername}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function TournamentCard({ tournament: t }: { tournament: TournamentWithCounts }) {
  const isCompleted = t.status === 'COMPLETED'
  return (
    <Link to={`/tournaments/${t.id}`} className="card hover:border-brand-600 transition-colors block">
      <div className="flex items-start justify-between mb-2">
        <h2 className="font-semibold text-slate-100 truncate">{t.name}</h2>
        <span className={`text-xs px-2 py-0.5 rounded-full ml-2 shrink-0 ${STATUS_COLORS[t.status]}`}>
          {STATUS_LABELS[t.status]}
        </span>
      </div>

      {/* Modality badges */}
      <div className="flex flex-wrap gap-1.5 mb-3">
        <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${TYPE_COLORS[t.type] ?? 'bg-slate-700 text-slate-300'}`}>
          {TYPE_LABELS[t.type] ?? t.type}
        </span>
        <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${FORMAT_COLORS[t.format] ?? 'bg-slate-700 text-slate-300'}`}>
          {FORMAT_LABELS[t.format] ?? t.format}
        </span>
      </div>

      <div className="space-y-1 text-xs text-slate-400">
        {!isCompleted && (
          <div className="flex justify-between">
            <span>Inscriptos</span>
            <span className="text-slate-200">{t.confirmedCount}/{t.maxPlayers}</span>
          </div>
        )}
        {!isCompleted && t.waitlistedCount > 0 && (
          <div className="flex justify-between">
            <span>Lista de espera</span>
            <span className="text-yellow-400">{t.waitlistedCount}</span>
          </div>
        )}
        <div className="flex justify-between">
          <span>Premio</span>
          <span className="text-yellow-400 font-medium flex items-center gap-1">
            {t.coinsWinner.toLocaleString()} <FaCoins className="w-3.5 h-3.5 shrink-0" />
          </span>
        </div>
      </div>

      {isCompleted && t.winners && t.winners.length > 0 && (
        <PlayerAvatarList players={t.winners} label="🏆 Campeones" />
      )}
      {isCompleted && t.runnerUp && t.runnerUp.length > 0 && (
        <PlayerAvatarList players={t.runnerUp} label="🥈 Subcampeones" />
      )}
    </Link>
  )
}
