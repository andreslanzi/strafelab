import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../hooks/useAuth'
import { useT } from '../hooks/useT'
import { SteamLoginButton } from '../components/SteamLoginButton'
import { api } from '../lib/api'
import { FaCoins, FaUsers, FaTrophy } from 'react-icons/fa6'

// Minimum displayed values — shown until real data exceeds them
const STAT_FLOORS = { players: 28, mapsPlayed: 121 }

function FaceitLogo({ height = 28, className }: { height?: number; className?: string }) {
  return (
    <img
      src="/faceit-logo.png"
      alt="FACEIT"
      style={{ height, width: 'auto', display: 'inline-block' }}
      className={`dark:brightness-0 dark:invert ${className ?? ''}`}
    />
  )
}

function formatStat(n: number): string {
  if (n >= 1000) return n.toLocaleString('es-AR') + '+'
  return String(n)
}

function useStats() {
  return useQuery({
    queryKey: ['platform-stats'],
    queryFn: () => api.get<{ players: number; mapsPlayed: number }>('/stats').then(r => r.data),
    staleTime: 5 * 60 * 1000,
    retry: false,
  })
}

// Animates a number from 0 to `target` over `duration` ms using easeOutQuart
function useCountUp(target: number | null, duration = 1400): number | null {
  const [display, setDisplay] = useState<number | null>(null)
  const rafRef = useRef<number | null>(null)

  useEffect(() => {
    if (target === null) return
    const start = performance.now()
    const animate = (now: number) => {
      const elapsed = now - start
      const progress = Math.min(elapsed / duration, 1)
      // easeOutQuart
      const eased = 1 - Math.pow(1 - progress, 4)
      setDisplay(Math.round(eased * target))
      if (progress < 1) {
        rafRef.current = requestAnimationFrame(animate)
      }
    }
    rafRef.current = requestAnimationFrame(animate)
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current) }
  }, [target, duration])

  return display
}

function AnimatedStat({ target, label }: { target: number | null; label: string }) {
  const count = useCountUp(target)
  return (
    <div className="text-center">
      <div
        className="text-2xl font-bold text-brand-600 dark:text-brand-400 leading-none"
        style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif' }}
      >
        {count === null ? (
          <span className="inline-block w-10 h-5 rounded bg-gray-200 dark:bg-slate-700 animate-pulse align-middle" />
        ) : formatStat(count)}
      </div>
      <div className="text-[10px] uppercase tracking-widest text-gray-400 dark:text-slate-500 mt-1">{label}</div>
    </div>
  )
}

// ── Featured tournament banner ────────────────────────────────────────────────
// Change this ID to promote a different tournament. Set to null to hide.
const FEATURED_TOURNAMENT_ID = 'cmoszlme400028923ldogebd7'

