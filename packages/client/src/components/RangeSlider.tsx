/**
 * RangeSlider — dual-handle range slider.
 *
 * Uses a single div track with pointer-capture instead of two overlapping
 * <input type="range"> elements (which block each other's click areas).
 * Supports mouse and touch via the Pointer Events API.
 */

import { useRef, useCallback } from 'react'

interface RangeSliderProps {
  min: number
  max: number
  value: [number, number]
  onChange: (value: [number, number]) => void
  step?: number
}

export function RangeSlider({ min, max, value: [lo, hi], onChange, step = 1 }: RangeSliderProps) {
  const trackRef   = useRef<HTMLDivElement>(null)
  const dragging   = useRef<'lo' | 'hi' | null>(null)

  const range = max - min || 1
  const pct   = (v: number) => ((v - min) / range) * 100

  const valueFromClientX = useCallback((clientX: number): number => {
    if (!trackRef.current) return lo
    const rect  = trackRef.current.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    const raw   = min + ratio * range
    return Math.round(raw / step) * step
  }, [min, range, step, lo])

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const v = valueFromClientX(e.clientX)
    // Pick the closer handle; on a tie prefer 'lo' so it can be dragged right
    dragging.current = Math.abs(v - lo) <= Math.abs(v - hi) ? 'lo' : 'hi'
    // Apply immediately so the handle jumps to where you clicked
    if (dragging.current === 'lo') onChange([Math.min(v, hi), hi])
    else                           onChange([lo, Math.max(v, lo)])
    e.currentTarget.setPointerCapture(e.pointerId)
  }, [lo, hi, onChange, valueFromClientX])

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return
    const v = valueFromClientX(e.clientX)
    if (dragging.current === 'lo') onChange([Math.min(v, hi), hi])
    else                           onChange([lo, Math.max(v, lo)])
  }, [lo, hi, onChange, valueFromClientX])

  const onPointerUp = useCallback(() => { dragging.current = null }, [])

  const thumbCls = `
    absolute top-1/2 -translate-y-1/2 -translate-x-1/2
    w-[18px] h-[18px] rounded-full pointer-events-none
    bg-white dark:bg-slate-200
    border-[2.5px] border-slate-400 dark:border-slate-500
    shadow transition-transform duration-75
  `

  return (
    <div className="w-full select-none">
      {/* Track — all pointer events handled here */}
      <div
        ref={trackRef}
        className="relative flex items-center h-5 cursor-pointer"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {/* Grey base */}
        <div className="absolute inset-x-0 h-[4px] rounded-full bg-slate-200 dark:bg-slate-600 pointer-events-none" />

        {/* Blue filled segment */}
        <div
          className="absolute h-[4px] rounded-full bg-blue-500 pointer-events-none"
          style={{ left: `${pct(lo)}%`, right: `${100 - pct(hi)}%` }}
        />

        {/* Lo thumb */}
        <div className={thumbCls} style={{ left: `${pct(lo)}%` }} />

        {/* Hi thumb */}
        <div className={thumbCls} style={{ left: `${pct(hi)}%` }} />
      </div>

      {/* Labels */}
      <div className="relative mt-2 h-4">
        <span
          className="absolute -translate-x-1/2 text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums pointer-events-none"
          style={{ left: `${pct(lo)}%` }}
        >
          {lo}
        </span>
        {hi !== lo && (
          <span
            className="absolute -translate-x-1/2 text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums pointer-events-none"
            style={{ left: `${pct(hi)}%` }}
          >
            {hi}
          </span>
        )}
      </div>
    </div>
  )
}
