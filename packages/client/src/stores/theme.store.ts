import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type Theme = 'dark' | 'light'

interface ThemeState {
  theme: Theme
  toggle: () => void
  setTheme: (t: Theme) => void
}

function applyTheme(theme: Theme) {
  const root = document.documentElement
  root.classList.remove('dark', 'light')
  root.classList.add(theme)
}

export const useThemeStore = create<ThemeState>()(
  persist(
    (set, get) => ({
      theme: 'dark' as Theme,
      toggle: () => {
        const next: Theme = get().theme === 'dark' ? 'light' : 'dark'
        set({ theme: next })
        applyTheme(next)
      },
      setTheme: (theme) => {
        set({ theme })
        applyTheme(theme)
      },
    }),
    { name: 'strafelab-theme' }
  )
)

// Apply theme immediately on module load (before React renders)
try {
  const raw = localStorage.getItem('strafelab-theme')
  const saved: Theme = raw ? (JSON.parse(raw)?.state?.theme ?? 'dark') : 'dark'
  applyTheme(saved)
} catch {
  applyTheme('dark')
}
