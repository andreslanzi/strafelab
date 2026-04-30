import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import type { MatchFormat, TournamentFormat, TournamentType } from '@drxft/shared'

const FORMAT_OPTIONS: MatchFormat[] = ['BO1', 'BO3', 'BO5']

type FormErrors = Partial<Record<string, string>>

// Map each error key → the element id to scroll to
const ERROR_SCROLL_MAP: Record<string, string> = {
  name:             'field-name',
  maxPlayers:       'field-maxPlayers',
  entryFee:         'field-entryFee',
  pcts:             'field-pcts',
  scheduledStartAt: 'field-scheduledStartAt',
}

export function TournamentNewPage() {
  const { user } = useAuth()
  const navigate = useNavigate()

  const [submitted, setSubmitted] = useState(false)
  const [errors, setErrors]       = useState<FormErrors>({})

  const [form, setForm] = useState({
    name:                  '',
    bannerImageUrl:        '',
    description:           '',
    rules:                 '',
    trophyImageUrl:        '',
    format:                'DRAFT' as TournamentFormat,
    type:                  'GROUP_STAGE' as TournamentType,
    minPlayers:            10,
    maxPlayers:            20,
    coinsWinner:           1000,
    coinsRunnerUp:         500,
    entryFee:              0,
    creatorPct:            10,
    championPct:           60,
    runnerUpPct:           20,
    registrationDeadline:  '',
    scheduledStartAt:      '',
    checkInMinutesBefore:  0,
    formatGroupStage:      'BO1' as MatchFormat,
    formatElimination:     'BO1' as MatchFormat,
    formatSemiFinal:       'BO3' as MatchFormat,
    formatFinal:           'BO3' as MatchFormat,
    swissWinsToAdvance:    3,
    swissLossesToEliminate: 3,
    swissFormatRegular:    'BO1' as MatchFormat,
    swissFormatDeciding:   'BO3' as MatchFormat,
  })

  const toISO = (s: string) => s ? new Date(s).toISOString() : s

  // ── Derived state ────────────────────────────────────────────────────────
  const isSwiss   = form.type   === 'SWISS'
  const isPremade = form.format === 'PREMADE'
  const isSolo    = form.format === 'SOLO'
  const playerLabel = isPremade ? 'equipos' : 'jugadores'
  const isPaid    = form.entryFee > 0
  const pctSum    = form.creatorPct + form.championPct + form.runnerUpPct

  // ── Mutation ─────────────────────────────────────────────────────────────
  const createMutation = useMutation({
    mutationFn: () => api.post('/tournaments', {
      ...form,
      registrationDeadline: toISO(form.registrationDeadline),
      scheduledStartAt:     toISO(form.scheduledStartAt),
      ...(isPaid ? { coinsWinner: 0, coinsRunnerUp: 0 } : {}),
    }),
    onSuccess: (res) => navigate(`/tournaments/${res.data.id}`),
  })

  // ── Helpers ──────────────────────────────────────────────────────────────
  function set(key: string, value: any) {
    setForm(f => ({ ...f, [key]: value }))
    if (submitted) setErrors(prev => ({ ...prev, [key]: undefined }))
  }

  function handleFormatChange(newFormat: TournamentFormat) {
    setForm(f => ({
      ...f,
      format:     newFormat,
      minPlayers: newFormat === 'PREMADE' ? 4 : newFormat === 'SOLO' ? 2 : 10,
      maxPlayers: newFormat === 'PREMADE' ? 8 : newFormat === 'SOLO' ? 16 : 20,
      type:       newFormat === 'SOLO' ? 'DIRECT_ELIMINATION' : f.type,
    }))
  }

  function handleTypeChange(newType: TournamentType) {
    setForm(f => ({
      ...f,
      type:       newType,
      minPlayers: newType === 'SWISS' ? 8  : f.minPlayers,
      maxPlayers: newType === 'SWISS' ? 16 : f.maxPlayers,
    }))
  }

  function handlePctChange(field: 'creatorPct' | 'championPct' | 'runnerUpPct', value: number) {
    const siblings: Record<string, ['creatorPct' | 'championPct' | 'runnerUpPct', 'creatorPct' | 'championPct' | 'runnerUpPct']> = {
      creatorPct:  ['championPct', 'runnerUpPct'],
      championPct: ['creatorPct',  'runnerUpPct'],
      runnerUpPct: ['creatorPct',  'championPct'],
    }
    const [f1, f2] = siblings[field]
    const v1 = form[f1], v2 = form[f2]
    if (value + v1 + v2 > 90) return
    if (v1 === 0 && v2 !== 0)      setForm(f => ({ ...f, [field]: value, [f1]: Math.max(0, 90 - value - v2) }))
    else if (v2 === 0 && v1 !== 0) setForm(f => ({ ...f, [field]: value, [f2]: Math.max(0, 90 - value - v1) }))
    else                           set(field, value)
    if (submitted) setErrors(prev => ({ ...prev, pcts: undefined }))
  }

  // ── Validation ───────────────────────────────────────────────────────────
  function validate(): FormErrors {
    const e: FormErrors = {}
    if (!form.name.trim())                                              e.name = 'El nombre es obligatorio.'
    if (form.maxPlayers < form.minPlayers)                             e.maxPlayers = `Debe ser ≥ al mínimo (${form.minPlayers}).`
    if (isPaid && (form.entryFee < 1000 || form.entryFee > 50000))    e.entryFee = 'El fee debe estar entre 1,000 y 50,000 coins.'
    if (isPaid && pctSum !== 90)                                       e.pcts = `Los % suman ${pctSum} — deben sumar 90.`
    if (form.checkInMinutesBefore > 0 && !form.scheduledStartAt)      e.scheduledStartAt = 'Definí una fecha de inicio para activar el check-in.'
    return e
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitted(true)
    const errs = validate()
    setErrors(errs)
    if (Object.keys(errs).length > 0) {
      // Scroll to the first error field
      const firstKey = Object.keys(errs)[0]
      const targetId = ERROR_SCROLL_MAP[firstKey]
      if (targetId) {
        const el = document.getElementById(targetId)
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' })
          const input = el.querySelector('input,select,textarea') as HTMLElement | null
          input?.focus()
        }
      }
      return
    }
    createMutation.mutate()
  }

  if (!user?.isAdmin && !user?.canOrganize) return <div className="text-slate-400">Acceso denegado.</div>

  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-2xl font-bold">Crear Torneo</h1>

      <form onSubmit={handleSubmit} noValidate className="space-y-5">

        {/* ── Nombre — full width, siempre visible primero ── */}
        <Field id="field-name" label="Nombre del torneo" error={errors.name} required>
          <input
            className={`input ${errors.name ? 'border-red-500 focus:ring-red-500' : ''}`}
            value={form.name}
            onChange={e => set('name', e.target.value)}
            placeholder="Ej: DRxFT Open #1"
          />
        </Field>

        {/* ── Dos columnas: izq = config esencial / der = opcional ── */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5 items-start">

          {/* ════ COLUMNA IZQUIERDA — obligatorio / jerarquía ════ */}
          <div className="space-y-4">
            <SectionLabel>Estructura del torneo</SectionLabel>

            <Field label="Formato">
              <select className="input" value={form.format} onChange={e => handleFormatChange(e.target.value as TournamentFormat)}>
                <option value="DRAFT">Draft (snake draft)</option>
                <option value="PREMADE">Premade (equipos armados)</option>
                <option value="SOLO">1v1 Solo</option>
              </select>
            </Field>

            <Field label="Tipo de bracket">
              {isSolo
                ? <p className="input bg-slate-800/50 text-slate-500 cursor-default">Eliminación directa (fijo)</p>
                : <select className="input" value={form.type} onChange={e => handleTypeChange(e.target.value as TournamentType)}>
                    <option value="GROUP_STAGE">Fase de grupos + Playoff</option>
                    <option value="DIRECT_ELIMINATION">Eliminación directa</option>
                    <option value="SWISS">Swiss System</option>
                  </select>
              }
            </Field>

            {isSwiss && (
              <p className="text-xs text-slate-500 bg-slate-800/40 rounded-lg px-3 py-2 border border-slate-700/60">
                Equipos con igual récord W:L se enfrentan cada ronda. N victorias = avanzás, N derrotas = eliminado.
              </p>
            )}

            <div className="grid grid-cols-2 gap-3">
              <Field label={`Mín. ${playerLabel}`}>
                <input type="number" className="input" value={form.minPlayers} min={2}
                  onChange={e => set('minPlayers', +e.target.value)} />
              </Field>
              <Field id="field-maxPlayers" label={`Máx. ${playerLabel}`} error={errors.maxPlayers}>
                <input type="number"
                  className={`input ${errors.maxPlayers ? 'border-red-500 focus:ring-red-500' : ''}`}
                  value={form.maxPlayers} min={form.minPlayers}
                  onChange={e => set('maxPlayers', +e.target.value)} />
              </Field>
            </div>

            <SectionLabel>Prize pool</SectionLabel>

            <Field id="field-entryFee" label="Fee de entrada (coins)" error={errors.entryFee}>
              <input
                type="number"
                className={`input ${errors.entryFee ? 'border-red-500 focus:ring-red-500' : ''}`}
                value={form.entryFee} min={0} max={50000} step={100}
                onChange={e => set('entryFee', +e.target.value)}
                placeholder="0 = torneo gratis"
              />
              <p className="text-xs text-slate-500 mt-1">
                {isPaid ? 'Prize pool dinámico — crece con cada inscripción.' : 'Gratis. Podés definir un prize pool fijo abajo.'}
              </p>
            </Field>

            {!isPaid && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="🏆 Campeón">
                  <input type="number" className="input" value={form.coinsWinner} min={0}
                    onChange={e => set('coinsWinner', +e.target.value)} />
                </Field>
                <Field label="🥈 Subcampeón">
                  <input type="number" className="input" value={form.coinsRunnerUp} min={0}
                    onChange={e => set('coinsRunnerUp', +e.target.value)} />
                </Field>
              </div>
            )}

            {isPaid && (
              <div id="field-pcts" className={`space-y-3 rounded-xl border p-3 ${errors.pcts ? 'border-red-500/50 bg-red-500/5' : 'border-brand-500/30 bg-brand-500/5'}`}>
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-300">Distribución del prize pool</p>
                  <span className={`text-xs font-bold px-1.5 py-0.5 rounded-full ${pctSum === 90 ? 'bg-green-500/20 text-green-400' : 'bg-amber-500/20 text-amber-400'}`}>
                    {pctSum}/90%
                  </span>
                </div>
                <p className="text-xs text-slate-500">Plataforma retiene siempre el <strong className="text-slate-400">10%</strong>. Distribuí el 90% restante.</p>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    { key: 'creatorPct' as const,  label: 'Organizador' },
                    { key: 'championPct' as const, label: '🏆 Campeón' },
                    { key: 'runnerUpPct' as const, label: '🥈 Subcampeón' },
                  ]).map(({ key, label }) => (
                    <div key={key} className="space-y-1">
                      <label className="label text-xs">{label}</label>
                      <div className="relative">
                        <input type="number" className="input pr-6 text-sm" value={form[key]} min={0} max={90}
                          onChange={e => handlePctChange(key, +e.target.value)} />
                        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 text-xs">%</span>
                      </div>
                    </div>
                  ))}
                </div>
                {errors.pcts
                  ? <p className="text-xs text-red-400 flex items-center gap-1"><ErrIcon />{errors.pcts}</p>
                  : pctSum !== 90 && <p className="text-xs text-amber-400">Faltan {90 - pctSum}% por asignar.</p>
                }
              </div>
            )}
          </div>

          {/* ════ COLUMNA DERECHA — opcional ════ */}
          <div className="space-y-4">
            <SectionLabel>Información del torneo <span className="font-normal text-slate-600">(opcional)</span></SectionLabel>

            {/* Banner + trofeo en una fila */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="label">Banner (URL)</label>
                <input className="input text-sm" placeholder="https://..." value={form.bannerImageUrl}
                  onChange={e => set('bannerImageUrl', e.target.value)} />
                {form.bannerImageUrl && (
                  <img src={form.bannerImageUrl} alt="banner" className="w-full h-16 object-cover rounded-lg border border-slate-700 mt-1"
                    onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
                )}
              </div>
              <div className="space-y-1">
                <label className="label">Trofeo (URL)</label>
                <input className="input text-sm" placeholder="https://..." value={form.trophyImageUrl}
                  onChange={e => set('trophyImageUrl', e.target.value)} />
                {form.trophyImageUrl && (
                  <img src={form.trophyImageUrl} alt="trofeo"
                    className="w-12 h-12 object-contain rounded-lg border border-slate-700 bg-slate-800 p-1 mt-1"
                    onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
                )}
              </div>
            </div>

            <Field label="Descripción">
              <textarea className="input resize-none text-sm" rows={2}
                placeholder="Contexto, nivel esperado, objetivo..."
                value={form.description} onChange={e => set('description', e.target.value)} />
            </Field>

            <Field label="Reglas">
              <textarea className="input resize-none text-sm" rows={4}
                placeholder={"1. Los mapas se jugarán en el hub oficial.\n2. Respetar los horarios asignados."}
                value={form.rules} onChange={e => set('rules', e.target.value)} />
            </Field>

            <SectionLabel>Fechas <span className="font-normal text-slate-600">(opcional)</span></SectionLabel>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Cierre inscripción">
                <input type="datetime-local" className="input text-sm" value={form.registrationDeadline}
                  onChange={e => set('registrationDeadline', e.target.value)} />
              </Field>
              <Field id="field-scheduledStartAt" label="Inicio programado" error={errors.scheduledStartAt}>
                <input type="datetime-local"
                  className={`input text-sm ${errors.scheduledStartAt ? 'border-red-500 focus:ring-red-500' : ''}`}
                  value={form.scheduledStartAt}
                  onChange={e => set('scheduledStartAt', e.target.value)} />
              </Field>
            </div>

            <Field label="Check-in">
              <select className="input text-sm" value={form.checkInMinutesBefore}
                onChange={e => set('checkInMinutesBefore', +e.target.value)}>
                <option value={0}>Sin check-in</option>
                <option value={30}>30 min antes</option>
                <option value={60}>60 min antes</option>
                <option value={90}>90 min antes</option>
                <option value={120}>120 min antes</option>
              </select>
              {form.checkInMinutesBefore > 0 && form.scheduledStartAt && (
                <p className="text-xs text-yellow-400 mt-1">
                  ⏰ Abre el {new Date(new Date(form.scheduledStartAt).getTime() - form.checkInMinutesBefore * 60000).toLocaleString('es-AR')}
                </p>
              )}
            </Field>
          </div>
        </div>

        {/* ── Formatos de partido — full width ── */}
        <div className="border-t border-slate-700/50 pt-4 space-y-4">
          <SectionLabel>Formatos de partido</SectionLabel>

          {isSwiss ? (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <Field label="Victorias para avanzar">
                  <input type="number" className="input" value={form.swissWinsToAdvance} min={1} max={5}
                    onChange={e => set('swissWinsToAdvance', +e.target.value)} />
                </Field>
                <Field label="Derrotas para eliminar">
                  <input type="number" className="input" value={form.swissLossesToEliminate} min={1} max={5}
                    onChange={e => set('swissLossesToEliminate', +e.target.value)} />
                </Field>
                <Field label="Partidos normales">
                  <FormatSelect value={form.swissFormatRegular} onChange={v => set('swissFormatRegular', v)} />
                </Field>
                <Field label="Partidos decisivos">
                  <FormatSelect value={form.swissFormatDeciding} onChange={v => set('swissFormatDeciding', v)} />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Playoffs — Semis">
                  <FormatSelect value={form.formatSemiFinal} onChange={v => set('formatSemiFinal', v)} />
                </Field>
                <Field label="Playoffs — Final">
                  <FormatSelect value={form.formatFinal} onChange={v => set('formatFinal', v)} />
                </Field>
              </div>
            </>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {form.type === 'GROUP_STAGE' && (
                <Field label="Fase de grupos">
                  <FormatSelect value={form.formatGroupStage} onChange={v => set('formatGroupStage', v)} />
                </Field>
              )}
              {form.type === 'DIRECT_ELIMINATION' && (
                <Field label="Rondas elim.">
                  <FormatSelect value={form.formatElimination} onChange={v => set('formatElimination', v)} />
                </Field>
              )}
              <Field label="Semifinales">
                <FormatSelect value={form.formatSemiFinal} onChange={v => set('formatSemiFinal', v)} />
              </Field>
              <Field label="Final">
                <FormatSelect value={form.formatFinal} onChange={v => set('formatFinal', v)} />
              </Field>
            </div>
          )}
        </div>

        {/* ── Error de servidor ── */}
        {createMutation.isError && (
          <div className="flex items-start gap-2.5 px-4 py-3 rounded-lg border border-red-500/40 bg-red-500/10 text-red-400 text-sm">
            <ErrIcon className="w-4 h-4 mt-0.5 shrink-0" />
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

// ── Sub-components ────────────────────────────────────────────────────────────

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{children}</p>
}

function Field({
  id, label, error, required, children,
}: {
  id?: string
  label: string
  error?: string
  required?: boolean
  children: React.ReactNode
}) {
  return (
    <div id={id} className="space-y-1">
      <label className="label flex items-center gap-1">
        {label}
        {required && <span className="text-red-400 text-xs">*</span>}
      </label>
      {children}
      {error && (
        <p className="text-xs text-red-400 flex items-center gap-1 mt-0.5">
          <ErrIcon />{error}
        </p>
      )}
    </div>
  )
}

function ErrIcon({ className = 'w-3 h-3 shrink-0' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
    </svg>
  )
}

function FormatSelect({ value, onChange }: { value: MatchFormat; onChange: (v: MatchFormat) => void }) {
  return (
    <select className="input" value={value} onChange={e => onChange(e.target.value as MatchFormat)}>
      {FORMAT_OPTIONS.map(f => <option key={f} value={f}>{f}</option>)}
    </select>
  )
}
