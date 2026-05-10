import { useEffect, useRef, useState } from 'react'
import { FaCoins } from 'react-icons/fa6'
import { Outlet, Link, useNavigate, useLocation } from 'react-router-dom'
import { RoleOnboardingModal, PersonalDataModal } from './RoleOnboardingModal'
import { useAuth } from '../hooks/useAuth'
import { useT } from '../hooks/useT'
import { useThemeStore } from '../stores/theme.store'
import { useLocaleStore } from '../stores/locale.store'
import { LOCALES } from '../lib/i18n'
import { SteamLoginButton } from './SteamLoginButton'
import axios from 'axios'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { socket } from '../lib/socket'
import { sounds } from '../lib/sounds'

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

// ─── Check-in Toast ───────────────────────────────────────────────────────────
// Fixed overlay that appears (from any page) when a tournament check-in opens.

type CheckInNotif = { tournamentId: string; tournamentName: string }

function CheckInToast() {
  const [toasts, setToasts] = useState<CheckInNotif[]>([])

  useEffect(() => {
    const handler = (data: CheckInNotif) => {
      setToasts(prev => prev.some(t => t.tournamentId === data.tournamentId) ? prev : [...prev, data])
      sounds.checkIn()
      // Auto-dismiss after 60 s
      setTimeout(() => {
        setToasts(prev => prev.filter(t => t.tournamentId !== data.tournamentId))
      }, 60_000)
    }
    socket.on('tournament:checkin_open', handler)
    return () => { socket.off('tournament:checkin_open', handler) }
  }, [])

  if (toasts.length === 0) return null

  return (
    <div className="fixed top-16 right-4 z-[200] flex flex-col gap-2 pointer-events-none">
      {toasts.map(t => (
        <div
          key={t.tournamentId}
          className="pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-xl border border-green-500/50 bg-slate-900/95 shadow-xl backdrop-blur-sm animate-in slide-in-from-right-4 duration-300 min-w-[300px] max-w-sm"
        >
          {/* Bell icon */}
          <div className="shrink-0 w-9 h-9 rounded-full bg-green-500/15 border border-green-500/30 flex items-center justify-center text-lg">
            🔔
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold uppercase tracking-widest text-green-400">Check-in abierto</p>
            <p className="text-sm text-white font-semibold truncate">{t.tournamentName}</p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Link
              to={`/tournaments/${t.tournamentId}`}
              onClick={() => setToasts(prev => prev.filter(x => x.tournamentId !== t.tournamentId))}
              className="px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wide bg-green-500 hover:bg-green-400 text-white transition-colors"
            >
              Check-in
            </Link>
            <button
              onClick={() => setToasts(prev => prev.filter(x => x.tournamentId !== t.tournamentId))}
              className="w-6 h-6 flex items-center justify-center text-slate-500 hover:text-slate-300 transition-colors"
            >
              ✕
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}

// ─── Tournament Start Banner ──────────────────────────────────────────────────
// Shows a dismissible alert when a tournament the user is registered in
// transitions to DRAFT or ONGOING status.

type ActiveTournament = {
  id: string
  name: string
  status: string
  format: string
  type: string
}

const HUB_URL = 'https://www.faceit.com/en/hub/b13db4cd-aeae-44d4-a2ec-5a873066a3cd/overview'

// ─── Animated coin balance ────────────────────────────────────────────────────

function useAnimatedCoins(target: number) {
  const [displayed, setDisplayed] = useState(target)
  const [flash, setFlash]         = useState<'decrease' | 'increase' | null>(null)
  const prevRef = useRef(target)
  const rafRef  = useRef<number | null>(null)

  useEffect(() => {
    const from = prevRef.current
    const to   = target
    prevRef.current = to

    if (from === to) return

    // On increase (deposit/win) just snap + brief green flash
    if (to > from) {
      setDisplayed(to)
      setFlash('increase')
      const t = setTimeout(() => setFlash(null), 700)
      return () => clearTimeout(t)
    }

    // On decrease: count down with ease-out + red flash overlay
    setFlash('decrease')
    const DURATION = 650
    const start = performance.now()

    function tick(now: number) {
      const elapsed  = Math.min(now - start, DURATION)
      const progress = elapsed / DURATION
      // ease-out cubic: starts fast, slows near the end
      const eased    = 1 - Math.pow(1 - progress, 3)
      setDisplayed(Math.round(from + (to - from) * eased))
      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick)
      } else {
        setDisplayed(to)
        setTimeout(() => setFlash(null), 300)
      }
    }

    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    rafRef.current = requestAnimationFrame(tick)
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current) }
  }, [target])

  return { displayed, flash }
}

