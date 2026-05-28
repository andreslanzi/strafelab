import { useState, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { FaCoins, FaWhatsapp, FaDiscord } from 'react-icons/fa6'
import { api } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import type { Tournament, TournamentStatus } from '@drxft/shared'

// ─── useDominantColor — extracts dominant vibrant RGB from an image via canvas ─
function useDominantColor(imageUrl: string | null | undefined): string | null {
  const [rgb, setRgb] = useState<string | null>(null)

  useEffect(() => {
    if (!imageUrl) { setRgb(null); return }
    let cancelled = false

    const img = new Image()
    img.crossOrigin = 'anonymous'

    img.onload = () => {
      if (cancelled) return
      try {
        const SIZE = 60
        const canvas = document.createElement('canvas')
        canvas.width  = SIZE
        canvas.height = SIZE
        const ctx = canvas.getContext('2d')
        if (!ctx) return
        ctx.drawImage(img, 0, 0, SIZE, SIZE)
        const { data } = ctx.getImageData(0, 0, SIZE, SIZE)

        // Collect pixels — skip near-black, near-white and transparent
        let rSum = 0, gSum = 0, bSum = 0, count = 0
        let bestSat = -1, bestR = 0, bestG = 0, bestB = 0

        for (let i = 0; i < data.length; i += 4 * 3) {
          const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3]
          if (a < 100) continue
          const brightness = (r + g + b) / 3
          if (brightness < 25 || brightness > 230) continue

          // Saturation (simple HSL approximation)
          const max = Math.max(r, g, b), min = Math.min(r, g, b)
          const sat = max === 0 ? 0 : (max - min) / max

          rSum += r; gSum += g; bSum += b; count++

          // Track most saturated pixel for the accent colour
          if (sat > bestSat) { bestSat = sat; bestR = r; bestG = g; bestB = b }
        }

        if (count === 0) return

        // Blend: 60% most-saturated pixel + 40% average → vivid but not garish
        const avgR = rSum / count, avgG = gSum / count, avgB = bSum / count
        const finalR = Math.round(bestR * 0.6 + avgR * 0.4)
        const finalG = Math.round(bestG * 0.6 + avgG * 0.4)
        const finalB = Math.round(bestB * 0.6 + avgB * 0.4)
        setRgb(`${finalR},${finalG},${finalB}`)
      } catch {
        // CORS blocked — fail silently
      }
    }

    img.onerror = () => { if (!cancelled) setRgb(null) }
    img.src = imageUrl
    return () => { cancelled = true }
  }, [imageUrl])

  return rgb
}

const TYPE_LABELS: Record<string, string> = {
  GROUP_STAGE:        'Grupos + Playoff',
  DIRECT_ELIMINATION: 'Eliminación directa',
  DOUBLE_ELIMINATION: 'Doble Eliminación',
  SWISS:              'Swiss System',
}

const FORMAT_LABELS: Record<string, string> = {
  DRAFT: 'Draft',
  PREMADE: 'Premade',
}

const STATUS_LABELS: Record<TournamentStatus, string> = {
  UPCOMING: 'Próximamente',
  REGISTRATION_OPEN: 'Inscripciones abiertas',
  DRAFT: 'En draft',
  ONGOING: 'En curso',
  COMPLETED: 'Finalizado',
}

type WinnerEntry = {
  steamUsername: string
  steamAvatar: string | null
  faceitTeamName: string | null
  faceitTeamAvatar: string | null
}

type ParticipantPreview = {
  steamAvatar: string | null
  steamUsername: string
  faceitTeamAvatar: string | null
  faceitTeamName: string | null
}

type TournamentWithCounts = Tournament & {
  prizePool: number
  isRegistered: boolean
  winners?: WinnerEntry[]
  runnerUp?: WinnerEntry[]
  participants: ParticipantPreview[]
  waitlistedCount?: number
}


