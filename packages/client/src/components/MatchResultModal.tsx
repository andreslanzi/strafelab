/**
 * Shared modal for entering match results (FACEIT URL or manual map scores).
 * Used by both BracketPage (elimination/group stage) and SwissBracketView.
 */
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useMutation } from '@tanstack/react-query'
import { api } from '../lib/api'
import type { Match } from '@drxft/shared'

interface Props {
  match: Match
  onClose: () => void
  onSaved: () => void
}

export function MatchResultModal({ match, onClose, onSaved }: Props) {
  const mapsCount   = ({ BO1: 1, BO3: 3, BO5: 5 } as Record<string, number>)[match.format] ?? 1
  const isBO1       = match.format === 'BO1'
  const isCompleted = match.status === 'COMPLETED'
  const t1 = match.team1?.name ?? `Team ${match.team1?.teamNumber}`
  const t2 = match.team2?.name ?? `Team ${match.team2?.teamNumber}`

  const [mode, setMode]           = useState<'faceit' | 'manual'>('faceit')
  const [faceitUrl, setFaceitUrl] = useState(
    match.faceitMatchId ? `https://www.faceit.com/en/cs2/room/${match.faceitMatchId}` : ''
  )
  const [mapInputs, setMapInputs] = useState(() =>
    Array.from({ length: mapsCount }, (_, i) => ({
      rounds1: match.mapResults[i]?.rounds1 ?? 0,
      rounds2: match.mapResults[i]?.rounds2 ?? 0,
    }))
  )

  const faceitMutation = useMutation({
    mutationFn: () => api.post(`/matches/${match.id}/faceit-result`, { faceitMatchUrl: faceitUrl }),
    onSuccess: () => { onSaved(); onClose() },
  })
  const manualMutation = useMutation({
    mutationFn: () =>
      api.put(`/matches/${match.id}/result`, {
        mapResults: mapInputs.map((m, i) => ({ mapNumber: i + 1, ...m })),
      }),
    onSuccess: () => { onSaved(); onClose() },
  })

  const setMap = (i: number, key: 'rounds1' | 'rounds2', val: number) =>
    setMapInputs(p => p.map((m, j) => j === i ? { ...m, [key]: val } : m))

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(6px)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm bg-slate-900 border border-slate-700/70 rounded-2xl shadow-2xl overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* â”€â”€ Header â”€â”€ */}
        <div className="px-5 pt-4 pb-3 border-b border-slate-800 bg-slate-800/50">
          <div className="flex items-start justify-between gap-3">
            {/* Teams */}
            <div className="space-y-0.5 min-w-0 flex-1">
              <p className="text-sm font-bold text-slate-100 truncate leading-tight">{t1}</p>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">vs</p>
              <p className="text-sm font-bold text-slate-100 truncate leading-tight">{t2}</p>
            </div>
            {/* Badges + close */}
            <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
              <span className="text-[10px] font-bold text-brand-400 bg-brand-500/10 border border-brand-500/20 rounded-md px-1.5 py-0.5">
                {match.format}
              </span>
              {isCompleted && (
                <span className="text-[9px] font-bold text-yellow-400 bg-yellow-500/10 border border-yellow-500/20 rounded-md px-1.5 py-0.5 uppercase tracking-wider">
                  Editando
                </span>
              )}
              <button
                onClick={onClose}
                className="w-6 h-6 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-200 hover:bg-slate-700 transition-colors text-sm"
              >
                âœ•
              </button>
            </div>
          </div>
        </div>

        {/* â”€â”€ Mode tabs â”€â”€ */}
        <div className="flex border-b border-slate-800">
          {(['faceit', 'manual'] as const).map(m => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={[
                'flex-1 py-2.5 text-xs font-bold uppercase tracking-widest transition-colors',
                mode === m
                  ? m === 'faceit'
                    ? 'text-orange-400 border-b-2 border-orange-500 -mb-px bg-orange-500/5'
                    : 'text-slate-200 border-b-2 border-slate-400 -mb-px bg-slate-700/20'
                  : 'text-slate-500 hover:text-slate-300',
              ].join(' ')}
            >
              {m === 'faceit' ? 'FACEIT URL' : 'Manual'}
            </button>
          ))}
        </div>

        {/* â”€â”€ Body â”€â”€ */}
        <div className="p-5 space-y-4">
          {mode === 'faceit' ? (
            <div className="space-y-3">
              <input
                type="text"
                autoFocus
                placeholder="https://www.faceit.com/en/cs2/room/..."
                value={faceitUrl}
                onChange={e => setFaceitUrl(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && faceitUrl.trim()) faceitMutation.mutate() }}
                className="input text-xs w-full"
              />
              {faceitMutation.isError && (
                <p className="text-red-400 text-xs">
                  {(faceitMutation.error as any)?.response?.data?.error ?? 'Error al importar'}
                </p>
              )}
              <button
                onClick={() => faceitMutation.mutate()}
                disabled={faceitMutation.isPending || !faceitUrl.trim()}
                className="btn-primary text-xs w-full py-2 disabled:opacity-50"
              >
                {faceitMutation.isPending ? 'Importandoâ€¦' : 'Importar resultado'}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Column headers */}
              <div className="flex items-center text-[10px] font-semibold uppercase tracking-wider text-slate-500 px-0.5">
                <span className="w-16 shrink-0" />
                <span className="flex-1 text-center truncate text-slate-400">{t1}</span>
                <span className="w-6 shrink-0" />
                <span className="flex-1 text-center truncate text-slate-400">{t2}</span>
              </div>

              {mapInputs.map((map, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="text-[11px] text-slate-500 w-16 shrink-0 font-medium">
                    {isBO1 ? 'Rondas' : `Mapa ${i + 1}`}
                  </span>
                  <input
                    type="number" min={0} max={30}
                    value={map.rounds1}
                    onChange={e => setMap(i, 'rounds1', +e.target.value)}
                    className="input flex-1 text-center text-sm font-bold py-2 px-1"
                  />
                  <span className="text-slate-400 font-bold text-sm shrink-0">:</span>
                  <input
                    type="number" min={0} max={30}
                    value={map.rounds2}
                    onChange={e => setMap(i, 'rounds2', +e.target.value)}
                    className="input flex-1 text-center text-sm font-bold py-2 px-1"
                  />
                </div>
              ))}

              {manualMutation.isError && (
                <p className="text-red-400 text-xs">
                  {(manualMutation.error as any)?.response?.data?.error ?? 'Error al guardar'}
                </p>
              )}

              <button
                onClick={() => manualMutation.mutate()}
                disabled={manualMutation.isPending}
                className="btn-primary text-xs w-full py-2"
              >
                {manualMutation.isPending ? 'Guardandoâ€¦' : 'Guardar resultado'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}
