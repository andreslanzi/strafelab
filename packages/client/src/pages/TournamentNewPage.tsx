import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import type { MatchFormat, TournamentFormat, TournamentType } from '@drxft/shared'

const FORMAT_OPTIONS: MatchFormat[] = ['BO1', 'BO3', 'BO5']

type FormErrors = Partial<Record<string, string>>

export function TournamentNewPage() {
  const { user } = useAuth()
  const navigate = useNavigate()

  const [submitted, setSubmitted] = useState(false)
  const [errors, setErrors] = useState<FormErrors>({})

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
    entryFee: 0,
    creatorPct: 10,
    championPct: 60,
    runnerUpPct: 20,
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
      ...(isPaid ? { coinsWinner: 0, coinsRunnerUp: 0 } : {}),
    }),
    onSuccess: (res) => navigate(`/tournaments/${res.data.id}`),
  })

  function validate(): FormErrors {
    const e: FormErrors = {}
    if (!form.name.trim()) e.name = 'El nombre del torneo es obligatorio.'
    if (form.maxPlayers < form.minPlayers) e.maxPlayers = `El máximo debe ser ≥ al mínimo (${form.minPlayers}).`
    if (isPaid) {
      if (form.entryFee < 1000 || form.entryFee > 50000)
        e.entryFee = 'El fee debe estar entre 1,000 y 50,000 coins.'
      if (pctSum !== 90)
        e.pcts = `Los porcentajes suman ${pctSum}% — deben sumar exactamente 90%.`
    }
    if (form.checkInMinutesBefore > 0 && !form.scheduledStartAt)
      e.scheduledStartAt = 'Definí una fecha de inicio para activar el check-in.'
    return e
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitted(true)
    const errs = validate()
    setErrors(errs)
    if (Object.keys(errs).length === 0) createMutation.mutate()
  }

  if (!user?.isAdmin && !user?.canOrganize) return <div className="text-slate-400">Acceso denegado.</div>

  function set(key: string, value: any) {
    setForm(f => ({ ...f, [key]: value }))
    if (submitted) setErrors(prev => ({ ...prev, [key]: undefined }))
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
  const isPaid = form.entryFee > 0
  const pctSum = form.creatorPct + form.championPct + form.runnerUpPct

  // Auto-complete the third percentage to reach exactly 90
  function handlePctChange(field: 'creatorPct' | 'championPct' | 'runnerUpPct', value: number) {
    const other1: Record<string, ['creatorPct' | 'championPct' | 'runnerUpPct', 'creatorPct' | 'championPct' | 'runnerUpPct']> = {
      creatorPct: ['championPct', 'runnerUpPct'],
      championPct: ['creatorPct', 'runnerUpPct'],
      runnerUpPct: ['creatorPct', 'championPct'],
    }
    const [f1, f2] = other1[field]
    const v1 = form[f1]
    const v2 = form[f2]
    // If only one of the two others is 0, auto-fill it
    const newSum = value + v1 + v2
    if (newSum > 90) return // don't allow exceeding 90
    if (v1 === 0 && v2 !== 0) {
      setForm(f => ({ ...f, [field]: value, [f1]: Math.max(0, 90 - value - v2) }))
    } else if (v2 === 0 && v1 !== 0) {
      setForm(f => ({ ...f, [field]: value, [f2]: Math.max(0, 90 - value - v1) }))
    } else {
      set(field, value)
    }
  }

  return (
    <div className="max-w-xl space-y-6">
      <h1 className="text-2xl font-bold">Crear Torneo</h1>

      <form
        onSubmit={handleSubmit}
        noValidate
        className="space-y-4"
      >
        <Field label="Nombre del torneo" error={errors.name}>
          <input
            className={`input ${errors.name ? 'border-red-500 focus:ring-red-500' : ''}`}
            value={form.name}
            onChange={e => set('name', e.target.value)}
            placeholder="Ej: DRxFT Open #1"
          />
        </Field>

        <Field label="Banner del torneo (URL)">
          <input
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
          <Field label={`Máx. ${playerLabel}`} error={errors.maxPlayers}>
            <input type="number"
              className={`input ${errors.maxPlayers ? 'border-red-500 focus:ring-red-500' : ''}`}
              value={form.maxPlayers} min={form.minPlayers}
              onChange={e => set('maxPlayers', +e.target.value)} />
          </Field>
        </div>

        {/* ── Fee de entrada ── */}
        <Field label="Fee de entrada (coins)" error={errors.entryFee}>
          <input
            type="number"
            className={`input ${errors.entryFee ? 'border-red-500 focus:ring-red-500' : ''}`}
            value={form.entryFee}
            min={0}
            max={50000}
            step={100}
            onChange={e => set('entryFee', +e.target.value)}
            placeholder="0 = torneo gratis"
          />
          <p className="text-xs text-slate-500 mt-1">
            {isPaid
              ? 'Los jugadores pagarán este fee al inscribirse. El prize pool se arma con los fondos recaudados.'
              : 'Torneo gratuito. Podés definir un prize pool fijo que se descontará de tu cuenta al crear el torneo.'}
          </p>
        </Field>

        {/* ── Prize pool fijo (torneo gratis) ── */}
        {!isPaid && (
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
        )}

        {/* ── Distribución del prize pool (torneo con fee) ── */}
        {isPaid && (
          <div className="space-y-3 rounded-xl border border-brand-500/30 bg-brand-500/5 p-4">
            <div className="flex items-center justify-between">
              <p className="font-semibold text-sm text-slate-200">Distribución del prize pool</p>
              <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${pctSum === 90 ? 'bg-green-500/20 text-green-400' : 'bg-red-500/20 text-red-400'}`}>
                {pctSum}/90%
              </span>
            </div>
            <p className="text-xs text-slate-500 -mt-1">
              La plataforma retiene siempre un <span className="text-slate-300 font-semibold">10%</span>. Distribuí el 90% restante entre los 3 destinos.
            </p>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="label text-xs">Organizador</label>
                <div className="relative">
                  <input type="number" className="input pr-7" value={form.creatorPct} min={0} max={90}
                    onChange={e => handlePctChange('creatorPct', +e.target.value)} />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-xs">%</span>
                </div>
              </div>
              <div className="space-y-1">
                <label className="label text-xs">Campeón</label>
                <div className="relative">
                  <input type="number" className="input pr-7" value={form.championPct} min={0} max={90}
                    onChange={e => handlePctChange('championPct', +e.target.value)} />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-xs">%</span>
                </div>
              </div>
              <div className="space-y-1">
                <label className="label text-xs">Subcampeón</label>
                <div className="relative">
                  <input type="number" className="input pr-7" value={form.runnerUpPct} min={0} max={90}
                    onChange={e => handlePctChange('runnerUpPct', +e.target.value)} />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-xs">%</span>
                </div>
              </div>
            </div>
            {/* Visual breakdown */}
            <div className="rounded-lg bg-slate-800/60 border border-slate-700 divide-y divide-slate-700 text-xs">
              {[
                { label: '🏆 Campeón', pct: form.championPct },
                { label: '🥈 Subcampeón', pct: form.runnerUpPct },
                { label: '🎯 Organizador', pct: form.creatorPct },
                { label: '⚙️ Plataforma', pct: 10, fixed: true },
              ].map(row => (
                <div key={row.label} className="flex justify-between items-center px-3 py-1.5">
                  <span className={row.fixed ? 'text-slate-500' : 'text-slate-300'}>{row.label}</span>
                  <span className={row.fixed ? 'text-slate-500' : 'font-semibold text-slate-200'}>{row.pct}%</span>
                </div>
              ))}
            </div>
            {errors.pcts && (
              <p className="text-xs text-red-400">{errors.pcts}</p>
            )}
            {!errors.pcts && pctSum !== 90 && (
              <p className="text-xs text-amber-400">Los porcentajes suman {pctSum}% — deben sumar exactamente 90%.</p>
            )}
          </div>
        )}

        <Field label="Fecha límite de inscripción (opcional)">
          <input
            type="datetime-local"
            className="input"
            value={form.registrationDeadline}
            onChange={e => set('registrationDeadline', e.target.value)}
          />
        </Field>

        <Field label="Fecha y hora de inicio (opcional)" error={errors.scheduledStartAt}>
          <input
            type="datetime-local"
            className={`input ${errors.scheduledStartAt ? 'border-red-500 focus:ring-red-500' : ''}`}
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
          <div className="flex items-start gap-2.5 px-4 py-3 rounded-lg border border-red-500/40 bg-red-500/10 text-red-400 text-sm">
            <svg className="w-4 h-4 shrink-0 mt-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
            <span>
              {(createMutation.error as any)?.response?.data?.error ?? 'Error al crear el torneo. Revisá los datos e intentá de nuevo.'}
            </span>
          </div>
        )}

        <button type="submit" disabled={createMutation.isPending} className="btn-primary w-full">
          {createMutation.isPending ? 'Creando...' : 'Crear Torneo'}
        </button>
      </form>
    </div>
  )
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <label className="label">{label}</label>
      {children}
      {error && (
        <p className="text-xs text-red-400 flex items-center gap-1 mt-0.5">
          <svg className="w-3 h-3 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
          </svg>
          {error}
        </p>
      )}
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
