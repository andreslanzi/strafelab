import { useEffect, useRef } from 'react'
import { IoWarningOutline, IoTrashOutline, IoInformationCircleOutline, IoCheckmarkCircleOutline } from 'react-icons/io5'

export interface ConfirmModalProps {
  open: boolean
  title: string
  message?: React.ReactNode
  /** 'default' = info blue | 'danger' = red | 'warning' = yellow | 'success' = green */
  variant?: 'default' | 'danger' | 'warning' | 'success'
  confirmLabel?: string
  cancelLabel?: string
  /** Omit onCancel to render alert-only mode (single OK button) */
  onCancel?: () => void
  onConfirm: () => void
  /** If provided, renders a text input below the message (prompt mode) */
  inputLabel?: string
  inputPlaceholder?: string
  inputValue?: string
  onInputChange?: (value: string) => void
  loading?: boolean
}

const VARIANT_STYLES = {
  default: {
    icon: <IoInformationCircleOutline className="w-6 h-6" />,
    iconBg: 'bg-brand-500/10 text-brand-400',
    confirmBtn: 'btn-primary',
  },
  danger: {
    icon: <IoTrashOutline className="w-6 h-6" />,
    iconBg: 'bg-red-500/10 text-red-400',
    confirmBtn:
      'inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ' +
      'bg-red-600 hover:bg-red-700 text-white disabled:opacity-50',
  },
  warning: {
    icon: <IoWarningOutline className="w-6 h-6" />,
    iconBg: 'bg-yellow-500/10 text-yellow-400',
    confirmBtn:
      'inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ' +
      'bg-yellow-500 hover:bg-yellow-600 text-black disabled:opacity-50',
  },
  success: {
    icon: <IoCheckmarkCircleOutline className="w-6 h-6" />,
    iconBg: 'bg-green-500/10 text-green-400',
    confirmBtn:
      'inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ' +
      'bg-green-600 hover:bg-green-700 text-white disabled:opacity-50',
  },
}

export function ConfirmModal({
  open,
  title,
  message,
  variant = 'default',
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  onCancel,
  onConfirm,
  inputLabel,
  inputPlaceholder,
  inputValue,
  onInputChange,
  loading = false,
}: ConfirmModalProps) {
  const confirmBtnRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // Focus confirm button (or input if in prompt mode) when modal opens
  useEffect(() => {
    if (!open) return
    const el = inputRef.current ?? confirmBtnRef.current
    setTimeout(() => el?.focus(), 50)
  }, [open])

  // ESC key closes (calls onCancel if available, else onConfirm)
  useEffect(() => {
    if (!open) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') (onCancel ?? onConfirm)()
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [open, onCancel, onConfirm])

  if (!open) return null

  const styles = VARIANT_STYLES[variant]
  const isPromptMode = inputLabel !== undefined || inputPlaceholder !== undefined

  return (
    /* Backdrop */
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) (onCancel ?? onConfirm)() }}
    >
      {/* Panel */}
      <div
        className="w-full max-w-md rounded-xl border border-gray-200 dark:border-slate-700/70 bg-white dark:bg-slate-900 shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
      >
        {/* Header */}
        <div className="flex items-start gap-4 p-5 border-b border-gray-100 dark:border-slate-800">
          <div className={`shrink-0 rounded-full p-2 ${styles.iconBg}`}>
            {styles.icon}
          </div>
          <div className="flex-1 pt-0.5">
            <h2
              id="modal-title"
              className="text-base font-semibold text-gray-900 dark:text-slate-100"
            >
              {title}
            </h2>
            {message && (
              <p className="mt-1 text-sm text-gray-500 dark:text-slate-400 leading-relaxed">
                {message}
              </p>
            )}
          </div>
        </div>

        {/* Input (prompt mode) */}
        {isPromptMode && (
          <div className="px-5 pt-4 pb-0">
            {inputLabel && (
              <label className="block text-xs text-gray-500 dark:text-slate-400 mb-1.5">
                {inputLabel}
              </label>
            )}
            <input
              ref={inputRef}
              type="text"
              className="input w-full text-sm"
              placeholder={inputPlaceholder ?? ''}
              value={inputValue ?? ''}
              onChange={(e) => onInputChange?.(e.target.value)}
            />
          </div>
        )}

        {/* Actions */}
        <div className="flex items-center justify-end gap-2 p-4">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              disabled={loading}
              className="btn-secondary text-sm"
            >
              {cancelLabel}
            </button>
          )}
          <button
            ref={confirmBtnRef}
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={styles.confirmBtn + (loading ? ' opacity-50 cursor-not-allowed' : '')}
          >
            {loading ? 'Procesando…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
