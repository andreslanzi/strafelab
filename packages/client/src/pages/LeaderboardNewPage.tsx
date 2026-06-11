import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import { NumberInput } from '../components/NumberInput'
import type { LeaderboardTiebreaker } from '@drxft/shared'

type FormErrors = Partial<Record<string, string>>

const num = (v: string | number): number => (typeof v === 'number' ? v : parseInt(String(v), 10) || 0)

const TOTAL_STEPS = 4
const STEP_META = [{ label: 'Datos' }, { label: 'Puntaje' }, { label: 'Desempates' }, { label: 'Premios' }]

const ALL_TB: LeaderboardTiebreaker[] = ['WINRATE', 'MATCHES_PLAYED', 'KILLS', 'KD', 'ADR', 'HS_PERCENT']
const TB_LABELS: Record<LeaderboardTiebreaker, string> = {
  WINRATE: 'Winrate %',
  MATCHES_PLAYED: 'Partidas jugadas',
  KILLS: 'Kills',
  KD: 'K/D',
  ADR: 'ADR',
  HS_PERCENT: 'HS %',
}

type PrizeRow = {
  mode: 'single' | 'range'
  positionStart: string
  positionEnd: string
  coins: string
  productName: string
  productDesc: string
  productImageUrl: string
}

// Extract a FACEIT queue id (24-char hex) from a pasted link, or fall back to a UUID / raw value.
function extractQueueId(input: string): string {
  const s = (input ?? '').trim()
  const objectId = s.match(/[0-9a-fA-F]{24}/)
  if (objectId) return objectId[0].toLowerCase()
  const uuid = s.match(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/)
  if (uuid) return uuid[0].toLowerCase()
  return s
}

