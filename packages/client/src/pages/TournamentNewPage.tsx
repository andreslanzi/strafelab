import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import type { MatchFormat, TournamentFormat, TournamentType } from '@drxft/shared'

const FORMAT_OPTIONS: MatchFormat[] = ['BO1', 'BO3', 'BO5']

type FormErrors = Partial<Record<string, string>>

// Safe string → int conversion (empty string → 0)
const num = (v: string | number): number =>
  typeof v === 'number' ? v : (parseInt(String(v), 10) || 0)

const TOTAL_STEPS = 4

const STEP_META = [
  { label: 'Estructura' },
  { label: 'Prize Pool' },
  { label: 'Apariencia' },
  { label: 'Calendario' },
]

// ── Format picker data ────────────────────────────────────────────────────────
const FORMAT_CARDS: {
  value: TournamentFormat
  tag: string
  label: string
  headline: string
  features: string[]
  image: string
  accentColor: string
}[] = [
  {
    value: 'DRAFT',
    tag: '5 VS 5',
    label: 'Draft',
    headline: 'Snake draft — armá tu equipo',
    features: ['Capitanes eligen jugadores', 'Equipos balanceados', 'Cualquier bracket'],
    image: '/team-photo-1.jpg',
    accentColor: 'from-brand-900/80',
  },
  {
    value: 'PREMADE',
    tag: 'EQUIPO VS EQUIPO',
    label: 'Premade',
    headline: 'Tu squad contra el mundo',
    features: ['Equipos ya formados', 'Stats por equipo', 'Cualquier bracket'],
    image: '/team-photo-4.jpg',
    accentColor: 'from-purple-900/80',
  },
  {
    value: 'SOLO',
    tag: '1 VS 1',
    label: '1v1 Solo',
    headline: 'El duelo definitivo',
    features: ['Sin aliados, sin excusas', 'Ranking individual', 'Bracket fijo: elim. directa'],
    image: '/images/roles/entry.jpg',
    accentColor: 'from-red-900/80',
  },
]