function CoinBalance({ coins, className, iconClass }: { coins: number; className: string; iconClass: string }) {
  const { displayed, flash } = useAnimatedCoins(coins)
  return (
    <Link
      to="/wallet"
      title="Tu balance de coins"
      className={[
        className,
        'relative transition-colors',
        flash === 'decrease' ? 'ring-1 ring-red-400/60 dark:ring-red-500/50'   : '',
        flash === 'increase' ? 'ring-1 ring-green-400/60 dark:ring-green-500/50' : '',
      ].join(' ')}
    >
      <span
        className={[
          'tabular-nums transition-colors duration-300',
          flash === 'decrease' ? 'text-red-500 dark:text-red-400'     : '',
          flash === 'increase' ? 'text-green-600 dark:text-green-400' : '',
        ].join(' ')}
      >
        {displayed.toLocaleString()}
      </span>
      <FaCoins className={iconClass + ' shrink-0'} />
    </Link>
  )
}

function HeldCoinsBadge({ userId }: { userId: string }) {
  const { data } = useQuery<{ totalHeldCoins: number; deposits: { id: string; totalCoinsOffer: number; releaseAt: string }[] }>({
    queryKey: ['skin-deposits-pending'],
    queryFn: () => api.get('/skin-deposits/mine/pending').then(r => r.data),
    enabled: !!userId,
    refetchInterval: 60_000,
    staleTime: 30_000,
  })

  if (!data || data.totalHeldCoins <= 0) return null

  const next = data.deposits[0]
  const tooltip = next
    ? `+${data.totalHeldCoins.toLocaleString()} coins en hold. Próxima liberación: ${new Date(next.releaseAt).toLocaleString('es-AR')}`
    : `${data.totalHeldCoins.toLocaleString()} coins en hold`

  return (
    <Link
      to="/wallet"
      className="flex items-center gap-1 text-xs font-bold text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-500/10 border border-violet-200 dark:border-violet-500/20 px-2 py-1 rounded-full hover:bg-violet-100 dark:hover:bg-violet-500/20 transition-colors tabular-nums"
      title={tooltip}
    >
      +{data.totalHeldCoins.toLocaleString()}
      <span aria-hidden="true">🔒</span>
    </Link>
  )
}

