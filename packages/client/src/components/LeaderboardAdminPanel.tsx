import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { NumberInput } from './NumberInput'
import type { LeaderboardDTO, LeaderboardTiebreaker } from '@drxft/shared'

const ALL_TB: LeaderboardTiebreaker[] = ['WINRATE', 'MATCHES_PLAYED', 'KILLS', 'KD', 'ADR', 'HS_PERCENT']
const TB_LABELS: Record<LeaderboardTiebreaker, string> = {
  WINRATE: 'Winrate %',
  MATCHES_PLAYED: 'Partidas jugadas',
  KILLS: 'Kills',
  KD: 'K/D',
  ADR: 'ADR',
  HS_PERCENT: 'HS %',
}

const num = (v: string): number => parseInt(String(v), 10) || 0

function extractQueueId(input: string): string {
  const s = (input ?? '').trim()
  const objectId = s.match(/[0-9a-fA-F]{24}/)
  if (objectId) return objectId[0].toLowerCase()
  const uuid = s.match(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/)
  if (uuid) return uuid[0].toLowerCase()
  return s
}

// UTC ISO → "YYYY-MM-DDTHH:mm" in Argentina time (UTC-3, no DST).
function toDatetimeLocal(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  const ar = new Date(d.getTime() - 3 * 60 * 60 * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${ar.getUTCFullYear()}-${pad(ar.getUTCMonth() + 1)}-${pad(ar.getUTCDate())}T${pad(ar.getUTCHours())}:${pad(ar.getUTCMinutes())}`
}
const toUTC = (local: string): string | null => (local ? new Date(local + ':00-03:00').toISOString() : null)

type PrizeRow = {
  mode: 'single' | 'range'
  positionStart: string
  positionEnd: string
  coins: string
  productName: string
  productDesc: string
  productImageUrl: string
}

function initForm(lb: LeaderboardDTO) {
  return {
    title: lb.title,
    description: lb.description ?? '',
    bannerImageUrl: lb.bannerImageUrl ?? '',
    trophyImageUrl: lb.trophyImageUrl ?? '',
    queueId: lb.queueId,
    startDate: toDatetimeLocal(lb.startDate),
    endDate: toDatetimeLocal(lb.endDate),
    pointsPerWin: String(lb.pointsPerWin),
    pointsPerLoss: String(lb.pointsPerLoss),
    streakThreshold: lb.streakThreshold == null ? '' : String(lb.streakThreshold),
    streakBonus: String(lb.streakBonus),
    testMode: lb.testMode,
  }
}

function rowsFromPrizes(lb: LeaderboardDTO): PrizeRow[] {
  return (lb.prizes ?? []).map((p) => ({
    mode: p.positionStart === p.positionEnd ? 'single' : 'range',
    positionStart: String(p.positionStart),
    positionEnd: String(p.positionEnd),
    coins: String(p.coins),
    productName: p.productName ?? '',
    productDesc: p.productDesc ?? '',
    productImageUrl: p.productImageUrl ?? '',
  }))
}

export function LeaderboardAdminPanel({ lb }: { lb: LeaderboardDTO }) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(() => initForm(lb))
  const [tiebreakers, setTiebreakers] = useState<LeaderboardTiebreaker[]>(lb.tiebreakers ?? [])
  const [prizes, setPrizes] = useState<PrizeRow[]>(() => rowsFromPrizes(lb))
  const [sponsors, setSponsors] = useState<{ imageUrl: string; linkUrl: string }[]>(() =>
    (lb.sponsors ?? []).map((s) => ({ imageUrl: s.imageUrl, linkUrl: s.linkUrl ?? '' })),
  )

  const set = (key: string, value: any) => setForm((f) => ({ ...f, [key]: value }))
  const extractedQueue = extractQueueId(form.queueId)
  const availableTb = ALL_TB.filter((tb) => !tiebreakers.includes(tb))

  function openPanel() {
    setForm(initForm(lb))
    setTiebreakers(lb.tiebreakers ?? [])
    setPrizes(rowsFromPrizes(lb))
    setSponsors((lb.sponsors ?? []).map((s) => ({ imageUrl: s.imageUrl, linkUrl: s.linkUrl ?? '' })))
    mutation.reset()
    setOpen(true)
  }

  function moveTb(idx: number, dir: -1 | 1) {
    setTiebreakers((list) => {
      const next = [...list]
      const j = idx + dir
      if (j < 0 || j >= next.length) return next
      ;[next[idx], next[j]] = [next[j], next[idx]]
      return next
    })
  }

  const setPrize = (i: number, key: keyof PrizeRow, val: string) =>
    setPrizes((ps) => ps.map((p, idx) => (idx === i ? { ...p, [key]: val } : p)))
  function addPrize() {
    const maxPos = prizes.reduce((m, p) => Math.max(m, num(p.positionEnd || p.positionStart)), 0)
    setPrizes((ps) => [
      ...ps,
      { mode: 'single', positionStart: String(maxPos + 1), positionEnd: String(maxPos + 1), coins: '0', productName: '', productDesc: '', productImageUrl: '' },
    ])
  }

  const mutation = useMutation({
    mutationFn: () =>
      api.patch(`/leaderboards/${lb.id}`, {
        title: form.title.trim(),
        description: form.description.trim() || null,
        bannerImageUrl: form.bannerImageUrl.trim() || null,
        trophyImageUrl: form.trophyImageUrl.trim() || null,
        queueId: extractedQueue,
        startDate: toUTC(form.startDate),
        endDate: toUTC(form.endDate),
        pointsPerWin: num(form.pointsPerWin),
        pointsPerLoss: num(form.pointsPerLoss),
        streakThreshold: form.streakThreshold === '' ? null : num(form.streakThreshold),
        streakBonus: num(form.streakBonus),
        tiebreakers,
        testMode: form.testMode,
        prizes: prizes.map((p) => ({
          positionStart: num(p.positionStart),
          positionEnd: p.mode === 'single' ? num(p.positionStart) : num(p.positionEnd),
          coins: num(p.coins),
          productName: p.productName.trim() || null,
          productDesc: p.productDesc.trim() || null,
          productImageUrl: p.productImageUrl.trim() || null,
        })),
        sponsors: sponsors
          .map((s) => ({ imageUrl: s.imageUrl.trim(), linkUrl: s.linkUrl.trim() || null }))
          .filter((s) => s.imageUrl),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leaderboard-detail', lb.id] })
      setOpen(false)
    },
  })

  if (!open) {
    return (
      <button
        onClick={openPanel}
        className="w-full text-left px-4 py-3 rounded-xl border border-amber-500/25 bg-amber-500/5 text-amber-300 hover:bg-amber-500/10 transition-colors text-sm font-semibold"
      >
        ⚙ Editar liga (admin)
      </button>
    )
  }

  return (
    <div className="card p-5 space-y-5 border-amber-500/25">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold uppercase tracking-wide text-amber-300">⚙ Editar liga</h2>
        <button onClick={() => setOpen(false)} className="text-xs text-slate-500 hover:text-slate-300">
          Cerrar
        </button>
      </div>

      {/* Apariencia */}
      <Section title="Apariencia">
        <Field label="Título">
          <input className="input" value={form.title} onChange={(e) => set('title', e.target.value)} />
        </Field>
        <Field label="Descripción">
          <textarea className="input resize-none text-sm" rows={2} value={form.description} onChange={(e) => set('description', e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Banner (URL)">
            <input className="input text-sm" placeholder="https://..." value={form.bannerImageUrl} onChange={(e) => set('bannerImageUrl', e.target.value)} />
            {form.bannerImageUrl && (
              <img src={form.bannerImageUrl} alt="" className="w-full h-16 object-cover rounded-lg border border-slate-700 mt-1" onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')} />
            )}
          </Field>
          <Field label="Trofeo (URL)">
            <input className="input text-sm" placeholder="https://..." value={form.trophyImageUrl} onChange={(e) => set('trophyImageUrl', e.target.value)} />
            {form.trophyImageUrl && (
              <img src={form.trophyImageUrl} alt="" className="w-14 h-14 object-contain rounded-lg border border-slate-700 bg-slate-800 p-1 mt-1" onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')} />
            )}
          </Field>
        </div>
      </Section>

      {/* Configuración */}
      <Section title="Configuración">
        <Field label="Queue (link o ID)">
          <input className="input text-sm font-mono" value={form.queueId} onChange={(e) => set('queueId', e.target.value)} />
          {form.queueId && extractedQueue && (
            <p className="text-xs text-slate-500 mt-1">Queue ID: <span className="font-mono text-slate-300">{extractedQueue}</span></p>
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Inicio">
            <input type="datetime-local" className="input text-sm" value={form.startDate} onChange={(e) => set('startDate', e.target.value)} />
          </Field>
          <Field label="Fin">
            <input type="datetime-local" className="input text-sm" value={form.endDate} onChange={(e) => set('endDate', e.target.value)} />
          </Field>
          <Field label="Puntos por victoria">
            <NumberInput value={form.pointsPerWin} min={0} step={5} onChange={(v) => set('pointsPerWin', v)} />
          </Field>
          <Field label="Puntos por derrota">
            <NumberInput value={form.pointsPerLoss} min={0} step={5} onChange={(v) => set('pointsPerLoss', v)} />
          </Field>
          <Field label="Umbral de racha">
            <NumberInput value={form.streakThreshold} min={0} allowEmpty placeholder="Sin bonus" onChange={(v) => set('streakThreshold', v)} />
          </Field>
          <Field label="Bonus por racha">
            <NumberInput value={form.streakBonus} min={0} step={5} onChange={(v) => set('streakBonus', v)} />
          </Field>
        </div>
        <p className="text-[11px] text-slate-500">
          Cambiar el puntaje afecta solo a los partidos futuros — los puntos ya otorgados no se recalculan.
        </p>
        <button
          type="button"
          onClick={() => set('testMode', !form.testMode)}
          className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg border text-sm transition-all ${
            form.testMode ? 'border-orange-500/50 bg-orange-500/8 text-orange-300' : 'border-slate-700/60 bg-slate-800/40 text-slate-400'
          }`}
        >
          <span>🧪 Modo test (oculto al público)</span>
          <span className={`w-4 h-4 rounded border flex items-center justify-center ${form.testMode ? 'bg-orange-500 border-orange-500' : 'border-slate-600'}`}>
            {form.testMode && '✓'}
          </span>
        </button>
      </Section>

      {/* Desempates */}
      <Section title="Desempates">
        <div className="space-y-2">
          {tiebreakers.map((tb, idx) => (
            <div key={tb} className="flex items-center gap-2 rounded-lg border border-slate-700/60 bg-slate-800/40 px-3 py-1.5">
              <span className="text-xs font-bold text-slate-500 w-5">{idx + 1}.</span>
              <span className="flex-1 text-sm text-slate-200">{TB_LABELS[tb]}</span>
              <button type="button" onClick={() => moveTb(idx, -1)} disabled={idx === 0} className="px-1.5 text-slate-400 hover:text-slate-200 disabled:opacity-30">▲</button>
              <button type="button" onClick={() => moveTb(idx, 1)} disabled={idx === tiebreakers.length - 1} className="px-1.5 text-slate-400 hover:text-slate-200 disabled:opacity-30">▼</button>
              <button type="button" onClick={() => setTiebreakers((t) => t.filter((x) => x !== tb))} className="px-1.5 text-slate-400 hover:text-red-400">✕</button>
            </div>
          ))}
        </div>
        {availableTb.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {availableTb.map((tb) => (
              <button key={tb} type="button" onClick={() => setTiebreakers((t) => [...t, tb])} className="text-xs px-2.5 py-1 rounded-full bg-slate-800 border border-slate-700 text-slate-300 hover:border-brand-500/50 hover:text-brand-300 transition-colors">
                + {TB_LABELS[tb]}
              </button>
            ))}
          </div>
        )}
      </Section>

      {/* Premios */}
      <Section title="Premios">
        {prizes.map((p, i) => (
          <div key={i} className="rounded-lg border border-slate-700/60 bg-slate-800/40 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-900/60 border border-slate-700">
                <button type="button" onClick={() => setPrize(i, 'mode', 'single')} className={`text-xs px-2 py-0.5 rounded font-semibold ${p.mode === 'single' ? 'bg-brand-500 text-white' : 'text-slate-400'}`}>Único</button>
                <button type="button" onClick={() => setPrize(i, 'mode', 'range')} className={`text-xs px-2 py-0.5 rounded font-semibold ${p.mode === 'range' ? 'bg-brand-500 text-white' : 'text-slate-400'}`}>Rango</button>
              </div>
              <button type="button" onClick={() => setPrizes((ps) => ps.filter((_, idx) => idx !== i))} className="text-slate-500 hover:text-red-400 text-sm">✕</button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Field label={p.mode === 'single' ? 'Puesto' : 'Desde'}>
                <NumberInput value={p.positionStart} min={1} onChange={(v) => setPrize(i, 'positionStart', v)} />
              </Field>
              {p.mode === 'range' && (
                <Field label="Hasta">
                  <NumberInput value={p.positionEnd} min={num(p.positionStart) || 1} onChange={(v) => setPrize(i, 'positionEnd', v)} />
                </Field>
              )}
              <Field label="Coins">
                <NumberInput value={p.coins} min={0} step={100} onChange={(v) => setPrize(i, 'coins', v)} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input className="input text-sm" placeholder="Producto" value={p.productName} onChange={(e) => setPrize(i, 'productName', e.target.value)} />
              <input className="input text-sm" placeholder="Imagen (URL)" value={p.productImageUrl} onChange={(e) => setPrize(i, 'productImageUrl', e.target.value)} />
            </div>
          </div>
        ))}
        <button type="button" onClick={addPrize} className="text-xs text-brand-400 hover:text-brand-300">+ Agregar premio</button>
      </Section>

      {/* Sponsors */}
      <Section title="Sponsors">
        <p className="text-[11px] text-slate-500">Logos/banners que se muestran a los costados de la página. El link es opcional.</p>
        {sponsors.map((s, i) => (
          <div key={i} className="flex items-start gap-2">
            <div className="w-12 h-12 rounded-lg bg-slate-800/60 border border-slate-700 flex items-center justify-center overflow-hidden shrink-0">
              {s.imageUrl ? (
                <img src={s.imageUrl} alt="" className="w-full h-full object-contain" onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')} />
              ) : (
                <span className="text-slate-600">🏷️</span>
              )}
            </div>
            <div className="flex-1 space-y-1.5">
              <input
                className="input text-sm"
                placeholder="Imagen (URL)"
                value={s.imageUrl}
                onChange={(e) => setSponsors((ss) => ss.map((x, idx) => (idx === i ? { ...x, imageUrl: e.target.value } : x)))}
              />
              <input
                className="input text-sm"
                placeholder="Link (opcional)"
                value={s.linkUrl}
                onChange={(e) => setSponsors((ss) => ss.map((x, idx) => (idx === i ? { ...x, linkUrl: e.target.value } : x)))}
              />
            </div>
            <button type="button" onClick={() => setSponsors((ss) => ss.filter((_, idx) => idx !== i))} className="text-slate-500 hover:text-red-400 text-sm mt-1">
              ✕
            </button>
          </div>
        ))}
        <button type="button" onClick={() => setSponsors((ss) => [...ss, { imageUrl: '', linkUrl: '' }])} className="text-xs text-brand-400 hover:text-brand-300">
          + Agregar sponsor
        </button>
      </Section>

      {mutation.isError && (
        <p className="text-sm text-red-400">{(mutation.error as any)?.response?.data?.error ?? 'Error al guardar los cambios.'}</p>
      )}

      <div className="flex items-center gap-3">
        <button onClick={() => setOpen(false)} className="btn-secondary flex-1">Cancelar</button>
        <button onClick={() => mutation.mutate()} disabled={mutation.isPending} className="btn-primary flex-1">
          {mutation.isPending ? 'Guardando...' : 'Guardar cambios'}
        </button>
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <span className="block w-0.5 h-3.5 rounded-full bg-brand-500 shrink-0" />
        <p className="text-[11px] font-bold uppercase tracking-widest text-slate-300">{title}</p>
      </div>
      {children}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <label className="text-xs font-semibold text-slate-300 dark:text-slate-300">{label}</label>
      {children}
    </div>
  )
}
