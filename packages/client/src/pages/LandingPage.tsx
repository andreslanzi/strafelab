import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../hooks/useAuth'
import { SteamLoginButton, SteamMark } from '../components/SteamLoginButton'
import { api } from '../lib/api'
import { FaCoins, FaTrophy, FaUsers } from 'react-icons/fa6'
import { SocialBanners } from '../components/SocialBanners'
import anime from 'animejs'

const STAT_FLOORS = { players: 28, mapsPlayed: 121, totalKills: 1000, totalHeadshots: 500 }
const FEATURED_TOURNAMENT_ID = 'cmoszlme400028923ldogebd7'

// ─── Utilities ────────────────────────────────────────────────────────────────

function formatStat(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M+'
  if (n >= 1000) return n.toLocaleString('es-AR') + '+'
  return String(n)
}

function useStats() {
  return useQuery({
    queryKey: ['platform-stats'],
    queryFn: () => api.get<{
      players: number; mapsPlayed: number; totalKills: number; totalHeadshots: number
    }>('/stats').then(r => r.data),
    staleTime: 5 * 60 * 1000,
    retry: false,
  })
}

// ─── FACEIT SVG logo ──────────────────────────────────────────────────────────
function FaceitSVG({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className ?? 'w-6 h-6 fill-[#FF5500]'} xmlns="http://www.w3.org/2000/svg">
      <path d="M23.999 2.705a.167.167 0 0 0-.312-.1 1141.27 1141.27 0 0 0-6.053 9.375H.218c-.221 0-.301.282-.11.352 7.227 2.73 17.667 6.836 23.5 9.134.15.06.39-.08.39-.18z"/>
    </svg>
  )
}

// ─── Canvas: Bullet tracer particles ─────────────────────────────────────────

interface Tracer {
  x: number; y: number; vx: number; vy: number
  tail: [number, number][]
  life: number; maxLife: number
}

function HeroCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let w = 0, h = 0
    let frameId: number
    let lastSpawn = 0
    const tracers: Tracer[] = []

    const resize = () => {
      w = canvas.width = canvas.offsetWidth
      h = canvas.height = canvas.offsetHeight
    }
    resize()
    window.addEventListener('resize', resize)

    const spawnTracer = () => {
      const side = Math.random() < 0.6 ? 'left' : 'top'
      const x = side === 'left' ? -8 : Math.random() * w * 0.7
      const y = side === 'left' ? Math.random() * h * 0.5 : -8
      const angleVariance = (Math.random() - 0.5) * 0.6
      const baseAngle = Math.PI * 0.22 + angleVariance
      const speed = 6 + Math.random() * 5
      tracers.push({
        x, y,
        vx: Math.cos(baseAngle) * speed,
        vy: Math.sin(baseAngle) * speed,
        tail: [],
        life: 0,
        maxLife: 70 + Math.random() * 55,
      })
    }

    const draw = (time: number) => {
      ctx.clearRect(0, 0, w, h)
      if (time - lastSpawn > 1300 && tracers.length < 5) {
        spawnTracer()
        lastSpawn = time
      }
      for (let i = tracers.length - 1; i >= 0; i--) {
        const t = tracers[i]
        t.tail.push([t.x, t.y])
        if (t.tail.length > 22) t.tail.shift()
        t.x += t.vx; t.y += t.vy; t.life++
        if (t.life > t.maxLife || t.x > w + 20 || t.y > h + 20) { tracers.splice(i, 1); continue }
        const p = t.life / t.maxLife
        const alpha = p < 0.12 ? (p / 0.12) * 0.8 : p > 0.72 ? ((1 - p) / 0.28) * 0.8 : 0.8
        for (let j = 1; j < t.tail.length; j++) {
          const ta = (j / t.tail.length) * alpha
          ctx.beginPath()
          ctx.moveTo(t.tail[j - 1][0], t.tail[j - 1][1])
          ctx.lineTo(t.tail[j][0], t.tail[j][1])
          ctx.strokeStyle = `rgba(0,180,255,${ta * 0.65})`
          ctx.lineWidth = 0.8 + (j / t.tail.length)
          ctx.stroke()
        }
        ctx.beginPath()
        ctx.arc(t.x, t.y, 1.8, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(210,240,255,${alpha})`
        ctx.fill()
        const grd = ctx.createRadialGradient(t.x, t.y, 0, t.x, t.y, 7)
        grd.addColorStop(0, `rgba(0,180,255,${alpha * 0.28})`)
        grd.addColorStop(1, 'rgba(0,180,255,0)')
        ctx.beginPath()
        ctx.arc(t.x, t.y, 7, 0, Math.PI * 2)
        ctx.fillStyle = grd
        ctx.fill()
      }
      frameId = requestAnimationFrame(draw)
    }
    frameId = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(frameId); window.removeEventListener('resize', resize) }
  }, [])

  return <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" style={{ opacity: 0.45 }} />
}

// ─── Canvas: FACEIT strip ember particles ────────────────────────────────────

interface Ember { x: number; y: number; vx: number; vy: number; r: number; a: number; va: number }

function FaceitStripCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let w = 0, h = 0, frameId: number
    const embers: Ember[] = []

    const resize = () => {
      w = canvas.width  = canvas.offsetWidth
      h = canvas.height = canvas.offsetHeight
    }
    resize()
    window.addEventListener('resize', resize)

    // Seed initial embers
    for (let i = 0; i < 28; i++) embers.push(spawnEmber(true))

    function spawnEmber(randomY = false): Ember {
      return {
        x:  Math.random() * (w || 400),
        y:  randomY ? Math.random() * (h || 80) : (h || 80) + 4,
        vx: (Math.random() - 0.5) * 0.4,
        vy: -(0.25 + Math.random() * 0.55),
        r:  0.8 + Math.random() * 1.4,
        a:  0.15 + Math.random() * 0.55,
        va: (Math.random() - 0.5) * 0.008,
      }
    }

    const draw = () => {
      ctx.clearRect(0, 0, w, h)
      for (let i = embers.length - 1; i >= 0; i--) {
        const e = embers[i]
        e.x += e.vx; e.y += e.vy; e.a += e.va
        if (e.a <= 0 || e.y < -6) { embers[i] = spawnEmber(); continue }
        ctx.beginPath()
        ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(255,${80 + Math.round(e.a * 60)},0,${Math.min(e.a, 0.7)})`
        ctx.fill()
      }
      // Occasionally add a new ember
      if (Math.random() < 0.18 && embers.length < 40) embers.push(spawnEmber())
      frameId = requestAnimationFrame(draw)
    }
    draw()
    return () => { cancelAnimationFrame(frameId); window.removeEventListener('resize', resize) }
  }, [])
  return <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" style={{ opacity: 0.7 }} />
}