function HubJoinBanner({ userId }: { userId: string }) {
  const queryClient = useQueryClient()
  const [checking, setChecking] = useState(false)
  const [checked, setChecked] = useState(false)
  const [notFound, setNotFound] = useState(false)

  async function verify() {
    setChecking(true)
    setNotFound(false)
    try {
      const res = await axios.post('/auth/check-hub', {}, { withCredentials: true })
      if (res.data?.faceitHubMember) {
        queryClient.invalidateQueries({ queryKey: ['me'] })
      } else {
        setChecked(true)
        setNotFound(true)
      }
    } catch {
      setChecked(true)
      setNotFound(true)
    } finally {
      setChecking(false)
    }
  }

  return (
    <div className="flex items-center justify-center gap-3 px-4 py-2.5 bg-[#FF5500]/10 border-b border-[#FF5500]/40 text-sm flex-wrap">
      <span className="text-[#FF5500] font-bold shrink-0">⚠</span>
      <span className="text-gray-800 dark:text-slate-200 font-medium">
        Para jugar, primero uníte al{' '}
        <a href={HUB_URL} target="_blank" rel="noopener noreferrer" className="font-bold text-[#FF5500] underline underline-offset-2">
          HUB oficial de FACEIT
        </a>
        {' '}— todos los matches se procesan ahí.
      </span>
      <button
        onClick={verify}
        disabled={checking}
        className="shrink-0 text-xs font-semibold px-3 py-1 rounded-lg border border-[#FF5500]/50 text-[#FF5500] hover:bg-[#FF5500]/15 transition-colors disabled:opacity-60 flex items-center gap-1.5"
      >
        {checking ? (
          <>
            <span className="w-3 h-3 border-2 border-[#FF5500]/40 border-t-[#FF5500] rounded-full animate-spin inline-block" />
            Verificando...
          </>
        ) : 'Ya me uní → Verificar'}
      </button>
      {notFound && checked && (
        <span className="text-xs text-red-400 shrink-0">
          No se detectó tu membresía aún. Intentá de nuevo en unos segundos.
        </span>
      )}
    </div>
  )
}

