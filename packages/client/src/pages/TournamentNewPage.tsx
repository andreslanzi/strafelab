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
    bannerImageUrl: '',
    description: '',
    rules: '',
    trophyImageUrl: '',
    format: 'DRAFT' as TournamentFormat,
    type: 'GROUP_STAGE' as TournamentType,
    minPlayers: 10,
    maxPlayers: 20,
    coinsWinner: 1000,
    coinsRunnerUp: 500,
    registrationDeadline: '',
    scheduledStartAt: '',
    checkInMinutesBefore: 0,
    formatGroupStage: 'BO1' as MatchFormat,
    formatElimination: 'BO1' as MatchFormat,
    formatSemiFinal: 'BO3' as MatchFormat,
    formatFinal: 'BO3' as MatchFormat,
    swissWinsToAdvance: 3,
    swissLossesToEliminate: 3,
    swissFormatRegular: 'BO1' as MatchFormat,
    swissFormatDeciding: 'BO3' as MatchFormat,
  })

  // datetime-local gives "YYYY-MM-DDTHH:mm" with no timezone.
  // new Date(str) on the client interprets it as LOCAL time → .toISOString() converts to UTC correctly.
  const toISO = (s: string) => s ? new Date(s).toISOString() : s

  const createMutation = useMutation({
    mutationFn: () => api.post('/tournaments', {
      ...form,
      registrationDeadline: toISO(form.registrationDeadline),
      scheduledStartAt: toISO(form.scheduledStartAt),
    }),
    onSuccess: (res) => navigate(`/tournaments/${res.data.id}`),
  })

  if (!user?.isAdmin && !user?.canOrganize) return <div className="text-slate-400">Acceso denegado.</div>

  function set(key: string, value: any) {
    setForm(f => ({ ...f, [key]: value }))
  }

  function handleFormatChange(newFormat: TournamentFormat) {
    setForm(f => ({
      ...f,
      format: newFormat,
      minPlayers: newFormat === 'PREMADE' ? 4 : newFormat === 'SOLO' ? 2 : 10,
      maxPlayers: newFormat === 'PREMADE' ? 8 : newFormat === 'SOLO' ? 16 : 20,
      type: newFormat === 'SOLO' ? 'DIRECT_ELIMINATION' : f.type,
    }))
  }

  function handleTypeChange(newType: TournamentType) {
    setForm(f => ({
      ...f,
      type: newType,
      minPlayers: newType === 'SWISS' ? 8 : f.minPlayers,
      maxPlayers: newType === 'SWISS' ? 16 : f.maxPlayers,
    }))
  }

  const isSwiss = form.type === 'SWISS'
  const isPremade = form.format === 'PREMADE'
  const isSolo = form.format === 'SOLO'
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

        <Field label="Banner del torneo (URL)">
          <input
            type="url"
            className="input"
            placeholder="https://... imagen ancha para el encabezado"
            value={form.bannerImageUrl}
            onChange={e => set('bannerImageUrl', e.target.value)}
          />
          {form.bannerImageUrl && (
            <div className="mt-2">
              <img
                src={form.bannerImageUrl}
                alt="Preview banner"
                className="w-full h-28 object-cover rounded-lg border border-slate-700"
                onError={e => { (e.target as HTMLImageElement).style.display = 'none' }}
              />
              <span className="text-xs text-slate-500 mt-1 block">Preview del banner</span>
            </div>
          )}
        </Field>

        <Field label="Descripción del torneo">
          <textarea
            className="input resize-none"
            rows={3}
            placeholder="Describí el torneo: contexto, objetivo, nivel de juego esperado..."
            value={form.description}
            onChange={e => set('description', e.target.value)}
          />
        </Field>

        <Field label="Reglas">
          <textarea
            className="input resize-none"
            rows={6}
            placeholder={"1. Los mapas se jugarán en el hub oficial.\n2. Se deben respetar los horarios asignados.\n3. ..."}
            value={form.rules}
            onChange={e => set('rules', e.target.value)}
          />
          <p className="text-xs text-slate-500 mt-1">Podés usar saltos de línea para separar las reglas.</p>
        </Field>

        <Field label="Imagen del trofeo (URL)">
          <input
            type="url"
            className="input"
            placeholder="https://... (.png, .jpg, .webp)"
            value={form.trophyImageUrl}
            onChange={e => set('trophyImageUrl', e.target.value)}
          />
          {form.trophyImageUrl && (
            <div className="mt-2 flex items-center gap-3">
              <img
                src={form.trophyImageUrl}
                alt="Preview trofeo"
                className="w-16 h-16 object-contain rounded-lg border border-slate-700 bg-slate-800 p-1"
                onError={e => { (e.target as HTMLImageElement).style.display = 'none' }}
              />
              <span className="text-xs text-slate-500">Preview del trofeo</span>
            </div>
          )}
        </Field>

        {/* 1. Formato del torneo */}
        <Field label="Formato del torneo">
          <select className="input" value={form.format} onChange={e => handleFormatChange(e.target.value as TournamentFormat)}>
            <option value="DRAFT">Draft (snake draft)</option>
            <option value="PREMADE">Premade (equipos armados)</option>
            <option value="SOLO">1v1 Solo (eliminación directa)</option>
          </select>
        </Field>

        {/* 2. Tipo de bracket — locked for SOLO */}
        {isSolo ? (
          <Field label="Tipo de bracket">
            <p className="input bg-slate-100 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400 cursor-default">Eliminación directa (fijo)</p>
          </Field>
        ) : (
          <Field label="Tipo de bracket">
            <select className="input" value={form.type} onChange={e => handleTypeChange(e.target.value as TournamentType)}>
              <option value="GROUP_STAGE">Fase de grupos + Playoff</option>
              <option value="DIRECT_ELIMINATION">Eliminación directa</option>
              <option value="SWISS">Swiss System (formato CS2 Major)</option>
            </select>
          </Field>
        )}

        {isSwiss && (
          <div className="card border-brand-500/30 bg-brand-500/5 text-sm space-y-1">
            <p className="font-semibold text-brand-400">Swiss System</p>
            <p className="text-gray-500 dark:text-slate-400 text-xs">
              Equipos con el mismo récord W:L se enfrentan cada ronda. Llegás a N victorias = avanzás, N derrotas = eliminado.
              Ideal para 8–16 equipos.
            </p>
          </div>
        )}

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

        <Field label="Fecha y hora de inicio (opcional)">
          <input
            type="datetime-local"
            className="input"
            value={form.scheduledStartAt}
            onChange={e => set('scheduledStartAt', e.target.value)}
          />
          <p className="text-xs text-slate-500 mt-1">Necesario para habilitar el check-in automático.</p>
        </Field>

        <Field label="Check-in">
          <select
            className="input"
            value={form.checkInMinutesBefore}
            onChange={e => set('checkInMinutesBefore', +e.target.value)}
          >
            <option value={0}>Sin check-in</option>
            <option value={30}>30 minutos antes</option>
            <option value={60}>60 minutos antes</option>
            <option value={90}>90 minutos antes</option>
            <option value={120}>120 minutos antes</option>
          </select>
          {form.checkInMinutesBefore > 0 && form.scheduledStartAt && (
            <p className="text-xs text-yellow-400 mt-1">
              ⏰ Check-in abre el {new Date(new Date(form.scheduledStartAt).getTime() - form.checkInMinutesBefore * 60000).toLocaleString('es-AR')}
            </p>
          )}
          {form.checkInMinutesBefore > 0 && !form.scheduledStartAt && (
            <p className="text-xs text-red-400 mt-1">⚠ Definí una fecha de inicio para activar el check-in.</p>
          )}
        </Field>

        {/* Swiss-specific settings */}
        {isSwiss && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Victorias para avanzar">
                <input type="number" className="input" value={form.swissWinsToAdvance} min={1} max={5}
                  onChange={e => set('swissWinsToAdvance', +e.target.value)} />
              </Field>
              <Field label="Derrotas para eliminar">
                <input type="number" className="input" value={form.swissLossesToEliminate} min={1} max={5}
                  onChange={e => set('swissLossesToEliminate', +e.target.value)} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Formato partidos normales">
                <FormatSelect value={form.swissFormatRegular} onChange={v => set('swissFormatRegular', v)} />
              </Field>
              <Field label="Formato partidos decisivos">
                <FormatSelect value={form.swissFormatDeciding} onChange={v => set('swissFormatDeciding', v)} />
              </Field>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-500 -mt-1">
              Un partido es <strong>decisivo</strong> cuando gana o elimina a alguno de los dos equipos.
            </p>

            {/* Playoff formats */}
            <div className="border-t border-slate-700/50 pt-3 space-y-3">
              <p className="text-sm font-semibold text-slate-300">Playoffs (tras el Swiss)</p>
              <p className="text-xs text-slate-500 -mt-1">Los clasificados juegan eliminación directa al finalizar la fase Swiss.</p>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Formato — Eliminatorias / Semis">
                  <FormatSelect value={form.formatSemiFinal} onChange={v => set('formatSemiFinal', v)} />
                </Field>
                <Field label="Formato — Final">
                  <FormatSelect value={form.formatFinal} onChange={v => set('formatFinal', v)} />
                </Field>
              </div>
            </div>
          </>
        )}

        {/* Non-Swiss match format settings */}
        {!isSwiss && (
          <>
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
          </>
        )}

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
