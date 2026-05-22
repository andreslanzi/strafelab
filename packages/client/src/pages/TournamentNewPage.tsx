import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import { NumberInput } from '../components/NumberInput'
import { RangeSlider } from '../components/RangeSlider'
import { ModeratorPicker } from '../components/ModeratorPicker'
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
    discordWebhookUrl:      '',
    faceitHubUrl:           '',
    hubQueueIds:            [] as string[],
    moderatorIds:           [] as string[],
    discordUrl:             '',
    format:                 'DRAFT' as TournamentFormat,
    type:                   'GROUP_STAGE' as TournamentType,
    minPlayers:             '10',
    maxPlayers:             '',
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
    minFaceitLevel:         '',
    maxFaceitLevel:         '',
    isOfficial:             false,
    testMode:               false,
    useFixedPrizes:         false,
  })

  // datetime-local gives "YYYY-MM-DDTHH:mm" with no timezone.
  // We always treat it as Argentina time (ART = UTC-3, no DST).
  const toISO = (s: string) => s ? new Date(s + ':00-03:00').toISOString() : s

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
      maxPlayers:             form.maxPlayers !== '' ? num(form.maxPlayers) : null,
      coinsWinner:            isPaid && !form.useFixedPrizes ? 0 : num(form.coinsWinner),
      coinsRunnerUp:          isPaid && !form.useFixedPrizes ? 0 : num(form.coinsRunnerUp),
      entryFee:               num(form.entryFee),
      creatorPct:             num(form.creatorPct),
      championPct:            num(form.championPct),
      runnerUpPct:            num(form.runnerUpPct),
      swissWinsToAdvance:     num(form.swissWinsToAdvance),
      swissLossesToEliminate: num(form.swissLossesToEliminate),
      minFaceitLevel:         form.minFaceitLevel !== '' ? num(form.minFaceitLevel) : null,
      maxFaceitLevel:         form.maxFaceitLevel !== '' ? num(form.maxFaceitLevel) : null,
      registrationDeadline:   toISO(form.registrationDeadline),
      scheduledStartAt:       toISO(form.scheduledStartAt),
      isOfficial:             form.isOfficial,
      testMode:               form.testMode,
    }),
    onSuccess: (res) => navigate(`/tournaments/${res.data.id}`),
  })

  // ── Helpers ───────────────────────────────────────────────────────────────
  function set(key: string, value: any) {
    setForm(f => ({ ...f, [key]: value }))
    setErrors(prev => ({ ...prev, [key]: undefined }))
    if (createMutation.isError) createMutation.reset()
  }

  function handleFormatChange(newFormat: TournamentFormat) {
    setForm(f => ({
      ...f,
      format:     newFormat,
      minPlayers: newFormat === 'PREMADE' ? '4' : newFormat === 'SOLO' ? '2' : '10',
      maxPlayers: newFormat === 'PREMADE' ? '8' : newFormat === 'SOLO' ? '16' : '',
      type:       newFormat === 'SOLO' ? 'DIRECT_ELIMINATION' : f.type,
    }))
    if (createMutation.isError) createMutation.reset()
  }

  function handleTypeChange(newType: TournamentType) {
    setForm(f => ({
      ...f,
      type:       newType,
      minPlayers: newType === 'SWISS' ? '8'  : f.minPlayers,
    }))
    if (createMutation.isError) createMutation.reset()
  }

  function handlePctChange(field: 'creatorPct' | 'championPct' | 'runnerUpPct', rawValue: string) {
    set(field, rawValue)
    setErrors(prev => ({ ...prev, pcts: undefined }))
  }

  // ── Per-step validation ───────────────────────────────────────────────────
  function validateStep(s: number): FormErrors {
    const e: FormErrors = {}
    if (s === 1) {
      if (!form.name.trim()) e.name = 'El nombre es obligatorio.'
      if (form.maxPlayers !== '' && num(form.maxPlayers) < num(form.minPlayers)) e.maxPlayers = `Debe ser ≥ al mínimo (${num(form.minPlayers)}).`
    }
    if (s === 2) {
      if (isPaid && num(form.entryFee) < 1000)
        e.entryFee = 'El fee mínimo es 1,000 coins.'
      if (isPaid && !form.useFixedPrizes && pctSum !== 90)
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

  function handleFinalSubmit() {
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

      <div className="space-y-5">

        {/* ── STEP 1: Estructura ─────────────────────────────────────────── */}
        {step === 1 && (
          <div className="space-y-5">

            <Field id="field-name" label="Nombre del torneo" error={errors.name} required>
              <input
                className={`input ${errors.name ? 'border-red-500 focus:ring-red-500' : ''}`}
                value={form.name}
                onChange={e => set('name', e.target.value)}
                placeholder="Ej: Strafe Lab Open #1"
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
                    <option value="DOUBLE_ELIMINATION">Doble Eliminación</option>
                    <option value="SWISS">Swiss System</option>
                  </select>
              }
            </Field>

            {/* Bracket type explainer */}
            {!isSolo && (
              <div className="rounded-lg border border-slate-700/50 bg-slate-800/40 overflow-hidden">
                {form.type === 'GROUP_STAGE' && (
                  <div className="px-3.5 py-3 text-xs text-slate-400 space-y-0.5">
                    <p className="font-semibold text-slate-200">Fase de grupos + Playoff</p>
                    <p>Los equipos se dividen en grupos y juegan todos contra todos. Los clasificados avanzan a una llave de eliminación directa. Ideal para torneos grandes (≥ 8 equipos).</p>
                  </div>
                )}
                {form.type === 'DIRECT_ELIMINATION' && (
                  <div className="px-3.5 py-3 text-xs text-slate-400 space-y-0.5">
                    <p className="font-semibold text-slate-200">Eliminación directa</p>
                    <p>Bracket clásico. Perdés un partido y quedás afuera. Rápido e intenso — recomendado para 8 a 16 participantes.</p>
                  </div>
                )}
                {form.type === 'DOUBLE_ELIMINATION' && (
                  <div className="px-3.5 py-3 text-xs text-slate-400 space-y-0.5">
                    <p className="font-semibold text-slate-200">Doble Eliminación</p>
                    <p>Cada equipo tiene 2 vidas. Upper Bracket + Lower Bracket. Perdés en el UB y caés al LB; perdés en el LB y quedás eliminado. Los finalistas del UB y LB se enfrentan en la Gran Final. Requiere 4+ equipos.</p>
                  </div>
                )}
                {form.type === 'SWISS' && (
                  <div className="px-3.5 py-3 text-xs text-slate-400 space-y-0.5">
                    <p className="font-semibold text-slate-200">Swiss System</p>
                    <p>Todos juegan el mismo número de rondas. Los que tienen igual récord W:L se enfrentan entre sí. N victorias = avanzás al playoff, N derrotas = eliminado. Ideal para comunidades donde todos quieren jugar más de una vez.</p>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <Field label={`Mín. ${playerLabel}`}>
                <NumberInput value={form.minPlayers} min={2} onChange={v => set('minPlayers', v)} />
              </Field>
              <Field id="field-maxPlayers" label={`Máx. ${playerLabel}`} error={errors.maxPlayers} optional>
                <NumberInput
                  value={form.maxPlayers} min={num(form.minPlayers)} allowEmpty
                  placeholder="Sin límite"
                  className={errors.maxPlayers ? 'border-red-500 focus:ring-red-500' : ''}
                  onChange={v => set('maxPlayers', v)} />
              </Field>
            </div>

            {/* Official tournament toggle — admin only */}
            {user?.isAdmin && (
              <button
                type="button"
                onClick={() => set('isOfficial', !form.isOfficial)}
                className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border-2 transition-all ${
                  form.isOfficial
                    ? 'border-yellow-500/60 bg-yellow-500/8 text-yellow-300'
                    : 'border-slate-700/60 bg-slate-800/40 text-slate-400 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center gap-3 text-left">
                  <span className="text-xl shrink-0">🏅</span>
                  <div>
                    <p className={`text-sm font-semibold ${form.isOfficial ? 'text-yellow-300' : 'text-slate-300'}`}>
                      Torneo Oficial de la Plataforma
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Las estadísticas se acumularán en el Leaderboard global. Solo visible para el admin.
                    </p>
                  </div>
                </div>
                <div className={`shrink-0 w-5 h-5 rounded border-2 flex items-center justify-center transition-all ${
                  form.isOfficial
                    ? 'bg-yellow-500 border-yellow-500 text-white'
                    : 'border-slate-600 bg-slate-800'
                }`}>
                  {form.isOfficial && (
                    <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12"/>
                    </svg>
                  )}
                </div>
              </button>
            )}

            {/* Test mode toggle — admin only */}
            {user?.isAdmin && (
              <button
                type="button"
                onClick={() => set('testMode', !form.testMode)}
                className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border-2 transition-all ${
                  form.testMode
                    ? 'border-orange-500/60 bg-orange-500/8 text-orange-300'
                    : 'border-slate-700/60 bg-slate-800/40 text-slate-400 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center gap-3 text-left">
                  <span className="text-xl shrink-0">🧪</span>
                  <div>
                    <p className={`text-sm font-semibold ${form.testMode ? 'text-orange-300' : 'text-slate-300'}`}>
                      Modo Test
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      El torneo solo es visible para vos. Invisible para el resto de los usuarios.
                    </p>
                  </div>
                </div>
                <div className={`shrink-0 w-5 h-5 rounded border-2 flex items-center justify-center transition-all ${
                  form.testMode
                    ? 'bg-orange-500 border-orange-500 text-white'
                    : 'border-slate-600 bg-slate-800'
                }`}>
                  {form.testMode && (
                    <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12"/>
                    </svg>
                  )}
                </div>
              </button>
            )}

          </div>
        )}

        {/* ── STEP 2: Prize Pool ─────────────────────────────────────────── */}
        {step === 2 && (
          <div className="space-y-5">

            <Field id="field-entryFee" label="Fee de entrada (coins)" error={errors.entryFee}>
              <NumberInput
                value={form.entryFee} min={0} step={100}
                className={errors.entryFee ? 'border-red-500 focus:ring-red-500' : ''}
                placeholder="0 = torneo gratis"
                onChange={v => set('entryFee', v)}
              />
              <p className="text-xs text-slate-500 mt-1">
                {isPaid
                  ? 'Torneo de pago — el prize pool crece con cada inscripción.'
                  : 'Torneo gratis. Podés definir un prize pool fijo abajo.'}
              </p>
            </Field>

            {/* Real-money prize toggle */}
            <button
              type="button"
              onClick={() => set('useFixedPrizes', !form.useFixedPrizes)}
              className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border-2 transition-all ${
                form.useFixedPrizes
                  ? 'border-green-500/60 bg-green-500/8 text-green-300'
                  : 'border-slate-700/60 bg-slate-800/40 text-slate-400 hover:border-slate-600'
              }`}
            >
              <div className="flex items-center gap-3 text-left">
                <span className="text-xl shrink-0">💵</span>
                <div>
                  <p className={`text-sm font-semibold ${form.useFixedPrizes ? 'text-green-300' : 'text-slate-300'}`}>
                    Premio en dinero real
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    No se acreditan coins al finalizar. El premio se entrega manualmente.
                  </p>
                </div>
              </div>
              <div className={`shrink-0 w-5 h-5 rounded border-2 flex items-center justify-center transition-all ${
                form.useFixedPrizes
                  ? 'bg-green-500 border-green-500 text-white'
                  : 'border-slate-600 bg-slate-800'
              }`}>
                {form.useFixedPrizes && (
                  <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12"/>
                  </svg>
                )}
              </div>
            </button>

            {!isPaid && !form.useFixedPrizes && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="🏆 Premio Campeón">
                    <NumberInput value={form.coinsWinner} min={0} step={100} onChange={v => set('coinsWinner', v)} />
                  </Field>
                  <Field label="🥈 Premio Subcampeón">
                    <NumberInput value={form.coinsRunnerUp} min={0} step={100} onChange={v => set('coinsRunnerUp', v)} />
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

            {form.useFixedPrizes && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="🏆 Premio Campeón (ARS $)">
                  <NumberInput value={form.coinsWinner} min={0} step={100} onChange={v => set('coinsWinner', v)} />
                </Field>
                <Field label="🥈 Premio Subcampeón (ARS $)">
                  <NumberInput value={form.coinsRunnerUp} min={0} step={100} onChange={v => set('coinsRunnerUp', v)} />
                </Field>
              </div>
            )}

            {isPaid && !form.useFixedPrizes && (
              <PctSection
                creatorPct={form.creatorPct}
                championPct={form.championPct}
                runnerUpPct={form.runnerUpPct}
                pctSum={pctSum}
                error={errors.pcts}
                onChange={handlePctChange}
              />
            )}

            {form.format !== 'PREMADE' && <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="label mb-0">
                  Filtro de nivel FACEIT{' '}
                  <span className="text-gray-400 dark:text-slate-500 font-normal text-xs">(opcional)</span>
                </label>
                {(num(form.minFaceitLevel) !== 1 || num(form.maxFaceitLevel || '10') !== 10) && (
                  <button
                    type="button"
                    onClick={() => { set('minFaceitLevel', '1'); set('maxFaceitLevel', '10') }}
                    className="text-xs text-slate-400 hover:text-slate-200 transition-colors"
                  >
                    Restablecer
                  </button>
                )}
              </div>
              <RangeSlider
                min={1} max={10}
                value={[num(form.minFaceitLevel) || 1, num(form.maxFaceitLevel || '10') || 10]}
                onChange={([lo, hi]) => {
                  set('minFaceitLevel', String(lo))
                  set('maxFaceitLevel', String(hi))
                }}
              />
              <p className="text-xs text-slate-500">
                {num(form.minFaceitLevel) === 1 && num(form.maxFaceitLevel || '10') === 10
                  ? 'Sin restricción de nivel — todos los jugadores pueden inscribirse.'
                  : `Solo jugadores de nivel ${num(form.minFaceitLevel)} al ${num(form.maxFaceitLevel || '10')}.`}
              </p>
            </div>}

          </div>
        )}

        {/* ── STEP 3: Apariencia ─────────────────────────────────────────── */}
        {step === 3 && (
          <div className="space-y-5">

            <div className="grid grid-cols-2 gap-3">
              <Field label="Banner" optional>
                <input className="input text-sm" placeholder="https://..." value={form.bannerImageUrl}
                  onChange={e => set('bannerImageUrl', e.target.value)} autoFocus />
                {form.bannerImageUrl && (
                  <img src={form.bannerImageUrl} alt="banner"
                    className="w-full h-20 object-cover rounded-lg border border-slate-700 mt-1"
                    onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
                )}
              </Field>
              <Field label="Trofeo" optional>
                <input className="input text-sm" placeholder="https://..." value={form.trophyImageUrl}
                  onChange={e => set('trophyImageUrl', e.target.value)} />
                {form.trophyImageUrl && (
                  <img src={form.trophyImageUrl} alt="trofeo"
                    className="w-16 h-16 object-contain rounded-lg border border-slate-700 bg-slate-800 p-1 mt-1"
                    onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
                )}
              </Field>
            </div>

            <Field label="Descripción" optional>
              <textarea className="input resize-none text-sm" rows={3}
                placeholder="Contexto, nivel esperado, objetivo del torneo..."
                value={form.description} onChange={e => set('description', e.target.value)} />
            </Field>

            <Field label="Reglas" optional>
              <textarea className="input resize-none text-sm" rows={5}
                placeholder={"1. Los mapas se jugarán en el hub oficial.\n2. Respetar los horarios asignados.\n3. ..."}
                value={form.rules} onChange={e => set('rules', e.target.value)} />
            </Field>

            <Field label="Canal de Discord" optional>
              <input
                className="input text-sm font-mono"
                placeholder="https://discord.com/api/webhooks/..."
                value={form.discordWebhookUrl}
                onChange={e => set('discordWebhookUrl', e.target.value)}
              />
              <p className="text-xs text-slate-500 mt-1">
                Los eventos del torneo (inscripciones, resultados, campeones) se publicarán automáticamente en ese canal.{' '}
                <a
                  href="https://support.discord.com/hc/en-us/articles/228383668"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-brand-400 hover:underline"
                >
                  ¿Cómo crear un webhook?
                </a>
              </p>
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Hub de FACEIT" optional>
                <input
                  className="input text-sm"
                  placeholder="https://www.faceit.com/en/hub/..."
                  value={form.faceitHubUrl}
                  onChange={e => set('faceitHubUrl', e.target.value)}
                />
                <p className="text-xs text-slate-500 mt-1">
                  Se mostrará en el modal de inscripción para que los jugadores se unan.
                </p>
              </Field>

              <Field label="Discord del torneo" optional>
                <input
                  className="input text-sm"
                  placeholder="https://discord.gg/..."
                  value={form.discordUrl}
                  onChange={e => set('discordUrl', e.target.value)}
                />
                <p className="text-xs text-slate-500 mt-1">
                  Enlace de invitación al servidor de Discord del torneo.
                </p>
              </Field>
            </div>

            <Field label="Hub Queue IDs de FACEIT" optional>
              <div className="space-y-2">
                {form.hubQueueIds.map((qid, idx) => (
                  <div key={idx} className="flex gap-2">
                    <input
                      className="input text-sm flex-1 font-mono"
                      placeholder="893f5be2-4ee6-4896-a82e-3dc054fe2c5f"
                      value={qid}
                      onChange={e => {
                        const next = [...form.hubQueueIds]
                        next[idx] = e.target.value.trim()
                        set('hubQueueIds', next)
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => set('hubQueueIds', form.hubQueueIds.filter((_, i) => i !== idx))}
                      className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-red-900/40 text-slate-400 hover:text-red-400 border border-slate-700 transition-colors text-xs"
                    >
                      ✕
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => set('hubQueueIds', [...form.hubQueueIds, ''])}
                  className="text-xs text-brand-400 hover:text-brand-300 flex items-center gap-1"
                >
                  + Agregar queue ID
                </button>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                UUID del queue del hub (visible en la URL de FACEIT). Permite sync automático de resultados desde el bracket.
              </p>
            </Field>

            <Field label="Moderadores del torneo" optional>
              <ModeratorPicker
                value={form.moderatorIds}
                onChange={ids => set('moderatorIds', ids)}
              />
              <p className="text-xs text-slate-500 mt-1">
                Pueden editar resultados de partidos y hacer sync desde el hub de FACEIT.
              </p>
            </Field>

          </div>
        )}

        {/* ── STEP 4: Calendario & Partidos ──────────────────────────────── */}
        {step === 4 && (
          <div className="space-y-5">

            <SectionLabel>Fechas</SectionLabel>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Cierre inscripción" optional>
                <input type="datetime-local" className="input text-sm" value={form.registrationDeadline}
                  onChange={e => set('registrationDeadline', e.target.value)} />
              </Field>
              <Field id="field-scheduledStartAt" label="Inicio programado" optional error={errors.scheduledStartAt}>
                <input type="datetime-local"
                  className={`input text-sm ${errors.scheduledStartAt ? 'border-red-500 focus:ring-red-500' : ''}`}
                  value={form.scheduledStartAt}
                  onChange={e => set('scheduledStartAt', e.target.value)} />
              </Field>
            </div>

            <Field label="Check-in" optional>
              <select className="input text-sm" value={form.checkInMinutesBefore}
                onChange={e => set('checkInMinutesBefore', +e.target.value)}>
                <option value={0}>Sin check-in</option>
                <option value={10}>10 min antes</option>
                <option value={30}>30 min antes</option>
                <option value={60}>60 min antes</option>
                <option value={90}>90 min antes</option>
                <option value={120}>120 min antes</option>
              </select>
              {form.checkInMinutesBefore > 0 && form.scheduledStartAt && (() => {
                const fmt = (d: Date) => d.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
                // Parse as ART (UTC-3, no DST) so the preview is timezone-accurate
                const start = new Date(form.scheduledStartAt + ':00-03:00')
                const opensAt = new Date(start.getTime() - (form.checkInMinutesBefore + 1) * 60000)
                const closesAt = new Date(start.getTime() - 1 * 60000)
                return (
                  <p className="text-xs text-yellow-400 mt-1">
                    ⏰ Abre el {fmt(opensAt)} · Cierra el {fmt(closesAt)}
                  </p>
                )
              })()}
            </Field>

            <SectionLabel>Formatos de partido</SectionLabel>

            {isSwiss ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Victorias para avanzar">
                    <NumberInput value={form.swissWinsToAdvance} min={1} max={5} onChange={v => set('swissWinsToAdvance', v)} />
                  </Field>
                  <Field label="Derrotas para eliminar">
                    <NumberInput value={form.swissLossesToEliminate} min={1} max={5} onChange={v => set('swissLossesToEliminate', v)} />
                  </Field>
                  <Field label="Partidos normales" optional>
                    <FormatSelect value={form.swissFormatRegular} onChange={v => set('swissFormatRegular', v)} />
                  </Field>
                  <Field label="Partidos decisivos" optional>
                    <FormatSelect value={form.swissFormatDeciding} onChange={v => set('swissFormatDeciding', v)} />
                  </Field>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Playoffs — Semis" optional>
                    <FormatSelect value={form.formatSemiFinal} onChange={v => set('formatSemiFinal', v)} />
                  </Field>
                  <Field label="Playoffs — Final" optional>
                    <FormatSelect value={form.formatFinal} onChange={v => set('formatFinal', v)} />
                  </Field>
                </div>
              </>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {form.type === 'GROUP_STAGE' && (
                  <Field label="Fase de grupos" optional>
                    <FormatSelect value={form.formatGroupStage} onChange={v => set('formatGroupStage', v)} />
                  </Field>
                )}
                {(form.type === 'DIRECT_ELIMINATION' || form.type === 'DOUBLE_ELIMINATION') && (
                  <Field label="Rondas elim." optional>
                    <FormatSelect value={form.formatElimination} onChange={v => set('formatElimination', v)} />
                  </Field>
                )}
                <Field label="Semifinales" optional>
                  <FormatSelect value={form.formatSemiFinal} onChange={v => set('formatSemiFinal', v)} />
                </Field>
                <Field label="Final" optional>
                  <FormatSelect value={form.formatFinal} onChange={v => set('formatFinal', v)} />
                </Field>
              </div>
            )}

            <p className="text-xs text-slate-400">Las fechas y formatos se pueden configurar después de crear el torneo.</p>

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
            <button type="button" onClick={handleFinalSubmit} disabled={createMutation.isPending} className="btn-primary flex-1">
              {createMutation.isPending ? 'Creando...' : '🚀 Crear Torneo'}
            </button>
          )}
        </div>

      </div>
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
                  ${!isDone && !isActive ? 'bg-slate-800 border border-slate-700 text-slate-400' : ''}
                `}>
                  {isDone
                    ? <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                    : n}
                </div>
                <span className={`text-[10px] font-semibold hidden sm:block tracking-wide transition-colors ${
                  isActive ? 'text-slate-200' : isDone ? 'text-brand-500' : 'text-slate-400'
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
  id, label, error, required, optional, children,
}: {
  id?: string
  label: string
  error?: string
  required?: boolean
  optional?: boolean
  children: React.ReactNode
}) {
  return (
    <div id={id} className="space-y-1.5">
      <label className="flex items-center gap-1.5 text-sm font-semibold text-slate-100 dark:text-slate-100 text-gray-800">
        {label}
        {required && <span className="text-brand-400 text-xs font-bold">*</span>}
        {optional && <span className="text-[10px] font-normal text-slate-500 uppercase tracking-wider">Opcional</span>}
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
      </div>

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

      {/* Platform fee notice */}
      <p className="text-[11px] text-slate-500 border-t border-slate-700/50 pt-2 mt-1">
        💡 Estos porcentajes se aplican sobre el <strong className="text-slate-400">90%</strong> del prize pool.
        La plataforma retiene siempre el <strong className="text-slate-400">10%</strong> restante.
      </p>
    </div>
  )
}
