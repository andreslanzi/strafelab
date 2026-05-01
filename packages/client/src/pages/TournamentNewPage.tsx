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

// Safe string → int conversion (empty string → 0)
const num = (v: string | number): number =>
  typeof v === 'number' ? v : (parseInt(String(v), 10) || 0)

export function TournamentNewPage() {
  const { user } = useAuth()
  const navigate = useNavigate()

  const [submitted, setSubmitted] = useState(false)
  const [errors, setErrors]       = useState<FormErrors>({})

  // Numeric fields stored as strings so the input never force-resets to "0"
  const [form, setForm] = useState({
    name:                   '',
    bannerImageUrl:         '',
    description:            '',
    rules:                  '',
    trophyImageUrl:         '',
    format:                 'DRAFT' as TournamentFormat,
    type:                   'GROUP_STAGE' as TournamentType,
    minPlayers:             '10',
    maxPlayers:             '20',
    coinsWinner:            '1000',
    coinsRunnerUp:          '500',
    entryFee:               '0',
    creatorPct:             '10',
    championPct:            '60',
    runnerUpPct:            '20',
    registrationDeadline:   '',
    scheduledStartAt:       '',
    checkInMinutesBefore:   0,       // select → stays number
    formatGroupStage:       'BO1' as MatchFormat,
    formatElimination:      'BO1' as MatchFormat,
    formatSemiFinal:        'BO3' as MatchFormat,
    formatFinal:            'BO3' as MatchFormat,
    swissWinsToAdvance:     '3',
    swissLossesToEliminate: '3',
    swissFormatRegular:     'BO1' as MatchFormat,
    swissFormatDeciding:    'BO3' as MatchFormat,
  })

  const toISO = (s: string) => s ? new Date(s).toISOString() : s

  // ── Derived state ─────────────────────────────────────────────────────────
  const isSwiss     = form.type   === 'SWISS'
  const isPremade   = form.format === 'PREMADE'
  const isSolo      = form.format === 'SOLO'
  const playerLabel = isPremade ? 'equipos' : 'jugadores'
  const isPaid      = num(form.entryFee) > 0
  const pctSum      = num(form.creatorPct) + num(form.championPct) + num(form.runnerUpPct)

  // ── Mutation ──────────────────────────────────────────────────────────────
  const createMutation = useMutation({
    mutationFn: () => api.post('/tournaments', {
      ...form,
      // Convert string fields back to numbers for the API
      minPlayers:             num(form.minPlayers),
      maxPlayers:             num(form.maxPlayers),
      coinsWinner:            isPaid ? 0 : num(form.coinsWinner),
      coinsRunnerUp:          isPaid ? 0 : num(form.coinsRunnerUp),
      entryFee:               num(form.entryFee),
      creatorPct:             num(form.creatorPct),
      championPct:            num(form.championPct),
      runnerUpPct:            num(form.runnerUpPct),
      swissWinsToAdvance:     num(form.swissWinsToAdvance),
      swissLossesToEliminate: num(form.swissLossesToEliminate),
      registrationDeadline:   toISO(form.registrationDeadline),
      scheduledStartAt:       toISO(form.scheduledStartAt),
    }),
    onSuccess: (res) => navigate(`/tournaments/${res.data.id}`),
  })

  // ── Helpers ───────────────────────────────────────────────────────────────
  function set(key: string, value: any) {
    setForm(f => ({ ...f, [key]: value }))
    if (submitted) setErrors(prev => ({ ...prev, [key]: undefined }))
  }

  function handleFormatChange(newFormat: TournamentFormat) {
    setForm(f => ({
      ...f,
      format:     newFormat,
      minPlayers: newFormat === 'PREMADE' ? '4' : newFormat === 'SOLO' ? '2' : '10',
      maxPlayers: newFormat === 'PREMADE' ? '8' : newFormat === 'SOLO' ? '16' : '20',
      type:       newFormat === 'SOLO' ? 'DIRECT_ELIMINATION' : f.type,
    }))
  }

  function handleTypeChange(newType: TournamentType) {
    setForm(f => ({
      ...f,
      type:       newType,
      minPlayers: newType === 'SWISS' ? '8'  : f.minPlayers,
      maxPlayers: newType === 'SWISS' ? '16' : f.maxPlayers,
    }))
  }

  function handlePctChange(field: 'creatorPct' | 'championPct' | 'runnerUpPct', rawValue: string) {
    const value = num(rawValue)
    const siblings = {
      creatorPct:  ['championPct', 'runnerUpPct'],
      championPct: ['creatorPct',  'runnerUpPct'],
      runnerUpPct: ['creatorPct',  'championPct'],
    } as const
    const [f1, f2] = siblings[field]
    const v1 = num(form[f1])
    const v2 = num(form[f2])
    if (value + v1 + v2 > 90) return
    // Auto-fill the 0 sibling when the other already has a value
    if (rawValue !== '' && v1 === 0 && v2 !== 0) {
      setForm(f => ({ ...f, [field]: rawValue, [f1]: String(Math.max(0, 90 - value - v2)) }))
    } else if (rawValue !== '' && v2 === 0 && v1 !== 0) {
      setForm(f => ({ ...f, [field]: rawValue, [f2]: String(Math.max(0, 90 - value - v1)) }))
    } else {
      set(field, rawValue)
    }
    if (submitted) setErrors(prev => ({ ...prev, pcts: undefined }))
  }

  // ── Validation ────────────────────────────────────────────────────────────
  function validate(): FormErrors {
    const e: FormErrors = {}
    if (!form.name.trim())
      e.name = 'El nombre es obligatorio.'
    if (num(form.maxPlayers) < num(form.minPlayers))
      e.maxPlayers = `Debe ser ≥ al mínimo (${num(form.minPlayers)}).`
    if (isPaid && (num(form.entryFee) < 1000 || num(form.entryFee) > 50000))
      e.entryFee = 'El fee debe estar entre 1,000 y 50,000 coins.'
    if (isPaid && pctSum !== 90)
      e.pcts = `Los % suman ${pctSum} — deben sumar 90.`
    if (form.checkInMinutesBefore > 0 && !form.scheduledStartAt)
      e.scheduledStartAt = 'Definí una fecha de inicio para activar el check-in.'
    return e
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitted(true)
    const errs = validate()
    setErrors(errs)
    if (Object.keys(errs).length > 0) {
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

        {/* ── Nombre — full width ── */}
        <Field id="field-name" label="Nombre del torneo" error={errors.name} required>
          <input
            className={`input ${errors.name ? 'border-red-500 focus:ring-red-500' : ''}`}
            value={form.name}
            onChange={e => set('name', e.target.value)}
            placeholder="Ej: DRxFT Open #1"
          />
        </Field>

        {/* ── Dos columnas ── */}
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
                  onChange={e => set('minPlayers', e.target.value)} />
              </Field>
              <Field id="field-maxPlayers" label={`Máx. ${playerLabel}`} error={errors.maxPlayers}>
                <input type="number"
                  className={`input ${errors.maxPlayers ? 'border-red-500 focus:ring-red-500' : ''}`}
                  value={form.maxPlayers} min={num(form.minPlayers)}
                  onChange={e => set('maxPlayers', e.target.value)} />
              </Field>
            </div>

            <SectionLabel>Prize pool</SectionLabel>

            <Field id="field-entryFee" label="Fee de entrada (coins)" error={errors.entryFee}>
              <input
                type="number"
                className={`input ${errors.entryFee ? 'border-red-500 focus:ring-red-500' : ''}`}
                value={form.entryFee} min={0} max={50000} step={100}
                onChange={e => set('entryFee', e.target.value)}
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
                    onChange={e => set('coinsWinner', e.target.value)} />
                </Field>
                <Field label="🥈 Subcampeón">
                  <input type="number" className="input" value={form.coinsRunnerUp} min={0}
                    onChange={e => set('coinsRunnerUp', e.target.value)} />
                </Field>
              </div>
            )}

            {isPaid && (
              <PctSection
                creatorPct={form.creatorPct}
                championPct={form.championPct}
                runnerUpPct={form.runnerUpPct}
                pctSum={pctSum}
                error={errors.pcts}
                onChange={handlePctChange}
              />
            )}
          </div>

          {/* ════ COLUMNA DERECHA — opcional ════ */}
          <div className="space-y-4">
            <SectionLabel>Información del torneo <span className="font-normal text-slate-600">(opcional)</span></SectionLabel>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-sm font-semibold text-slate-100 dark:text-slate-100 text-gray-800">Banner (URL)</label>
                <input className="input text-sm" placeholder="https://..." value={form.bannerImageUrl}
                  onChange={e => set('bannerImageUrl', e.target.value)} />
                {form.bannerImageUrl && (
                  <img src={form.bannerImageUrl} alt="banner" className="w-full h-16 object-cover rounded-lg border border-slate-700 mt-1"
                    onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
                )}
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-semibold text-slate-100 dark:text-slate-100 text-gray-800">Trofeo (URL)</label>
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
                    onChange={e => set('swissWinsToAdvance', e.target.value)} />
                </Field>
                <Field label="Derrotas para eliminar">
                  <input type="number" className="input" value={form.swissLossesToEliminate} min={1} max={5}
                    onChange={e => set('swissLossesToEliminate', e.target.value)} />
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
  return (
    <div className="flex items-center gap-2 pt-1">
      <span className="block w-0.5 h-3.5 rounded-full bg-brand-500 shrink-0" />
      <p className="text-[11px] font-bold uppercase tracking-widest text-slate-300">
        {children}
      </p>
    </div>
  )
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
    <div id={id} className="space-y-1.5">
      <label className="flex items-center gap-1 text-sm font-semibold text-slate-100 dark:text-slate-100 text-gray-800">
        {label}
        {required && <span className="text-brand-400 text-xs font-bold">*</span>}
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

// ── Prize pool percentage section ─────────────────────────────────────────────

const PCT_SLOTS = [
  {
    key:   'creatorPct'  as const,
    label: 'Organizador',
    emoji: '🎯',
    bar:   'bg-blue-500',
    card:  'border-blue-500/30 bg-blue-500/5',
    text:  'text-blue-400',
    glow:  'focus-within:border-blue-500/60',
  },
  {
    key:   'championPct' as const,
    label: 'Campeón',
    emoji: '🏆',
    bar:   'bg-yellow-400',
    card:  'border-yellow-500/40 bg-yellow-500/5',
    text:  'text-yellow-400',
    glow:  'focus-within:border-yellow-500/60',
  },
  {
    key:   'runnerUpPct' as const,
    label: 'Subcampeón',
    emoji: '🥈',
    bar:   'bg-slate-400',
    card:  'border-slate-600/50 bg-slate-700/20',
    text:  'text-slate-300',
    glow:  'focus-within:border-slate-400/60',
  },
]

function PctSection({
  creatorPct,
  championPct,
  runnerUpPct,
  pctSum,
  error,
  onChange,
}: {
  creatorPct: string
  championPct: string
  runnerUpPct: string
  pctSum: number
  error?: string
  onChange: (field: 'creatorPct' | 'championPct' | 'runnerUpPct', v: string) => void
}) {
  const vals = { creatorPct, championPct, runnerUpPct }
  const creator   = num(creatorPct)
  const champion  = num(championPct)
  const runnerUp  = num(runnerUpPct)
  const remaining = 90 - pctSum
  const complete  = pctSum === 90

  return (
    <div
      id="field-pcts"
      className={`space-y-3 rounded-xl border p-3 transition-colors ${
        error ? 'border-red-500/50 bg-red-500/5' : 'border-brand-500/30 bg-brand-500/5'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-slate-300">Distribución del prize pool</p>
        <span className={`text-xs font-bold px-2 py-0.5 rounded-full transition-colors ${
          complete ? 'bg-green-500/20 text-green-400' : 'bg-amber-500/20 text-amber-400'
        }`}>
          {pctSum} / 90%
        </span>
      </div>

      {/* Visual distribution bar */}
      <div className="flex h-2 rounded-full overflow-hidden bg-slate-800/80 gap-[1px]">
        <div className="bg-blue-500   transition-all duration-300 ease-out" style={{ width: `${(creator  / 90) * 100}%` }} />
        <div className="bg-yellow-400 transition-all duration-300 ease-out" style={{ width: `${(champion / 90) * 100}%` }} />
        <div className="bg-slate-400  transition-all duration-300 ease-out" style={{ width: `${(runnerUp / 90) * 100}%` }} />
        {/* unfilled portion */}
        <div className="bg-slate-700/60 flex-1 transition-all duration-300" />
        {/* platform 10% marker — always shown as a thin stripe at the right */}
        <div className="bg-rose-500/50 w-[10%] shrink-0" title="10% plataforma" />
      </div>

      <p className="text-[11px] text-slate-500">
        Plataforma retiene siempre el <strong className="text-rose-400/80">10%</strong>. Distribuí el 90% restante entre los tres.
      </p>

      {/* Pct cards */}
      <div className="grid grid-cols-3 gap-2">
        {PCT_SLOTS.map(({ key, label, emoji, bar, card, text, glow }) => (
          <div
            key={key}
            className={`rounded-xl border ${card} ${glow} p-3 flex flex-col items-center gap-2 transition-colors`}
          >
            {/* Label */}
            <p className="text-[11px] font-semibold text-slate-300 text-center leading-tight select-none tracking-wide">
              {emoji} {label}
            </p>

            {/* Big number input */}
            <div className="flex items-baseline gap-0.5">
              <input
                type="number"
                inputMode="numeric"
                className={`
                  w-14 bg-transparent text-center text-2xl font-bold leading-none
                  ${text}
                  border-none outline-none
                  [appearance:textfield]
                  [&::-webkit-outer-spin-button]:appearance-none
                  [&::-webkit-inner-spin-button]:appearance-none
                `}
                value={vals[key]}
                min={0}
                max={90}
                placeholder="0"
                onChange={e => onChange(key, e.target.value)}
              />
              <span className={`text-base font-semibold ${text} opacity-70`}>%</span>
            </div>

            {/* Thin bar accent */}
            <div className="w-full h-0.5 rounded-full bg-slate-800/80 overflow-hidden">
              <div
                className={`h-full ${bar} transition-all duration-300 ease-out`}
                style={{ width: `${(num(vals[key]) / 90) * 100}%` }}
              />
            </div>
          </div>
        ))}
      </div>

      {/* Status message */}
      {error
        ? <p className="text-xs text-red-400 flex items-center gap-1"><ErrIcon />{error}</p>
        : remaining > 0
          ? <p className="text-xs text-amber-400">Faltan <strong>{remaining}%</strong> por asignar.</p>
          : <p className="text-xs text-green-400 flex items-center gap-1">
              <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12"/>
              </svg>
              Distribución completa.
            </p>
      }
    </div>
  )
}
