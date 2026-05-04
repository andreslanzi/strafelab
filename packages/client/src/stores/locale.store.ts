import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type Locale = 'es' | 'pt' | 'en'

interface LocaleState {
  locale: Locale
  setLocale: (l: Locale) => void
}

export const useLocaleStore = create<LocaleState>()(
  persist(
    (set) => ({
      locale: 'es' as Locale,
      setLocale: (locale) => set({ locale }),
    }),
    { name: 'strafelab-locale' }
  )
)