export function TournamentNewPage() {
  const { user } = useAuth()
  const navigate = useNavigate()

  const [step, setStep]     = useState(1)
  const [errors, setErrors] = useState<FormErrors>({})

  // Numeric fields stored as strings so inputs never snap back to "0" on clear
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

  // ── Derived ───────────────────────────────────────────────────────────────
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
    setErrors(prev => ({ ...prev, [key]: undefined }))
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
    if (rawValue !== '' && v1 === 0 && v2 !== 0) {
      setForm(f => ({ ...f, [field]: rawValue, [f1]: String(Math.max(0, 90 - value - v2)) }))
    } else if (rawValue !== '' && v2 === 0 && v1 !== 0) {
      setForm(f => ({ ...f, [field]: rawValue, [f2]: String(Math.max(0, 90 - value - v1)) }))
    } else {
      set(field, rawValue)
    }
    setErrors(prev => ({ ...prev, pcts: undefined }))
  }

  // ── Per-step validation ───────────────────────────────────────────────────
  function validateStep(s: number): FormErrors {
    const e: FormErrors = {}
    if (s === 1) {
      if (!form.name.trim()) e.name = 'El nombre es obligatorio.'
      if (num(form.maxPlayers) < num(form.minPlayers)) e.maxPlayers = `Debe ser ≥ al mínimo (${num(form.minPlayers)}).`
    }
    if (s === 2) {
      if (isPaid && (num(form.entryFee) < 1000 || num(form.entryFee) > 50000))
        e.entryFee = 'El fee debe estar entre 1,000 y 50,000 coins.'
      if (isPaid && pctSum !== 90)
        e.pcts = `Los % suman ${pctSum} — deben sumar 90.`
    }
    if (s === 4) {
      if (form.checkInMinutesBefore > 0 && !form.scheduledStartAt)
        e.scheduledStartAt = 'Definí una fecha de inicio para activar el check-in.'
    }
    return e
  }

  function scrollToFirstError(errs: FormErrors) {
    const firstKey = Object.keys(errs)[0]
    const el = document.getElementById(`field-${firstKey}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      const input = el.querySelector('input,select,textarea') as HTMLElement | null
      input?.focus()
    }
  }

  function handleNext() {
    const errs = validateStep(step)
    setErrors(errs)
    if (Object.keys(errs).length > 0) { scrollToFirstError(errs); return }
    setStep(s => (s + 1) as typeof step)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function handleBack() {
    setErrors({})
    setStep(s => (s - 1) as typeof step)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    // Guard: Enter key on inputs in steps 1-3 bubbles up to form submit.
    // Only actually submit when the user is on the final step.
    if (step !== TOTAL_STEPS) { handleNext(); return }
    const errs = validateStep(4)
    setErrors(errs)
    if (Object.keys(errs).length > 0) { scrollToFirstError(errs); return }
    createMutation.mutate()
  }

  if (!user?.isAdmin && !user?.canOrganize) return <div className="text-slate-400">Acceso denegado.</div>

  return (
    <div className="max-w-lg mx-auto space-y-6">

      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold">Crear Torneo</h1>
        <p className="text-sm text-slate-500 mt-0.5">{STEP_META[step - 1].label}</p>
      </div>

      {/* Stepper */}
      <Stepper current={step} />

      <form onSubmit={handleSubmit} noValidate className="space-y-5">

        {/* ── STEP 1: Estructura ─────────────────────────────────────────── */}
        {step === 1 && (
          <div className="space-y-5">

            <Field id="field-name" label="Nombre del torneo" error={errors.name} required>
              <input
                className={`input ${errors.name ? 'border-red-500 focus:ring-red-500' : ''}`}
                value={form.name}
                onChange={e => set('name', e.target.value)}
                placeholder="Ej: DRxFT Open #1"
                autoFocus
              />
            </Field>

            <Field label="Formato de juego">
              <div className="flex flex-col gap-2">
                {FORMAT_CARDS.map(opt => {
                  const isSelected = form.format === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleFormatChange(opt.value)}
                      className={`relative overflow-hidden rounded-xl border-2 text-left transition-all duration-200 h-24 w-full ${
                        isSelected
                          ? 'border-brand-500 shadow-[0_0_20px_rgba(0,180,255,0.25)]'
                          : 'border-slate-700/60 hover:border-slate-500'
                      }`}
                    >
                      {/* Background image */}
                      <div
                        className="absolute inset-0 bg-cover bg-center transition-transform duration-500"
                        style={{ backgroundImage: `url(${opt.image})` }}
                      />
                      {/* Gradient overlays — left accent + overall dark */}
                      <div className={`absolute inset-0 bg-gradient-to-r ${opt.accentColor} via-slate-900/60 to-slate-900/30`} />
                      <div className="absolute inset-0 bg-gradient-to-r from-slate-900/70 via-slate-900/40 to-transparent" />

                      {/* Selection dot */}
                      <div className={`absolute top-2 right-3 w-4 h-4 rounded-full border-2 flex items-center justify-center z-10 transition-all ${
                        isSelected ? 'border-brand-400 bg-brand-500' : 'border-white/40 bg-black/20'
                      }`}>
                        {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                      </div>

                      {/* Content — horizontal layout */}
                      <div className="absolute inset-0 z-10 flex items-center px-4 gap-4">
                        {/* Left: tag + title + headline */}
                        <div className="flex-1 min-w-0">
                          <span className={`text-[9px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded border inline-block mb-1 ${
                            isSelected
                              ? 'bg-brand-500/30 border-brand-400/60 text-brand-200'
                              : 'bg-black/30 border-white/30 text-white/80'
                          }`}>
                            {opt.tag}
                          </span>
                          <p
                            className={`text-base font-bold uppercase leading-tight tracking-wide ${isSelected ? 'text-brand-200' : 'text-white'}`}
                            style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', textShadow: '0 1px 4px rgba(0,0,0,0.9)' }}
                          >
                            {opt.label}
                          </p>
                          <p className="text-[11px] font-medium text-white/75 leading-tight mt-0.5" style={{ textShadow: '0 1px 3px rgba(0,0,0,0.9)' }}>
                            {opt.headline}
                          </p>
                        </div>
                        {/* Right: feature pills */}
                        <div className="flex flex-col gap-1 shrink-0">
                          {opt.features.map(f => (
                            <span key={f} className="flex items-center gap-1.5 text-[10px] font-medium text-white/70">
                              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isSelected ? 'bg-brand-400' : 'bg-white/50'}`} />
                              {f}
                            </span>
                          ))}
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            </Field>

            <Field label="Tipo de bracket">
              {isSolo
                ? <p className="input bg-slate-800/50 text-slate-500 cursor-default">Eliminación directa (fijo para 1v1)</p>
                : <select className="input" value={form.type} onChange={e => handleTypeChange(e.target.value as TournamentType)}>
                    <option value="GROUP_STAGE">Fase de grupos + Playoff</option>
                    <option value="DIRECT_ELIMINATION">Eliminación directa</option>
                    <option value="SWISS">Swiss System</option>
                  </select>
              }
            </Field>

            {/* Bracket type explainer */}
            {!isSolo && (
              <div className="rounded-lg border border-slate-700/50 bg-slate-800/40 overflow-hidden">
                {form.type === 'GROUP_STAGE' && (
                  <div className="flex gap-3 px-3.5 py-3 text-xs text-slate-400">
                    <span className="text-lg shrink-0">🏟️</span>
                    <div className="space-y-0.5">
                      <p className="font-semibold text-slate-200">Fase de grupos + Playoff</p>
                      <p>Los equipos se dividen en grupos y juegan todos contra todos. Los clasificados avanzan a una llave de eliminación directa. Ideal para torneos grandes (≥ 8 equipos).</p>
                    </div>
                  </div>
                )}
                {form.type === 'DIRECT_ELIMINATION' && (
                  <div className="flex gap-3 px-3.5 py-3 text-xs text-slate-400">
                    <span className="text-lg shrink-0">⚡</span>
                    <div className="space-y-0.5">
                      <p className="font-semibold text-slate-200">Eliminación directa</p>
                      <p>Bracket clásico. Perdés un partido y quedás afuera. Rápido e intenso — recomendado para 8 a 16 participantes.</p>
                    </div>
                  </div>
                )}
                {form.type === 'SWISS' && (
                  <div className="flex gap-3 px-3.5 py-3 text-xs text-slate-400">
                    <span className="text-lg shrink-0">🔄</span>
                    <div className="space-y-0.5">
                      <p className="font-semibold text-slate-200">Swiss System</p>
                      <p>Todos juegan el mismo número de rondas. Los que tienen igual récord W:L se enfrentan entre sí. N victorias = avanzás al playoff, N derrotas = eliminado. Ideal para comunidades donde todos quieren jugar más de una vez.</p>
                    </div>
                  </div>
                )}
              </div>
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

          </div>
        )}

        {/* ── STEP 2: Prize Pool ─────────────────────────────────────────── */}
        {step === 2 && (
          <div className="space-y-5">

            <Field id="field-entryFee" label="Fee de entrada (coins)" error={errors.entryFee}>
              <input
                type="number"
                className={`input ${errors.entryFee ? 'border-red-500 focus:ring-red-500' : ''}`}
                value={form.entryFee} min={0} max={50000} step={100}
                onChange={e => set('entryFee', e.target.value)}
                placeholder="0 = torneo gratis"
                autoFocus
              />
              <p className="text-xs text-slate-500 mt-1">
                {isPaid
                  ? 'Torneo de pago — el prize pool crece con cada inscripción.'
                  : 'Torneo gratis. Podés definir un prize pool fijo abajo.'}
              </p>
            </Field>

            {!isPaid && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="🏆 Premio Campeón">
                    <input type="number" className="input" value={form.coinsWinner} min={0}
                      onChange={e => set('coinsWinner', e.target.value)} />
                  </Field>
                  <Field label="🥈 Premio Subcampeón">
                    <input type="number" className="input" value={form.coinsRunnerUp} min={0}
                      onChange={e => set('coinsRunnerUp', e.target.value)} />
                  </Field>
                </div>
                {!user?.isAdmin && (num(form.coinsWinner) > 0 || num(form.coinsRunnerUp) > 0) && (
                  <div className="flex gap-2.5 px-3 py-2.5 rounded-lg bg-yellow-500/10 border border-yellow-500/30 text-xs text-yellow-300">
                    <span className="shrink-0 mt-0.5">⚠️</span>
                    <span>
                      Como organizador, el monto total del prize pool
                      (<strong>{(num(form.coinsWinner) + num(form.coinsRunnerUp)).toLocaleString()} coins</strong>) se
                      deducirá de tu balance al crear el torneo y quedará en escrow.
                    </span>
                  </div>
                )}
              </>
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
        )}

        {/* ── STEP 3: Apariencia ─────────────────────────────────────────── */}
        {step === 3 && (
          <div className="space-y-5">

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-sm font-semibold text-slate-100 dark:text-slate-100 text-gray-800">Banner (URL)</label>
                <input className="input text-sm" placeholder="https://..." value={form.bannerImageUrl}
                  onChange={e => set('bannerImageUrl', e.target.value)} autoFocus />
                {form.bannerImageUrl && (
                  <img src={form.bannerImageUrl} alt="banner"
                    className="w-full h-20 object-cover rounded-lg border border-slate-700 mt-1"
                    onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
                )}
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-semibold text-slate-100 dark:text-slate-100 text-gray-800">Trofeo (URL)</label>
                <input className="input text-sm" placeholder="https://..." value={form.trophyImageUrl}
                  onChange={e => set('trophyImageUrl', e.target.value)} />
                {form.trophyImageUrl && (
                  <img src={form.trophyImageUrl} alt="trofeo"
                    className="w-16 h-16 object-contain rounded-lg border border-slate-700 bg-slate-800 p-1 mt-1"
                    onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
                )}
              </div>
            </div>

            <Field label="Descripción">
              <textarea className="input resize-none text-sm" rows={3}
                placeholder="Contexto, nivel esperado, objetivo del torneo..."
                value={form.description} onChange={e => set('description', e.target.value)} />
            </Field>

            <Field label="Reglas">
              <textarea className="input resize-none text-sm" rows={5}
                placeholder={"1. Los mapas se jugarán en el hub oficial.\n2. Respetar los horarios asignados.\n3. ..."}
                value={form.rules} onChange={e => set('rules', e.target.value)} />
            </Field>

            <p className="text-xs text-slate-600 text-center">Todos los campos de este paso son opcionales.</p>

          </div>
        )}

        {/* ── STEP 4: Calendario & Partidos ──────────────────────────────── */}
        {step === 4 && (
          <div className="space-y-5">

            <SectionLabel>Fechas</SectionLabel>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Cierre inscripción">
                <input type="datetime-local" className="input text-sm" value={form.registrationDeadline}
                  onChange={e => set('registrationDeadline', e.target.value)} autoFocus />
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

            <SectionLabel>Formatos de partido</SectionLabel>

            {isSwiss ? (
              <>
                <div className="grid grid-cols-2 gap-3">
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
              <div className="grid grid-cols-2 gap-3">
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

            <p className="text-xs text-slate-600 text-center">Podés dejar las fechas en blanco y configurarlas después.</p>

          </div>
        )}

        {/* ── Server error ──────────────────────────────────────────────── */}
        {createMutation.isError && (
          <div className="flex items-start gap-2.5 px-4 py-3 rounded-lg border border-red-500/40 bg-red-500/10 text-red-400 text-sm">
            <ErrIcon className="w-4 h-4 mt-0.5 shrink-0" />
            <span>
              {(createMutation.error as any)?.response?.data?.error ?? 'Error al crear el torneo. Revisá los datos e intentá de nuevo.'}
            </span>
          </div>
        )}

        {/* ── Navigation ────────────────────────────────────────────────── */}
        <div className="flex items-center gap-3 pt-1">
          <button
            type="button"
            onClick={handleBack}
            disabled={step === 1}
            className="btn-secondary flex-1 disabled:opacity-0 disabled:pointer-events-none"
          >
            ← Anterior
          </button>
          {step < TOTAL_STEPS ? (
            <button type="button" onClick={handleNext} className="btn-primary flex-1">
              Siguiente →
            </button>
          ) : (
            <button type="submit" disabled={createMutation.isPending} className="btn-primary flex-1">
              {createMutation.isPending ? 'Creando...' : '🚀 Crear Torneo'}
            </button>
          )}
        </div>

      </form>
    </div>
  )
}

// ── Stepper ───────────────────────────────────────────────────────────────────

function Stepper({ current }: { current: number }) {
  return (
    <div className="space-y-3">
      {/* Step indicators */}
      <div className="flex items-center">
        {STEP_META.map((s, i) => {
          const n        = i + 1
          const isDone   = n < current
          const isActive = n === current
          return (
            <div key={n} className="flex items-center flex-1 last:flex-none">
              {/* Circle + label */}
              <div className="flex flex-col items-center gap-1.5 shrink-0">
                <div className={`
                  w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold
                  transition-all duration-300
                  ${isDone   ? 'bg-brand-500 text-white shadow-[0_0_12px_rgba(0,180,255,0.4)]' : ''}
                  ${isActive ? 'bg-slate-800 border-2 border-brand-500 text-brand-400' : ''}
                  ${!isDone && !isActive ? 'bg-slate-800 border border-slate-700 text-slate-600' : ''}
                `}>
                  {isDone
                    ? <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                    : n}
                </div>
                <span className={`text-[10px] font-semibold hidden sm:block tracking-wide transition-colors ${
                  isActive ? 'text-slate-200' : isDone ? 'text-brand-500' : 'text-slate-600'
                }`}>
                  {s.label}
                </span>
              </div>
              {/* Connector line */}
              {i < STEP_META.length - 1 && (
                <div className="flex-1 mx-2 mb-4">
                  <div className="h-px bg-slate-700 overflow-hidden rounded-full">
                    <div
                      className="h-full bg-brand-500 transition-all duration-500"
                      style={{ width: isDone ? '100%' : '0%' }}
                    />
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Progress bar */}
      <div className="h-1 bg-slate-800 rounded-full overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-brand-600 to-brand-400 transition-all duration-500 ease-out rounded-full"
          style={{ width: `${((current - 1) / (TOTAL_STEPS - 1)) * 100}%` }}
        />
      </div>
    </div>
  )
}

// ── Sub-components ────────────────────────────────────────────────────────────

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 pt-1">
      <span className="block w-0.5 h-3.5 rounded-full bg-brand-500 shrink-0" />
      <p className="text-[11px] font-bold uppercase tracking-widest text-slate-300">{children}</p>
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
  { key: 'creatorPct'   as const, label: 'Organizador', emoji: '🎯', bar: 'bg-blue-500',   card: 'border-blue-500/30 bg-blue-500/5',   text: 'text-blue-400',   glow: 'focus-within:border-blue-500/60' },
  { key: 'championPct'  as const, label: 'Campeón',     emoji: '🏆', bar: 'bg-yellow-400', card: 'border-yellow-500/40 bg-yellow-500/5',text: 'text-yellow-400', glow: 'focus-within:border-yellow-500/60' },
  { key: 'runnerUpPct'  as const, label: 'Subcampeón',  emoji: '🥈', bar: 'bg-slate-400',  card: 'border-slate-600/50 bg-slate-700/20', text: 'text-slate-300',  glow: 'focus-within:border-slate-400/60' },
]

function PctSection({ creatorPct, championPct, runnerUpPct, pctSum, error, onChange }: {
  creatorPct: string; championPct: string; runnerUpPct: string
  pctSum: number; error?: string
  onChange: (field: 'creatorPct' | 'championPct' | 'runnerUpPct', v: string) => void
}) {
  const vals      = { creatorPct, championPct, runnerUpPct }
  const creator   = num(creatorPct)
  const champion  = num(championPct)
  const runnerUp  = num(runnerUpPct)
  const remaining = 90 - pctSum
  const complete  = pctSum === 90

  return (
    <div id="field-pcts" className={`space-y-3 rounded-xl border p-3 transition-colors ${error ? 'border-red-500/50 bg-red-500/5' : 'border-brand-500/30 bg-brand-500/5'}`}>
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-slate-300">Distribución del prize pool</p>
        <span className={`text-xs font-bold px-2 py-0.5 rounded-full transition-colors ${complete ? 'bg-green-500/20 text-green-400' : 'bg-amber-500/20 text-amber-400'}`}>
          {pctSum} / 90%
        </span>
      </div>

      {/* Distribution bar */}
      <div className="flex h-2 rounded-full overflow-hidden bg-slate-800/80 gap-[1px]">
        <div className="bg-blue-500   transition-all duration-300 ease-out" style={{ width: `${(creator  / 90) * 100}%` }} />
        <div className="bg-yellow-400 transition-all duration-300 ease-out" style={{ width: `${(champion / 90) * 100}%` }} />
        <div className="bg-slate-400  transition-all duration-300 ease-out" style={{ width: `${(runnerUp / 90) * 100}%` }} />
        <div className="bg-slate-700/60 flex-1 transition-all duration-300" />
        <div className="bg-rose-500/50 w-[10%] shrink-0" title="10% plataforma" />
      </div>

      <p className="text-[11px] text-slate-500">
        Plataforma retiene siempre el <strong className="text-rose-400/80">10%</strong>. Distribuí el 90% restante.
      </p>

      <div className="grid grid-cols-3 gap-2">
        {PCT_SLOTS.map(({ key, label, emoji, bar, card, text, glow }) => (
          <div key={key} className={`rounded-xl border ${card} ${glow} p-3 flex flex-col items-center gap-2 transition-colors`}>
            <p className="text-[11px] font-semibold text-slate-300 text-center leading-tight select-none tracking-wide">
              {emoji} {label}
            </p>
            <div className="flex items-baseline gap-0.5">
              <input
                type="number" inputMode="numeric"
                className={`w-14 bg-transparent text-center text-2xl font-bold leading-none ${text} border-none outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none`}
                value={vals[key]} min={0} max={90} placeholder="0"
                onChange={e => onChange(key, e.target.value)}
              />
              <span className={`text-base font-semibold ${text} opacity-70`}>%</span>
            </div>
            <div className="w-full h-0.5 rounded-full bg-slate-800/80 overflow-hidden">
              <div className={`h-full ${bar} transition-all duration-300 ease-out`} style={{ width: `${(num(vals[key]) / 90) * 100}%` }} />
            </div>
          </div>
        ))}
      </div>

      {error
        ? <p className="text-xs text-red-400 flex items-center gap-1"><ErrIcon />{error}</p>
        : remaining > 0
          ? <p className="text-xs text-amber-400">Faltan <strong>{remaining}%</strong> por asignar.</p>
          : <p className="text-xs text-green-400 flex items-center gap-1">
              <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
              Distribución completa.
            </p>
      }
    </div>
  )
}
