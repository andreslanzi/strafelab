/**
 * NumberInput — a styled numeric input that replaces the browser's native
 * ugly spinner arrows with custom chevron buttons that match the design system.
 *
 * Drop-in replacement for <input type="number" className="input" ...>
 * The value is kept as a string (same pattern as the rest of the forms) so the
 * field never snaps back to "0" when the user clears it.
 *
 * Clamping (min/max) is applied only on blur so that intermediate keystrokes
 * (e.g. typing "16" digit by digit) are never interrupted.
 */

import { useState, useEffect } from 'react'

interface NumberInputProps {
  value: string | number
  onChange: (value: string) => void
  min?: number
  max?: number
  step?: number
  placeholder?: string
  className?: string
  disabled?: boolean
  id?: string
  /** When true the field can be fully cleared (value becomes '') and the
   *  chevron buttons start from `min ?? 0` when the field is empty. */
  allowEmpty?: boolean
}

export function NumberInput({
  value,
  onChange,
  min,
  max,
  step = 1,
  placeholder,
  className = '',
  disabled,
  id,
  allowEmpty = false,
}: NumberInputProps) {
  // Local string kept while the user is actively typing — avoids mid-keystroke clamping.
  const [localValue, setLocalValue] = useState(String(value))
  const [focused, setFocused] = useState(false)

  // Sync from parent whenever the prop changes and the field is not focused.
  useEffect(() => {
    if (!focused) setLocalValue(String(value))
  }, [value, focused])

  const isEmpty  = localValue === ''
  const numVal   = isEmpty ? (min ?? 0) : (parseInt(localValue, 10) || 0)

  function clampAndCommit(raw: string) {
    if (raw === '') {
      if (allowEmpty) { onChange(''); setLocalValue('') }
      else { const fallback = String(min ?? 0); onChange(fallback); setLocalValue(fallback) }
      return
    }
    const n = parseInt(raw, 10)
    if (isNaN(n)) { setLocalValue(String(value)); return }
    const clamped = min !== undefined && n < min ? min : max !== undefined && n > max ? max : n
    onChange(String(clamped))
    setLocalValue(String(clamped))
  }

  function increment() {
    const base = isEmpty ? (min ?? 0) : numVal
    const next = base + step
    if (max !== undefined && next > max) return
    onChange(String(next))
    setLocalValue(String(next))
  }

  function decrement() {
    if (isEmpty) return
    const next = numVal - step
    if (min !== undefined && next < min) {
      if (allowEmpty) { onChange(''); setLocalValue(''); return }
      return
    }
    onChange(String(next))
    setLocalValue(String(next))
  }

  return (
    <div className="relative flex items-stretch">
      {/* Native input — spinners hidden via Tailwind's appearance utilities */}
      <input
        id={id}
        type="number"
        inputMode="numeric"
        value={localValue}
        onChange={e => setLocalValue(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => { setFocused(false); clampAndCommit(localValue) }}
        min={min}
        max={max}
        step={step}
        placeholder={placeholder}
        disabled={disabled}
        className={`input pr-8 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${className}`}
      />

      {/* Custom ▲▼ buttons */}
      <div className="absolute right-0 inset-y-0 flex flex-col overflow-hidden rounded-r-lg">
        {/* Divider line on the left of the button group */}
        <div className="absolute left-0 inset-y-1.5 w-px bg-gray-200 dark:bg-slate-700" />

        <button
          type="button"
          tabIndex={-1}
          onClick={increment}
          disabled={disabled || (max !== undefined && numVal >= max)}
          aria-label="Aumentar"
          className="
            flex-1 w-7 flex items-center justify-center
            text-gray-400 dark:text-slate-500
            hover:text-brand-500 hover:bg-brand-500/10
            dark:hover:text-brand-400 dark:hover:bg-brand-500/10
            disabled:opacity-30 disabled:pointer-events-none
            transition-colors duration-150
          "
        >
          <ChevronUpIcon />
        </button>

        <div className="h-px bg-gray-200 dark:bg-slate-700 mx-1" />

        <button
          type="button"
          tabIndex={-1}
          onClick={decrement}
          disabled={disabled || (!allowEmpty && min !== undefined && numVal <= min) || (allowEmpty && isEmpty)}
          aria-label="Disminuir"
          className="
            flex-1 w-7 flex items-center justify-center
            text-gray-400 dark:text-slate-500
            hover:text-brand-500 hover:bg-brand-500/10
            dark:hover:text-brand-400 dark:hover:bg-brand-500/10
            disabled:opacity-30 disabled:pointer-events-none
            transition-colors duration-150
          "
        >
          <ChevronDownIcon />
        </button>
      </div>
    </div>
  )
}

function ChevronUpIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="2 6.5 5 3.5 8 6.5" />
    </svg>
  )
}

function ChevronDownIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="2 3.5 5 6.5 8 3.5" />
    </svg>
  )
}
