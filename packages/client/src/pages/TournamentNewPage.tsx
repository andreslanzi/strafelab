import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import type { MatchFormat, TournamentFormat, TournamentType } from '@drxft/shared'

const FORMAT_OPTIONS: MatchFormat[] = ['BO1', 'BO3', 'BO5']

export function TournamentNewPage() {
  const { user } = useAuth()
  const navigate = useNavigate()

  const [form, setForm] = useState({
    name: '',
    format: 'DRAFT' as TournamentFormat,
    type: 'GROUP_STAGE' as TournamentType,
    minPlayers: 10,
    maxPlayers: 20,
    coinsWinner: 1000,
    coinsRunnerUp: 500,
    registrationDeadline: '',
    formatGroupStage: 'BO1' as MatchFormat,
    formatElimination: 'BO1' as MatchFormat,
    formatSemiFinal: 'BO3' as MatchFormat,
    formatFinal: 'BO3' as MatchFormat,
  })

  const createMutation = useMutation({
    mutationFn: () => api.post('/tournaments', form),
    onSuccess: (res) => navigate(`/tournaments/${res.data.id}`),
  })

  if (!user?.isAdmin) return <div className="text-slate-400">Acceso denegado.</div>

  function set(key: string, value: any) {
    setForm(f => ({ ...f, [key]: value }))
  }

  function handleFormatChange(newFormat: TournamentFormat) {
    setForm(f => ({
      ...f,
      format: newFormat,
      // Ajustar defaults de min/max según formato
      minPlayers: newFormat === 'PREMADE' ? 4 : 10,
      maxPlayers: newFormat === 'PREMADE' ? 8 : 20,
    }))
  }

  const isPremade = form.format === 'PREMADE'
  const playerLabel = isPremade ? 'equipos' : 'jugadores'

  return (
    <div className="max-w-xl space-y-6">
      <h1 className="text-2xl font-bold">Crear Torneo</h1>

      <form
        onSubmit={e => { e.preventDefault(); createMutation.mutate() }}
        className="space-y-4"
      >
        <Field label="Nombre del torneo">
          <input className="input" value={form.name} onChange={e => set('name', e.target.value)} required />
        </Field>

        <Field label="Formato del torneo">
          <select className="input" value={form.format} onChange={e => handleFormatChange(e.target.value as TournamentFormat)}>
            <option value="DRAFT">Draft (snake draft)</option>
            <option value="PREMADE">Premade (equipos armados)</option>
          </select>
        </Field>

        <Field label="Tipo de bracket">
          <select className="input" value={form.type} onChange={e => set('type', e.target.value as TournamentType)}>
            <option value="GROUP_STAGE">Fase de grupos + Playoff</option>
            <option value="DIRECT_ELIMINATION">Eliminación directa</option>
          </select>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label={`Mín. ${playerLabel}`}>
            <input type="number" className="input" value={form.minPlayers} min={2}
              onChange={e => set('minPlayers', +e.target.value)} />
          </Field>
          <Field label={`Máx. ${playerLabel}`}>
            <input type="number" className="input" value={form.maxPlayers} min={form.minPlayers}
              onChange={e => set('maxPlayers', +e.target.value)} />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Coins al campeón">
            <input type="number" className="input" value={form.coinsWinner} min={0}
              onChange={e => set('coinsWinner', +e.target.value)} />
          </Field>
          <Field label="Coins al subcampeón">
            <input type="number" className="input" value={form.coinsRunnerUp} min={0}
              onChange={e => set('coinsRunnerUp', +e.target.value)} />
          </Field>
        </div>

        <Field label="Fecha límite de inscripción (opcional)">
          <input
            type="datetime-local"
            className="input"
            value={form.registrationDeadline}
            onChange={e => set('registrationDeadline', e.target.value)}
          />
        </Field>

        {form.type === 'GROUP_STAGE' && (
          <Field label="Formato — Fase de grupos">
            <FormatSelect value={form.formatGroupStage} onChange={v => set('formatGroupStage', v)} />
          </Field>
        )}

        {form.type === 'DIRECT_ELIMINATION' && (
          <Field label="Formato — Rondas eliminatorias (previas a semis)">
            <FormatSelect value={form.formatElimination} onChange={v => set('formatElimination', v)} />
          </Field>
        )}

        <Field label="Formato — Semifinales">
          <FormatSelect value={form.formatSemiFinal} onChange={v => set('formatSemiFinal', v)} />
        </Field>

        <Field label="Formato — Final">
          <FormatSelect value={form.formatFinal} onChange={v => set('formatFinal', v)} />
        </Field>

        {createMutation.isError && (
          <p className="text-red-400 text-sm">Error al crear el torneo.</p>
        )}

        <button type="submit" disabled={createMutation.isPending} className="btn-primary w-full">
          {createMutation.isPending ? 'Creando...' : 'Crear Torneo'}
        </button>
      </form>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <label className="label">{label}</label>
      {children}
    </div>
  )
}

function FormatSelect({ value, onChange }: { value: MatchFormat; onChange: (v: MatchFormat) => void }) {
  return (
    <select className="input" value={value} onChange={e => onChange(e.target.value as MatchFormat)}>
      {FORMAT_OPTIONS.map(f => <option key={f} value={f}>{f}</option>)}
    </select>
  )
}