function FeaturedTournamentBanner() {
  const { data: t, isLoading } = useQuery({
    queryKey: ['featured-tournament', FEATURED_TOURNAMENT_ID],
    queryFn: () => api.get(`/tournaments/${FEATURED_TOURNAMENT_ID}`).then(r => r.data),
    staleTime: 2 * 60 * 1000,
    retry: false,
  })

  if (isLoading || !t) return null

  // Don't show completed tournaments
  if (t.status === 'COMPLETED') return null

  const spotsLeft = t.maxPlayers != null ? t.maxPlayers - (t.confirmedCount ?? 0) : null
  const prizeDisplay = t.prizePool > 0
    ? t.prizePool.toLocaleString()
    : t.coinsWinner > 0
    ? t.coinsWinner.toLocaleString()
    : null

  const formatDate = (iso: string) =>
    new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })

  const statusLabel =
    t.status === 'REGISTRATION_OPEN'
      ? 'Inscripciones abiertas'
      : t.status === 'ONGOING'
      ? 'En curso'
      : t.registrationDeadline
      ? `Cierra el ${formatDate(t.registrationDeadline)}`
      : t.scheduledStartAt
      ? `Inicia el ${formatDate(t.scheduledStartAt)}`
      : 'Próximamente'

  return (
    <Link
      to={`/tournaments/${t.id}`}
      className="group relative block rounded-2xl overflow-hidden border border-white/10 hover:border-brand-500/50 transition-all duration-300 hover:shadow-[0_0_40px_rgba(0,180,255,0.15)] mb-2"
    >
      {/* Background image */}
      {t.bannerImageUrl ? (
        <img
          src={t.bannerImageUrl}
          alt={t.name}
          className="absolute inset-0 w-full h-full object-cover object-[center_40%] transition-transform duration-700 group-hover:scale-[1.03]"
          draggable={false}
        />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-brand-900 to-slate-900" />
      )}

      {/* Overlay gradient — stronger on bottom for readability */}
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-black/20" />

      {/* "TORNEO DESTACADO" pill top-left */}
      <div className="absolute top-3 left-3 flex items-center gap-1.5 bg-brand-500 text-white text-[10px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-full shadow-lg">
        <FaTrophy className="w-2.5 h-2.5" />
        Torneo destacado
      </div>

      {/* Status pill top-right */}
      {statusLabel && (
        <div className={`absolute top-3 right-3 text-[10px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-full shadow-lg ${
          t.status === 'REGISTRATION_OPEN' ? 'bg-green-500/90 text-white' :
          t.status === 'ONGOING'           ? 'bg-orange-500/90 text-white' :
                                             'bg-slate-700/80 text-slate-200'
        }`}>
          {statusLabel}
        </div>
      )}

      {/* Content */}
      <div className="relative z-10 flex flex-col sm:flex-row items-end sm:items-center justify-between gap-4 px-5 py-6 sm:px-8 sm:py-8 min-h-[200px]">
        <div className="space-y-1.5">
          <p className="text-xs text-brand-300 font-semibold uppercase tracking-widest">
            {t.format === 'SOLO' ? 'Solo' : t.format === 'PREMADE' ? 'Premade' : 'Draft'}
          </p>
          <h3
            className="text-2xl sm:text-3xl font-bold text-white leading-tight"
            style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif' }}
          >
            {t.name}
          </h3>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            {prizeDisplay && (
              <span className="flex items-center gap-1 text-yellow-400 font-semibold">
                <FaCoins className="w-3.5 h-3.5" />
                {prizeDisplay} coins
              </span>
            )}
            {spotsLeft !== null && spotsLeft > 0 && (
              <span className="flex items-center gap-1 text-slate-300">
                <FaUsers className="w-3.5 h-3.5" />
                {spotsLeft} cupos disponibles
              </span>
            )}
            {t.entryFee > 0 && (
              <span className="text-slate-400 text-xs">
                Fee: {t.entryFee.toLocaleString()} coins
              </span>
            )}
          </div>
        </div>

        <span className="shrink-0 inline-flex items-center gap-2 bg-brand-500 hover:bg-brand-400 text-white text-sm font-bold uppercase tracking-wider px-5 py-2.5 rounded-xl shadow-lg transition-colors duration-200 group-hover:scale-105 transform">
          {t.status === 'REGISTRATION_OPEN' ? 'Inscribirme →' : 'Ver torneo →'}
        </span>
      </div>
    </Link>
  )
}

// ── Landing page ──────────────────────────────────────────────────────────────