// ─── SVG Crosshair (animated) ─────────────────────────────────────────────────

function CrosshairSVG() {
  const svgRef = useRef<SVGSVGElement>(null)
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    anime({ targets: svg.querySelectorAll('.ch-arm'), strokeDashoffset: [anime.setDashoffset, 0] as any, opacity: [0, 0.28], easing: 'easeOutExpo', duration: 900, delay: anime.stagger(90, { start: 700 }) })
    anime({ targets: svg.querySelector('.ch-dot'), scale: [0, 1], opacity: [0, 0.45], easing: 'easeOutBack', duration: 500, delay: 1000 })
    setTimeout(() => {
      anime({ targets: svg, scale: [1, 1.055], opacity: [0.22, 0.38], duration: 3200, direction: 'alternate', loop: true, easing: 'easeInOutSine', endDelay: 600 })
    }, 1600)
  }, [])
  return (
    <svg ref={svgRef} className="absolute pointer-events-none select-none"
      style={{ width: 340, height: 340, top: '50%', left: '50%', transform: 'translate(-50%,-50%)', opacity: 0 }}
      viewBox="0 0 200 200">
      <circle className="ch-dot" cx="100" cy="100" r="2.2" fill="#00b4ff" style={{ transformOrigin: '100px 100px' }} />
      <circle cx="100" cy="100" r="11" fill="none" stroke="#00b4ff" strokeWidth="0.6" opacity="0.2" />
      <line className="ch-arm" x1="100" y1="14" x2="100" y2="87" stroke="#00b4ff" strokeWidth="1.6" />
      <line className="ch-arm" x1="100" y1="113" x2="100" y2="186" stroke="#00b4ff" strokeWidth="1.6" />
      <line className="ch-arm" x1="14" y1="100" x2="87" y2="100" stroke="#00b4ff" strokeWidth="1.6" />
      <line className="ch-arm" x1="113" y1="100" x2="186" y2="100" stroke="#00b4ff" strokeWidth="1.6" />
      <line x1="100" y1="8" x2="100" y2="12" stroke="#00b4ff" strokeWidth="1.2" opacity="0.15" />
      <line x1="100" y1="188" x2="100" y2="192" stroke="#00b4ff" strokeWidth="1.2" opacity="0.15" />
      <line x1="8" y1="100" x2="12" y2="100" stroke="#00b4ff" strokeWidth="1.2" opacity="0.15" />
      <line x1="188" y1="100" x2="192" y2="100" stroke="#00b4ff" strokeWidth="1.2" opacity="0.15" />
    </svg>
  )
}

// ─── HUD Stat counter ─────────────────────────────────────────────────────────

function HUDStat({ value, label }: { value: number | null; label: string }) {
  const [display, setDisplay] = useState(0)
  const hasFired = useRef(false)
  const elRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (value === null) return
    const el = elRef.current
    if (!el) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !hasFired.current) {
        hasFired.current = true
        const obj = { n: 0 }
        anime({ targets: obj, n: value, duration: 1800, easing: 'easeOutQuart', update: () => setDisplay(Math.round(obj.n)) })
        observer.disconnect()
      }
    }, { threshold: 0.4 })
    observer.observe(el)
    return () => observer.disconnect()
  }, [value])
  return (
    <div ref={elRef} className="flex flex-col items-center gap-1.5">
      <div className="w-8 h-px bg-brand-500/50" />
      <div className="text-3xl sm:text-4xl font-black tabular-nums leading-none text-white"
        style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '-0.03em' }}>
        {value === null
          ? <span className="inline-block w-16 h-7 rounded bg-slate-800 animate-pulse align-middle" />
          : formatStat(display)}
      </div>
      <div className="text-[9px] uppercase tracking-[0.22em] text-slate-500 font-semibold">{label}</div>
    </div>
  )
}

// ─── SectionBg ────────────────────────────────────────────────────────────────

function SectionBg({ glow }: { glow: string }) {
  return (
    <>
      <div className="absolute inset-0 bg-slate-950" />
      <div className="absolute inset-0 pointer-events-none" style={{
        backgroundImage: 'linear-gradient(rgba(0,180,255,0.02) 1px,transparent 1px),linear-gradient(90deg,rgba(0,180,255,0.02) 1px,transparent 1px)',
        backgroundSize: '64px 64px',
      }} />
      <div className="absolute inset-0 pointer-events-none" style={{ background: glow }} />
    </>
  )
}

// ─── SectionLabel ─────────────────────────────────────────────────────────────
function SectionLabel({ text, color = 'text-brand-500', lineColor = 'bg-brand-500/60' }: { text: string; color?: string; lineColor?: string }) {
  return (
    <span className={`inline-flex items-center gap-3 text-[10px] font-bold uppercase tracking-[0.22em] ${color}`}>
      <span className={`w-4 h-px ${lineColor} inline-block`} />{text}<span className={`w-4 h-px ${lineColor} inline-block`} />
    </span>
  )
}

// ─── Featured Tournament Banner ───────────────────────────────────────────────