export function LeaderboardNewPage() {
  const { user } = useAuth()
  const navigate = useNavigate()

  const [step, setStep] = useState(1)
  const [errors, setErrors] = useState<FormErrors>({})

  const [form, setForm] = useState({
    title: '',
    description: '',
    bannerImageUrl: '',
    queueId: '',
    startDate: '',
    endDate: '',
    pointsPerWin: '25',
    pointsPerLoss: '10',
    streakThreshold: '3',
    streakBonus: '10',
    trophyImageUrl: '',
    testMode: false,
  })

  const [tiebreakers, setTiebreakers] = useState<LeaderboardTiebreaker[]>(['WINRATE', 'KILLS'])
  const [prizes, setPrizes] = useState<PrizeRow[]>([
    { mode: 'single', positionStart: '1', positionEnd: '1', coins: '1000', productName: '', productDesc: '', productImageUrl: '' },
  ])

  // datetime-local → ISO, treated as Argentina time (ART = UTC-3, no DST).
  const toISO = (s: string) => (s ? new Date(s + ':00-03:00').toISOString() : s)
  const extractedQueue = extractQueueId(form.queueId)

  const createMutation = useMutation({
    mutationFn: () =>
      api.post('/leaderboards', {
        title: form.title.trim(),
        description: form.description.trim() || null,
        bannerImageUrl: form.bannerImageUrl.trim() || null,
        queueId: extractedQueue,
        pointsPerWin: num(form.pointsPerWin),
        pointsPerLoss: num(form.pointsPerLoss),
        streakThreshold: form.streakThreshold === '' ? null : num(form.streakThreshold),
        streakBonus: num(form.streakBonus),
        tiebreakers,
        trophyImageUrl: form.trophyImageUrl.trim() || null,
        startDate: toISO(form.startDate),
        endDate: toISO(form.endDate),
        testMode: form.testMode,
        prizes: prizes.map((p) => ({
          positionStart: num(p.positionStart),
          positionEnd: p.mode === 'single' ? num(p.positionStart) : num(p.positionEnd),
          coins: num(p.coins),
          productName: p.productName.trim() || null,
          productDesc: p.productDesc.trim() || null,
          productImageUrl: p.productImageUrl.trim() || null,
        })),
      }),
    onSuccess: (res) => navigate(`/leaderboards/${res.data.id}`),
  })

  function set(key: string, value: any) {
    setForm((f) => ({ ...f, [key]: value }))
    setErrors((prev) => ({ ...prev, [key]: undefined }))
    if (createMutation.isError) createMutation.reset()
  }

  // ── Tiebreaker ordering ──
  const availableTb = ALL_TB.filter((tb) => !tiebreakers.includes(tb))
  function moveTb(idx: number, dir: -1 | 1) {
    setTiebreakers((list) => {
      const next = [...list]
      const j = idx + dir
      if (j < 0 || j >= next.length) return next
      ;[next[idx], next[j]] = [next[j], next[idx]]
      return next
    })
  }

  // ── Prize rows ──
  function setPrize(i: number, key: keyof PrizeRow, val: string) {
    setPrizes((ps) => ps.map((p, idx) => (idx === i ? { ...p, [key]: val } : p)))
  }
  function addPrize() {
    const maxPos = prizes.reduce((m, p) => Math.max(m, num(p.positionEnd || p.positionStart)), 0)
    setPrizes((ps) => [
      ...ps,
      { mode: 'single', positionStart: String(maxPos + 1), positionEnd: String(maxPos + 1), coins: '0', productName: '', productDesc: '', productImageUrl: '' },
    ])
  }

  function validateStep(s: number): FormErrors {
    const e: FormErrors = {}
    if (s === 1) {
      if (!form.title.trim()) e.title = 'El título es obligatorio.'
      if (!extractedQueue) e.queueId = 'Pegá el link o el ID de la queue.'
      if (!form.startDate) e.startDate = 'Definí la fecha de inicio.'
      if (!form.endDate) e.endDate = 'Definí la fecha de fin.'
      if (form.startDate && form.endDate && new Date(form.endDate) <= new Date(form.startDate))
        e.endDate = 'La fecha de fin debe ser posterior a la de inicio.'
    }
    if (s === 4) {
      for (const p of prizes) {
        if (p.mode === 'range' && num(p.positionEnd) < num(p.positionStart)) {
          e.prizes = 'En los rangos, el puesto final debe ser ≥ al inicial.'
          break
        }
      }
    }
    return e
  }

  function handleNext() {
    const errs = validateStep(step)
    setErrors(errs)
    if (Object.keys(errs).length > 0) return
    setStep((s) => s + 1)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  function handleBack() {
    setErrors({})
    setStep((s) => s - 1)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  function handleSubmit() {
    const errs = { ...validateStep(1), ...validateStep(4) }
    setErrors(errs)
    if (Object.keys(errs).length > 0) {
      // jump back to the earliest step with an error
      if (errs.title || errs.queueId || errs.startDate || errs.endDate) setStep(1)
      return
    }
    createMutation.mutate()
  }

  if (!user?.isAdmin) return <div className="text-slate-400">Acceso denegado.</div>

  return (
    <div className="max-w-lg mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Crear Liga</h1>
        <p className="text-sm text-slate-500 mt-0.5">{STEP_META[step - 1].label}</p>
      </div>

      <Stepper current={step} />

      <div className="space-y-5">
        {/* STEP 1 — Datos */}
        {step === 1 && (
          <div className="space-y-5">
            <Field id="field-title" label="Título" error={errors.title} required>
              <input
                className={`input ${errors.title ? 'border-red-500 focus:ring-red-500' : ''}`}
                value={form.title}
                onChange={(e) => set('title', e.target.value)}
                placeholder="Ej: Liga Mensual de Junio"
                autoFocus
              />
            </Field>

            <Field label="Descripción" optional>
              <textarea
                className="input resize-none text-sm"
                rows={3}
                value={form.description}
                onChange={(e) => set('description', e.target.value)}
                placeholder="Contexto de la liga, premios, reglas..."
              />
            </Field>

            <Field label="Banner (URL)" optional>
              <input
                className="input text-sm"
                placeholder="https://..."
                value={form.bannerImageUrl}
                onChange={(e) => set('bannerImageUrl', e.target.value)}
              />
              {form.bannerImageUrl && (
                <img
                  src={form.bannerImageUrl}
                  alt="banner"
                  className="w-full h-24 object-cover rounded-lg border border-slate-700 mt-1"
                  onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')}
                />
              )}
              <p className="text-xs text-slate-500 mt-1">Se muestra arriba en la página de la liga.</p>
            </Field>

            <Field id="field-queueId" label="Queue de FACEIT" error={errors.queueId} required>
              <input
                className={`input text-sm font-mono ${errors.queueId ? 'border-red-500 focus:ring-red-500' : ''}`}
                value={form.queueId}
                onChange={(e) => set('queueId', e.target.value)}
                placeholder="Pegá el link de la queue o su ID"
              />
              {form.queueId && extractedQueue && (
                <p className="text-xs text-slate-500 mt-1">
                  Queue ID detectado: <span className="font-mono text-slate-300">{extractedQueue}</span>
                </p>
              )}
              <p className="text-xs text-slate-500 mt-1">
                Todos los partidos finalizados en esta queue del hub sumarán puntos automáticamente.
              </p>
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field id="field-startDate" label="Inicio" error={errors.startDate} required>
                <input
                  type="datetime-local"
                  className={`input text-sm ${errors.startDate ? 'border-red-500 focus:ring-red-500' : ''}`}
                  value={form.startDate}
                  onChange={(e) => set('startDate', e.target.value)}
                />
              </Field>
              <Field id="field-endDate" label="Fin" error={errors.endDate} required>
                <input
                  type="datetime-local"
                  className={`input text-sm ${errors.endDate ? 'border-red-500 focus:ring-red-500' : ''}`}
                  value={form.endDate}
                  onChange={(e) => set('endDate', e.target.value)}
                />
              </Field>
            </div>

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
                  <p className={`text-sm font-semibold ${form.testMode ? 'text-orange-300' : 'text-slate-300'}`}>Modo Test</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">Solo visible para vos. Invisible para el resto.</p>
                </div>
              </div>
              <div
                className={`shrink-0 w-5 h-5 rounded border-2 flex items-center justify-center transition-all ${
                  form.testMode ? 'bg-orange-500 border-orange-500 text-white' : 'border-slate-600 bg-slate-800'
                }`}
              >
                {form.testMode && (
                  <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </div>
            </button>
          </div>
        )}

        {/* STEP 2 — Puntaje */}
        {step === 2 && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Puntos por victoria">
                <NumberInput value={form.pointsPerWin} min={0} step={5} onChange={(v) => set('pointsPerWin', v)} />
              </Field>
              <Field label="Puntos restados por derrota">
                <NumberInput value={form.pointsPerLoss} min={0} step={5} onChange={(v) => set('pointsPerLoss', v)} />
              </Field>
            </div>

            <SectionLabel>Bonus por racha</SectionLabel>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Umbral (victorias seguidas)" optional>
                <NumberInput value={form.streakThreshold} min={0} allowEmpty placeholder="Sin bonus" onChange={(v) => set('streakThreshold', v)} />
              </Field>
              <Field label="Bonus por victoria en racha">
                <NumberInput value={form.streakBonus} min={0} step={5} onChange={(v) => set('streakBonus', v)} />
              </Field>
            </div>
            <p className="text-xs text-slate-500">
              Desde la {num(form.streakThreshold) || '—'}ª victoria consecutiva, cada victoria adicional suma{' '}
              <strong className="text-slate-300">+{num(form.streakBonus)}</strong> puntos extra. Una derrota corta la racha.
            </p>

            <SectionLabel>Trofeo del ganador</SectionLabel>
            <Field label="Imagen del trofeo (URL)" optional>
              <input
                className="input text-sm"
                placeholder="https://..."
                value={form.trophyImageUrl}
                onChange={(e) => set('trophyImageUrl', e.target.value)}
              />
              {form.trophyImageUrl && (
                <img
                  src={form.trophyImageUrl}
                  alt="trofeo"
                  className="w-16 h-16 object-contain rounded-lg border border-slate-700 bg-slate-800 p-1 mt-1"
                  onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')}
                />
              )}
              <p className="text-xs text-slate-500 mt-1">Se acredita en la vitrina del perfil del 1° puesto al cerrar la liga.</p>
            </Field>
          </div>
        )}

        {/* STEP 3 — Desempates */}
        {step === 3 && (
          <div className="space-y-5">
            <p className="text-sm text-slate-400">
              En caso de empate de puntos, se comparan estos criterios en orden. Arrastrá con las flechas para priorizar.
            </p>

            <div className="space-y-2">
              {tiebreakers.length === 0 && (
                <p className="text-xs text-slate-500 italic">Sin desempates — los empates se resuelven de forma determinística.</p>
              )}
              {tiebreakers.map((tb, idx) => (
                <div key={tb} className="flex items-center gap-2 rounded-lg border border-slate-700/60 bg-slate-800/40 px-3 py-2">
                  <span className="text-xs font-bold text-slate-500 w-5">{idx + 1}.</span>
                  <span className="flex-1 text-sm text-slate-200">{TB_LABELS[tb]}</span>
                  <button
                    type="button"
                    onClick={() => moveTb(idx, -1)}
                    disabled={idx === 0}
                    className="px-1.5 text-slate-400 hover:text-slate-200 disabled:opacity-30"
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    onClick={() => moveTb(idx, 1)}
                    disabled={idx === tiebreakers.length - 1}
                    className="px-1.5 text-slate-400 hover:text-slate-200 disabled:opacity-30"
                  >
                    ▼
                  </button>
                  <button
                    type="button"
                    onClick={() => setTiebreakers((t) => t.filter((x) => x !== tb))}
                    className="px-1.5 text-slate-400 hover:text-red-400"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>

            {availableTb.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-slate-400 mb-2">Agregar criterio</p>
                <div className="flex flex-wrap gap-2">
                  {availableTb.map((tb) => (
                    <button
                      key={tb}
                      type="button"
                      onClick={() => setTiebreakers((t) => [...t, tb])}
                      className="text-xs px-2.5 py-1 rounded-full bg-slate-800 border border-slate-700 text-slate-300 hover:border-brand-500/50 hover:text-brand-300 transition-colors"
                    >
                      + {TB_LABELS[tb]}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* STEP 4 — Premios */}
        {step === 4 && (
          <div className="space-y-4">
            <p className="text-sm text-slate-400">
              Definí premios por puesto o rango. Pueden incluir coins (automáticos al cerrar) y/o un producto off-platform.
            </p>

            {prizes.map((p, i) => (
              <div key={i} className="rounded-xl border border-slate-700/60 bg-slate-800/40 p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-900/60 border border-slate-700">
                    <button
                      type="button"
                      onClick={() => setPrize(i, 'mode', 'single')}
                      className={`text-xs px-2.5 py-1 rounded-md font-semibold transition-colors ${p.mode === 'single' ? 'bg-brand-500 text-white' : 'text-slate-400'}`}
                    >
                      Puesto único
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrize(i, 'mode', 'range')}
                      className={`text-xs px-2.5 py-1 rounded-md font-semibold transition-colors ${p.mode === 'range' ? 'bg-brand-500 text-white' : 'text-slate-400'}`}
                    >
                      Rango
                    </button>
                  </div>
                  {prizes.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setPrizes((ps) => ps.filter((_, idx) => idx !== i))}
                      className="text-slate-500 hover:text-red-400 text-sm"
                    >
                      ✕
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  {p.mode === 'single' ? (
                    <Field label="Puesto">
                      <NumberInput value={p.positionStart} min={1} onChange={(v) => setPrize(i, 'positionStart', v)} />
                    </Field>
                  ) : (
                    <>
                      <Field label="Desde el puesto">
                        <NumberInput value={p.positionStart} min={1} onChange={(v) => setPrize(i, 'positionStart', v)} />
                      </Field>
                      <Field label="Hasta el puesto">
                        <NumberInput value={p.positionEnd} min={num(p.positionStart) || 1} onChange={(v) => setPrize(i, 'positionEnd', v)} />
                      </Field>
                    </>
                  )}
                  <Field label="Coins" optional>
                    <NumberInput value={p.coins} min={0} step={100} onChange={(v) => setPrize(i, 'coins', v)} />
                  </Field>
                </div>

                <Field label="Producto (nombre)" optional>
                  <input
                    className="input text-sm"
                    placeholder="Ej: Skin AK-47 Redline"
                    value={p.productName}
                    onChange={(e) => setPrize(i, 'productName', e.target.value)}
                  />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Descripción del producto" optional>
                    <input
                      className="input text-sm"
                      placeholder="Field-Tested, etc."
                      value={p.productDesc}
                      onChange={(e) => setPrize(i, 'productDesc', e.target.value)}
                    />
                  </Field>
                  <Field label="Imagen del producto (URL)" optional>
                    <input
                      className="input text-sm"
                      placeholder="https://..."
                      value={p.productImageUrl}
                      onChange={(e) => setPrize(i, 'productImageUrl', e.target.value)}
                    />
                  </Field>
                </div>
                {p.productImageUrl && (
                  <img
                    src={p.productImageUrl}
                    alt="premio"
                    className="w-20 h-20 object-contain rounded-lg border border-slate-700 bg-slate-800 p-1"
                    onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')}
                  />
                )}
              </div>
            ))}

            <button
              type="button"
              onClick={addPrize}
              className="text-xs text-brand-400 hover:text-brand-300 flex items-center gap-1"
            >
              + Agregar premio
            </button>

            {errors.prizes && (
              <p className="text-xs text-red-400 flex items-center gap-1">
                <ErrIcon />
                {errors.prizes}
              </p>
            )}
          </div>
        )}

        {/* Server error */}
        {createMutation.isError && (
          <div className="flex items-start gap-2.5 px-4 py-3 rounded-lg border border-red-500/40 bg-red-500/10 text-red-400 text-sm">
            <ErrIcon className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{(createMutation.error as any)?.response?.data?.error ?? 'Error al crear la liga.'}</span>
          </div>
        )}

        {/* Navigation */}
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
            <button type="button" onClick={handleSubmit} disabled={createMutation.isPending} className="btn-primary flex-1">
              {createMutation.isPending ? 'Creando...' : '🚀 Crear Liga'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Stepper ──

function Stepper({ current }: { current: number }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center">
        {STEP_META.map((s, i) => {
          const n = i + 1
          const isDone = n < current
          const isActive = n === current
          return (
            <div key={n} className="flex items-center flex-1 last:flex-none">
              <div className="flex flex-col items-center gap-1.5 shrink-0">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all duration-300 ${
                    isDone ? 'bg-brand-500 text-white shadow-[0_0_12px_rgba(0,180,255,0.4)]' : ''
                  } ${isActive ? 'bg-slate-800 border-2 border-brand-500 text-brand-400' : ''} ${
                    !isDone && !isActive ? 'bg-slate-800 border border-slate-700 text-slate-400' : ''
                  }`}
                >
                  {isDone ? (
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  ) : (
                    n
                  )}
                </div>
                <span
                  className={`text-[10px] font-semibold hidden sm:block tracking-wide transition-colors ${
                    isActive ? 'text-slate-200' : isDone ? 'text-brand-500' : 'text-slate-400'
                  }`}
                >
                  {s.label}
                </span>
              </div>
              {i < STEP_META.length - 1 && (
                <div className="flex-1 mx-2 mb-4">
                  <div className="h-px bg-slate-700 overflow-hidden rounded-full">
                    <div className="h-full bg-brand-500 transition-all duration-500" style={{ width: isDone ? '100%' : '0%' }} />
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
      <div className="h-1 bg-slate-800 rounded-full overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-brand-600 to-brand-400 transition-all duration-500 ease-out rounded-full"
          style={{ width: `${((current - 1) / (TOTAL_STEPS - 1)) * 100}%` }}
        />
      </div>
    </div>
  )
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 pt-1">
      <span className="block w-0.5 h-3.5 rounded-full bg-brand-500 shrink-0" />
      <p className="text-[11px] font-bold uppercase tracking-widest text-slate-300">{children}</p>
    </div>
  )
}

function Field({
  id,
  label,
  error,
  required,
  optional,
  children,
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
      <label className="flex items-center gap-1.5 text-sm font-semibold text-gray-800 dark:text-slate-100">
        {label}
        {required && <span className="text-brand-400 text-xs font-bold">*</span>}
        {optional && <span className="text-[10px] font-normal text-slate-500 uppercase tracking-wider">Opcional</span>}
      </label>
      {children}
      {error && (
        <p className="text-xs text-red-400 flex items-center gap-1 mt-0.5">
          <ErrIcon />
          {error}
        </p>
      )}
    </div>
  )
}

function ErrIcon({ className = 'w-3 h-3 shrink-0' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  )
}
