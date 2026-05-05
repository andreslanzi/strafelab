// ── Web Audio sound engine for matchmaking notifications ─────────────────────
// Uses the Web Audio API to synthesise tones — no audio files required.
// AudioContext is lazily created and resumed on first call so it respects
// browser autoplay policies (context must start after a user gesture).

let _ctx: AudioContext | null = null

function getCtx(): AudioContext | null {
  try {
    if (!_ctx) {
      _ctx = new (window.AudioContext || (window as any).webkitAudioContext)()
    }
    if (_ctx.state === 'suspended') {
      void _ctx.resume()
    }
    return _ctx
  } catch {
    return null
  }
}

// Resume suspended context on any user interaction (handles strict autoplay policy)
if (typeof document !== 'undefined') {
  const resume = () => { getCtx(); document.removeEventListener('click', resume) }
  document.addEventListener('click', resume, { once: true })
}

// ── Mute state (persisted in localStorage) ────────────────────────────────────

const STORAGE_KEY = 'mm_sounds_muted'

export function isSoundMuted(): boolean {
  try { return localStorage.getItem(STORAGE_KEY) === 'true' } catch { return false }
}

export function setSoundMuted(v: boolean): void {
  try { localStorage.setItem(STORAGE_KEY, String(v)) } catch {}
}

// ── Primitive: schedule a single note ─────────────────────────────────────────

function note(
  freq: number,
  startTime: number,
  duration: number,
  volume = 0.3,
  type: OscillatorType = 'sine',
) {
  const ac = getCtx()
  if (!ac) return
  try {
    const osc = ac.createOscillator()
    const gain = ac.createGain()
    osc.connect(gain)
    gain.connect(ac.destination)
    osc.type = type
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0, startTime)
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration)
    osc.start(startTime)
    osc.stop(startTime + duration + 0.05)
  } catch { /* ignore */ }
}

// ── Sound definitions ─────────────────────────────────────────────────────────

export const sounds = {
  /** 3 ascending alert beeps — used when match_found (accept modal) */
  matchFound() {
    if (isSoundMuted()) return
    const ac = getCtx(); if (!ac) return
    const t = ac.currentTime
    note(440, t,        0.14, 0.35, 'square')
    note(554, t + 0.18, 0.14, 0.38, 'square')
    note(659, t + 0.36, 0.22, 0.45, 'square')
  },

  /** Soft tick — someone accepted */
  acceptUpdate() {
    if (isSoundMuted()) return
    const ac = getCtx(); if (!ac) return
    note(900, ac.currentTime, 0.07, 0.18, 'sine')
  },

  /** Quick ascending chord — match starting (custom lobby or all accepted) */
  matchStart() {
    if (isSoundMuted()) return
    const ac = getCtx(); if (!ac) return
    const t = ac.currentTime
    note(523, t,        0.13, 0.28, 'sine')
    note(659, t + 0.11, 0.13, 0.28, 'sine')
    note(784, t + 0.22, 0.22, 0.35, 'sine')
  },

  /** Short victory jingle — match completed and you won */
  win() {
    if (isSoundMuted()) return
    const ac = getCtx(); if (!ac) return
    const t = ac.currentTime
    note(523,  t,        0.10, 0.28, 'sine')
    note(659,  t + 0.11, 0.10, 0.28, 'sine')
    note(784,  t + 0.22, 0.10, 0.30, 'sine')
    note(1047, t + 0.33, 0.30, 0.40, 'sine')
  },

  /** Two descending notes — match completed and you lost */
  lose() {
    if (isSoundMuted()) return
    const ac = getCtx(); if (!ac) return
    const t = ac.currentTime
    note(440, t,        0.18, 0.28, 'sine')
    note(330, t + 0.22, 0.28, 0.32, 'sine')
  },

  /** Bell chime — check-in window opened for a tournament */
  checkIn() {
    if (isSoundMuted()) return
    const ac = getCtx(); if (!ac) return
    const t = ac.currentTime
    note(1047, t,        0.18, 0.30, 'sine')
    note(1319, t + 0.20, 0.16, 0.28, 'sine')
    note(1568, t + 0.38, 0.28, 0.38, 'sine')
    note(1319, t + 0.62, 0.20, 0.22, 'sine')
  },

  /** Three urgent pulses — inactivity warning, action required */
  warning() {
    if (isSoundMuted()) return
    const ac = getCtx(); if (!ac) return
    const t = ac.currentTime
    note(520, t,        0.12, 0.40, 'square')
    note(520, t + 0.20, 0.12, 0.40, 'square')
    note(520, t + 0.40, 0.18, 0.50, 'square')
  },

  /** Two dull descending tones — match or lobby cancelled */
  cancelled() {
    if (isSoundMuted()) return
    const ac = getCtx(); if (!ac) return
    const t = ac.currentTime
    note(380, t,        0.15, 0.22, 'sine')
    note(260, t + 0.19, 0.24, 0.28, 'sine')
  },
}