function FeaturedTournamentBanner() {
  const { data: t, isLoading } = useQuery({
    queryKey: ['featured-tournament', FEATURED_TOURNAMENT_ID],
    queryFn: () => api.get(`/tournaments/${FEATURED_TOURNAMENT_ID}`).then(r => r.data),
    staleTime: 2 * 60 * 1000,
    retry: false,
  })
  const bannerUrl: string | undefined = t?.bannerImageUrl
  if (bannerUrl && !document.querySelector(`link[rel="preload"][href="${bannerUrl}"]`)) {
    const link = document.createElement('link')
    link.rel = 'preload'; link.as = 'image'; link.href = bannerUrl
    document.head.appendChild(link)
  }
  if (isLoading || !t || t.status === 'COMPLETED') return null
  const spotsLeft = t.maxPlayers != null ? t.maxPlayers - (t.confirmedCount ?? 0) : null
  const prizeDisplay = t.prizePool > 0 ? t.prizePool.toLocaleString() : t.coinsWinner > 0 ? t.coinsWinner.toLocaleString() : null
  const formatDate = (iso: string) => new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
  const statusLabel = t.status === 'REGISTRATION_OPEN' ? 'Inscripciones abiertas' : t.status === 'ONGOING' ? 'En curso' : t.registrationDeadline ? `Cierra el ${formatDate(t.registrationDeadline)}` : t.scheduledStartAt ? `Inicia el ${formatDate(t.scheduledStartAt)}` : 'Próximamente'
  return (
    <Link to={`/tournaments/${t.id}`}
      className="group relative block rounded-2xl overflow-hidden border border-white/10 hover:border-white/25 transition-all duration-300 hover:shadow-[0_8px_40px_rgba(0,0,0,0.55)]">
      {t.bannerImageUrl
        ? <img src={t.bannerImageUrl} alt={t.name} className="absolute inset-0 w-full h-full object-cover object-[center_40%] transition-transform duration-700 group-hover:scale-[1.03]" fetchPriority="high" decoding="async" draggable={false} />
        : <div className="absolute inset-0 bg-gradient-to-br from-brand-900 to-slate-900" />}
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-black/20" />
      <div className="absolute top-3 left-3 flex items-center gap-1.5 bg-brand-500 text-white text-[10px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-full shadow-lg">
        <FaTrophy className="w-2.5 h-2.5" />Torneo destacado
      </div>
      {statusLabel && (
        <div className={`absolute top-3 right-3 text-[10px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-full shadow-lg ${t.status === 'REGISTRATION_OPEN' ? 'bg-green-500/90 text-white' : t.status === 'ONGOING' ? 'bg-orange-500/90 text-white' : 'bg-slate-700/80 text-slate-200'}`}>
          {statusLabel}
        </div>
      )}
      <div className="relative z-10 flex flex-col sm:flex-row items-end sm:items-center justify-between gap-4 px-5 py-6 sm:px-8 sm:py-8 min-h-[200px]">
        <div className="space-y-1.5">
          <p className="text-xs text-brand-300 font-semibold uppercase tracking-widest">{t.format === 'SOLO' ? 'Solo' : t.format === 'PREMADE' ? 'Premade' : 'Draft'}</p>
          <h3 className="text-2xl sm:text-3xl font-bold text-white leading-tight" style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif' }}>{t.name}</h3>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            {prizeDisplay && <span className="flex items-center gap-1 text-yellow-400 font-semibold"><FaCoins className="w-3.5 h-3.5" />{prizeDisplay} coins</span>}
            {spotsLeft !== null && spotsLeft > 0 && <span className="flex items-center gap-1 text-slate-300"><FaUsers className="w-3.5 h-3.5" />{spotsLeft} cupos</span>}
          </div>
        </div>
        <span className="shrink-0 inline-flex items-center gap-2 bg-brand-500 hover:bg-brand-400 text-white text-sm font-bold uppercase tracking-wider px-5 py-2.5 rounded-full transition-colors duration-200 group-hover:scale-105 transform">
          {t.status === 'REGISTRATION_OPEN' ? 'Inscribirme →' : 'Ver torneo →'}
        </span>
      </div>
    </Link>
  )
}

// ─── Section reveal hook ──────────────────────────────────────────────────────

function useReveal(threshold = 0.15) {
  const ref = useRef<HTMLElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const obs = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { setVisible(true); obs.disconnect() }
    }, { threshold })
    obs.observe(el)
    return () => obs.disconnect()
  }, [threshold])
  return { ref, visible }
}

// ─── Draft Modal ──────────────────────────────────────────────────────────────

const GAUGE_D = 'M 8.5 27.5 A 13.5 13.5 0 1 1 27.5 27.5'
const FACEIT_LVL_COLOR: Record<number, string> = {
  1:'#CCCCCC',2:'#1CE400',3:'#1CE400',4:'#FFC800',5:'#FFC800',
  6:'#FFC800',7:'#F5A623',8:'#FF6309',9:'#FF3A3A',10:'#FF0000',
}

function draftStatColor(stat: 'kills'|'kd'|'adr'|'hs', val: number): string {
  const thresholds: Record<string,[number,number]> = {
    kills:[18,13], kd:[1.30,1.00], adr:[90,72], hs:[58,42],
  }
  const [hi, mid] = thresholds[stat]
  if (val >= hi)  return 'text-emerald-400'
  if (val >= mid) return 'text-amber-400'
  return 'text-slate-500'
}

type PoolPlayer = {
  name: string; avatar: string | null; level: number; elo: number
  role: string | null
  kills: number | null; kd: number | null; adr: number | null; hs: number | null
}

const ROLE_CLASS: Record<string, string> = {
  IGL:     'bg-purple-500/10 text-purple-400 border-purple-500/20',
  AWPer:   'bg-red-500/10 text-red-400 border-red-500/20',
  Entry:   'bg-orange-500/10 text-orange-400 border-orange-500/20',
  Support: 'bg-green-500/10 text-green-400 border-green-500/20',
  Lurker:  'bg-slate-500/10 text-slate-300 border-slate-500/20',
}

function playerInitials(name: string) {
  return name.slice(0, 2).toUpperCase()
}

