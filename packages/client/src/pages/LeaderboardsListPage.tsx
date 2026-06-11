import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import type { LeaderboardDTO, LeaderboardStatus } from '@drxft/shared'

const STATUS_META: Record<LeaderboardStatus, { label: string; cls: string }> = {
  UPCOMING: { label: 'Próxima', cls: 'bg-slate-500/15 text-slate-400 border-slate-500/30' },
  ACTIVE: { label: 'En curso', cls: 'bg-green-500/15 text-green-400 border-green-500/30' },
  FINALIZED: { label: 'Finalizada', cls: 'bg-yellow-500/15 text-yellow-400 border-yellow-500/30' },
  CLOSED: { label: 'Cerrada', cls: 'bg-slate-500/15 text-slate-400 border-slate-500/30' },
}

function fmtDate(s: string) {
  return new Date(s).toLocaleDateString('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

export function LeaderboardsListPage() {
  const { user } = useAuth()
  const { data, isLoading } = useQuery<LeaderboardDTO[]>({
    queryKey: ['leaderboards'],
    queryFn: () => api.get('/leaderboards').then((r) => r.data),
    enabled: !!user?.isAdmin,
  })

  // Visible solo para el admin por el momento
  if (!user?.isAdmin) return <div className="text-slate-400">Acceso denegado.</div>

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-100">Ligas</h1>
          <p className="text-sm text-slate-400 mt-1">
            Ligas mensuales con puntaje propio — jugá en la queue y subí en la tabla.
          </p>
        </div>
        {user?.isAdmin && (
          <Link to="/leaderboards/new" className="btn-primary shrink-0">
            + Nueva liga
          </Link>
        )}
      </div>

      {isLoading ? (
        <div className="card py-16 text-center text-slate-500 text-sm">Cargando...</div>
      ) : !data || data.length === 0 ? (
        <div className="card py-16 text-center space-y-2">
          <p className="text-slate-400 text-base">Todavía no hay ligas.</p>
          {user?.isAdmin && <p className="text-slate-400 text-sm">Creá la primera con el botón de arriba.</p>}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {data.map((lb) => {
            const st = STATUS_META[lb.status] ?? STATUS_META.CLOSED
            return (
              <Link
                key={lb.id}
                to={`/leaderboards/${lb.id}`}
                className="card p-5 hover:border-brand-500/50 transition-colors group"
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-lg font-bold text-slate-100 group-hover:text-brand-400 transition-colors">
                    {lb.title}
                  </h2>
                  <span className={`text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border shrink-0 ${st.cls}`}>
                    {st.label}
                  </span>
                </div>
                {lb.description && <p className="text-sm text-slate-400 mt-1 line-clamp-2">{lb.description}</p>}
                <div className="flex items-center gap-2 mt-3 text-xs text-slate-500">
                  <span>
                    {fmtDate(lb.startDate)} → {fmtDate(lb.endDate)}
                  </span>
                  <span>·</span>
                  <span>{lb.participantCount ?? 0} jugadores</span>
                </div>
                {lb.testMode && <span className="inline-block mt-2 text-[10px] font-bold text-orange-400">🧪 Modo test</span>}
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
