import { Outlet, Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useT } from '../hooks/useT'
import { useThemeStore } from '../stores/theme.store'
import { useLocaleStore } from '../stores/locale.store'
import { LOCALES } from '../lib/i18n'
import { SteamLoginButton } from './SteamLoginButton'
import axios from 'axios'
import { useQueryClient } from '@tanstack/react-query'

function SunIcon() {
  return (
    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </svg>
  )
}

function MoonIcon() {
  return (
    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  )
}

export function Layout() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const t = useT()
  const { theme, toggle } = useThemeStore()
  const { locale, setLocale } = useLocaleStore()

  async function handleLogout() {
    await axios.post('/auth/logout', {}, { withCredentials: true })
    queryClient.setQueryData(['me'], null)
    navigate('/')
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-gray-200 dark:border-slate-800 bg-white/80 dark:bg-slate-950/80 backdrop-blur sticky top-0 z-50">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between">
          <Link to="/" className="text-xl font-bold tracking-widest text-brand-600 dark:text-brand-400">
            DRXFT
          </Link>

          <nav className="flex items-center gap-3 sm:gap-4">
            <Link
              to="/tournaments"
              className="text-sm text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-slate-100 transition-colors"
            >
              {t.nav.tournaments}
            </Link>
            <Link
              to="/matchmaking"
              className="text-sm text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-slate-100 transition-colors"
            >
              {t.nav.matchmaking}
            </Link>

            {/* Language flags */}
            <div className="flex items-center gap-0.5 border-l border-gray-200 dark:border-slate-700 pl-3">
              {LOCALES.map(loc => (
                <button
                  key={loc.code}
                  onClick={() => setLocale(loc.code)}
                  title={loc.label}
                  className={`p-0.5 rounded transition-opacity ${
                    locale === loc.code
                      ? 'opacity-100 ring-1 ring-brand-500/60 bg-brand-500/10'
                      : 'opacity-35 hover:opacity-70'
                  }`}
                >
                  <img
                    src={`https://flagcdn.com/20x15/${loc.flagCode}.png`}
                    width="20"
                    height="15"
                    alt={loc.label}
                    className="rounded-[2px] block"
                  />
                </button>
              ))}
            </div>

            {/* Theme toggle */}
            <button
              onClick={toggle}
              title={theme === 'dark' ? 'Modo claro' : 'Modo oscuro'}
              className="p-1.5 rounded-lg text-gray-500 dark:text-slate-400 hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
            </button>

            {user ? (
              <div className="flex items-center gap-3">
                <Link to="/profile" className="flex items-center gap-2">
                  {user.steamAvatar && (
                    <img src={user.steamAvatar} alt={user.steamUsername} className="w-7 h-7 rounded-full" />
                  )}
                  <span className="text-sm text-gray-700 dark:text-slate-300 hidden sm:inline">
                    {user.steamUsername}
                  </span>
                </Link>
                <button onClick={handleLogout} className="btn-ghost text-xs">
                  {t.nav.logout}
                </button>
              </div>
            ) : (
              <SteamLoginButton className="btn-primary" />
            )}
          </nav>
        </div>
      </header>

      <main className="flex-1 max-w-6xl mx-auto w-full px-4 py-8">
        <Outlet />
      </main>

      <footer className="border-t border-gray-200 dark:border-slate-800 text-center text-xs text-gray-400 dark:text-slate-600 py-4">
        DRXFT © {new Date().getFullYear()}
      </footer>
    </div>
  )
}