function PoolCard({ p }: { p: PoolPlayer }) {
  const lvlColor = FACEIT_LVL_COLOR[p.level] ?? '#CCCCCC'
  const roleClass = p.role ? (ROLE_CLASS[p.role] ?? 'bg-slate-500/10 text-slate-300 border-slate-500/20') : null

  const stats: { label: string; val: number | null; color: string; fmt: (v: number) => string }[] = [
    { label: 'KILLS', val: p.kills, color: draftStatColor('kills', p.kills), fmt: (v) => String(Math.round(v)) },
    { label: 'K/D',   val: p.kd,    color: draftStatColor('kd',    p.kd),    fmt: (v) => v.toFixed(2) },
    { label: 'ADR',   val: p.adr,   color: draftStatColor('adr',   p.adr),   fmt: (v) => v.toFixed(0) },
    { label: 'HS%',   val: p.hs,    color: draftStatColor('hs',    p.hs),    fmt: (v) => `${Math.round(v)}%` },
  ]

  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-slate-700/60 bg-slate-900/80">
      {/* Identity */}
      <div className="flex items-center gap-2 px-3 pt-2.5 pb-1.5">
        {/* Avatar + level badge */}
        <div className="relative shrink-0">
          {p.avatar
            ? <img src={p.avatar} alt={p.name} className="w-7 h-7 rounded-full" />
            : <div className="w-7 h-7 rounded-full bg-slate-700 flex items-center justify-center text-[9px] font-bold text-slate-300">{playerInitials(p.name)}</div>
          }
          <div className="absolute -bottom-1.5 -right-1.5">
            <svg width={22} height={22} viewBox="0 0 36 36">
              <path d={GAUGE_D} fill="none" stroke="#1e293b" strokeWidth="3.5" strokeLinecap="round" />
              <path d={GAUGE_D} fill="none" stroke={lvlColor} strokeWidth="3.5" strokeLinecap="round" />
              <text x="18" y="21" textAnchor="middle" dominantBaseline="middle"
                fill={lvlColor} fontSize="14" fontWeight="700" fontFamily="Inter,Arial,sans-serif">
                {p.level}
              </text>
            </svg>
          </div>
        </div>
        {/* Name + ELO + role */}
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold text-slate-100 truncate leading-tight">{p.name}</p>
          <div className="flex items-center gap-1 mt-0.5 flex-wrap">
            <span className="text-[10px] font-semibold text-slate-400 tabular-nums shrink-0">{p.elo} ELO</span>
            {roleClass && p.role && (
              <>
                <span className="text-slate-700 text-[9px] shrink-0">·</span>
                <span className={`text-[8px] px-1 py-0 rounded border font-semibold leading-tight shrink-0 ${roleClass}`}>{p.role}</span>
              </>
            )}
          </div>
        </div>
      </div>
      {/* Stats row */}
      <div className="grid grid-cols-4 border-t border-slate-700/30 divide-x divide-slate-700/30">
        {stats.map(s => (
          <div key={s.label} className="flex flex-col items-center py-1.5">
            <span className="text-[9px] text-slate-400 uppercase tracking-wide leading-none">{s.label}</span>
            <span className={`text-[11px] font-semibold leading-none mt-0.5 tabular-nums ${s.val != null ? s.color : 'text-slate-400'}`}>
              {s.val != null ? s.fmt(s.val) : '—'}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function DraftModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  const { data: pool = [], isLoading } = useQuery<PoolPlayer[]>({
    queryKey: ['draft-showcase'],
    queryFn: () => api.get<PoolPlayer[]>('/leaderboard/showcase').then(r => r.data),
    staleTime: 5 * 60 * 1000,
    retry: false,
  })

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm" onClick={onClose}>
      <div
        className="relative w-full max-w-[95vw] sm:max-w-xl rounded-2xl border border-violet-500/25 overflow-hidden shadow-2xl"
        style={{ background: 'rgba(8,10,20,0.97)' }}
        onClick={e => e.stopPropagation()}
      >
        {/* Top accent */}
        <div className="h-px w-full" style={{ background: 'linear-gradient(90deg, transparent, rgba(139,92,246,0.7) 50%, transparent)' }} />

        {/* Header */}
        <div className="flex items-start justify-between px-6 pt-5 pb-4 border-b border-slate-800/60">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="w-1 h-4 rounded-full bg-violet-500 inline-block" />
              <span className="text-[10px] font-black uppercase tracking-[0.22em] text-violet-400/80">Modalidad</span>
            </div>
            <h2 className="text-2xl font-black text-white leading-tight" style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '-0.02em' }}>
              Draft en vivo. Estrategia real.
            </h2>
          </div>
          <button onClick={onClose} className="shrink-0 ml-4 w-8 h-8 rounded-lg border border-slate-700 text-slate-500 hover:text-slate-300 hover:border-slate-600 transition-colors flex items-center justify-center text-lg leading-none">×</button>
        </div>

        {/* Features row */}
        <div className="grid grid-cols-2 gap-3 px-6 py-4 border-b border-slate-800/60">
          {[
            { label: 'Snake draft dinámico', desc: 'El orden rota para mantener el balance entre equipos.' },
            { label: 'Roles visibles en cada pick', desc: 'El equipo rival ve qué composición estás armando.' },
          ].map(f => (
            <div key={f.label} className="rounded-xl border border-slate-800/70 bg-slate-900/40 px-4 py-3 space-y-1">
              <p className="text-xs font-bold text-slate-200">{f.label}</p>
              <p className="text-[11px] text-slate-500 leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>

        {/* Pool */}
        <div className="px-6 py-4">
          {/* Captain turn banner */}
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-brand-400 animate-pulse inline-block" />
              <span className="text-[11px] font-black text-brand-400 uppercase tracking-wide">🎙 Capitán A — elegí un jugador</span>
            </div>
            <div className="flex items-center gap-1.5 text-[10px] text-green-400 font-bold">
              <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse inline-block" />
              EN CURSO
            </div>
          </div>

          {/* Header pool */}
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">
              Pool — <span className="text-slate-200">{pool.length}</span> jugadores
            </span>
          </div>

          {/* Grid de player cards */}
          {isLoading ? (
            <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-3 gap-1.5">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-20 rounded-lg bg-slate-800/50 animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-3 gap-1.5">
              {pool.map(p => <PoolCard key={p.name} p={p} />)}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 pb-4">
          <p className="text-[11px] text-slate-400">Stats importadas automáticamente desde FACEIT</p>
        </div>

        {/* Bottom accent */}
        <div className="h-px w-full" style={{ background: 'linear-gradient(90deg, transparent, rgba(139,92,246,0.3) 50%, transparent)' }} />
      </div>
    </div>
  )
}

// ─── Landing Page ─────────────────────────────────────────────────────────────

export function LandingPage() {
  const { user } = useAuth()
  const { data: stats } = useStats()
  const [draftModalOpen, setDraftModalOpen] = useState(false)

  // Hero anime refs
  const badgeRef  = useRef<HTMLDivElement>(null)
  const titleRef  = useRef<HTMLHeadingElement>(null)
  const subtitleRef = useRef<HTMLParagraphElement>(null)
  const sub2Ref   = useRef<HTMLParagraphElement>(null)
  const ctaRef    = useRef<HTMLDivElement>(null)
  const statsBarRef = useRef<HTMLDivElement>(null)
  const faceitStripRef = useRef<HTMLDivElement>(null)
  const tlRef = useRef<HTMLDivElement>(null)
  const trRef = useRef<HTMLDivElement>(null)
  const blRef = useRef<HTMLDivElement>(null)
  const brRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const corners = [tlRef, trRef, blRef, brRef].map(r => r.current).filter(Boolean)
    anime.set(corners, { opacity: 0, scale: 0.6 })
    anime({ targets: corners, opacity: [0, 1], scale: [0.6, 1], duration: 600, delay: anime.stagger(80, { start: 200 }), easing: 'easeOutExpo' })
    anime.set(badgeRef.current, { opacity: 0, translateY: -10 })
    anime({ targets: badgeRef.current, opacity: 1, translateY: 0, duration: 500, delay: 350, easing: 'easeOutQuart' })
    if (titleRef.current) {
      const chars = titleRef.current.querySelectorAll('.hero-char')
      anime.set(chars, { opacity: 0, translateY: '0.9em' })
      anime({ targets: chars, translateY: ['0.9em', 0], opacity: [0, 1], duration: 650, delay: anime.stagger(45, { start: 550 }), easing: 'cubicBezier(0.22, 0.61, 0.36, 1)' })
    }
    anime.set(subtitleRef.current, { opacity: 0, translateY: 12 })
    anime({ targets: subtitleRef.current, opacity: 1, translateY: 0, duration: 600, delay: 1050, easing: 'easeOutQuart' })
    anime.set(sub2Ref.current, { opacity: 0, translateY: 10 })
    anime({ targets: sub2Ref.current, opacity: 1, translateY: 0, duration: 600, delay: 1150, easing: 'easeOutQuart' })
    anime.set(ctaRef.current, { opacity: 0, translateY: 16 })
    anime({ targets: ctaRef.current, opacity: 1, translateY: 0, duration: 600, delay: 1200, easing: 'easeOutQuart' })
    if (statsBarRef.current) {
      const items = statsBarRef.current.children
      anime.set(items, { opacity: 0, translateY: 12 })
      anime({ targets: items, opacity: 1, translateY: 0, duration: 500, delay: anime.stagger(90, { start: 1380 }), easing: 'easeOutQuart' })
    }
    anime.set(faceitStripRef.current, { opacity: 0, translateY: 14 })
    anime({ targets: faceitStripRef.current, opacity: 1, translateY: 0, duration: 600, delay: 1650, easing: 'easeOutQuart' })
  }, [])

  const tourneysReveal = useReveal()
  const lobbiesReveal  = useReveal()
  const profileReveal  = useReveal()

  return (
    <div className="flex flex-col gap-0">

      {/* ══ HERO ══════════════════════════════════════════════════════════════ */}
      <section className="relative flex flex-col items-center justify-center min-h-[92vh] -mx-3 sm:-mx-4 px-4 overflow-hidden bg-slate-950">
        <HeroCanvas />
        <div className="absolute inset-0 pointer-events-none" style={{
          backgroundImage: 'linear-gradient(rgba(0,180,255,0.028) 1px, transparent 1px), linear-gradient(90deg, rgba(0,180,255,0.028) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }} />
        <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(ellipse 75% 55% at 50% 42%, rgba(0,180,255,0.055) 0%, transparent 70%)' }} />
        <div className="absolute inset-0 pointer-events-none opacity-[0.018]" style={{ backgroundImage: 'repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(255,255,255,1) 2px, rgba(255,255,255,1) 4px)' }} />
        <div className="absolute bottom-0 inset-x-0 h-32 pointer-events-none" style={{ background: 'linear-gradient(to bottom, transparent, #080c14)' }} />
        <CrosshairSVG />
        <div ref={tlRef} className="absolute top-8 left-8 w-9 h-9 border-t-2 border-l-2 border-brand-500/35 pointer-events-none" />
        <div ref={trRef} className="absolute top-8 right-8 w-9 h-9 border-t-2 border-r-2 border-brand-500/35 pointer-events-none" />
        <div ref={blRef} className="absolute bottom-8 left-8 w-9 h-9 border-b-2 border-l-2 border-brand-500/35 pointer-events-none" />
        <div ref={brRef} className="absolute bottom-8 right-8 w-9 h-9 border-b-2 border-r-2 border-brand-500/35 pointer-events-none" />

        <div className="relative z-10 flex flex-col items-center text-center gap-7 max-w-5xl mx-auto w-full">

          {/* Social banners — Discord & WhatsApp, above the logo */}
          <SocialBanners userId={user?.id} size="lg" className="w-full max-w-xl" />

          {/* Badge */}
          <div ref={badgeRef} className="inline-flex items-center gap-3 text-[10px] font-bold uppercase tracking-[0.25em] text-brand-400" style={{ opacity: 0 }}>
            <span className="w-8 h-px bg-brand-500/60" />CS2 · ARGENTINA · COMPETITIVO<span className="w-8 h-px bg-brand-500/60" />
          </div>

          {/* Title */}
          <h1 ref={titleRef}
            className="text-[76px] sm:text-[108px] md:text-[148px] font-black uppercase leading-none select-none"
            style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '-0.04em', overflow: 'hidden' }}>
            {'STRAFE'.split('').map((c, i) => (
              <span key={`s${i}`} className="hero-char inline-block text-white" style={{ opacity: 0 }}>{c}</span>
            ))}
            {'LAB'.split('').map((c, i) => (
              <span key={`l${i}`} className="hero-char inline-block" style={{ opacity: 0, color: '#00b4ff' }}>{c}</span>
            ))}
          </h1>

          {/* Subtitle — two lines */}
          <div className="flex flex-col items-center gap-1">
            <p ref={subtitleRef}
              className="text-sm sm:text-base font-semibold uppercase tracking-[0.2em] text-slate-300 leading-relaxed"
              style={{ opacity: 0 }}>
              Competí y ganá premios reales
            </p>
            <p ref={sub2Ref}
              className="text-sm text-slate-500 font-medium"
              style={{ opacity: 0 }}>
              Jugá torneos y lobbies customizados por premios reales
            </p>
          </div>

          {/* CTA buttons */}
          <div ref={ctaRef} className="flex flex-wrap gap-4 justify-center" style={{ opacity: 0 }}>
            <Link to="/tournaments"
              className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-widest px-8 py-3 rounded-full transition-all duration-200 hover:scale-[1.04] active:scale-[0.97]"
              style={{ background: '#00b4ff', color: '#fff' }}>
              Ver torneos
            </Link>
            {user ? (
              <Link to="/lobbies"
                className="inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-widest px-7 py-3 rounded-full border border-slate-700 text-slate-300 hover:border-slate-600 hover:text-white transition-all duration-200">
                Jugar ahora
              </Link>
            ) : (
              <SteamLoginButton className="inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-widest px-7 py-3 rounded-full border border-slate-700 text-slate-300 hover:border-slate-400 hover:text-white transition-all duration-200 hover:scale-[1.04] active:scale-[0.97]">
                <SteamMark className="w-5 h-5" />Entrar con Steam
              </SteamLoginButton>
            )}
          </div>

          {/* Stats HUD */}
          <div ref={statsBarRef} className="flex flex-wrap gap-8 sm:gap-12 justify-center pt-6 mt-2 border-t border-slate-800/80 w-full max-w-lg">
            <HUDStat value={stats ? Math.max(stats.players, STAT_FLOORS.players) : null} label="Jugadores" />
            <HUDStat value={stats ? Math.max(stats.mapsPlayed, STAT_FLOORS.mapsPlayed) : null} label="Partidas" />
            <HUDStat value={stats ? Math.max(stats.totalKills, STAT_FLOORS.totalKills) : null} label="Kills" />
            <HUDStat value={stats ? Math.max(stats.totalHeadshots, STAT_FLOORS.totalHeadshots) : null} label="Headshots" />
          </div>

          {/* FACEIT integration strip — inside hero */}
          <div
            ref={faceitStripRef}
            className="relative w-full max-w-lg rounded-xl border border-[#FF5500]/20 overflow-hidden"
            style={{ background: 'linear-gradient(135deg, rgba(255,85,0,0.04) 0%, transparent 60%)', opacity: 0 }}
          >
            <FaceitStripCanvas />
            <div className="flex flex-col sm:flex-row items-center gap-4 px-5 py-4">
              {/* Logo col */}
              <div className="flex flex-col items-center sm:items-start gap-1.5 shrink-0">
                <img src="/faceit-logo.png" alt="FACEIT" className="h-6 w-auto brightness-0 invert opacity-90" />
                <p className="text-[10px] uppercase tracking-[0.18em] text-slate-400 font-semibold">Plataforma oficial integrada</p>
              </div>
              {/* Divider */}
              <div className="hidden sm:block w-px self-stretch bg-[#FF5500]/15" />
              <div className="sm:hidden w-full h-px bg-[#FF5500]/15" />
              {/* Feature */}
              <div>
                <p className="text-sm font-bold text-slate-100 leading-snug">Jugadores verificados</p>
                <p className="text-xs text-slate-400 mt-0.5 leading-snug">Solo cuentas FACEIT reales. ELO, nivel y stats sincronizados.</p>
              </div>
            </div>
          </div>

        </div>
      </section>

      {/* ══ FEATURED TOURNAMENT ════════════════════════════════════════════════ */}
      {FEATURED_TOURNAMENT_ID && <div className="mb-2"><FeaturedTournamentBanner /></div>}

      {/* ══ TORNEOS ════════════════════════════════════════════════════════════ */}
      <section
        ref={tourneysReveal.ref as React.RefObject<HTMLElement>}
        className={`relative py-16 -mx-3 sm:-mx-4 px-3 sm:px-4 overflow-hidden border-t border-slate-800/30 transition-all duration-700 ${tourneysReveal.visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'}`}>
        <SectionBg glow="radial-gradient(ellipse 70% 50% at 80% 50%, rgba(0,180,255,0.05) 0%, transparent 65%)" />

        <div className="relative z-10">
          {/* Header */}
          <div className="flex flex-col items-center text-center gap-2 mb-10">
            <SectionLabel text="Torneos" />
            <h2 className="text-3xl md:text-4xl font-black text-slate-100 tracking-tight"
              style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '-0.03em' }}>
              Competí y ganá premios reales
            </h2>
            <p className="text-slate-400 text-sm max-w-lg mt-1">
              Desde brackets rápidos hasta formatos competitivos completos.
            </p>
          </div>

          {/* 3 feature boxes */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">

            {/* Box 1 — Modalidad */}
            <div className="rounded-xl border border-slate-700/50 bg-slate-900/60 p-6 space-y-4 hover:border-brand-500/30 transition-colors duration-200"
              style={{ background: 'linear-gradient(135deg, rgba(13,18,32,0.9) 0%, rgba(8,12,22,0.95) 100%)' }}>
              <div className="pb-3 border-b border-slate-800/60">
                <SectionLabel text="Modalidad" />
              </div>
              <ul className="space-y-4">
                <li className="space-y-1">
                  <p className="text-sm font-bold text-slate-100">Solo</p>
                  <p className="text-xs text-slate-400 leading-relaxed">1v1. Enfrentate de forma individual contra otro jugador en un duelo directo.</p>
                </li>
                <li className="space-y-1">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-bold text-slate-100">Draft</p>
                    <button
                      onClick={() => setDraftModalOpen(true)}
                      className="inline-flex items-center justify-center w-4 h-4 rounded-full border border-brand-500/50 text-brand-400 hover:border-brand-400 hover:text-brand-300 hover:bg-brand-500/10 transition-colors text-[10px] font-black leading-none shrink-0"
                      title="¿Cómo funciona el Draft?"
                    >?</button>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">5v5. Dos capitanes eligen jugadores en tiempo real desde un pool de inscriptos.</p>
                </li>
                <li className="space-y-1">
                  <p className="text-sm font-bold text-slate-100">Premade</p>
                  <p className="text-xs text-slate-400 leading-relaxed">5v5. Tu equipo completo ya formado se inscribe y compite junto desde el primer round.</p>
                </li>
              </ul>
            </div>

            {/* Box 2 — Tipos de Bracket */}
            <div className="rounded-xl border border-slate-700/50 bg-slate-900/60 p-6 space-y-4 hover:border-brand-500/30 transition-colors duration-200"
              style={{ background: 'linear-gradient(135deg, rgba(13,18,32,0.9) 0%, rgba(8,12,22,0.95) 100%)' }}>
              <div className="pb-3 border-b border-slate-800/60">
                <SectionLabel text="Tipos de Bracket" />
              </div>
              <ul className="space-y-3">
                {[
                  { name: 'Eliminación simple',        desc: 'Una derrota y quedás afuera. Rápido e intenso.' },
                  { name: 'Eliminación doble',         desc: 'Hasta dos derrotas antes de ser eliminado.' },
                  { name: 'Formato suizo',             desc: 'Todos juegan la misma cantidad de rondas. Sin byes.' },
                  { name: 'Fase de grupos + Playoffs', desc: 'Clasificación grupal seguida de bracket eliminatorio.' },
                ].map(b => (
                  <li key={b.name} className="flex items-start gap-2.5">
                    <span className="mt-1.5 w-1 h-1 rounded-full bg-brand-500/60 shrink-0 inline-block" />
                    <div>
                      <p className="text-sm font-semibold text-slate-200 leading-snug">{b.name}</p>
                      <p className="text-xs text-slate-500 mt-0.5">{b.desc}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            {/* Box 3 — Brackets en vivo */}
            <div className="rounded-xl border border-slate-700/50 p-6 space-y-4 hover:border-brand-500/30 transition-colors duration-200 relative overflow-hidden"
              style={{ background: 'linear-gradient(135deg, rgba(13,18,32,0.9) 0%, rgba(8,12,22,0.95) 100%)' }}>
              {/* Subtle glow */}
              <div className="absolute top-0 right-0 w-32 h-32 pointer-events-none" style={{ background: 'radial-gradient(circle at top right, rgba(0,180,255,0.06), transparent 70%)' }} />
              <div className="pb-3 border-b border-slate-800/60">
                <SectionLabel text="Brackets en vivo" />
              </div>
              <p className="text-sm text-slate-300 leading-relaxed">
                Seguí cruces, resultados y el avance del torneo en tiempo real.
              </p>
              <p className="text-xs text-slate-500 leading-relaxed">
                El bracket se actualiza automáticamente a medida que se reportan los resultados. Sin recargar.
              </p>
              {/* FACEIT integration note */}
              <div className="flex items-center gap-2.5 pt-2 mt-auto border-t border-slate-800/50">
                <FaceitSVG className="w-4 h-4 fill-[#FF5500] shrink-0" />
                <span className="text-[11px] text-slate-500 font-medium">
                  Resultados importados directo desde FACEIT
                </span>
              </div>
            </div>

          </div>

          <div className="text-center mt-8">
            <Link to="/tournaments"
              className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-widest px-8 py-3 rounded-full bg-brand-500 text-white hover:bg-brand-400 transition-all duration-200 hover:scale-[1.04]">
              Ver todos los torneos →
            </Link>
          </div>
        </div>
      </section>

      {/* ══ LOBBIES ════════════════════════════════════════════════════════════ */}
      <section
        ref={lobbiesReveal.ref as React.RefObject<HTMLElement>}
        className={`relative py-16 -mx-3 sm:-mx-4 px-3 sm:px-4 overflow-hidden border-t border-slate-800/30 transition-all duration-700 ${lobbiesReveal.visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'}`}>
        <SectionBg glow="radial-gradient(ellipse 65% 60% at 50% 100%, rgba(234,179,8,0.05) 0%, transparent 65%)" />

        <div className="relative z-10">
          <div className="flex flex-col items-center text-center gap-2 mb-10">
            <SectionLabel text="Lobbies" color="text-amber-500/80" lineColor="bg-amber-500/40" />
            <h2 className="text-3xl md:text-4xl font-black text-slate-100 tracking-tight"
              style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '-0.03em' }}>
              Armá tu partida. Poné el fee. El ganador se lleva todo.
            </h2>
            <p className="text-slate-400 text-sm max-w-xl mt-1 leading-relaxed">
              Sin inscripción, sin esperas. Creás un lobby en segundos, el rival entra y empiezan. Cada jugador pone su fee y el pozo crece solo.
            </p>
          </div>

          {/* 3 mode cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">

            {/* 1v1 Solo */}
            <div className="rounded-xl border border-slate-700/50 p-6 space-y-4 relative overflow-hidden hover:border-amber-500/30 transition-colors duration-200"
              style={{ background: 'linear-gradient(135deg, rgba(15,12,5,0.95) 0%, rgba(8,8,4,0.98) 100%)' }}>
              <div className="absolute top-0 right-0 w-32 h-32 pointer-events-none" style={{ background: 'radial-gradient(circle at top right, rgba(234,179,8,0.07), transparent 65%)' }} />
              <div className="pb-3 border-b border-slate-800/60">
                <span className="text-[10px] font-black uppercase tracking-[0.22em] text-amber-500/70">Duelo 1v1</span>
                <h3 className="text-lg font-black text-white mt-1 leading-tight"
                  style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '-0.02em' }}>
                  Solo contra solo
                </h3>
              </div>
              <ul className="space-y-2.5">
                {[
                  'Creás el lobby, ponés el fee y compartís el link.',
                  'El rival entra, confirma y arranca la partida en FACEIT.',
                  'Mejor de 1, 3 o 5 mapas — vos elegís el formato.',
                  'El ganador se lleva el doble del fee apostado.',
                ].map(t => (
                  <li key={t} className="flex items-start gap-2 text-xs text-slate-400 leading-relaxed">
                    <span className="mt-1.5 w-1 h-1 rounded-full bg-amber-500/60 shrink-0" />{t}
                  </li>
                ))}
              </ul>
              <div className="pt-2 border-t border-slate-800/50">
                <span className="text-[11px] text-slate-500">Fee:</span>
                <span className="ml-1.5 text-[11px] font-bold text-amber-400/80">1.000 – 20.000 coins</span>
              </div>
            </div>

            {/* 5v5 Draft/Mix */}
            <div className="rounded-xl border border-slate-700/50 p-6 space-y-4 relative overflow-hidden hover:border-brand-500/30 transition-colors duration-200"
              style={{ background: 'linear-gradient(135deg, rgba(5,12,18,0.95) 0%, rgba(3,9,15,0.98) 100%)' }}>
              <div className="absolute top-0 right-0 w-32 h-32 pointer-events-none" style={{ background: 'radial-gradient(circle at top right, rgba(0,180,255,0.07), transparent 65%)' }} />
              <div className="pb-3 border-b border-slate-800/60">
                <span className="text-[10px] font-black uppercase tracking-[0.22em] text-brand-400/70">5v5 Draft</span>
                <h3 className="text-lg font-black text-white mt-1 leading-tight"
                  style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '-0.02em' }}>
                  10 jugadores, 2 capitanes
                </h3>
              </div>
              <ul className="space-y-2.5">
                {[
                  'Entrás solo al lobby y esperás que se llene de 10 jugadores.',
                  'Los dos capitanes (mejor ELO) pickan jugadores en tiempo real.',
                  'El sistema puede armar equipos automáticamente por ELO.',
                  'Cada jugador pone el mismo fee — el equipo ganador se lleva todo.',
                ].map(t => (
                  <li key={t} className="flex items-start gap-2 text-xs text-slate-400 leading-relaxed">
                    <span className="mt-1.5 w-1 h-1 rounded-full bg-brand-500/60 shrink-0" />{t}
                  </li>
                ))}
              </ul>
              <div className="pt-2 border-t border-slate-800/50">
                <span className="text-[11px] text-slate-500">Fee:</span>
                <span className="ml-1.5 text-[11px] font-bold text-brand-400/80">1.000 – 20.000 coins por jugador</span>
              </div>
            </div>

            {/* 5v5 Premade PCW */}
            <div className="rounded-xl border border-slate-700/50 p-6 space-y-4 relative overflow-hidden hover:border-violet-500/30 transition-colors duration-200"
              style={{ background: 'linear-gradient(135deg, rgba(10,6,18,0.95) 0%, rgba(6,4,12,0.98) 100%)' }}>
              <div className="absolute top-0 right-0 w-32 h-32 pointer-events-none" style={{ background: 'radial-gradient(circle at top right, rgba(139,92,246,0.07), transparent 65%)' }} />
              <div className="pb-3 border-b border-slate-800/60">
                <span className="text-[10px] font-black uppercase tracking-[0.22em] text-violet-400/70">5v5 Premade</span>
                <h3 className="text-lg font-black text-white mt-1 leading-tight"
                  style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '-0.02em' }}>
                  Tu equipo vs otro equipo
                </h3>
              </div>
              <ul className="space-y-2.5">
                {[
                  'Vinculás tu equipo de FACEIT y creás el lobby.',
                  'El equipo rival entra con su lineup armado.',
                  'Podés programar la partida con fecha y hora, y se anuncia en Discord.',
                  'Formato BO1, BO3 o BO5. El equipo ganador se lleva el pozo completo.',
                ].map(t => (
                  <li key={t} className="flex items-start gap-2 text-xs text-slate-400 leading-relaxed">
                    <span className="mt-1.5 w-1 h-1 rounded-full bg-violet-500/60 shrink-0" />{t}
                  </li>
                ))}
              </ul>
              <div className="pt-2 border-t border-slate-800/50">
                <span className="text-[11px] text-slate-500">Fee:</span>
                <span className="ml-1.5 text-[11px] font-bold text-violet-400/80">libre — el capitán define el monto</span>
              </div>
            </div>

          </div>

          {/* Fee explanation strip */}
          <div className="rounded-xl border border-slate-800/70 px-6 py-4 flex flex-col sm:flex-row items-center gap-4 mb-8 max-w-3xl mx-auto w-full"
            style={{ background: 'rgba(8,12,20,0.8)' }}>
            <FaCoins className="w-5 h-5 text-amber-400/70 shrink-0" />
            <div className="flex-1 text-center sm:text-left">
              <p className="text-sm font-semibold text-slate-200">¿Cómo funciona el pozo?</p>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                Cada jugador aporta su fee al pozo. No hay comisión extra ni inscripciones. Al terminar el match, el pozo completo se transfiere automáticamente al equipo o jugador ganador en coins, acreditado al instante.
              </p>
            </div>
          </div>

          <div className="text-center">
            <Link to="/lobbies"
              className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-widest px-8 py-3 rounded-full bg-brand-500 text-white hover:bg-brand-400 transition-all duration-200 hover:scale-[1.04]">
              Ir a lobbies →
            </Link>
          </div>
        </div>
      </section>

      {/* ══ PERFIL ═════════════════════════════════════════════════════════════ */}
      <section
        ref={profileReveal.ref as React.RefObject<HTMLElement>}
        className={`relative py-16 -mx-3 sm:-mx-4 px-3 sm:px-4 overflow-hidden border-t border-slate-800/30 transition-all duration-700 ${profileReveal.visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'}`}>
        <SectionBg glow="radial-gradient(ellipse 60% 55% at 20% 50%, rgba(59,130,246,0.06) 0%, transparent 65%)" />
        {/* Decorative crosshair */}
        <svg className="absolute bottom-6 left-6 opacity-[0.05] pointer-events-none" width="80" height="80" viewBox="0 0 80 80">
          <circle cx="40" cy="40" r="32" fill="none" stroke="#3b82f6" strokeWidth="1" />
          <circle cx="40" cy="40" r="2" fill="#3b82f6" />
          <line x1="40" y1="4" x2="40" y2="22" stroke="#3b82f6" strokeWidth="1.5" />
          <line x1="40" y1="58" x2="40" y2="76" stroke="#3b82f6" strokeWidth="1.5" />
          <line x1="4" y1="40" x2="22" y2="40" stroke="#3b82f6" strokeWidth="1.5" />
          <line x1="58" y1="40" x2="76" y2="40" stroke="#3b82f6" strokeWidth="1.5" />
        </svg>

        <div className="relative z-10">
          <div className="flex flex-col items-center text-center gap-2 mb-10">
            <SectionLabel text="Perfil" color="text-blue-400/70" lineColor="bg-blue-500/40" />
            <h2 className="text-3xl md:text-4xl font-black text-slate-100 tracking-tight"
              style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '-0.03em' }}>
              Tu historial, tus stats, tu identidad
            </h2>
            <p className="text-slate-400 text-sm max-w-lg mt-1">Todo en un solo lugar.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">

            {/* Card 1 — FACEIT */}
            <div className="rounded-xl border border-[#FF5500]/18 bg-slate-900/50 p-5 space-y-3 hover:border-[#FF5500]/35 transition-colors duration-200"
              style={{ background: 'rgba(255,85,0,0.025)' }}>
              <div className="flex items-center gap-2 pb-2 border-b border-slate-800/60">
                <FaceitSVG className="w-4 h-4 fill-[#FF5500] shrink-0" />
                <img src="/faceit-logo.png" alt="FACEIT" className="h-[11px] w-auto brightness-0 invert opacity-80" />
              </div>
              <ul className="space-y-2">
                {['ELO y nivel sincronizados automáticamente', 'Verificación de cuenta real requerida', 'Stats del historial de partidas importadas'].map(item => (
                  <li key={item} className="flex items-start gap-2 text-xs text-slate-400">
                    <span className="mt-1.5 w-1 h-1 rounded-full bg-[#FF5500]/60 shrink-0 inline-block" />{item}
                  </li>
                ))}
              </ul>
            </div>

            {/* Card 2 — Stats por mapa */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5 space-y-3 hover:border-blue-500/20 transition-colors duration-200">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-800/60">
                <span className="w-1 h-4 rounded-full bg-blue-500/40 inline-block" />
                <h3 className="font-bold text-sm text-slate-100">Estadísticas individuales por mapa</h3>
              </div>
              <ul className="space-y-2">
                {['K/D, HS%, ADR y rating por mapa', 'Winrate y total de rounds por mapa', 'Tu progreso a lo largo de los torneos'].map(item => (
                  <li key={item} className="flex items-start gap-2 text-xs text-slate-400">
                    <span className="mt-1.5 w-1 h-1 rounded-full bg-blue-500/50 shrink-0 inline-block" />{item}
                  </li>
                ))}
              </ul>
            </div>

            {/* Card 3 — Tu Perfil */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5 space-y-3 hover:border-blue-500/20 transition-colors duration-200">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-800/60">
                <span className="w-1 h-4 rounded-full bg-blue-500/40 inline-block" />
                <h3 className="font-bold text-sm text-slate-100">Tu Perfil</h3>
              </div>
              <ul className="space-y-2">
                {['Roles preferidos', 'Vitrina de trofeos', 'Tus equipos'].map(item => (
                  <li key={item} className="flex items-start gap-2 text-xs text-slate-400">
                    <span className="mt-1.5 w-1 h-1 rounded-full bg-blue-500/50 shrink-0 inline-block" />{item}
                  </li>
                ))}
              </ul>
            </div>

          </div>

          {user && (
            <div className="text-center">
              <Link to="/profile"
                className="inline-flex px-6 py-2.5 text-sm rounded-full border border-slate-700 text-slate-300 hover:border-blue-500/40 hover:text-white transition-colors duration-200">
                Ver mi perfil →
              </Link>
            </div>
          )}
        </div>
      </section>

      {/* Draft Modal */}
      {draftModalOpen && <DraftModal onClose={() => setDraftModalOpen(false)} />}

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
