import { useLocaleStore } from '../stores/locale.store'
import { translations } from '../lib/i18n'

export function useT() {
  const { locale } = useLocaleStore()
  return translations[locale]
}