export function LandingPage() {
  const { user } = useAuth()
  const t = useT()
  const { data: stats } = useStats()

  return (
    <div className="flex flex-col">

      {/* ── DISCORD BAR ── */}
      <a
        href="https://discord.gg/njeh9p6ne"
        target="_blank"
        rel="noopener noreferrer"
        className="relative flex items-center justify-center gap-3 px-4 py-3.5 rounded-xl border border-[#5865F2]/35 bg-[#5865F2]/8 dark:bg-[#5865F2]/10 hover:bg-[#5865F2]/14 dark:hover:bg-[#5865F2]/20 hover:border-[#5865F2]/60 hover:shadow-[0_0_28px_rgba(88,101,242,0.18)] hover:scale-[1.012] active:scale-[0.997] transition-all duration-300 group mb-2 overflow-hidden"
      >
        {/* shimmer sweep on hover */}
        <span className="pointer-events-none absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-700 ease-in-out bg-gradient-to-r from-transparent via-[#5865F2]/10 to-transparent" />

        {/* live green dot */}
        <span className="relative flex h-2 w-2 shrink-0">
          <span className="absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-60 animate-ping" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-green-400" />
        </span>

        <DiscordIcon className="w-5 h-5 text-[#5865F2] shrink-0 group-hover:rotate-[-10deg] group-hover:scale-110 transition-transform duration-300" />
        <span className="text-sm font-semibold text-[#4752C4] dark:text-[#8b9cf4]">
          Unite a la comunidad · torneos, novedades y soporte en tiempo real
        </span>
        <span className="text-sm font-bold text-[#5865F2] shrink-0 group-hover:translate-x-1.5 transition-transform duration-300">→</span>
      </a>

      {/* ── FEATURED TOURNAMENT ── */}
      {FEATURED_TOURNAMENT_ID && <FeaturedTournamentBanner />}

      {/* ── HERO ── */}
      <section className="relative flex flex-col items-center text-center gap-8 pt-16 pb-24 overflow-hidden -mx-3 sm:-mx-4 px-3 sm:px-4">
        {/* Dark base — dark mode only */}
        <div className="absolute inset-0 hidden dark:block bg-[#070B14]" />
        {/* Background photo at very low opacity — adds depth without covering text */}
        <div className="absolute inset-0 hidden dark:block overflow-hidden">
          <img
            src="/team-photo-2.jpg"
            alt=""
            className="w-full h-full object-cover object-center opacity-[0.10]"
            draggable={false}
          />
        </div>
        {/* Gradient vignette for edges — dark mode only */}
        <div className="absolute inset-0 hidden dark:block bg-gradient-to-b from-[#070B14]/70 via-transparent to-[#070B14]/80" />
        {/* Dot grid texture — dark mode only */}
        <div
          className="absolute inset-0 hidden dark:block"
          style={{
            backgroundImage: 'radial-gradient(circle, rgba(0,180,255,0.08) 1px, transparent 1px)',
            backgroundSize: '28px 28px',
            opacity: 0.5,
          }}
        />
        {/* Central radial glow — dark mode only */}
        <div
          className="absolute inset-0 hidden dark:block pointer-events-none"
          style={{ background: 'radial-gradient(ellipse 70% 50% at 50% 30%, rgba(0,180,255,0.07) 0%, transparent 70%)' }}
        />

        {/* All content sits above the backgrounds */}
        <div className="relative z-10 flex flex-col items-center gap-8 w-full">

          {/* Accent label — line style */}
          <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.2em] text-brand-600 dark:text-brand-400">
            <span className="w-6 h-px bg-brand-500 inline-block" />
            {t.hero.badge}
            <span className="w-6 h-px bg-brand-500 inline-block" />
          </div>

          {/* Main heading */}
          <div className="space-y-4 max-w-4xl">
            <h1
              className="text-5xl sm:text-7xl md:text-8xl font-bold uppercase tracking-tight leading-none text-gray-900 dark:text-white"
              style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif' }}
            >
              Strafe<span className="text-brand-500">Lab</span>
            </h1>
            <p
              className="text-lg sm:text-2xl md:text-3xl font-semibold uppercase tracking-widest text-gray-600 dark:text-slate-300"
              style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif' }}
            >
              {t.hero.headline}
            </p>
            <p className="text-sm md:text-base text-gray-500 dark:text-slate-400 max-w-lg mx-auto leading-relaxed">
              {t.hero.sub}
            </p>
          </div>

          {/* CTA buttons */}
          <div className="flex flex-wrap gap-4 justify-center">
            {user ? (
              <Link to="/matchmaking" className="btn-primary text-sm font-bold uppercase tracking-widest px-8 py-3">
                {t.hero.cta_play}
              </Link>
            ) : (
              <SteamLoginButton className="btn-primary text-sm font-bold uppercase tracking-widest px-8 py-3 flex items-center gap-2">
                <SteamIcon />
                {t.hero.cta_steam}
              </SteamLoginButton>
            )}
            <Link to="/tournaments" className="btn-secondary text-sm font-semibold uppercase tracking-widest px-6 py-3">
              {t.hero.cta_tournaments}
            </Link>
          </div>

          {/* Stats strip */}
          <div className="flex flex-wrap gap-8 justify-center pt-4 border-t border-gray-200 dark:border-white/5 w-full max-w-sm">
            <AnimatedStat
              target={stats ? Math.max(stats.players, STAT_FLOORS.players) : null}
              label="Jugadores"
            />
            <AnimatedStat
              target={stats ? Math.max(stats.mapsPlayed, STAT_FLOORS.mapsPlayed) : null}
              label="Partidas"
            />
            <div className="text-center">
              <div
                className="text-2xl font-bold text-brand-600 dark:text-brand-400 leading-none"
                style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif' }}
              >
                #1
              </div>
              <div className="text-[10px] uppercase tracking-widest text-gray-400 dark:text-slate-500 mt-1">LATAM CS2</div>
            </div>
          </div>

          {/* Trust signals */}
          <div className="flex flex-wrap gap-x-5 gap-y-2 justify-center items-center text-[11px] text-gray-400 dark:text-slate-600">
            <FaceitLogo height={16} />
            <span className="text-gray-300 dark:text-slate-700">·</span>
            <span>{t.hero.trust_2}</span>
            <span className="text-gray-300 dark:text-slate-700">·</span>
            <span>{t.hero.trust_3}</span>
          </div>
        </div>
      </section>

      {/* ── FACEIT INTEGRATION STRIP ── */}
      <section className="py-10 border-t border-gray-200 dark:border-slate-800/60">
        <div
          className="rounded-2xl border border-[#FF5500]/25 dark:border-[#FF5500]/20 overflow-hidden"
          style={{ background: 'linear-gradient(135deg, rgba(255,85,0,0.04) 0%, transparent 60%)' }}
        >
          <div className="flex flex-col md:flex-row items-center gap-6 px-6 py-6 md:px-10 md:py-8">
            {/* Logo + headline */}
            <div className="flex flex-col items-center md:items-start gap-3 md:min-w-[200px]">
              <FaceitLogo height={40} />
              <p className="text-[11px] uppercase tracking-[0.2em] text-gray-400 dark:text-slate-500 font-semibold">
                Plataforma oficial integrada
              </p>
            </div>

            {/* Divider — vertical on md+ */}
            <div className="hidden md:block w-px self-stretch bg-[#FF5500]/15" />
            <div className="md:hidden w-full h-px bg-[#FF5500]/15" />

            {/* Features grid */}
            <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-4">
              {[
                { icon: '🔗', title: 'Jugadores verificados', desc: 'Solo cuentas FACEIT reales. ELO, nivel y stats sincronizados.' },
                { icon: '⚡', title: 'Resultados automáticos', desc: 'El marcador se importa directo de tu sala de FACEIT. Sin reportes manuales.' },
                { icon: '🎯', title: 'Rangos reales', desc: 'Matchmaking por nivel FACEIT. Partidas justas, siempre.' },
              ].map(f => (
                <div key={f.title} className="flex items-start gap-3">
                  <span className="text-xl shrink-0 mt-0.5">{f.icon}</span>
                  <div>
                    <p className="text-sm font-bold text-gray-800 dark:text-slate-100 leading-snug">{f.title}</p>
                    <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5 leading-snug">{f.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── DRAFT ── */}
      <section className="py-16 border-t border-gray-200 dark:border-slate-800/60">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-12 items-center">
          <div className="space-y-6">
            <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-brand-600 dark:text-brand-400">
              <span className="w-4 h-px bg-brand-500 inline-block" />{t.draft.label}
            </span>
            <h2 className="text-3xl md:text-4xl font-bold text-gray-900 dark:text-white leading-snug whitespace-pre-line">
              {t.draft.title}
            </h2>
            <p className="text-gray-500 dark:text-slate-400 leading-relaxed">
              {t.draft.sub}
            </p>
            <ul className="space-y-3">
              {[t.draft.b1, t.draft.b2, t.draft.b3].map(text => (
                <li key={text} className="flex items-start gap-3 text-sm text-gray-600 dark:text-slate-300">
                  <span className="mt-1.5 w-1 h-1 rounded-full bg-brand-500 shrink-0 inline-block" />
                  <span>{text}</span>
                </li>
              ))}
            </ul>
            <Link to="/tournaments" className="btn-secondary inline-flex px-6 py-2.5 text-sm">
              {t.draft.cta}
            </Link>
          </div>

          {/* Draft preview visual */}
          <div className="card dark:border-slate-700 dark:bg-slate-800/60 space-y-3 p-5">
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wide">
                {t.draft.preview_label}
              </span>
              <span className="flex items-center gap-1.5 text-xs text-green-600 dark:text-green-400">
                <span className="w-1.5 h-1.5 rounded-full bg-green-500 dark:bg-green-400 animate-pulse inline-block" />
                {t.draft.preview_live}
              </span>
            </div>
            {[
              { team: 'Team xX_headshotr', pick: 'devGOD', role: 'IGL', elo: 2140, roleColor: 'bg-purple-500/20 text-purple-400 border-purple-500/30' },
              { team: 'Team clutchmaster', pick: 'awpOrNothing', role: 'AWPer', elo: 2310, roleColor: 'bg-red-500/20 text-red-400 border-red-500/30' },
              { team: 'Team xX_headshotr', pick: 'rushB_cyka', role: 'Entry', elo: 1980, roleColor: 'bg-orange-500/20 text-orange-400 border-orange-500/30' },
            ].map((row, i) => (
              <div key={i} className="flex items-center gap-3 text-sm py-2 border-b border-gray-100 dark:border-slate-700/50 last:border-0">
                <span className={`text-xs font-bold px-2 py-0.5 rounded ${i % 2 === 0 ? 'bg-brand-500/20 text-brand-700 dark:text-brand-300' : 'bg-orange-500/20 text-orange-700 dark:text-orange-300'}`}>
                  Pick {i + 1}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-gray-800 dark:text-slate-200 font-medium truncate">{row.pick}</span>
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${row.roleColor} shrink-0`}>{row.role}</span>
                  </div>
                  <span className="text-xs text-gray-400 dark:text-slate-500">{row.team}</span>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-xs text-yellow-600 dark:text-yellow-400 font-semibold">{row.elo} ELO</span>
                </div>
              </div>
            ))}
            <div className="flex items-center gap-2 pt-1 animate-pulse">
              <span className="w-2 h-2 rounded-full bg-yellow-400 inline-block" />
              <span className="text-xs text-yellow-600 dark:text-yellow-300 font-semibold">
                {t.draft.preview_turn} Team clutchmaster...
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* ── PREMIOS / ECONOMÍA ── */}
      <section className="py-16 border-t border-gray-200 dark:border-slate-800/60">
        <div className="flex flex-col items-center text-center gap-2 mb-10">
          <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-brand-600 dark:text-brand-400">
            <span className="w-4 h-px bg-brand-500 inline-block" />{t.prizes.label}<span className="w-4 h-px bg-brand-500 inline-block" />
          </span>
          <h2 className="text-3xl md:text-4xl font-bold text-gray-900 dark:text-white">
            {t.prizes.title}
          </h2>
          <p className="text-base text-gray-500 dark:text-slate-400 max-w-lg mt-2">
            {t.prizes.sub}
          </p>
        </div>

        {/* FACEIT integration callout */}
        <div className="flex items-center justify-center gap-4 mb-8 px-4 py-3 rounded-xl border border-[#FF5500]/30 bg-[#FF5500]/5">
          <FaceitLogo height={20} />
          <span className="text-sm font-semibold text-gray-700 dark:text-slate-200">{t.prizes.no_commission}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
          {[
            { title: t.prizes.c1_title, desc: t.prizes.c1_desc, highlight: false },
            { title: t.prizes.c2_title, desc: t.prizes.c2_desc, highlight: true },
            { title: t.prizes.c3_title, desc: t.prizes.c3_desc, highlight: false },
          ].map(({ title, desc, highlight }) => (
            <div
              key={title}
              className={`card space-y-3 py-6 px-5 ${highlight ? 'border-brand-500/40 bg-brand-50 dark:bg-brand-900/15' : ''}`}
            >
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-brand-500 shrink-0 inline-block" />
                <span className="text-xs font-bold uppercase tracking-widest text-gray-500 dark:text-slate-400">{title}</span>
              </div>
              <p className="text-sm text-gray-600 dark:text-slate-300 leading-relaxed">{desc}</p>
            </div>
          ))}
        </div>

        {/* Tier strip — matching system for 1v1 & 5v5 */}
        <div className="mb-8">
          <p className="text-xs text-center text-gray-400 dark:text-slate-500 uppercase tracking-widest mb-3">{t.mm.tiers_title}</p>
          <div className="grid grid-cols-3 gap-3">
            {[
              { range: t.mm.tier_low, label: t.mm.tier_low_label, color: 'border-green-500/30 bg-green-500/5 text-green-600 dark:text-green-400' },
              { range: t.mm.tier_mid, label: t.mm.tier_mid_label, color: 'border-yellow-500/30 bg-yellow-500/5 text-yellow-600 dark:text-yellow-400' },
              { range: t.mm.tier_high, label: t.mm.tier_high_label, color: 'border-red-500/30 bg-red-500/5 text-red-600 dark:text-red-400' },
            ].map(({ range, label, color }) => (
              <div key={range} className={`rounded-lg border px-3 py-3 text-center ${color}`}>
                <div className="text-sm font-bold" style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif' }}>{range}</div>
                <div className="text-[10px] uppercase tracking-widest opacity-80 mt-0.5">{label}</div>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-center text-gray-400 dark:text-slate-600 mt-2">{t.mm.tier_note}</p>
        </div>

        <div className="text-center">
          <Link to="/matchmaking" className="btn-primary px-8 py-3">
            {t.prizes.cta}
          </Link>
        </div>
      </section>

      {/* ── TORNEOS ── */}
      <section className="py-16 border-t border-gray-200 dark:border-slate-800/60">
        <div className="flex flex-col items-center text-center gap-2 mb-10">
          <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-brand-600 dark:text-brand-400">
            <span className="w-4 h-px bg-brand-500 inline-block" />{t.tournaments.label}<span className="w-4 h-px bg-brand-500 inline-block" />
          </span>
          <h2 className="text-3xl md:text-4xl font-bold text-gray-900 dark:text-white">
            {t.tournaments.title}
          </h2>
          <p className="text-gray-500 dark:text-slate-400 max-w-lg mt-2">
            {t.tournaments.sub}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
          {([
            { n: '01', title: t.tournaments.f1_title, desc: t.tournaments.f1_desc },
            { n: '02', title: t.tournaments.f2_title, desc: t.tournaments.f2_desc },
            { n: '03', title: t.tournaments.f3_title, desc: t.tournaments.f3_desc },
            { n: '04', title: t.tournaments.f4_title, desc: t.tournaments.f4_desc },
          ] as const).map(({ n, title, desc }) => (
            <div key={title} className="card flex gap-4 items-start hover:border-brand-500/25 dark:hover:border-brand-500/25 hover:bg-brand-500/5 dark:hover:bg-brand-500/5 transition-colors">
              <span
                className="text-2xl font-bold text-brand-500/40 dark:text-brand-500/30 shrink-0 leading-none mt-0.5 select-none"
                style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif' }}
              >
                {n}
              </span>
              <div>
                <h3 className="font-semibold text-gray-800 dark:text-slate-100 mb-1">{title}</h3>
                <p className="text-sm text-gray-500 dark:text-slate-400 leading-relaxed">{desc}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="text-center">
          <Link to="/tournaments" className="btn-primary px-8 py-3">
            {t.tournaments.cta}
          </Link>
        </div>
      </section>

      {/* ── PERFIL ── */}
      <section className="py-16 border-t border-gray-200 dark:border-slate-800/60">
        <div className="flex flex-col items-center text-center gap-2 mb-10">
          <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-brand-600 dark:text-brand-400">
            <span className="w-4 h-px bg-brand-500 inline-block" />{t.profile.label}<span className="w-4 h-px bg-brand-500 inline-block" />
          </span>
          <h2 className="text-3xl md:text-4xl font-bold text-gray-900 dark:text-white">
            {t.profile.title}
          </h2>
          <p className="text-gray-500 dark:text-slate-400 max-w-lg mt-2">
            {t.profile.sub}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
          {[
            {
              title: t.profile.s1_title,
              items: [t.profile.s1_i1, t.profile.s1_i2, t.profile.s1_i3],
            },
            {
              title: t.profile.s2_title,
              items: [t.profile.s2_i1, t.profile.s2_i2, t.profile.s2_i3],
            },
            {
              title: t.profile.s3_title,
              items: [t.profile.s3_i1, t.profile.s3_i2, t.profile.s3_i3],
            },
          ].map(({ title, items }) => (
            <div key={title} className="card space-y-3">
              <h3 className="font-bold text-base text-gray-800 dark:text-slate-100 pb-2 border-b border-gray-100 dark:border-slate-700/50">{title}</h3>
              <ul className="space-y-2">
                {items.map(item => (
                  <li key={item} className="flex items-start gap-2 text-sm text-gray-500 dark:text-slate-400">
                    <span className="mt-1.5 w-1 h-1 rounded-full bg-brand-500/60 shrink-0 inline-block" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="text-center">
          {user ? (
            <Link to="/profile" className="btn-secondary px-6 py-2.5 text-sm">
              {t.profile.cta}
            </Link>
          ) : (
            <SteamLoginButton className="btn-secondary px-6 py-2.5 text-sm flex items-center gap-2 mx-auto w-fit">
              <SteamIcon />
              {t.profile.cta}
            </SteamLoginButton>
          )}
        </div>
      </section>

      {/* ── REQUISITOS ── */}
      <section className="py-10 border-t border-gray-200 dark:border-slate-800/60">
        <div className="card dark:border-slate-700 dark:bg-slate-800/40">
          <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
            <h3 className="font-semibold text-gray-700 dark:text-slate-200 text-sm uppercase tracking-wide">
              {t.req.title}
            </h3>
            <FaceitLogo height={18} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            {[t.req.r1, t.req.r2, t.req.r3].map(req => (
              <div key={req} className="flex items-start gap-2.5">
                <span className="mt-1.5 w-1 h-1 rounded-full bg-brand-500 shrink-0 inline-block" />
                <span className="text-gray-500 dark:text-slate-400">{req}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── CLOSER ── */}
      <section className="relative py-20 border-t border-gray-200 dark:border-slate-800/60 flex flex-col items-center text-center gap-8 overflow-hidden -mx-3 sm:-mx-4 px-3 sm:px-4">
        {/* Bottom electric glow — dark mode only */}
        <div
          className="absolute inset-0 hidden dark:block pointer-events-none"
          style={{ background: 'radial-gradient(ellipse 80% 60% at 50% 100%, rgba(0,180,255,0.06) 0%, transparent 70%)' }}
        />
        <div className="relative z-10 flex flex-col items-center gap-8 w-full">
          <div className="space-y-4 max-w-2xl">
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-bold text-gray-900 dark:text-white leading-tight">
              {t.closer.title_1}<br />
              <span className="text-brand-600 dark:text-brand-400">{t.closer.title_2}</span>
            </h2>
            <p className="text-gray-500 dark:text-slate-400 text-lg">
              {t.closer.sub}
            </p>
          </div>

          <div className="flex flex-wrap gap-6 justify-center text-sm">
            {[t.closer.b1, t.closer.b2, t.closer.b3].map(item => (
              <div key={item} className="flex items-center gap-2 text-gray-600 dark:text-slate-300">
                <span className="w-1.5 h-1.5 rounded-full bg-brand-500 dark:bg-brand-400 inline-block" />
                {item}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-4 justify-center">
            {user ? (
              <Link to="/matchmaking" className="btn-primary text-sm font-bold uppercase tracking-widest px-10 py-4">
                {t.closer.cta}
              </Link>
            ) : (
              <SteamLoginButton className="btn-primary text-sm font-bold uppercase tracking-widest px-10 py-4 flex items-center gap-3">
                <SteamIcon />
                {t.closer.cta_steam}
              </SteamLoginButton>
            )}
          </div>

          <p className="text-xs text-gray-400 dark:text-slate-600">{t.closer.tagline}</p>
        </div>
      </section>

    </div>
  )
}

function DiscordIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? 'w-5 h-5'} viewBox="0 0 127.14 96.36" fill="currentColor">
      <path d="M107.7 8.07A105.15 105.15 0 0 0 81.47 0a72.06 72.06 0 0 0-3.36 6.83 97.68 97.68 0 0 0-29.11 0A72.37 72.37 0 0 0 45.64 0a105.89 105.89 0 0 0-26.25 8.09C2.79 32.65-1.71 56.6.54 80.21a105.73 105.73 0 0 0 32.17 16.15 77.7 77.7 0 0 0 6.89-11.11 68.42 68.42 0 0 1-10.85-5.18c.91-.66 1.8-1.34 2.66-2a75.57 75.57 0 0 0 64.32 0c.87.71 1.76 1.39 2.66 2a68.68 68.68 0 0 1-10.87 5.19 77 77 0 0 0 6.89 11.1 105.25 105.25 0 0 0 32.19-16.14c2.64-27.38-4.51-51.11-18.9-72.14ZM42.45 65.69C36.18 65.69 31 60 31 53s5-12.74 11.43-12.74S54 46 53.89 53s-5.05 12.69-11.44 12.69Zm42.24 0C78.41 65.69 73.25 60 73.25 53s5-12.74 11.44-12.74S96.23 46 96.12 53s-5.04 12.69-11.43 12.69Z" />
    </svg>
  )
}

function SteamIcon() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 496 512" fill="currentColor">
      <path d="M496 256c0 137-111.2 248-248.4 248-113.8 0-209.7-76.3-239-180.4l99.2 41.1c10.4 25.7 40.8 45.1 72.2 42.9 47.5-3.3 83.4-42.5 83.4-90.1V256h68.8c0 80.8-65.5 146.4-146.3 146.4-65.9 0-121.6-43.2-141.1-102.8L0 250.5c24.4 134.6 143.5 237.5 247.6 237.5 137.2 0 248.4-111 248.4-248V256zM155.4 325.7c0-4.7.7-9.4 2.1-13.9l-76-31.5C77.9 295.5 76 310.5 76 325.8c0 80.8 65.4 146.4 146.1 146.4 46.4 0 87.7-21.4 114.8-55.1l-70.1-29c-13.2 18.1-34.4 29.8-58.6 29.8-40.3-.1-72.8-32.7-72.8-72.2zm231.1-187c-46.4 0-84.1 37.8-84.1 84.3 0 5.8.6 11.5 1.8 16.9l72.3-29.9c11.7-4.9 25.1.6 29.9 12.4 4.9 11.7-.6 25.1-12.4 29.9l-71.9 29.8c16.5 20.1 41.2 33 69.2 33 49.2 0 89.1-40 89.1-89.2.1-49.4-39.8-87.2-93.9-87.2z" />
    </svg>
  )
}
