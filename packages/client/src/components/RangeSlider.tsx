/**
 * RangeSlider — dual-handle range slider.
 * Two overlapping <input type="range"> elements share the same track.
 * The filled segment between handles is drawn as an absolutely-positioned div.
 */

interface RangeSliderProps {
  min: number
  max: number
  value: [number, number]
  onChange: (value: [number, number]) => void
  step?: number
}

export function RangeSlider({ min, max, value: [lo, hi], onChange, step = 1 }: RangeSliderProps) {
  const range  = max - min || 1
  const pctLo  = ((lo - min) / range) * 100
  const pctHi  = ((hi - min) / range) * 100

  // When handles overlap put the lower one on top so the user can drag left
  const loZ = lo === hi ? 'z-20' : 'z-10'
  const hiZ = lo === hi ? 'z-10' : 'z-20'

  const base = `
    absolute inset-0 w-full h-full m-0 p-0
    appearance-none bg-transparent cursor-pointer
    [&::-webkit-slider-runnable-track]:opacity-0
    [&::-webkit-slider-runnable-track]:h-px
    [&::-moz-range-track]:opacity-0
    [&::-moz-range-track]:h-px
    [&::-webkit-slider-thumb]:appearance-none
    [&::-webkit-slider-thumb]:w-[18px]
    [&::-webkit-slider-thumb]:h-[18px]
    [&::-webkit-slider-thumb]:rounded-full
    [&::-webkit-slider-thumb]:bg-white
    [&::-webkit-slider-thumb]:border-[2.5px]
    [&::-webkit-slider-thumb]:border-slate-400
    dark:[&::-webkit-slider-thumb]:bg-slate-200
    dark:[&::-webkit-slider-thumb]:border-slate-500
    [&::-webkit-slider-thumb]:shadow
    [&::-webkit-slider-thumb]:transition-transform
    [&::-webkit-slider-thumb]:duration-100
    [&::-webkit-slider-thumb]:hover:scale-110
    [&::-webkit-slider-thumb]:active:scale-110
    [&::-moz-range-thumb]:w-[18px]
    [&::-moz-range-thumb]:h-[18px]
    [&::-moz-range-thumb]:rounded-full
    [&::-moz-range-thumb]:bg-white
    [&::-moz-range-thumb]:border-[2.5px]
    [&::-moz-range-thumb]:border-slate-400
    [&::-moz-range-thumb]:shadow
  `

  return (
    <div className="w-full select-none">
      {/* Track container — height matches thumb so click area is correct */}
      <div className="relative flex items-center h-5">
        {/* Grey base track */}
        <div className="absolute inset-x-0 h-[4px] rounded-full bg-slate-200 dark:bg-slate-600" />

        {/* Blue filled segment */}
        <div
          className="absolute h-[4px] rounded-full bg-blue-500"
          style={{ left: `${pctLo}%`, right: `${100 - pctHi}%` }}
        />

        {/* Low handle */}
        <input
          type="range" min={min} max={max} step={step} value={lo}
          onChange={e => onChange([Math.min(Number(e.target.value), hi), hi])}
          className={`${base} ${loZ}`}
        />

        {/* High handle */}
        <input
          type="range" min={min} max={max} step={step} value={hi}
          onChange={e => onChange([lo, Math.max(Number(e.target.value), lo)])}
          className={`${base} ${hiZ}`}
        />
      </div>

      {/* Numeric labels under each handle */}
      <div className="relative mt-1.5 h-4">
        <span
          className="absolute -translate-x-1/2 text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums pointer-events-none"
          style={{ left: `${pctLo}%` }}
        >
          {lo}
        </span>
        {hi !== lo && (
          <span
            className="absolute -translate-x-1/2 text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums pointer-events-none"
            style={{ left: `${pctHi}%` }}
          >
            {hi}
          </span>
        )}
      </div>
    </div>
  )
}
