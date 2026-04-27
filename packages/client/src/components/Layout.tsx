import { useEffect, useRef, useState } from 'react'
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

function StrafeLabLogo() {
  return (
    <span
      className="text-xl font-black tracking-tight select-none"
      style={{ fontFamily: 'Sora, system-ui, sans-serif' }}
    >
      <span className="text-white">Strafe</span>
      <span className="text-brand-400">Lab</span>
    </span>
  )
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      className={`w-3 h-3 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
      viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
      strokeLinecap="round" strokeLinejoin="round"
    >
      <path d="M6 9l6 6 6-6" />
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

  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  async function handleLogout() {
    setMenuOpen(false)
    await axios.post('/auth/logout', {}, { withCredentials: true })
    queryClient.setQueryData(['me'], null)
    navigate('/')
  }

  const currentLocale = LOCALES.find(l => l.code === locale) ?? LOCALES[0]

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-gray-200 dark:border-slate-800 bg-white/80 dark:bg-slate-950/80 backdrop-blur sticky top-0 z-50">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between">
          <Link to="/" className="hover:opacity-80 transition-opacity">
            <StrafeLabLogo />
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
            <Link
              to="/marketplace"
              className="text-sm text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-slate-100 transition-colors"
            >
              Marketplace
            </Link>

            {user && (
              <Link
                to="/matchmaking"
                className="hidden sm:flex items-center gap-1.5 text-sm font-bold text-yellow-600 dark:text-yellow-400 bg-yellow-50 dark:bg-yellow-500/10 border border-yellow-200 dark:border-yellow-500/20 px-2.5 py-1 rounded-full hover:bg-yellow-100 dark:hover:bg-yellow-500/20 transition-colors tabular-nums"
                title="Tu balance de coins"
              >
                {(user.coins ?? 0).toLocaleString()}
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  {/* top coin face */}
                  <ellipse cx="12" cy="5.5" rx="8" ry="2.5"/>
                  {/* top coin body */}
                  <path d="M4 5.5v3M20 5.5v3"/>
                  {/* mid coin rim */}
                  <ellipse cx="12" cy="8.5" rx="8" ry="2.5"/>
                  {/* mid coin body */}
                  <path d="M4 8.5v3M20 8.5v3"/>
                  {/* bottom coin rim */}
                  <ellipse cx="12" cy="11.5" rx="8" ry="2.5"/>
                  {/* bottom coin body */}
                  <path d="M4 11.5v3M20 11.5v3"/>
                  {/* base */}
                  <ellipse cx="12" cy="14.5" rx="8" ry="2.5"/>
                </svg>
              </Link>
            )}

            {user ? (
              /* ── User menu ── */
              <div ref={menuRef} className="relative">
                <button
                  onClick={() => setMenuOpen(v => !v)}
                  className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors"
                >
                  {user.steamAvatar && (
                    <img src={user.steamAvatar} alt={user.steamUsername} className="w-7 h-7 rounded-full" />
                  )}
                  <span className="text-sm text-gray-700 dark:text-slate-300 hidden sm:inline max-w-[120px] truncate">
                    {user.steamUsername}
                  </span>
                  <ChevronIcon open={menuOpen} />
                </button>

                {menuOpen && (
                  <div className="absolute right-0 mt-2 w-52 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg shadow-black/10 dark:shadow-black/40 py-1 z-50">

                    {/* Profile link */}
                    <Link
                      to="/profile"
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-800 transition-colors"
                    >
                      <svg className="w-4 h-4 shrink-0 text-gray-400 dark:text-slate-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="8" r="4" /><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
                      </svg>
                      Mi perfil
                    </Link>

                    <div className="h-px bg-gray-100 dark:bg-slate-800 my-1" />

                    {/* Theme toggle */}
                    <button
                      onClick={toggle}
                      className="w-full flex items-center justify-between px-4 py-2.5 text-sm text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-800 transition-colors"
                    >
                      <span className="flex items-center gap-2.5">
                        <span className="text-gray-400 dark:text-slate-500">
                          {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
                        </span>
                        {theme === 'dark' ? 'Modo claro' : 'Modo oscuro'}
                      </span>
                      <span className="text-xs text-gray-400 dark:text-slate-600 font-medium">
                        {theme === 'dark' ? '☀️' : '🌙'}
                      </span>
                    </button>

                    {/* Language selector */}
                    <div className="px-4 py-2.5">
                      <p className="text-xs text-gray-400 dark:text-slate-500 mb-2 uppercase tracking-wide font-medium">Idioma</p>
                      <div className="flex items-center gap-2">
                        {LOCALES.map(loc => (
                          <button
                            key={loc.code}
                            onClick={() => setLocale(loc.code)}
                            title={loc.label}
                            className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold transition-colors ${
                              locale === loc.code
                                ? 'bg-brand-500/10 text-brand-700 dark:text-brand-300 ring-1 ring-brand-500/40'
                                : 'text-gray-500 dark:text-slate-400 hover:bg-gray-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <img
                              src={`https://flagcdn.com/20x15/${loc.flagCode}.png`}
                              width="16"
                              height="12"
                              alt={loc.label}
                              className="rounded-[2px] block"
                            />
                            {loc.code.toUpperCase()}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="h-px bg-gray-100 dark:bg-slate-800 my-1" />

                    {/* Logout */}
                    <button
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
                    >
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" />
                      </svg>
                      {t.nav.logout}
                    </button>
                  </div>
                )}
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

      <footer className="border-t border-gray-200 dark:border-slate-800 py-5">
        <div className="max-w-6xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span className="text-xs text-gray-400 dark:text-slate-600">
            © {new Date().getFullYear()} <span className="font-semibold text-gray-500 dark:text-slate-500">StrafeLab</span>
          </span>
          <span className="text-xs text-gray-400 dark:text-slate-700 tracking-wide font-medium">
            Play. Draft. Win.
          </span>
        </div>
      </footer>
    </div>
  )
}
