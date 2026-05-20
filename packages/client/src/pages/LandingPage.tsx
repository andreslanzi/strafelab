import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../hooks/useAuth'
import { useT } from '../hooks/useT'
import { SteamLoginButton, SteamMark } from '../components/SteamLoginButton'
import { api } from '../lib/api'
import { FaCoins, FaUsers, FaTrophy } from 'react-icons/fa6'
import anime from 'animejs'

const STAT_FLOORS = { players: 28, mapsPlayed: 121, totalKills: 1000, totalHeadshots: 500 }
const FEATURED_TOURNAMENT_ID = 'cmoszlme400028923ldogebd7'

// ─── Utilities ────────────────────────────────────────────────────────────────

function FaceitLogo({ height = 28, className }: { height?: number; className?: string }) {
  return (
    <img src="/faceit-logo.png" alt="FACEIT"
      style={{ height, width: 'auto', display: 'inline-block' }}
      className={`dark:brightness-0 dark:invert ${className ?? ''}`} />
  )
}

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
      // Tracers fly from top-left area diagonally downward-right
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

        t.x += t.vx
        t.y += t.vy
        t.life++

        if (t.life > t.maxLife || t.x > w + 20 || t.y > h + 20) {
          tracers.splice(i, 1)
          continue
        }

        const p = t.life / t.maxLife
        const alpha = p < 0.12 ? (p / 0.12) * 0.8 : p > 0.72 ? ((1 - p) / 0.28) * 0.8 : 0.8

        // Tail gradient
        for (let j = 1; j < t.tail.length; j++) {
          const ta = (j / t.tail.length) * alpha
          ctx.beginPath()
          ctx.moveTo(t.tail[j - 1][0], t.tail[j - 1][1])
          ctx.lineTo(t.tail[j][0], t.tail[j][1])
          ctx.strokeStyle = `rgba(0,180,255,${ta * 0.65})`
          ctx.lineWidth = 0.8 + (j / t.tail.length)
          ctx.stroke()
        }

        // Bright head
        ctx.beginPath()
        ctx.arc(t.x, t.y, 1.8, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(210,240,255,${alpha})`
        ctx.fill()

        // Glow halo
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
    return () => {
      cancelAnimationFrame(frameId)
      window.removeEventListener('resize', resize)
    }
  }, [])

  return (
    <canvas ref={canvasRef}
      className="absolute inset-0 w-full h-full pointer-events-none"
      style={{ opacity: 0.45 }} />
  )
}

// ─── SVG Crosshair (animated) ─────────────────────────────────────────────────

function CrosshairSVG() {
  const svgRef = useRef<SVGSVGElement>(null)

  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return

    // Draw crosshair arms via stroke-dashoffset
    anime({
      targets: svg.querySelectorAll('.ch-arm'),
      strokeDashoffset: [anime.setDashoffset, 0] as any,
      opacity: [0, 0.28],
      easing: 'easeOutExpo',
      duration: 900,
      delay: anime.stagger(90, { start: 700 }),
    })

    // Center dot pop
    anime({
      targets: svg.querySelector('.ch-dot'),
      scale: [0, 1],
      opacity: [0, 0.45],
      easing: 'easeOutBack',
      duration: 500,
      delay: 1000,
    })

    // Breathing loop
    setTimeout(() => {
      anime({
        targets: svg,
        scale: [1, 1.055],
        opacity: [0.22, 0.38],
        duration: 3200,
        direction: 'alternate',
        loop: true,
        easing: 'easeInOutSine',
        endDelay: 600,
      })
    }, 1600)
  }, [])

  return (
    <svg ref={svgRef}
      className="absolute pointer-events-none select-none"
      style={{ width: 340, height: 340, top: '50%', left: '50%', transform: 'translate(-50%,-50%)', opacity: 0 }}
      viewBox="0 0 200 200">
      {/* Center dot */}
      <circle className="ch-dot" cx="100" cy="100" r="2.2" fill="#00b4ff" style={{ transformOrigin: '100px 100px' }} />
      {/* Inner ring */}
      <circle cx="100" cy="100" r="11" fill="none" stroke="#00b4ff" strokeWidth="0.6" opacity="0.2" />
      {/* Arms */}
      <line className="ch-arm" x1="100" y1="14" x2="100" y2="87" stroke="#00b4ff" strokeWidth="1.6" />
      <line className="ch-arm" x1="100" y1="113" x2="100" y2="186" stroke="#00b4ff" strokeWidth="1.6" />
      <line className="ch-arm" x1="14" y1="100" x2="87" y2="100" stroke="#00b4ff" strokeWidth="1.6" />
      <line className="ch-arm" x1="113" y1="100" x2="186" y2="100" stroke="#00b4ff" strokeWidth="1.6" />
      {/* Outer tick marks */}
      <line x1="100" y1="8" x2="100" y2="12" stroke="#00b4ff" strokeWidth="1.2" opacity="0.15" />
      <line x1="100" y1="188" x2="100" y2="192" stroke="#00b4ff" strokeWidth="1.2" opacity="0.15" />
      <line x1="8" y1="100" x2="12" y2="100" stroke="#00b4ff" strokeWidth="1.2" opacity="0.15" />
      <line x1="188" y1="100" x2="192" y2="100" stroke="#00b4ff" strokeWidth="1.2" opacity="0.15" />
    </svg>
  )
}

// ─── HUD Stat counter (anime.js count-up on intersection) ────────────────────

function HUDStat({ value, label, suffix = '' }: { value: number | null; label: string; suffix?: string }) {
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
        anime({
          targets: obj,
          n: value,
          duration: 1800,
          easing: 'easeOutQuart',
          update: () => setDisplay(Math.round(obj.n)),
        })
        observer.disconnect()
      }
    }, { threshold: 0.4 })

    observer.observe(el)
    return () => observer.disconnect()
  }, [value])

  return (
    <div ref={elRef} className="flex flex-col items-center gap-1.5">
      {/* HUD-style top border */}
      <div className="w-8 h-px bg-brand-500/50" />
      <div
        className="text-3xl sm:text-4xl font-black tabular-nums leading-none text-white"
        style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '-0.03em' }}
      >
        {value === null
          ? <span className="inline-block w-16 h-7 rounded bg-slate-800 animate-pulse align-middle" />
          : formatStat(display) + suffix}
      </div>
      <div className="text-[9px] uppercase tracking-[0.22em] text-slate-500 font-semibold">{label}</div>
    </div>
  )
}

// ─── NetworkCanvas — moving nodes + connection lines (FACEIT section) ────────

function NetworkCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let w = 0, h = 0, frameId: number

    interface Node { x: number; y: number; vx: number; vy: number }
    const nodes: Node[] = []

    const resize = () => {
      w = canvas.width = canvas.offsetWidth
      h = canvas.height = canvas.offsetHeight
      nodes.length = 0
      for (let i = 0; i < 22; i++) {
        nodes.push({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - 0.5) * 0.35, vy: (Math.random() - 0.5) * 0.35 })
      }
    }
    resize()
    window.addEventListener('resize', resize)

    const draw = () => {
      ctx.clearRect(0, 0, w, h)
      for (const n of nodes) {
        n.x += n.vx; n.y += n.vy
        if (n.x < 0 || n.x > w) n.vx *= -1
        if (n.y < 0 || n.y > h) n.vy *= -1
      }
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const dx = nodes[i].x - nodes[j].x, dy = nodes[i].y - nodes[j].y
          const d = Math.sqrt(dx * dx + dy * dy)
          if (d < 130) {
            ctx.beginPath()
            ctx.moveTo(nodes[i].x, nodes[i].y)
            ctx.lineTo(nodes[j].x, nodes[j].y)
            ctx.strokeStyle = `rgba(255,85,0,${(1 - d / 130) * 0.18})`
            ctx.lineWidth = 0.6
            ctx.stroke()
          }
        }
      }
      for (const n of nodes) {
        ctx.beginPath()
        ctx.arc(n.x, n.y, 1.4, 0, Math.PI * 2)
        ctx.fillStyle = 'rgba(255,85,0,0.3)'
        ctx.fill()
      }
      frameId = requestAnimationFrame(draw)
    }
    frameId = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(frameId); window.removeEventListener('resize', resize) }
  }, [])
  return <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" style={{ opacity: 0.55 }} />
}

// ─── SparkCanvas — rising sparks (Prizes section) ────────────────────────────

function SparkCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let w = 0, h = 0, frameId: number, lastSpawn = 0

    interface Spark { x: number; y: number; vy: number; size: number; alpha: number; life: number; maxLife: number; drift: number }
    const sparks: Spark[] = []

    const resize = () => { w = canvas.width = canvas.offsetWidth; h = canvas.height = canvas.offsetHeight }
    resize()
    window.addEventListener('resize', resize)

    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h)
      if (t - lastSpawn > 180 && sparks.length < 30) {
        sparks.push({ x: Math.random() * w, y: h + 4, vy: 0.6 + Math.random() * 1.1, size: 0.8 + Math.random() * 1.8, alpha: 0.25 + Math.random() * 0.45, life: 0, maxLife: 90 + Math.random() * 90, drift: (Math.random() - 0.5) * 0.4 })
        lastSpawn = t
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i]
        s.y -= s.vy; s.x += s.drift; s.life++
        if (s.life > s.maxLife || s.y < -5) { sparks.splice(i, 1); continue }
        const p = s.life / s.maxLife
        const a = (p < 0.15 ? p / 0.15 : p > 0.75 ? (1 - p) / 0.25 : 1) * s.alpha
        ctx.beginPath()
        ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(234,179,8,${a})`
        ctx.fill()
      }
      frameId = requestAnimationFrame(draw)
    }
    frameId = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(frameId); window.removeEventListener('resize', resize) }
  }, [])
  return <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" style={{ opacity: 0.5 }} />
}