/** Returns "2d 14h" / "5h 30m" / "45m" from a future date. Null if past or null. */
function getCountdown(dateStr: string | null | undefined): string | null {
  if (!dateStr) return null
  const diff = new Date(dateStr).getTime() - Date.now()
  if (diff <= 0) return null
  const totalMinutes = Math.floor(diff / 60_000)
  const days  = Math.floor(totalMinutes / 1440)
  const hours = Math.floor((totalMinutes % 1440) / 60)
  const mins  = totalMinutes % 60
  if (days > 0)  return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${mins}m`
  return `${mins}m`
}

/** Format date as "17 MAY · 15:00" */
function formatEventDate(dateStr: string): string {
  const d    = new Date(dateStr)
  const opts: Intl.DateTimeFormatOptions = { timeZone: 'America/Argentina/Buenos_Aires' }
  const day   = d.toLocaleString('es-AR', { ...opts, day: 'numeric' })
  const month = d.toLocaleString('es-AR', { ...opts, month: 'short' }).replace('.', '').toUpperCase()
  const time  = d.toLocaleString('es-AR', { ...opts, hour: '2-digit', minute: '2-digit', hour12: false })
  return `${day} ${month} · ${time}`
}

// ─── Status theme ─────────────────────────────────────────────────────────────
// ─── Status theme ─────────────────────────────────────────────────────────────
// DESIGN SYSTEM: status color lives ONLY in the 3px left stripe.
// Card background is always flat surface-1 (bg-slate-900). No tinted fills.
// No glow box-shadows — depth is communicated by surface lift only.
const STATUS_THEME: Record<TournamentStatus, {
  stripe: string; tint: string; glowRgb: string; badge: string; barBase: string; barGlowRgb: string
}> = {
  REGISTRATION_OPEN: {
    stripe: 'bg-emerald-500', tint: 'bg-slate-900/60', glowRgb: '16,185,129',
    badge: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
    barBase: 'bg-gradient-to-r from-emerald-600 to-emerald-400', barGlowRgb: '16,185,129',
  },
  ONGOING: {
    stripe: 'bg-blue-500', tint: 'bg-slate-900/60', glowRgb: '59,130,246',
    badge: 'bg-blue-500/15 text-blue-400 border-blue-500/25',
    barBase: 'bg-gradient-to-r from-blue-600 to-blue-400', barGlowRgb: '59,130,246',
  },
  DRAFT: {
    stripe: 'bg-violet-500', tint: 'bg-slate-900/60', glowRgb: '139,92,246',
    badge: 'bg-violet-500/15 text-violet-400 border-violet-500/25',
    barBase: 'bg-gradient-to-r from-violet-600 to-violet-400', barGlowRgb: '139,92,246',
  },
  UPCOMING: {
    stripe: 'bg-slate-500', tint: 'bg-slate-900/60', glowRgb: '100,116,139',
    badge: 'bg-slate-700/60 text-slate-300 border-slate-600/40',
    barBase: 'bg-gradient-to-r from-brand-600 to-brand-400', barGlowRgb: '6,182,212',
  },
  COMPLETED: {
    stripe: 'bg-slate-700', tint: 'bg-slate-900/60', glowRgb: '51,65,85',
    badge: 'bg-slate-800/60 text-slate-500 border-slate-700/40',
    barBase: 'bg-slate-600', barGlowRgb: '100,116,139',
  },
}

// ─── Page ────────────────────────────────────────────────────────────────────
export function TournamentsPage() {
  const { user } = useAuth()

  const { data: upcoming = [], isLoading: loadingUpcoming } = useQuery<TournamentWithCounts[]>({
    queryKey: ['tournaments', 'upcoming'],
    queryFn: () => api.get('/tournaments?tab=upcoming').then(r => r.data),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  })

  const { data: past = [], isLoading: loadingPast } = useQuery<TournamentWithCounts[]>({
    queryKey: ['tournaments', 'past'],
    queryFn: () => api.get('/tournaments?tab=past').then(r => r.data),
  })

  const isLoading = loadingUpcoming && loadingPast

  const myActive      = upcoming.filter(t => t.isRegistered)
  const otherUpcoming = upcoming.filter(t => !t.isRegistered)

  return (
    <div className="relative space-y-6">

      {/* ── WhatsApp Channel Banner ── */}
      <a
        href="https://whatsapp.com/channel/0029VbDJuiyInlqXMezKXG08"
        target="_blank"
        rel="noopener noreferrer"
        className="group flex items-center gap-3 sm:gap-4 rounded-xl border border-[#25D366]/25 bg-[#25D366]/8 dark:bg-[#25D366]/8 hover:bg-[#25D366]/14 hover:border-[#25D366]/40 transition-all duration-200 px-4 py-3 sm:px-5"
        style={{ background: 'rgba(37,211,102,0.07)' }}
      >
        <div className="flex items-center justify-center w-9 h-9 rounded-full shrink-0" style={{ background: 'rgba(37,211,102,0.15)' }}>
          <FaWhatsapp className="w-5 h-5" style={{ color: '#25D366' }} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-slate-100 leading-tight">
            ¡Sumate al canal de WhatsApp de StrafeLab!
          </p>
          <p className="text-xs text-slate-400 mt-0.5 leading-snug hidden sm:block">
            Recibí avisos de nuevos torneos, inscripciones y novedades de la plataforma antes que nadie.
          </p>
        </div>
        <span
          className="shrink-0 text-xs font-bold uppercase tracking-wider px-3 py-1.5 rounded-full transition-all duration-200 group-hover:scale-105"
          style={{ background: '#25D366', color: '#fff' }}
        >
          Unirme
        </span>
      </a>

      {/* ── Discord Banner ── */}
      <a
        href="https://discord.gg/gYgMAJtWwn"
        target="_blank"
        rel="noopener noreferrer"
        className="group flex items-center gap-3 sm:gap-4 rounded-xl border border-[#5865F2]/25 hover:bg-[#5865F2]/10 hover:border-[#5865F2]/40 transition-all duration-200 px-4 py-3 sm:px-5"
        style={{ background: 'rgba(88,101,242,0.07)' }}
      >
        <div className="flex items-center justify-center w-9 h-9 rounded-full shrink-0" style={{ background: 'rgba(88,101,242,0.15)' }}>
          <FaDiscord className="w-5 h-5" style={{ color: '#5865F2' }} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-slate-100 leading-tight">
            ¡Unite al servidor de Discord de StrafeLab!
          </p>
          <p className="text-xs text-slate-400 mt-0.5 leading-snug hidden sm:block">
            Chateá con la comunidad, encontrá equipo y enteráte de todo en tiempo real.
          </p>
        </div>
        <span
          className="shrink-0 text-xs font-bold uppercase tracking-wider px-3 py-1.5 rounded-full transition-all duration-200 group-hover:scale-105"
          style={{ background: '#5865F2', color: '#fff' }}
        >
          Unirme
        </span>
      </a>

      {/* ── Header ── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Torneos</h1>
        <div className="flex items-center gap-2">
          {(user?.isAdmin || user?.canOrganize) && (
            <Link to="/tournaments/new" className="btn-primary text-sm px-3 py-1.5">+ Torneo</Link>
          )}
          <Link to="/tournaments/leaderboard" className="btn-secondary text-sm px-3 py-1.5">Leaderboards</Link>
        </div>
      </div>

      {/* ── Skeletons ── */}
      {isLoading && (
        <div className="flex flex-col gap-3">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="rounded-xl border border-slate-700/60 bg-slate-900/60 animate-pulse h-[88px] xs:h-[100px]" />
          ))}
        </div>
      )}

      {/* ── Upcoming / Active section ── */}
      {!loadingUpcoming && (
        <section className="space-y-2.5">
          <div className="flex items-center gap-2 mb-3">
            <span className="block w-0.5 h-4 rounded-full bg-brand-500 shrink-0" />
            <h2 className="text-[10px] font-black uppercase tracking-[0.2em] text-brand-400">
              Próximos &amp; activos
            </h2>
            {upcoming.some(t => t.status === 'ONGOING' || t.status === 'DRAFT') && (
              <span className="w-2 h-2 rounded-full bg-brand-400 animate-pulse" />
            )}
          </div>

          {upcoming.length === 0 ? (
            <div className="rounded-xl border border-slate-800 border-dashed py-10 text-center text-slate-400 text-sm">
              No hay torneos próximos.
            </div>
          ) : (
            <>
              {/* Mis torneos primero */}
              {myActive.length > 0 && (
                <>
                  <div className="flex items-center gap-1.5 mb-1.5">
                    <span className="text-[9px] font-bold uppercase tracking-widest text-brand-400/70">Inscripto</span>
                  </div>
                  {myActive.map(t => <TournamentCard key={t.id} tournament={t} highlight />)}
                  {otherUpcoming.length > 0 && (
                    <div className="pt-2 flex items-center gap-1.5">
                      <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Otros</span>
                    </div>
                  )}
                </>
              )}
              {otherUpcoming.map(t => <TournamentCard key={t.id} tournament={t} />)}
            </>
          )}
        </section>
      )}

      {/* ── Completed section ── */}
      {!loadingPast && past.length > 0 && (
        <section className="space-y-2.5 pt-4">
          <div className="flex items-center gap-2 mb-3">
            <span className="block w-0.5 h-4 rounded-full bg-slate-600 shrink-0" />
            <h2 className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">
              Finalizados
            </h2>
          </div>
          {past.map(t => <TournamentCard key={t.id} tournament={t} />)}
        </section>
      )}

    </div>
  )
}

// ─── PlayerAvatarList (winners section for completed tournaments) ──────────────
function PlayerAvatarList({ players, label, isPremade, compact = false }: {
  players: WinnerEntry[]; label: string; isPremade?: boolean; compact?: boolean
}) {
  if (isPremade && players.length > 0 && players[0].faceitTeamName) {
    const captain = players[0]
    if (compact) return (
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="text-[10px] text-slate-500 shrink-0">{label}</span>
        {captain.faceitTeamAvatar
          ? <img src={captain.faceitTeamAvatar} alt={captain.faceitTeamName ?? ''} className="w-5 h-5 rounded object-cover shrink-0" />
          : <div className="w-5 h-5 rounded bg-slate-700 flex items-center justify-center text-[9px] font-black text-slate-400 shrink-0">{(captain.faceitTeamName ?? '?').slice(0, 2).toUpperCase()}</div>}
        <span className="text-xs font-semibold text-slate-200 truncate min-w-0">{captain.faceitTeamName}</span>
      </div>
    )
    return (
      <div className="mt-3 pt-3 border-t border-slate-700/50">
        <p className="text-[10px] text-slate-500 uppercase tracking-wide mb-1.5">{label}</p>
        <div className="flex items-center gap-2">
          {captain.faceitTeamAvatar
            ? <img src={captain.faceitTeamAvatar} alt={captain.faceitTeamName ?? ''} className="w-7 h-7 rounded-md object-cover shrink-0" />
            : <div className="w-7 h-7 rounded-md bg-slate-700 shrink-0 flex items-center justify-center text-[10px] font-black text-slate-400">{(captain.faceitTeamName ?? '?').slice(0, 2).toUpperCase()}</div>}
          <span className="text-sm font-semibold text-slate-100 truncate">{captain.faceitTeamName}</span>
        </div>
      </div>
    )
  }

  if (compact) return (
    <div className="flex items-center gap-1.5 flex-wrap">
      <span className="text-[10px] text-slate-500">{label}</span>
      {players.slice(0, 5).map(p => (
        <div key={p.steamUsername} className="flex items-center gap-1 bg-slate-800/80 rounded px-1.5 py-0.5">
          {p.steamAvatar && <img src={p.steamAvatar} alt="" className="w-3.5 h-3.5 rounded-full" />}
          <span className="text-[10px] text-slate-300">{p.steamUsername}</span>
        </div>
      ))}
      {players.length > 5 && <span className="text-[10px] text-slate-500">+{players.length - 5}</span>}
    </div>
  )

  return (
    <div className="mt-3 pt-3 border-t border-slate-700/50">
      <p className="text-[10px] text-slate-500 uppercase tracking-wide mb-1.5">{label}</p>
      <div className="flex flex-wrap gap-1">
        {players.map(p => (
          <div key={p.steamUsername} className="flex items-center gap-1 bg-slate-800 rounded px-1.5 py-0.5">
            {p.steamAvatar && <img src={p.steamAvatar} alt="" className="w-4 h-4 rounded-full" />}
            <span className="text-[11px] text-slate-200">{p.steamUsername}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── TournamentCard ───────────────────────────────────────────────────────────
function TournamentCard({ tournament: t, highlight = false }: { tournament: TournamentWithCounts; highlight?: boolean }) {
  const isCompleted = t.status === 'COMPLETED'
  const isPaid      = t.entryFee > 0
  const isFull      = t.maxPlayers !== null && t.confirmedCount >= t.maxPlayers
  const spotsLeft   = t.maxPlayers !== null ? t.maxPlayers - t.confirmedCount : null
  const fillPct     = t.maxPlayers !== null && t.maxPlayers > 0
    ? Math.min(100, Math.round((t.confirmedCount / t.maxPlayers) * 100))
    : null

  const startDate  = t.scheduledStartAt ?? t.startedAt ?? null
  const startLabel = startDate
    ? formatEventDate(startDate)
    : t.registrationDeadline
      ? `Cierra ${formatEventDate(t.registrationDeadline)}`
      : null

  const isFixedPrize = t.useFixedPrizes ?? false
  // Fixed prizes: show sum of 1st + 2nd place (not the accumulated pool)
  // Paid pool: show prizePool (grows with entry fees)
  // Free: show coinsWinner + coinsRunnerUp
  const totalPrize = isFixedPrize
    ? (t.coinsWinner + (t.coinsRunnerUp ?? 0))
    : isPaid
      ? t.prizePool
      : (t.coinsWinner + (t.coinsRunnerUp ?? 0))

  const faceitReq = (t.minFaceitLevel !== null || t.maxFaceitLevel !== null)
    ? `Lv ${t.minFaceitLevel ?? 1}–${t.maxFaceitLevel ?? 10}`
    : null

  const countdown = !isCompleted ? getCountdown(startDate) : null

  const theme = STATUS_THEME[t.status] ?? STATUS_THEME.COMPLETED

  // Trophy dominant color — used for card gradient when trophy is present
  const trophyColor = useDominantColor(t.trophyImageUrl)

  // Bar color — override on fill threshold
  const barFill    = isFull                          ? 'bg-gradient-to-r from-red-500 to-red-400'    :
                     fillPct !== null && fillPct > 80 ? 'bg-gradient-to-r from-orange-500 to-amber-400' :
                     theme.barBase
  const barGlowRgb = isFull                          ? '239,68,68'  :
                     fillPct !== null && fillPct > 80 ? '251,146,60' :
                     theme.barGlowRgb

  // Badge styles
  const formatBadgeClass =
    t.format === 'DRAFT'   ? 'bg-purple-500/10 text-purple-300/80 border-purple-500/20' :
    t.format === 'PREMADE' ? 'bg-teal-500/10 text-teal-300/80 border-teal-500/20'       :
    'bg-slate-700/40 text-slate-400/80 border-slate-600/25'

  const typeBadgeClass =
    t.type === 'GROUP_STAGE'        ? 'bg-blue-500/10 text-blue-300/80 border-blue-500/20'       :
    t.type === 'DIRECT_ELIMINATION' ? 'bg-orange-500/10 text-orange-300/80 border-orange-500/20' :
    t.type === 'DOUBLE_ELIMINATION' ? 'bg-red-500/10 text-red-300/80 border-red-500/20'          :
    'bg-brand-500/10 text-brand-300/80 border-brand-500/20'

  // Container — gold REMOVED from border (top accent line only)
  const containerClass = [
    'group relative flex flex-row items-stretch rounded-xl border overflow-hidden',
    'transition-all duration-200 ease-out',
    'hover:scale-[1.004] hover:-translate-y-0.5',
    highlight
      ? 'border-brand-500/50 hover:border-brand-400/70'
      : 'border-slate-700/45 hover:border-brand-500/35',
    highlight
      ? 'hover:shadow-[0_6px_28px_rgba(0,0,0,0.5)]'
      : 'hover:shadow-[0_4px_24px_rgba(0,0,0,0.4)]',
    theme.tint,
  ].join(' ')

  return (
    <Link to={`/tournaments/${t.id}`} className={containerClass}>

      {/* ── Top accent line — gold for official, cyan for registered ── */}
      {(t.isOfficial || highlight) && (
        <div className={`absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent to-transparent ${
          t.isOfficial ? 'via-yellow-400/65' : 'via-brand-400/55'
        }`} />
      )}

      {/* ── Trophy dominant-color wash — subtle atmospheric gradient ── */}
      {trophyColor && (
        <div
          className="absolute inset-0 pointer-events-none transition-opacity duration-700"
          style={{ background: `radial-gradient(ellipse 70% 120% at 100% 50%, rgba(${trophyColor},0.13), transparent 65%)` }}
        />
      )}

      {/* ── Ambient corner glow on hover ── */}
      <div
        className="absolute inset-0 pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-300"
        style={{ background: `radial-gradient(ellipse 280px 150px at 0% 0%, rgba(${trophyColor ?? theme.glowRgb},0.11), transparent 65%)` }}
      />

      {/* ── Status stripe ── */}
      <div className={`w-[3px] shrink-0 ${theme.stripe}`} />

      {/* ── Card body ── */}
      <div className="flex-1 flex flex-col sm:flex-row min-w-0">

        {/* ── LEFT: Info ─────────────────────────────────── */}
        <div className="flex-1 flex flex-col gap-2 px-4 py-3 min-w-0">

          {/* Row A: badges */}
          <div className="flex flex-wrap items-center gap-1">
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${theme.badge}`}>
              {STATUS_LABELS[t.status]}
            </span>
            {t.isOfficial && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-yellow-400/15 text-yellow-300 border border-yellow-400/35">
                ⭐ Oficial
              </span>
            )}
            {(t as any).testMode && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-300 border border-orange-500/35">
                🧪 Test
              </span>
            )}
            {t.isRegistered && !isCompleted && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-brand-500/20 text-brand-300 border border-brand-400/40">
                ✓ Inscripto
              </span>
            )}
            <span className={`text-[10px] font-medium px-2 py-0.5 rounded border ${formatBadgeClass}`}>
              {FORMAT_LABELS[t.format] ?? t.format}
            </span>
            <span className={`text-[10px] font-medium px-2 py-0.5 rounded border ${typeBadgeClass}`}>
              {TYPE_LABELS[t.type] ?? t.type}
            </span>
            {faceitReq && (
              <span className="text-[10px] font-medium px-2 py-0.5 rounded border bg-orange-950/30 text-orange-400/80 border-orange-500/20">
                FACEIT {faceitReq}
              </span>
            )}
          </div>

          {/* Row B: title + mobile countdown */}
          <div className="flex flex-col gap-0.5 min-w-0">
            <h2 className="text-[26px] font-bold text-white truncate leading-tight tracking-tight group-hover:text-white transition-colors">
              {t.name}
            </h2>
            {/* Countdown — mobile only (desktop is in activity panel) */}
            {countdown && (
              <div className="sm:hidden flex items-center gap-1.5 mt-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-brand-400 animate-pulse shrink-0" />
                <span className="text-[11px] font-semibold text-brand-400/90">en {countdown}</span>
              </div>
            )}
          </div>

          {/* Spacer pushes metrics to bottom */}
          <div className="flex-1" />

          {/* Row C: flat metrics (non-completed) */}
          {!isCompleted && (
            <div className="flex flex-wrap items-start gap-2 xs:gap-4 sm:gap-5">

              {/* CUPOS */}
              <div className="flex flex-col gap-[3px]">
                <span className="text-[9px] font-semibold text-slate-500 uppercase tracking-widest leading-none">Cupos</span>
                <span className={`text-[13px] font-extrabold tabular-nums leading-none ${
                  isFull
                    ? 'text-red-400'
                    : spotsLeft !== null && spotsLeft <= 5
                      ? 'text-orange-400'
                      : 'text-slate-100'
                }`}>
                  {t.maxPlayers !== null ? `${t.confirmedCount}/${t.maxPlayers}` : String(t.confirmedCount)}
                </span>
              </div>

              {/* ENTRADA */}
              <div className="flex flex-col gap-[3px]">
                <span className="text-[9px] font-semibold text-slate-500 uppercase tracking-widest leading-none">Costo de entrada</span>
                {isPaid ? (
                  <span className="text-[13px] font-extrabold tabular-nums leading-none text-slate-100 flex items-center gap-0.5">
                    <FaCoins className="w-2.5 h-2.5 text-yellow-400 shrink-0" />
                    {t.entryFee.toLocaleString()}
                  </span>
                ) : (
                  <span className="text-[13px] font-extrabold tabular-nums leading-none text-emerald-400">Gratis</span>
                )}
              </div>

              {/* PREMIOS */}
              {totalPrize > 0 && (
                <div className="flex flex-col gap-[3px]">
                  <span className="text-[9px] font-semibold text-slate-500 uppercase tracking-widest leading-none">Premio</span>
                  {isFixedPrize ? (
                    <span className="text-[13px] font-extrabold tabular-nums leading-none text-green-400 flex items-center gap-0.5">
                      <span className="text-[11px] font-black leading-none">$</span>
                      {totalPrize.toLocaleString()}
                    </span>
                  ) : (
                    <span className="text-[13px] font-extrabold tabular-nums leading-none text-yellow-400 flex items-center gap-0.5">
                      <FaCoins className="w-2.5 h-2.5 shrink-0" />
                      {totalPrize.toLocaleString()}
                    </span>
                  )}
                </div>
              )}

              {/* INICIO */}
              {startLabel && (
                <div className="flex flex-col gap-[3px]">
                  <span className="text-[9px] font-semibold text-slate-500 uppercase tracking-widest leading-none">Inicio</span>
                  <span className="text-[13px] font-extrabold tabular-nums leading-none text-slate-200">{startLabel}</span>
                </div>
              )}

              {/* Mobile CTA */}
              <span className="sm:hidden ml-auto self-center shrink-0 inline-flex items-center gap-1 border border-slate-600/50 text-slate-400 rounded-lg px-3 py-1.5 text-xs font-bold transition-all duration-200 group-hover:border-brand-400/60 group-hover:text-brand-300">
                Ver
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </span>
            </div>
          )}

          {/* Completed: winners */}
          {isCompleted && t.winners && t.winners.length > 0 && (
            <PlayerAvatarList players={t.winners} label="🏆 Campeones" isPremade={t.format === 'PREMADE'} compact />
          )}
          {isCompleted && t.runnerUp && t.runnerUp.length > 0 && (
            <PlayerAvatarList players={t.runnerUp} label="🥈 Sub" isPremade={t.format === 'PREMADE'} compact />
          )}
        </div>

        {/* ── Trophy image — shown between columns when available ── */}
        {t.trophyImageUrl && !isCompleted && (
          <div className="hidden sm:flex items-center justify-center w-[88px] shrink-0 border-l border-slate-700/25 overflow-hidden relative">
            <img
              src={t.trophyImageUrl}
              alt="Trofeo"
              className="h-full w-full object-cover opacity-60 group-hover:opacity-80 transition-opacity duration-300"
              style={{ maskImage: 'linear-gradient(to right, transparent 0%, black 30%, black 70%, transparent 100%)' }}
              loading="lazy"
              decoding="async"
            />
          </div>
        )}

        {/* ── RIGHT: Activity panel (desktop, non-completed only) ── */}
        {!isCompleted && (
          <div className="hidden sm:flex flex-col justify-between w-[196px] shrink-0 px-4 py-3.5 border-l border-slate-700/30">

            {/* Progress section */}
            <div className="flex flex-col gap-2">
              {/* Label row */}
              <div className="flex items-center justify-between">
                <span className="text-[9px] font-semibold text-slate-500 uppercase tracking-widest">{t.format === 'PREMADE' ? 'Equipos' : 'Jugadores'}</span>
                {fillPct !== null && (
                  <span className={`text-[10px] font-bold tabular-nums ${
                    isFull ? 'text-red-400' : fillPct > 80 ? 'text-orange-400' : 'text-brand-400'
                  }`}>{fillPct}%</span>
                )}
              </div>

              {/* Progress bar */}
              {fillPct !== null ? (
                <div className="h-[7px] rounded-full bg-slate-700/60 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${barFill}`}
                    style={{ width: `${fillPct}%`, boxShadow: `0 0 10px rgba(${barGlowRgb},0.65)` }}
                  />
                </div>
              ) : (
                <div className="flex items-baseline gap-1">
                  <span className="text-lg font-extrabold text-slate-100 tabular-nums">{t.confirmedCount}</span>
                  <span className="text-[10px] text-slate-500">{t.format === 'PREMADE' ? 'equipos' : 'jugadores'}</span>
                </div>
              )}

              {/* Social proof: real player avatars + count */}
              <div className="flex items-center justify-between mt-0.5">
                <div className="flex items-center flex-1 min-w-0 mr-2">
                  {t.participants.length === 0 ? (
                    // Empty — ghost dashed rings
                    [0, 1, 2].map(i => (
                      <div key={i} className={`w-[20px] h-[20px] rounded-full border border-dashed border-slate-600/50 bg-slate-800/40 shrink-0 ${i > 0 ? '-ml-1.5' : ''}`} />
                    ))
                  ) : (
                    <>
                      {t.participants.slice(0, 8).map((p, i) => {
                        const isPremadeCard = t.format === 'PREMADE'
                        const avatarSrc  = isPremadeCard ? p.faceitTeamAvatar : p.steamAvatar
                        const label      = isPremadeCard ? (p.faceitTeamName ?? p.steamUsername) : p.steamUsername
                        const initials   = label.slice(0, 2).toUpperCase()
                        const shape      = isPremadeCard ? 'rounded-[4px]' : 'rounded-full'
                        return avatarSrc ? (
                          <img
                            key={i}
                            src={avatarSrc}
                            alt={label}
                            title={label}
                            className={`w-[20px] h-[20px] ${shape} border-[1.5px] border-slate-900 object-cover shrink-0 ${i > 0 ? '-ml-1.5' : ''}`}
                          />
                        ) : (
                          <div
                            key={i}
                            title={label}
                            className={`w-[20px] h-[20px] ${shape} border-[1.5px] border-slate-900 bg-slate-700 flex items-center justify-center shrink-0 ${i > 0 ? '-ml-1.5' : ''}`}
                          >
                            <span className="text-[7px] font-bold text-slate-300 leading-none">{initials}</span>
                          </div>
                        )
                      })}
                      {t.confirmedCount > 8 && (
                        <div className="-ml-1.5 w-[20px] h-[20px] rounded-full border-[1.5px] border-slate-900 bg-slate-700 flex items-center justify-center shrink-0">
                          <span className="text-[7px] font-bold text-slate-400 leading-none">+{t.confirmedCount - 8}</span>
                        </div>
                      )}
                    </>
                  )}
                </div>
                <span className="text-[11px] text-slate-400 font-medium tabular-nums shrink-0">
                  {t.confirmedCount === 0
                    ? 'Sin inscritos'
                    : t.maxPlayers !== null
                      ? `${t.confirmedCount}/${t.maxPlayers}`
                      : `${t.confirmedCount} ${t.format === 'PREMADE' ? 'equipos' : 'jugadores'}`}
                </span>
              </div>
            </div>

            {/* Waitlist indicator */}
            {(t.waitlistedCount ?? 0) > 0 && (
              <div className="flex items-center gap-1 mt-1">
                <span className="text-[10px] font-semibold text-amber-400/80">
                  ⏳ Lista de espera: {t.waitlistedCount}
                </span>
              </div>
            )}

            {/* Countdown + CTA */}
            <div className="flex flex-col gap-2 mt-3.5">
              {countdown && (
                <div className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-brand-400 animate-pulse shrink-0" />
                  <span className="text-[11px] text-brand-400/80 font-medium">en {countdown}</span>
                </div>
              )}
              <span className="inline-flex items-center justify-center gap-1.5
                border border-brand-500/50 text-brand-300 bg-brand-500/8 text-xs font-bold rounded-lg px-3 py-[7px]
                group-hover:bg-slate-800 group-hover:border-slate-600 group-hover:text-slate-100
                transition-all duration-200"
              >
                Ver torneo
                <svg className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </span>
            </div>

          </div>
        )}

      </div>
    </Link>
  )
}
