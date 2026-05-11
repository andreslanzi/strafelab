import { useState } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { DraftState, TournamentRegistration } from '@drxft/shared'

interface Props {
  tournamentId: string
  hasCheckIn?: boolean
  onStarted: (state: DraftState) => void
}

export function DraftStartModal({ tournamentId, hasCheckIn = false, onStarted }: Props) {
  const [numTeams, setNumTeams] = useState(4)
  const [captainIds, setCaptainIds] = useState<string[]>([])

  const { data: registrations = [] } = useQuery<TournamentRegistration[]>({
    queryKey: ['registrations', tournamentId],
    queryFn: () => api.get(`/tournaments/${tournamentId}/registrations`).then(r => r.data),
  })

  // If the tournament uses check-in, only eligible players are those who actually checked in.
  const confirmed = registrations.filter(r =>
    r.status === 'CONFIRMED' && (!hasCheckIn || r.checkedIn)
  )

  const startMutation = useMutation({
    mutationFn: () => api.post(`/tournaments/${tournamentId}/draft/start`, { numTeams, captainIds }),
    onSuccess: (res) => onStarted(res.data),
  })

  function toggleCaptain(userId: string) {
    setCaptainIds(ids =>
      ids.includes(userId)
        ? ids.filter(id => id !== userId)
        : ids.length < numTeams
          ? [...ids, userId]
          : ids
    )
  }

  return (
    <div className="card border-brand-700 space-y-4">
      <h2 className="font-semibold text-brand-400">Configurar Draft</h2>

      <div className="flex items-center gap-4">
        <label className="label">Número de equipos:</label>
        <input
          type="number"
          className="input w-24"
          value={numTeams}
          min={2}
          max={Math.floor(confirmed.length / 5)}
          onChange={e => {
            setNumTeams(+e.target.value)
            setCaptainIds([])
          }}
        />
      </div>

      <div>
        <p className="label mb-2">
          Seleccioná {numTeams} capitanes ({captainIds.length}/{numTeams}):
        </p>
        <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto">
          {confirmed.map(r => {
            const isCaptain = captainIds.includes(r.user.id)
            return (
              <button
                key={r.user.id}
                onClick={() => toggleCaptain(r.user.id)}
                className={`flex items-center gap-2 p-2 rounded-lg border text-left transition-colors
                  ${isCaptain ? 'border-brand-500 bg-brand-950' : 'border-slate-700 hover:border-slate-600'}`}
              >
                {r.user.steamAvatar && (
                  <img src={r.user.steamAvatar} alt={r.user.steamUsername} className="w-6 h-6 rounded-full" />
                )}
                <span className="text-sm text-slate-200 truncate">{r.user.steamUsername}</span>
                {isCaptain && (
                  <span className="ml-auto text-xs text-brand-400 font-bold">C{captainIds.indexOf(r.user.id) + 1}</span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      <button
        onClick={() => startMutation.mutate()}
        disabled={captainIds.length !== numTeams || startMutation.isPending}
        className="btn-primary w-full"
      >
        {startMutation.isPending ? 'Iniciando...' : 'Iniciar Draft'}
      </button>

      {startMutation.isError && (
        <p className="text-red-400 text-sm">Error al iniciar el draft.</p>
      )}
    </div>
  )
}