// ─── SectionBg — shared dark canvas + grid + glow ────────────────────────────

function SectionBg({ glow }: { glow: string }) {
  return (
    <>
      <div className="absolute inset-0" style={{ background: '#080c14' }} />
      <div className="absolute inset-0 pointer-events-none" style={{
        backgroundImage: 'linear-gradient(rgba(0,180,255,0.02) 1px,transparent 1px),linear-gradient(90deg,rgba(0,180,255,0.02) 1px,transparent 1px)',
        backgroundSize: '64px 64px',
      }} />
      <div className="absolute inset-0 pointer-events-none" style={{ background: glow }} />
    </>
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
  const prizeDisplay = t.prizePool > 0 ? t.prizePool.toLocaleString()
    : t.coinsWinner > 0 ? t.coinsWinner.toLocaleString() : null
  const formatDate = (iso: string) =>
    new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
  const statusLabel =
    t.status === 'REGISTRATION_OPEN' ? 'Inscripciones abiertas'
    : t.status === 'ONGOING' ? 'En curso'
    : t.registrationDeadline ? `Cierra el ${formatDate(t.registrationDeadline)}`
    : t.scheduledStartAt ? `Inicia el ${formatDate(t.scheduledStartAt)}`
    : 'Próximamente'

  return (
    <Link to={`/tournaments/${t.id}`}
      className="group relative block rounded-2xl overflow-hidden border border-white/10 hover:border-white/25 transition-all duration-300 hover:shadow-[0_8px_40px_rgba(0,0,0,0.55)]">
      {t.bannerImageUrl
        ? <img src={t.bannerImageUrl} alt={t.name}
            className="absolute inset-0 w-full h-full object-cover object-[center_40%] transition-transform duration-700 group-hover:scale-[1.03]"
            fetchPriority="high" decoding="async" draggable={false} />
        : <div className="absolute inset-0 bg-gradient-to-br from-brand-900 to-slate-900" />}
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-black/20" />
      <div className="absolute top-3 left-3 flex items-center gap-1.5 bg-brand-500 text-white text-[10px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-full shadow-lg">
        <FaTrophy className="w-2.5 h-2.5" />Torneo destacado
      </div>
      {statusLabel && (
        <div className={`absolute top-3 right-3 text-[10px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-full shadow-lg ${
          t.status === 'REGISTRATION_OPEN' ? 'bg-green-500/90 text-white'
          : t.status === 'ONGOING' ? 'bg-orange-500/90 text-white'
          : 'bg-slate-700/80 text-slate-200'}`}>
          {statusLabel}
        </div>
      )}
      <div className="relative z-10 flex flex-col sm:flex-row items-end sm:items-center justify-between gap-4 px-5 py-6 sm:px-8 sm:py-8 min-h-[200px]">
        <div className="space-y-1.5">
          <p className="text-xs text-brand-300 font-semibold uppercase tracking-widest">
            {t.format === 'SOLO' ? 'Solo' : t.format === 'PREMADE' ? 'Premade' : 'Draft'}
          </p>
          <h3 className="text-2xl sm:text-3xl font-bold text-white leading-tight"
            style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif' }}>{t.name}</h3>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            {prizeDisplay && (
              <span className="flex items-center gap-1 text-yellow-400 font-semibold">
                <FaCoins className="w-3.5 h-3.5" />{prizeDisplay} coins
              </span>
            )}
            {spotsLeft !== null && spotsLeft > 0 && (
              <span className="flex items-center gap-1 text-slate-300">
                <FaUsers className="w-3.5 h-3.5" />{spotsLeft} cupos
              </span>
            )}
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

// ─── Feature card (scroll-animated) ──────────────────────────────────────────

function FeatureCard({ n, icon, title, desc, delay = 0 }: {
  n: string; icon: string; title: string; desc: string; delay?: number
}) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    anime.set(el, { opacity: 0, translateY: 28 })
    const obs = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) {
        anime({ targets: el, opacity: 1, translateY: 0, duration: 700, delay, easing: 'easeOutQuart' })
        obs.disconnect()
      }
    }, { threshold: 0.12 })
    obs.observe(el)
    return () => obs.disconnect()
  }, [delay])

  return (
    <div ref={ref} className="group rounded-xl border border-slate-800 bg-slate-900/80 p-6 hover:border-slate-700 hover:bg-slate-900 transition-colors duration-200">
      <div className="flex items-start gap-4">
        <div className="shrink-0">
          <span className="text-2xl font-black text-brand-500/20 dark:text-brand-500/15 select-none leading-none block"
            style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif' }}>{n}</span>
        </div>
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="text-xl">{icon}</span>
            <h3 className="font-bold text-slate-100 text-sm">{title}</h3>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">{desc}</p>
        </div>
      </div>
    </div>
  )
}

