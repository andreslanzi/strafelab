import { useEffect, useRef, useState } from 'react'
import { FaCoins } from 'react-icons/fa6'
import { Outlet, Link, useNavigate, useLocation } from 'react-router-dom'
import { RoleOnboardingModal } from './RoleOnboardingModal'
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
      className="text-2xl font-bold tracking-widest uppercase select-none"
      style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif' }}
    >
      <span className="text-gray-900 dark:text-white">Strafe</span>
      <span className="text-brand-500">Lab</span>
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

function HamburgerIcon({ open }: { open: boolean }) {
  return (
    <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {open ? (
        <>
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </>
      ) : (
        <>
          <line x1="3" y1="6" x2="21" y2="6" />
          <line x1="3" y1="12" x2="21" y2="12" />
          <line x1="3" y1="18" x2="21" y2="18" />
        </>
      )}
    </svg>
  )
}

export function Layout() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const t = useT()
  const { theme, toggle } = useThemeStore()
  const { locale, setLocale } = useLocaleStore()

  const [menuOpen, setMenuOpen] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  // Close desktop dropdown when clicking outside
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  // Close mobile menu on route change
  useEffect(() => {
    setMobileOpen(false)
  }, [location.pathname])

  // Prevent body scroll when mobile menu is open
  useEffect(() => {
    if (mobileOpen) {
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = ''
    }
    return () => { document.body.style.overflow = '' }
  }, [mobileOpen])

  async function handleLogout() {
    setMenuOpen(false)
    setMobileOpen(false)
    await axios.post('/auth/logout', {}, { withCredentials: true })
    queryClient.setQueryData(['me'], null)
    navigate('/')
  }

  const currentLocale = LOCALES.find(l => l.code === locale) ?? LOCALES[0]
  const navLinks = [
    { to: '/tournaments', label: t.nav.tournaments },
    { to: '/matchmaking', label: t.nav.matchmaking },
    { to: '/marketplace', label: 'Marketplace' },
  ]

  return (
    <div className="min-h-screen flex flex-col">
      {user && !user.primaryRole && <RoleOnboardingModal />}

      <header className="border-b border-gray-200 dark:border-slate-800/80 bg-white dark:bg-slate-950 sticky top-0 z-50">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between">

          {/* Logo */}
          <Link to="/" className="hover:opacity-80 transition-opacity shrink-0">
            <StrafeLabLogo />
          </Link>

          {/* ── Desktop nav ── */}
          <nav className="hidden md:flex items-center gap-4 lg:gap-5">
            {navLinks.map(l => {
              const active = location.pathname === l.to || location.pathname.startsWith(l.to + '/')
              return (
                <Link
                  key={l.to}
                  to={l.to}
                  className={`text-xs font-semibold uppercase tracking-widest transition-colors ${
                    active
                      ? 'text-brand-500 dark:text-brand-400'
                      : 'text-gray-500 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  {l.label}
                </Link>
              )
            })}

            {user && (
              <Link
                to="/matchmaking"
                className="flex items-center gap-1.5 text-sm font-bold text-yellow-600 dark:text-yellow-400 bg-yellow-50 dark:bg-yellow-500/10 border border-yellow-200 dark:border-yellow-500/20 px-2.5 py-1 rounded-full hover:bg-yellow-100 dark:hover:bg-yellow-500/20 transition-colors tabular-nums"
                title="Tu balance de coins"
              >
                {(user.coins ?? 0).toLocaleString()}
                <FaCoins className="w-3.5 h-3.5 shrink-0" />
              </Link>
            )}

            {user ? (
              <div ref={menuRef} className="relative">
                <button
                  onClick={() => setMenuOpen(v => !v)}
                  className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors"
                >
                  {user.steamAvatar && (
                    <img src={user.steamAvatar} alt={user.steamUsername} className="w-7 h-7 rounded-full" />
                  )}
                  <span className="text-sm text-gray-700 dark:text-slate-300 max-w-[120px] truncate">
                    {user.steamUsername}
                  </span>
                  <ChevronIcon open={menuOpen} />
                </button>

                {menuOpen && (
                  <div className="absolute right-0 mt-2 w-52 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg shadow-black/10 dark:shadow-black/40 py-1 z-50 border-t-2 border-t-brand-500">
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

                    <Link
                      to="/wallet"
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-800 transition-colors"
                    >
                      <svg className="w-4 h-4 shrink-0 text-gray-400 dark:text-slate-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="2" y="7" width="20" height="14" rx="2" /><path d="M16 3H8a2 2 0 0 0-2 2v2h12V5a2 2 0 0 0-2-2z" /><circle cx="16" cy="14" r="1.5" fill="currentColor" stroke="none" />
                      </svg>
                      Historial de coins
                    </Link>

                    <div className="h-px bg-gray-100 dark:bg-slate-800 my-1" />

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
                            <img src={`https://flagcdn.com/20x15/${loc.flagCode}.png`} width="16" height="12" alt={loc.label} className="rounded-[2px] block" />
                            {loc.code.toUpperCase()}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="h-px bg-gray-100 dark:bg-slate-800 my-1" />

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

          {/* ── Mobile right side ── */}
          <div className="flex md:hidden items-center gap-2">
            {user && (
              <Link
                to="/matchmaking"
                className="flex items-center gap-1 text-xs font-bold text-yellow-600 dark:text-yellow-400 bg-yellow-50 dark:bg-yellow-500/10 border border-yellow-200 dark:border-yellow-500/20 px-2 py-1 rounded-full tabular-nums"
              >
                {(user.coins ?? 0).toLocaleString()}
                <FaCoins className="w-3 h-3 shrink-0" />
              </Link>
            )}
            <button
              onClick={() => setMobileOpen(v => !v)}
              className="p-2 rounded-lg text-gray-600 dark:text-slate-400 hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="Menú"
            >
              <HamburgerIcon open={mobileOpen} />
            </button>
          </div>
        </div>

        {/* ── Mobile drawer ── */}
        {mobileOpen && (
          <div className="md:hidden border-t border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-950 animate-in slide-in-from-top-2 duration-150">
            {/* Nav links */}
            <div className="px-4 pt-3 pb-2 space-y-1">
              {navLinks.map(l => {
                const active = location.pathname === l.to || location.pathname.startsWith(l.to + '/')
                return (
                  <Link
                    key={l.to}
                    to={l.to}
                    className={`flex items-center gap-3 px-3 py-3 rounded-xl text-xs font-semibold uppercase tracking-widest transition-colors ${
                      active
                        ? 'text-brand-500 dark:text-brand-400 bg-brand-500/5 dark:bg-brand-500/10'
                        : 'text-gray-600 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {l.label}
                  </Link>
                )
              })}
            </div>

            {user ? (
              <>
                <div className="h-px bg-gray-100 dark:bg-slate-800 mx-4" />

                {/* User info */}
                <div className="px-4 py-3 flex items-center gap-3">
                  {user.steamAvatar && (
                    <img src={user.steamAvatar} alt={user.steamUsername} className="w-9 h-9 rounded-full shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-800 dark:text-slate-200 truncate">{user.steamUsername}</p>
                    <p className="text-xs text-gray-400 dark:text-slate-500">Ver perfil</p>
                  </div>
                  <div className="ml-auto flex items-center gap-2 shrink-0">
                    <Link
                      to="/profile"
                      className="text-xs px-3 py-1.5 rounded-lg bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-slate-400 hover:bg-gray-200 dark:hover:bg-slate-700 transition-colors"
                    >
                      Perfil
                    </Link>
                    <Link
                      to="/wallet"
                      className="text-xs px-3 py-1.5 rounded-lg bg-yellow-50 dark:bg-yellow-500/10 text-yellow-700 dark:text-yellow-400 border border-yellow-200 dark:border-yellow-500/20 hover:bg-yellow-100 dark:hover:bg-yellow-500/20 transition-colors flex items-center gap-1"
                    >
                      <FaCoins className="w-3 h-3 shrink-0" />
                      Historial
                    </Link>
                  </div>
                </div>

                <div className="h-px bg-gray-100 dark:bg-slate-800 mx-4" />

                {/* Settings row */}
                <div className="px-4 py-3 flex items-center justify-between">
                  {/* Theme toggle */}
                  <button
                    onClick={toggle}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-gray-600 dark:text-slate-400 hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
                    <span>{theme === 'dark' ? 'Modo claro' : 'Modo oscuro'}</span>
                  </button>

                  {/* Language */}
                  <div className="flex items-center gap-1.5">
                    {LOCALES.map(loc => (
                      <button
                        key={loc.code}
                        onClick={() => setLocale(loc.code)}
                        className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold transition-colors ${
                          locale === loc.code
                            ? 'bg-brand-500/10 text-brand-700 dark:text-brand-300 ring-1 ring-brand-500/40'
                            : 'text-gray-500 dark:text-slate-400 hover:bg-gray-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <img src={`https://flagcdn.com/20x15/${loc.flagCode}.png`} width="16" height="12" alt={loc.label} className="rounded-[2px] block" />
                        {loc.code.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="h-px bg-gray-100 dark:bg-slate-800 mx-4" />

                {/* Logout */}
                <div className="px-4 py-3">
                  <button
                    onClick={handleLogout}
                    className="w-full flex items-center gap-2.5 px-3 py-3 rounded-xl text-sm text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" />
                    </svg>
                    {t.nav.logout}
                  </button>
                </div>
              </>
            ) : (
              <div className="px-4 py-3">
                <SteamLoginButton className="btn-primary w-full justify-center" />
              </div>
            )}

            {/* Safe area spacing */}
            <div className="h-2" />
          </div>
        )}
      </header>

      {/* Backdrop for mobile menu */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/20 md:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <main className="flex-1 max-w-6xl mx-auto w-full px-3 sm:px-4 py-6 sm:py-8">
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