function TournamentStartBanner({ userId }: { userId: string }) {
  const { data: activeTournaments = [] } = useQuery<ActiveTournament[]>({
    queryKey: ['my-active-tournaments'],
    queryFn: () => api.get('/tournaments/mine').then(r => r.data),
    refetchInterval: 30_000,
    enabled: !!userId,
  })

  // dismissed IDs survive re-renders but not page reload (intentional — show once per session)
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())

  // Join socket rooms for each active tournament to receive real-time status changes
  const queryClient = useQueryClient()
  useEffect(() => {
    for (const t of activeTournaments) {
      if (!socket.connected) socket.connect()
      socket.emit('client:join', t.id)
    }
  }, [activeTournaments])

  useEffect(() => {
    function onStatusChange({ tournamentId }: { tournamentId?: string; status?: string }) {
      if (tournamentId) {
        queryClient.invalidateQueries({ queryKey: ['my-active-tournaments'] })
      }
    }
    socket.on('tournament:status_change', onStatusChange)
    socket.on('tournament:started', onStatusChange)
    return () => {
      socket.off('tournament:status_change', onStatusChange)
      socket.off('tournament:started', onStatusChange)
    }
  }, [queryClient])

  const visible = activeTournaments.filter(t => !dismissed.has(t.id))
  if (visible.length === 0) return null

  return (
    <div className="space-y-2 mb-2">
      {visible.map(t => {
        const isDraft = t.status === 'DRAFT'
        const href = isDraft
          ? `/tournaments/${t.id}/draft`
          : `/tournaments/${t.id}/bracket`
        const label = isDraft ? 'Ir al Draft Room' : 'Ver el Bracket'
        return (
          <div
            key={t.id}
            className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-brand-500/40 bg-brand-500/8 dark:bg-brand-500/10"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-brand-400 shrink-0 animate-pulse inline-block" />
              <span className="text-sm font-semibold text-brand-700 dark:text-brand-300 truncate">
                {isDraft ? 'Tu torneo comenzó:' : 'Tu torneo está en curso:'}
                {' '}
                <span className="text-gray-900 dark:text-white">{t.name}</span>
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Link to={href} className="btn-primary text-xs px-4 py-1.5">
                {label} →
              </Link>
              <button
                onClick={() => setDismissed(s => new Set([...s, t.id]))}
                className="text-slate-400 hover:text-slate-200 text-xs px-1"
                aria-label="Cerrar"
              >
                ✕
              </button>
            </div>
          </div>
        )
      })}
    </div>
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

  // Ensure the socket is connected for every authenticated user so that
  // global events (check-in notifications, tournament:closed, etc.) are
  // always received regardless of which page the user is currently on.
  useEffect(() => {
    if (user && !socket.connected) socket.connect()
  }, [user])

  // When the hub banner is visible, check membership in real-time via FACEIT API
  useEffect(() => {
    if (!user || user.faceitHubMember) return
    axios.post('/auth/check-hub', {}, { withCredentials: true }).then(res => {
      if (res.data?.faceitHubMember) queryClient.invalidateQueries({ queryKey: ['me'] })
    }).catch(() => {})
  }, [user?.id])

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

  const [loggingOut, setLoggingOut] = useState(false)

  // ── Roles modal guard ────────────────────────────────────────────────────────
  // Once we've confirmed the user has a primaryRole (even once), we permanently
  // suppress the roles modal for this session. This prevents it from flashing
  // open due to any transient refetch state where primaryRole appears null.
  const [rolesConfirmed, setRolesConfirmed] = useState(false)
  useEffect(() => {
    if (user?.primaryRole) setRolesConfirmed(true)
  }, [user?.primaryRole])

  // ── Personal data modal ───────────────────────────────────────────────────────
  // Shown once per session when user has roles but no email saved.
  const PERSONAL_DATA_KEY = 'pd_modal_shown'
  const [showPersonalData, setShowPersonalData] = useState(false)

  // Trigger for users who already have roles but haven't filled their email yet.
  useEffect(() => {
    if (!user) return
    if (user.primaryRole && !user.email && !sessionStorage.getItem(PERSONAL_DATA_KEY)) {
      setShowPersonalData(true)
    }
  }, [user?.id, user?.primaryRole, user?.email])

  function handlePersonalDataClose() {
    sessionStorage.setItem(PERSONAL_DATA_KEY, '1')
    setShowPersonalData(false)
  }

  // Called after roles are saved — chain to personal data modal if no email yet.
  function handleRolesSaved() {
    if (!user?.email && !sessionStorage.getItem(PERSONAL_DATA_KEY)) {
      setShowPersonalData(true)
    }
  }

  async function handleLogout() {
    setLoggingOut(true)
    setMenuOpen(false)
    setMobileOpen(false)
    try {
      await axios.post('/auth/logout', {}, { withCredentials: true })
      queryClient.setQueryData(['me'], null)
      navigate('/')
    } finally {
      setLoggingOut(false)
    }
  }

  const currentLocale = LOCALES.find(l => l.code === locale) ?? LOCALES[0]
  const navLinks = [
    { to: '/tournaments', label: t.nav.tournaments },
    { to: '/matchmaking', label: t.nav.matchmaking },
    { to: '/marketplace', label: 'Marketplace' },
  ]

  return (
    <div className="min-h-screen flex flex-col">
      {user && !user.primaryRole && !rolesConfirmed && <RoleOnboardingModal onAfterSave={handleRolesSaved} />}
      {user && showPersonalData && <PersonalDataModal onClose={handlePersonalDataClose} />}
      {user && <CheckInToast />}

      {user && !user.faceitHubMember && (
        <HubJoinBanner userId={user.id} />
      )}

      {user && user.faceitHubMember && (() => {
        const matchesPlayed = user.faceitMatchesPlayed
          ?? (user.faceitStats ? parseInt(String((user.faceitStats as Record<string, unknown>)['Matches'] ?? '0')) || 0 : 0)
        return matchesPlayed < 250 ? (
          <div className="flex items-center justify-center gap-2 px-4 py-2.5 bg-[#FF5500]/10 border-b border-[#FF5500]/40 text-sm">
            <span className="text-[#FF5500] font-bold shrink-0">⚠</span>
            <span className="text-gray-800 dark:text-slate-200 font-medium">
              Necesitás al menos{' '}
              <span className="font-bold text-[#FF5500]">250 partidas en FACEIT</span>
              {' '}para jugar — llevás{' '}
              <span className="font-bold text-[#FF5500]">{matchesPlayed}</span>
              {' '}de 250.
            </span>
            <span
              className="ml-1 shrink-0 cursor-help text-gray-400 dark:text-slate-500 border border-gray-300 dark:border-slate-600 rounded-full w-4 h-4 flex items-center justify-center text-[10px] font-bold leading-none"
              title="Este requisito existe para evitar smurfs y cuentas nuevas en la plataforma. Solo aceptamos jugadores con historial verificable en FACEIT."
            >
              ?
            </span>
          </div>
        ) : null
      })()}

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
              <div className="flex items-center gap-1.5">
                <CoinBalance
                  coins={user.coins ?? 0}
                  className="flex items-center gap-1.5 text-sm font-bold text-yellow-600 dark:text-yellow-400 bg-yellow-50 dark:bg-yellow-500/10 border border-yellow-200 dark:border-yellow-500/20 px-2.5 py-1 rounded-full hover:bg-yellow-100 dark:hover:bg-yellow-500/20"
                  iconClass="w-3.5 h-3.5"
                />
                <HeldCoinsBadge userId={user.id} />
              </div>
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
                        <line x1="12" y1="1" x2="12" y2="23" />
                        <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
                      </svg>
                      Recargar Coins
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
                      disabled={loggingOut}
                      className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors disabled:opacity-50"
                    >
                      {loggingOut
                        ? <span className="w-4 h-4 shrink-0 inline-block rounded-full border border-current border-t-transparent animate-spin opacity-70" />
                        : <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" />
                          </svg>
                      }
                      {loggingOut ? 'Cerrando...' : t.nav.logout}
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
              <CoinBalance
                coins={user.coins ?? 0}
                className="flex items-center gap-1 text-xs font-bold text-yellow-600 dark:text-yellow-400 bg-yellow-50 dark:bg-yellow-500/10 border border-yellow-200 dark:border-yellow-500/20 px-2 py-1 rounded-full"
                iconClass="w-3 h-3"
              />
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
                      Recargar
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
                    disabled={loggingOut}
                    className="w-full flex items-center gap-2.5 px-3 py-3 rounded-xl text-sm text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors disabled:opacity-50"
                  >
                    {loggingOut
                      ? <span className="w-4 h-4 shrink-0 inline-block rounded-full border border-current border-t-transparent animate-spin opacity-70" />
                      : <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" />
                        </svg>
                    }
                    {loggingOut ? 'Cerrando...' : t.nav.logout}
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
        {user && <TournamentStartBanner userId={user.id} />}
        <Outlet />
      </main>

      <footer className="border-t border-gray-200 dark:border-slate-800 py-5">
        <div className="max-w-6xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-3">
          <span className="text-xs text-gray-400 dark:text-slate-600">
            © {new Date().getFullYear()} <span className="font-semibold text-gray-500 dark:text-slate-500">StrafeLab</span>
          </span>
          <div className="flex items-center gap-4">
            <a
              href="https://discord.gg/jQeA9AuZ9"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 text-xs text-gray-400 dark:text-slate-500 hover:text-[#5865F2] dark:hover:text-[#8b9cf4] transition-colors font-medium"
            >
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current" xmlns="http://www.w3.org/2000/svg">
                <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/>
              </svg>
              Discord
            </a>
            <span className="text-gray-200 dark:text-slate-700">·</span>
            <a
              href="https://www.faceit.com/en/hub/b13db4cd-aeae-44d4-a2ec-5a873066a3cd/overview"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 text-xs text-gray-400 dark:text-slate-500 hover:text-[#FF5500] transition-colors font-medium group"
            >
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0 fill-[#FF5500] opacity-70 group-hover:opacity-100 transition-opacity" xmlns="http://www.w3.org/2000/svg">
                <path d="M23.999 2.705a.167.167 0 0 0-.312-.1 1141.27 1141.27 0 0 0-6.053 9.375H.218c-.221 0-.301.282-.11.352 7.227 2.73 17.667 6.836 23.5 9.134.15.06.39-.08.39-.18z"/>
              </svg>
              Faceit
            </a>
          </div>
          <span className="text-xs text-gray-400 dark:text-slate-700 tracking-wide font-medium">
            Play. Draft. Win.
          </span>
        </div>
      </footer>
    </div>
  )
}