// ─── Landing Page ─────────────────────────────────────────────────────────────

export function LandingPage() {
  const { user } = useAuth()
  const t = useT()
  const { data: stats } = useStats()

  // Hero anime refs
  const heroRef = useRef<HTMLElement>(null)
  const badgeRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const subtitleRef = useRef<HTMLParagraphElement>(null)
  const ctaRef = useRef<HTMLDivElement>(null)
  const statsBarRef = useRef<HTMLDivElement>(null)
  const tlRef = useRef<HTMLDivElement>(null)
  const trRef = useRef<HTMLDivElement>(null)
  const blRef = useRef<HTMLDivElement>(null)
  const brRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // HUD corners draw in
    const corners = [tlRef, trRef, blRef, brRef].map(r => r.current).filter(Boolean)
    anime.set(corners, { opacity: 0, scale: 0.6 })
    anime({
      targets: corners,
      opacity: [0, 1],
      scale: [0.6, 1],
      duration: 600,
      delay: anime.stagger(80, { start: 200 }),
      easing: 'easeOutExpo',
    })

    // Badge
    anime.set(badgeRef.current, { opacity: 0, translateY: -10 })
    anime({ targets: badgeRef.current, opacity: 1, translateY: 0, duration: 500, delay: 350, easing: 'easeOutQuart' })

    // Title — letter by letter
    if (titleRef.current) {
      const chars = titleRef.current.querySelectorAll('.hero-char')
      anime.set(chars, { opacity: 0, translateY: '0.9em' })
      anime({
        targets: chars,
        translateY: ['0.9em', 0],
        opacity: [0, 1],
        duration: 650,
        delay: anime.stagger(45, { start: 550 }),
        easing: 'cubicBezier(0.22, 0.61, 0.36, 1)',
      })
    }

    // Subtitle
    anime.set(subtitleRef.current, { opacity: 0, translateY: 12 })
    anime({ targets: subtitleRef.current, opacity: 1, translateY: 0, duration: 600, delay: 1050, easing: 'easeOutQuart' })

    // CTA
    anime.set(ctaRef.current, { opacity: 0, translateY: 16 })
    anime({ targets: ctaRef.current, opacity: 1, translateY: 0, duration: 600, delay: 1200, easing: 'easeOutQuart' })

    // Stats bar
    if (statsBarRef.current) {
      const items = statsBarRef.current.children
      anime.set(items, { opacity: 0, translateY: 12 })
      anime({
        targets: items,
        opacity: 1,
        translateY: 0,
        duration: 500,
        delay: anime.stagger(90, { start: 1380 }),
        easing: 'easeOutQuart',
      })
    }
  }, [])

  // Section reveals
  const faceitReveal = useReveal()
  const draftReveal = useReveal()
  const prizesReveal = useReveal()
  const closerReveal = useReveal()

  return (
    <div className="flex flex-col gap-0">

      {/* ══ HERO ══════════════════════════════════════════════════════════════ */}
      <section
        ref={heroRef}
        className="relative flex flex-col items-center justify-center min-h-[92vh] -mx-3 sm:-mx-4 px-4 overflow-hidden"
        style={{ background: '#080c14' }}
      >
        {/* Animated bullet tracer canvas */}
        <HeroCanvas />

        {/* Tactical grid lines */}
        <div className="absolute inset-0 pointer-events-none" style={{
          backgroundImage: 'linear-gradient(rgba(0,180,255,0.028) 1px, transparent 1px), linear-gradient(90deg, rgba(0,180,255,0.028) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }} />

        {/* Radial glow */}
        <div className="absolute inset-0 pointer-events-none" style={{
          background: 'radial-gradient(ellipse 75% 55% at 50% 42%, rgba(0,180,255,0.055) 0%, transparent 70%)',
        }} />

        {/* Scanlines overlay */}
        <div className="absolute inset-0 pointer-events-none opacity-[0.018]" style={{
          backgroundImage: 'repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(255,255,255,1) 2px, rgba(255,255,255,1) 4px)',
        }} />

        {/* Bottom fade to page bg */}
        <div className="absolute bottom-0 inset-x-0 h-32 pointer-events-none" style={{
          background: 'linear-gradient(to bottom, transparent, #080c14)',
        }} />

        {/* Crosshair decoration */}
        <CrosshairSVG />

        {/* HUD corner brackets */}
        <div ref={tlRef} className="absolute top-8 left-8 w-9 h-9 border-t-2 border-l-2 border-brand-500/35 pointer-events-none" />
        <div ref={trRef} className="absolute top-8 right-8 w-9 h-9 border-t-2 border-r-2 border-brand-500/35 pointer-events-none" />
        <div ref={blRef} className="absolute bottom-8 left-8 w-9 h-9 border-b-2 border-l-2 border-brand-500/35 pointer-events-none" />
        <div ref={brRef} className="absolute bottom-8 right-8 w-9 h-9 border-b-2 border-r-2 border-brand-500/35 pointer-events-none" />

        {/* ── Hero content ── */}
        <div className="relative z-10 flex flex-col items-center text-center gap-7 max-w-5xl mx-auto w-full">

          {/* Badge */}
          <div ref={badgeRef}
            className="inline-flex items-center gap-3 text-[10px] font-bold uppercase tracking-[0.25em] text-brand-400"
            style={{ opacity: 0 }}>
            <span className="w-8 h-px bg-brand-500/60" />
            CS2 · LATAM · COMPETITIVO
            <span className="w-8 h-px bg-brand-500/60" />
          </div>

          {/* Title */}
          <h1 ref={titleRef}
            className="text-[76px] sm:text-[108px] md:text-[148px] font-black uppercase leading-none select-none"
            style={{
              fontFamily: '"Barlow Condensed", system-ui, sans-serif',
              letterSpacing: '-0.04em',
              overflow: 'hidden',
            }}>
            {'STRAFE'.split('').map((c, i) => (
              <span key={`s${i}`} className="hero-char inline-block text-white" style={{ opacity: 0 }}>{c}</span>
            ))}
            {'LAB'.split('').map((c, i) => (
              <span key={`l${i}`} className="hero-char inline-block" style={{ opacity: 0, color: '#00b4ff' }}>{c}</span>
            ))}
          </h1>

          {/* Subtitle */}
          <p ref={subtitleRef}
            className="text-sm sm:text-base font-semibold uppercase tracking-[0.2em] text-slate-400 max-w-md leading-relaxed"
            style={{ opacity: 0 }}>
            {t.hero.headline}
          </p>

          {/* CTA buttons */}
          <div ref={ctaRef} className="flex flex-wrap gap-4 justify-center" style={{ opacity: 0 }}>
            <Link to="/tournaments"
              className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-widest px-8 py-3 rounded-full transition-all duration-200 hover:scale-[1.04] active:scale-[0.97]"
              style={{ background: '#00b4ff', color: '#fff' }}>
              {t.hero.cta_tournaments}
            </Link>
            {user ? (
              <Link to="/matchmaking"
                className="inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-widest px-7 py-3 rounded-full border border-slate-700 text-slate-300 hover:border-slate-600 hover:text-white transition-all duration-200">
                {t.hero.cta_play}
              </Link>
            ) : (
              <SteamLoginButton
                className="inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-widest px-7 py-3 rounded-full border border-slate-700 text-slate-300 hover:border-slate-400 hover:text-white transition-all duration-200 hover:scale-[1.04] active:scale-[0.97]">
                <SteamMark className="w-5 h-5" />
                {t.hero.cta_steam}
              </SteamLoginButton>
            )}
          </div>

          {/* Stats HUD */}
          <div ref={statsBarRef}
            className="flex flex-wrap gap-8 sm:gap-12 justify-center pt-6 mt-2 border-t border-slate-800/80 w-full max-w-lg">
            <HUDStat value={stats ? Math.max(stats.players, STAT_FLOORS.players) : null} label="Jugadores" />
            <HUDStat value={stats ? Math.max(stats.mapsPlayed, STAT_FLOORS.mapsPlayed) : null} label="Partidas" />
            <HUDStat value={stats ? Math.max(stats.totalKills, STAT_FLOORS.totalKills) : null} label="Kills" />
            <HUDStat value={stats ? Math.max(stats.totalHeadshots, STAT_FLOORS.totalHeadshots) : null} label="Headshots" />
          </div>

          {/* Discord CTA — bottom of hero */}
          <a href="https://discord.gg/gYgMAJtWwn" target="_blank" rel="noopener noreferrer"
            className="group flex items-center gap-3 px-5 py-2.5 rounded-full border border-[#5865F2]/25 bg-[#5865F2]/8 hover:bg-[#5865F2]/16 hover:border-[#5865F2]/50 transition-all duration-300 overflow-hidden relative">
            <span className="pointer-events-none absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-600 ease-in-out bg-gradient-to-r from-transparent via-[#5865F2]/10 to-transparent" />
            {/* Live dot */}
            <span className="relative flex h-1.5 w-1.5 shrink-0">
              <span className="absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-70 animate-ping" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-green-400" />
            </span>
            <DiscordIcon className="relative w-4 h-4 text-[#7289da] shrink-0 group-hover:scale-110 transition-transform duration-300" />
            <span className="relative text-[11px] font-semibold text-slate-400 group-hover:text-slate-300 transition-colors">
              Sumate al Discord · torneos, sorteos y novedades en tiempo real
            </span>
            <span className="relative text-[#7289da] text-xs font-bold group-hover:translate-x-1 transition-transform duration-300 shrink-0">→</span>
          </a>
        </div>
      </section>

      {/* ══ FEATURED TOURNAMENT ════════════════════════════════════════════════ */}
      {FEATURED_TOURNAMENT_ID && <div className="mb-2"><FeaturedTournamentBanner /></div>}

      {/* ══ FACEIT INTEGRATION ═════════════════════════════════════════════════ */}
      <section
        ref={faceitReveal.ref as React.RefObject<HTMLElement>}
        className={`relative py-16 -mx-3 sm:-mx-4 px-3 sm:px-4 overflow-hidden border-t border-slate-800/30 transition-all duration-700 ${faceitReveal.visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'}`}>
        <SectionBg glow="radial-gradient(ellipse 65% 55% at 50% 50%, rgba(255,85,0,0.055) 0%, transparent 70%)" />
        <NetworkCanvas />
        <div className="relative z-10 rounded-2xl border border-[#FF5500]/18 overflow-hidden"
          style={{ background: 'rgba(255,85,0,0.03)' }}>
          <div className="flex flex-col md:flex-row items-center gap-6 px-6 py-8 md:px-10 md:py-10">
            <div className="flex flex-col items-center md:items-start gap-3 md:min-w-[210px]">
              <FaceitLogo height={40} />
              <p className="text-[10px] uppercase tracking-[0.22em] text-slate-500 font-bold">Plataforma oficial integrada</p>
            </div>
            <div className="hidden md:block w-px self-stretch bg-[#FF5500]/12" />
            <div className="md:hidden w-full h-px bg-[#FF5500]/12" />
            <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-6">
              {[
                { title: 'Jugadores verificados', desc: 'Solo cuentas FACEIT reales. ELO, nivel y stats sincronizados automáticamente.' },
                { title: 'Resultados automáticos', desc: 'El marcador se importa directo de tu sala de FACEIT. Sin reportes manuales.' },
                { title: 'Rangos reales', desc: 'Matchmaking por nivel FACEIT. Partidas justas, siempre.' },
              ].map((f, i) => (
                <div key={f.title} className="space-y-1.5">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-[10px] font-black text-[#FF5500]/60 tabular-nums" style={{ fontFamily: '"Barlow Condensed",system-ui,sans-serif' }}>0{i + 1}</span>
                    <span className="flex-1 h-px bg-[#FF5500]/15" />
                  </div>
                  <p className="text-sm font-bold text-slate-100 leading-snug">{f.title}</p>
                  <p className="text-xs text-slate-400 leading-relaxed">{f.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ══ DRAFT ══════════════════════════════════════════════════════════════ */}
      <section ref={draftReveal.ref as React.RefObject<HTMLElement>}
        className={`relative py-16 -mx-3 sm:-mx-4 px-3 sm:px-4 overflow-hidden border-t border-slate-800/30 transition-all duration-700 ${draftReveal.visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'}`}>
        <SectionBg glow="radial-gradient(ellipse 60% 55% at 20% 50%, rgba(139,92,246,0.07) 0%, transparent 65%)" />
        {/* Decorative reticle — top right */}
        <svg className="absolute top-8 right-8 opacity-[0.06] pointer-events-none" width="100" height="100" viewBox="0 0 100 100">
          <circle cx="50" cy="50" r="40" fill="none" stroke="#8b5cf6" strokeWidth="1" />
          <circle cx="50" cy="50" r="28" fill="none" stroke="#8b5cf6" strokeWidth="0.6" strokeDasharray="4 4" />
          <circle cx="50" cy="50" r="2" fill="#8b5cf6" />
          <line x1="50" y1="5" x2="50" y2="18" stroke="#8b5cf6" strokeWidth="1.5" />
          <line x1="50" y1="82" x2="50" y2="95" stroke="#8b5cf6" strokeWidth="1.5" />
          <line x1="5" y1="50" x2="18" y2="50" stroke="#8b5cf6" strokeWidth="1.5" />
          <line x1="82" y1="50" x2="95" y2="50" stroke="#8b5cf6" strokeWidth="1.5" />
        </svg>
        <div className="relative z-10 grid grid-cols-1 md:grid-cols-2 gap-12 items-center">
          <div className="space-y-6">
            <span className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.22em] text-brand-500">
              <span className="w-4 h-px bg-brand-500 inline-block" />{t.draft.label}
            </span>
            <h2 className="text-3xl md:text-4xl font-black text-slate-100 leading-[1.08] tracking-tight whitespace-pre-line"
              style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '-0.03em' }}>
              {t.draft.title}
            </h2>
            <p className="text-slate-400 leading-relaxed text-sm">{t.draft.sub}</p>
            <ul className="space-y-3">
              {[t.draft.b1, t.draft.b2, t.draft.b3].map(text => (
                <li key={text} className="flex items-start gap-3 text-sm text-slate-300">
                  <span className="mt-2 w-1 h-1 rounded-full bg-violet-500 shrink-0 inline-block" />{text}
                </li>
              ))}
            </ul>
            <Link to="/tournaments"
              className="inline-flex items-center gap-2 px-6 py-2.5 text-sm rounded-full border border-slate-700 text-slate-300 hover:border-violet-500/40 hover:text-white transition-colors duration-200">
              {t.draft.cta}
            </Link>
          </div>

          {/* Draft preview — tactical HUD style */}
          <div className="relative rounded-xl border border-violet-500/15 overflow-hidden" style={{ background: 'rgba(10,8,20,0.85)' }}>
            {/* Scanlines overlay */}
            <div className="absolute inset-0 pointer-events-none opacity-[0.025]" style={{
              backgroundImage: 'repeating-linear-gradient(0deg,transparent,transparent 2px,rgba(255,255,255,1) 2px,rgba(255,255,255,1) 4px)',
            }} />
            {/* Top accent bar */}
            <div className="h-px w-full" style={{ background: 'linear-gradient(90deg, transparent, rgba(139,92,246,0.6) 50%, transparent)' }} />
            <div className="p-5 space-y-3">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <span className="text-[9px] font-black uppercase tracking-[0.2em] text-violet-400/70">PICK PHASE</span>
                  <span className="text-[9px] text-slate-600">·</span>
                  <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wider">{t.draft.preview_label}</span>
                </div>
                <span className="flex items-center gap-1.5 text-[10px] text-green-400 font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse inline-block" />
                  {t.draft.preview_live}
                </span>
              </div>
              {[
                { team: 'Team xX_headshotr', pick: 'devGOD',       role: 'IGL',   elo: 2140, roleColor: 'text-purple-400' },
                { team: 'Team clutchmaster', pick: 'awpOrNothing',  role: 'AWPer', elo: 2310, roleColor: 'text-red-400'    },
                { team: 'Team xX_headshotr', pick: 'rushB_cyka',    role: 'Entry', elo: 1980, roleColor: 'text-orange-400' },
              ].map((row, i) => (
                <div key={i} className="flex items-center gap-3 text-sm py-2 border-b border-slate-800/60 last:border-0">
                  <span className="text-[10px] font-black px-2 py-0.5 rounded border border-slate-700/70 bg-slate-900 text-slate-500 shrink-0 tabular-nums"
                    style={{ fontFamily: '"Barlow Condensed",system-ui,sans-serif' }}>
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-slate-100 font-semibold truncate">{row.pick}</span>
                      <span className={`text-[10px] font-bold shrink-0 ${row.roleColor}`}>{row.role}</span>
                    </div>
                    <span className="text-[10px] text-slate-600">{row.team}</span>
                  </div>
                  <span className="text-[11px] text-slate-500 font-semibold tabular-nums shrink-0">{row.elo}</span>
                </div>
              ))}
              <div className="flex items-center gap-2 pt-1">
                <span className="w-1.5 h-1.5 rounded-full bg-yellow-400 animate-pulse inline-block" />
                <span className="text-[11px] text-yellow-300/80 font-semibold">{t.draft.preview_turn} Team clutchmaster...</span>
              </div>
            </div>
            {/* Bottom accent bar */}
            <div className="h-px w-full" style={{ background: 'linear-gradient(90deg, transparent, rgba(139,92,246,0.3) 50%, transparent)' }} />
          </div>
        </div>
      </section>

      {/* ══ FEATURES GRID ══════════════════════════════════════════════════════ */}
      <section className="relative py-16 -mx-3 sm:-mx-4 px-3 sm:px-4 overflow-hidden border-t border-slate-800/30">
        <SectionBg glow="radial-gradient(ellipse 70% 50% at 80% 50%, rgba(0,180,255,0.05) 0%, transparent 65%)" />
        <div className="relative z-10">
          <div className="flex flex-col items-center text-center gap-2 mb-10">
            <span className="inline-flex items-center gap-3 text-[10px] font-bold uppercase tracking-[0.22em] text-brand-500">
              <span className="w-4 h-px bg-brand-500/60" />{t.tournaments.label}<span className="w-4 h-px bg-brand-500/60" />
            </span>
            <h2 className="text-3xl md:text-4xl font-black text-slate-100 tracking-tight"
              style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '-0.03em' }}>
              {t.tournaments.title}
            </h2>
            <p className="text-slate-400 text-sm max-w-lg mt-2">{t.tournaments.sub}</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FeatureCard n="01" icon="🏆" title={t.tournaments.f1_title} desc={t.tournaments.f1_desc} delay={0} />
            <FeatureCard n="02" icon="🎯" title={t.tournaments.f2_title} desc={t.tournaments.f2_desc} delay={80} />
            <FeatureCard n="03" icon="⚡" title={t.tournaments.f3_title} desc={t.tournaments.f3_desc} delay={160} />
            <FeatureCard n="04" icon="📊" title={t.tournaments.f4_title} desc={t.tournaments.f4_desc} delay={240} />
          </div>
          <div className="text-center mt-8">
            <Link to="/tournaments"
              className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-widest px-8 py-3 rounded-full bg-brand-500 text-white hover:bg-brand-400 transition-all duration-200 hover:scale-[1.04]">
              {t.tournaments.cta}
            </Link>
          </div>
        </div>
      </section>

      {/* ══ PRIZES / ECONOMY ═══════════════════════════════════════════════════ */}
      <section ref={prizesReveal.ref as React.RefObject<HTMLElement>}
        className={`relative py-16 -mx-3 sm:-mx-4 px-3 sm:px-4 overflow-hidden border-t border-slate-800/30 transition-all duration-700 ${prizesReveal.visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'}`}>
        <SectionBg glow="radial-gradient(ellipse 65% 60% at 50% 100%, rgba(234,179,8,0.06) 0%, transparent 65%)" />
        <SparkCanvas />
        <div className="relative z-10">
          <div className="flex flex-col items-center text-center gap-2 mb-8">
            <span className="inline-flex items-center gap-3 text-[10px] font-bold uppercase tracking-[0.22em] text-amber-500/80">
              <span className="w-4 h-px bg-amber-500/40" />{t.prizes.label}<span className="w-4 h-px bg-amber-500/40" />
            </span>
            <h2 className="text-3xl md:text-4xl font-black text-slate-100 tracking-tight"
              style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '-0.03em' }}>
              {t.prizes.title}
            </h2>
            <p className="text-slate-400 text-sm max-w-lg mt-2">{t.prizes.sub}</p>
          </div>

          <div className="flex items-center justify-center gap-4 mb-8 px-4 py-3 rounded-xl border border-[#FF5500]/20 bg-[#FF5500]/5">
            <FaceitLogo height={20} />
            <span className="text-sm font-semibold text-slate-200">{t.prizes.no_commission}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
            {[
              { title: t.prizes.c1_title, desc: t.prizes.c1_desc, hi: false },
              { title: t.prizes.c2_title, desc: t.prizes.c2_desc, hi: true },
              { title: t.prizes.c3_title, desc: t.prizes.c3_desc, hi: false },
            ].map(({ title, desc, hi }) => (
              <div key={title}
                className={`rounded-xl border p-6 space-y-3 transition-colors duration-200 hover:border-amber-500/20 ${hi ? 'border-amber-500/15 bg-amber-500/5' : 'border-slate-800 bg-slate-900/60'}`}>
                <div className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500/60 inline-block" />
                  <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{title}</span>
                </div>
                <p className="text-sm text-slate-300 leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>

          <p className="text-[10px] text-center text-slate-400 uppercase tracking-widest mb-3">{t.mm.tiers_title}</p>
          <div className="grid grid-cols-3 gap-3 mb-8">
            {[
              { range: t.mm.tier_low,  label: t.mm.tier_low_label,  color: '#22c55e', border: 'rgba(34,197,94,0.15)' },
              { range: t.mm.tier_mid,  label: t.mm.tier_mid_label,  color: '#eab308', border: 'rgba(234,179,8,0.15)'  },
              { range: t.mm.tier_high, label: t.mm.tier_high_label, color: '#ef4444', border: 'rgba(239,68,68,0.15)'  },
            ].map(({ range, label, color, border }) => (
              <div key={range} className="rounded-lg px-3 py-4 text-center border" style={{ borderColor: border, background: 'rgba(0,0,0,0.3)' }}>
                <div className="text-base font-black tabular-nums" style={{ fontFamily: '"Barlow Condensed",system-ui,sans-serif', color, letterSpacing: '-0.02em' }}>{range}</div>
                <div className="text-[9px] uppercase tracking-widest text-slate-500 mt-1">{label}</div>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-center text-slate-400 mb-8">{t.mm.tier_note}</p>
          <div className="text-center">
            <Link to="/matchmaking"
              className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-widest px-8 py-3 rounded-full bg-brand-500 text-white hover:bg-brand-400 transition-all duration-200 hover:scale-[1.04]">
              {t.prizes.cta}
            </Link>
          </div>
        </div>
      </section>

      {/* ══ PROFILE ════════════════════════════════════════════════════════════ */}
      <section className="relative py-16 -mx-3 sm:-mx-4 px-3 sm:px-4 overflow-hidden border-t border-slate-800/30">
        <SectionBg glow="radial-gradient(ellipse 60% 55% at 20% 50%, rgba(59,130,246,0.06) 0%, transparent 65%)" />
        {/* Decorative corner crosshair */}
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
            <span className="inline-flex items-center gap-3 text-[10px] font-bold uppercase tracking-[0.22em] text-blue-400/70">
              <span className="w-4 h-px bg-blue-500/40" />{t.profile.label}<span className="w-4 h-px bg-blue-500/40" />
            </span>
            <h2 className="text-3xl md:text-4xl font-black text-slate-100 tracking-tight"
              style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '-0.03em' }}>
              {t.profile.title}
            </h2>
            <p className="text-slate-400 text-sm max-w-lg mt-2">{t.profile.sub}</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
            {[
              { title: t.profile.s1_title, items: [t.profile.s1_i1, t.profile.s1_i2, t.profile.s1_i3] },
              { title: t.profile.s2_title, items: [t.profile.s2_i1, t.profile.s2_i2, t.profile.s2_i3] },
              { title: t.profile.s3_title, items: [t.profile.s3_i1, t.profile.s3_i2, t.profile.s3_i3] },
            ].map(({ title, items }) => (
              <div key={title} className="rounded-xl border border-slate-800 bg-slate-900/50 p-5 space-y-3 hover:border-blue-500/20 transition-colors duration-200">
                <div className="flex items-center gap-2 pb-2 border-b border-slate-800">
                  <span className="w-1 h-4 rounded-full bg-blue-500/40 inline-block" />
                  <h3 className="font-bold text-sm text-slate-100">{title}</h3>
                </div>
                <ul className="space-y-2">
                  {items.map(item => (
                    <li key={item} className="flex items-start gap-2 text-xs text-slate-400">
                      <span className="mt-1.5 w-1 h-1 rounded-full bg-blue-500/50 shrink-0 inline-block" />{item}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="text-center">
            {user ? (
              <Link to="/profile"
                className="inline-flex px-6 py-2.5 text-sm rounded-full border border-slate-700 text-slate-300 hover:border-blue-500/40 hover:text-white transition-colors duration-200">
                {t.profile.cta}
              </Link>
            ) : (
              <SteamLoginButton
                className="inline-flex items-center gap-2 px-6 py-2.5 text-sm rounded-full border border-slate-700 text-slate-300 hover:border-blue-500/40 hover:text-white transition-colors duration-200 mx-auto">
                <SteamMark className="w-5 h-5" />
                {t.profile.cta}
              </SteamLoginButton>
            )}
          </div>
        </div>
      </section>

      {/* ══ REQUIREMENTS ═══════════════════════════════════════════════════════ */}
      <section className="relative py-10 -mx-3 sm:-mx-4 px-3 sm:px-4 overflow-hidden border-t border-slate-800/30">
        <SectionBg glow="radial-gradient(ellipse 50% 80% at 50% 50%, rgba(255,85,0,0.03) 0%, transparent 70%)" />
        <div className="relative z-10 rounded-xl border border-slate-800/80 px-6 py-5" style={{ background: 'rgba(13,18,32,0.6)' }}>
          <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
            <h3 className="font-bold text-slate-200 text-sm uppercase tracking-wide">{t.req.title}</h3>
            <FaceitLogo height={18} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            {[t.req.r1, t.req.r2, t.req.r3].map(req => (
              <div key={req} className="flex items-start gap-2.5">
                <span className="mt-1.5 w-1 h-1 rounded-full bg-brand-500/60 shrink-0 inline-block" />
                <span className="text-slate-400">{req}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ══ CTA CLOSER ═════════════════════════════════════════════════════════ */}
      <section
        ref={closerReveal.ref as React.RefObject<HTMLElement>}
        className={`relative py-24 -mx-3 sm:-mx-4 px-4 overflow-hidden border-t border-slate-800/50 transition-all duration-700 ${closerReveal.visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'}`}
        style={{ background: 'linear-gradient(160deg, #080c14 0%, #0a101e 50%, #080c14 100%)' }}>
        {/* Background grid */}
        <div className="absolute inset-0 pointer-events-none" style={{
          backgroundImage: 'linear-gradient(rgba(0,180,255,0.022) 1px, transparent 1px), linear-gradient(90deg, rgba(0,180,255,0.022) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }} />
        <div className="absolute inset-0 pointer-events-none" style={{
          background: 'radial-gradient(ellipse 70% 60% at 50% 50%, rgba(0,180,255,0.04) 0%, transparent 70%)',
        }} />

        <div className="relative z-10 flex flex-col items-center text-center gap-8 max-w-2xl mx-auto">
          <div className="space-y-4">
            <h2 className="text-3xl sm:text-5xl md:text-6xl font-black text-white tracking-tight leading-[1.05]"
              style={{ fontFamily: '"Barlow Condensed", system-ui, sans-serif', letterSpacing: '-0.03em' }}>
              {t.closer.title_1}<br />
              <span style={{ color: '#00b4ff' }}>{t.closer.title_2}</span>
            </h2>
            <p className="text-slate-400 text-base">{t.closer.sub}</p>
          </div>

          <div className="flex flex-wrap gap-6 justify-center text-sm">
            {[t.closer.b1, t.closer.b2, t.closer.b3].map(item => (
              <div key={item} className="flex items-center gap-2 text-slate-300">
                <span className="w-1.5 h-1.5 rounded-full bg-brand-500 inline-block" />{item}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-4 justify-center">
            {user ? (
              <Link to="/matchmaking"
                className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-widest px-10 py-4 rounded-full transition-all duration-200 hover:scale-[1.04] hover:brightness-110"
                style={{ background: '#00b4ff', color: '#fff' }}>
                {t.closer.cta}
              </Link>
            ) : (
              <SteamLoginButton
                className="inline-flex items-center gap-3 text-sm font-bold uppercase tracking-widest px-10 py-4 rounded-full bg-brand-500 text-white hover:bg-brand-400 transition-all duration-200 hover:scale-[1.04] hover:brightness-110">
                <SteamMark className="w-5 h-5" />
                {t.closer.cta_steam}
              </SteamLoginButton>
            )}
          </div>

          <p className="text-xs text-slate-400">{t.closer.tagline}</p>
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
