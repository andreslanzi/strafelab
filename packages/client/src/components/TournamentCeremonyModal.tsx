/**
 * TournamentCeremonyModal
 * Cinematic closing-ceremony overlay shown to every participant once the tournament
 * is finalized. Can also be replayed via the "Ver Ceremonia" button.
 */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'

// ── Types ─────────────────────────────────────────────────────────────────────

interface PlayerStat {
  faceitId: string
  nickname: string
  avatar: string | null
  kills: number
  deaths: number
  kd: number
  avgAdr: number
  avgHs: number
  matchesPlayed: number
}

interface TeamData {
  teamId: string
  name: string
  avatar: string | null
  prize: number
  prizePerPlayer: number
  players: PlayerStat[]
}

interface CeremonyData {
  tournamentName: string
  trophyImageUrl: string | null
  winner: TeamData
  runnerUp: TeamData
  championPath: { phase: string; opponent: string; score: string | null }[]
}

interface Props {
  tournamentId: string
  onClose: () => void
}

// ── Animated number counter ───────────────────────────────────────────────────

function CountUp({ target, duration = 1800 }: { target: number; duration?: number }) {
  const [val, setVal] = useState(0)
  useEffect(() => {
    let start: number | null = null
    const step = (ts: number) => {
      if (!start) start = ts
      const progress = Math.min((ts - start) / duration, 1)
      const eased = 1 - Math.pow(1 - progress, 3)
      setVal(Math.round(eased * target))
      if (progress < 1) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }, [target, duration])
  return <>{val.toLocaleString()}</>
}

// ── Confetti ──────────────────────────────────────────────────────────────────

function Confetti() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')!
    canvas.width  = canvas.offsetWidth
    canvas.height = canvas.offsetHeight

    const COLORS = ['#d4af37', '#ffd700', '#fff', '#00b4ff', '#ff5500', '#e5e7eb']
    const particles = Array.from({ length: 120 }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height * 0.4 - canvas.height * 0.4,
      w: Math.random() * 8 + 4,
      h: Math.random() * 4 + 2,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      rot: Math.random() * Math.PI * 2,
      vx: (Math.random() - 0.5) * 1.5,
      vy: Math.random() * 2.5 + 1,
      vr: (Math.random() - 0.5) * 0.12,
      opacity: 1,
    }))

    let running = true
    const tick = () => {
      if (!running) return
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      for (const p of particles) {
        p.x  += p.vx
        p.y  += p.vy
        p.rot += p.vr
        p.vy  += 0.04
        if (p.y > canvas.height * 0.85) p.opacity = Math.max(0, p.opacity - 0.02)
        if (p.opacity <= 0) {
          p.x = Math.random() * canvas.width
          p.y = -20
          p.opacity = 1
          p.vy = Math.random() * 2.5 + 1
        }
        ctx.save()
        ctx.globalAlpha = p.opacity
        ctx.translate(p.x, p.y)
        ctx.rotate(p.rot)
        ctx.fillStyle = p.color
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h)
        ctx.restore()
      }
      requestAnimationFrame(tick)
    }
    tick()
    return () => { running = false }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full pointer-events-none"
      style={{ zIndex: 0 }}
    />
  )
}

// ── Player card ───────────────────────────────────────────────────────────────

function PlayerCard({ player, rank, isWinner }: { player: PlayerStat; rank: number; isWinner: boolean }) {
  const isTop = rank === 0
  return (
    <div
      className="relative flex items-center gap-2.5 rounded-xl px-3 py-2.5 border transition-all"
      style={{
        background: isTop
          ? isWinner ? 'rgba(212,175,55,0.08)' : 'rgba(180,180,180,0.06)'
          : 'rgba(255,255,255,0.03)',
        borderColor: isTop
          ? isWinner ? 'rgba(212,175,55,0.30)' : 'rgba(180,180,180,0.20)'
          : 'rgba(255,255,255,0.06)',
        boxShadow: isTop
          ? isWinner ? '0 0 16px rgba(212,175,55,0.10)' : '0 0 12px rgba(180,180,180,0.08)'
          : 'none',
      }}
    >
      {/* Top performer badge */}
      {isTop && (
        <span
          className="absolute -top-2 left-3 text-[8px] font-black uppercase tracking-[0.14em] px-1.5 py-0.5 rounded-full"
          style={{
            background: isWinner ? 'rgba(212,175,55,0.20)' : 'rgba(180,180,180,0.15)',
            color: isWinner ? '#d4af37' : '#b0b0b0',
            border: `1px solid ${isWinner ? 'rgba(212,175,55,0.40)' : 'rgba(180,180,180,0.25)'}`,
          }}
        >
          TOP PERFORMER
        </span>
      )}

      {/* Avatar */}
      <div className="relative shrink-0">
        {player.avatar ? (
          <img src={player.avatar} alt={player.nickname} className="w-8 h-8 rounded-full object-cover" />
        ) : (
          <div className="w-8 h-8 rounded-full bg-slate-700 flex items-center justify-center text-slate-400 text-xs font-bold">
            {player.nickname[0]?.toUpperCase()}
          </div>
        )}
      </div>

      {/* Nickname */}
      <span className="flex-1 min-w-0 text-xs font-bold text-slate-200 truncate">{player.nickname}</span>

      {/* Stats */}
      <div className="flex items-center gap-3 shrink-0">
        {[
          { label: 'K/D', value: player.kd.toFixed(2) },
          { label: 'ADR', value: player.avgAdr.toFixed(0) },
          { label: 'HS%', value: `${player.avgHs.toFixed(0)}%` },
        ].map(({ label, value }) => (
          <div key={label} className="text-center">
            <div className="text-[8px] text-slate-600 uppercase tracking-widest">{label}</div>
            <div className="text-[11px] font-bold text-slate-300 tabular-nums leading-none">{value}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Main modal ────────────────────────────────────────────────────────────────

export function TournamentCeremonyModal({ tournamentId, onClose }: Props) {
  const navigate = useNavigate()
  const [phase, setPhase] = useState<'intro' | 'champion' | 'runnerup' | 'stats' | 'path' | 'cta'>('intro')
  const [copied, setCopied] = useState(false)

  const { data, isLoading } = useQuery<CeremonyData>({
    queryKey: ['ceremony', tournamentId],
    queryFn: () => api.get(`/tournaments/${tournamentId}/ceremony`).then(r => r.data),
    staleTime: Infinity,
  })

  // Staggered phase progression
  useEffect(() => {
    if (!data) return
    const timers = [
      setTimeout(() => setPhase('champion'),  1200),
      setTimeout(() => setPhase('runnerup'),  3000),
      setTimeout(() => setPhase('stats'),     4800),
      setTimeout(() => setPhase('path'),      6200),
      setTimeout(() => setPhase('cta'),       7400),
    ]
    return () => timers.forEach(clearTimeout)
  }, [data])

  const handleShare = async () => {
    const url = `${window.location.origin}/tournament/${tournamentId}?ceremony=1`
    await navigator.clipboard.writeText(url)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const visible = (target: typeof phase) => {
    const order = ['intro','champion','runnerup','stats','path','cta']
    return order.indexOf(phase) >= order.indexOf(target)
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center p-3 sm:p-6"
      style={{ background: 'rgba(0,0,0,0.88)', backdropFilter: 'blur(12px)' }}
    >
      <style>{`
        @keyframes fadeUp   { from { opacity:0; transform:translateY(20px) } to { opacity:1; transform:translateY(0) } }
        @keyframes fadeIn   { from { opacity:0 } to { opacity:1 } }
        @keyframes goldPulse { 0%,100%{box-shadow:0 0 28px rgba(212,175,55,0.25)} 50%{box-shadow:0 0 52px rgba(212,175,55,0.55)} }
        @keyframes silverPulse { 0%,100%{box-shadow:0 0 18px rgba(180,180,180,0.15)} 50%{box-shadow:0 0 32px rgba(180,180,180,0.30)} }
        @keyframes scaleIn  { from { opacity:0; transform:scale(0.88) } to { opacity:1; transform:scale(1) } }
        .anim-fade-up   { animation: fadeUp   0.55s cubic-bezier(.22,1,.36,1) both }
        .anim-fade-in   { animation: fadeIn   0.45s ease both }
        .anim-scale-in  { animation: scaleIn  0.60s cubic-bezier(.22,1,.36,1) both }
        .gold-pulse     { animation: goldPulse   3s ease-in-out infinite }
        .silver-pulse   { animation: silverPulse 3s ease-in-out infinite }
      `}</style>

      {/* Vignette */}
      <div className="absolute inset-0 pointer-events-none" style={{
        background: 'radial-gradient(ellipse at 50% 0%, rgba(212,175,55,0.06) 0%, transparent 60%)',
      }} />

      {isLoading && (
        <div className="text-slate-400 text-sm animate-pulse">Cargando ceremonia...</div>
      )}

      {data && (
        <div
          className="relative w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl border"
          style={{
            background: 'linear-gradient(160deg, #090d17 0%, #0d1220 60%, #080c14 100%)',
            borderColor: 'rgba(212,175,55,0.18)',
            scrollbarWidth: 'none',
          }}
        >
          {/* Confetti layer */}
          <div className="absolute inset-x-0 top-0 h-56 overflow-hidden rounded-t-2xl pointer-events-none">
            <Confetti />
          </div>

          {/* Top ambient glow */}
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-3/4 h-40 pointer-events-none"
            style={{ background: 'radial-gradient(ellipse, rgba(212,175,55,0.12) 0%, transparent 70%)' }}
          />

          {/* Close button */}
          <button
            onClick={onClose}
            className="absolute top-4 right-4 z-10 w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-200 hover:bg-slate-700/60 transition-colors text-sm"
          >
            ✕
          </button>

          <div className="relative z-10 px-5 pt-8 pb-6 space-y-6">

            {/* ── INTRO: title ── */}
            <div className="text-center space-y-1.5 anim-fade-up">
              <p className="text-[9px] font-black uppercase tracking-[0.22em] text-yellow-500/70">
                🏆 StrafeLab
              </p>
              <h1
                className="text-3xl sm:text-4xl font-black uppercase tracking-tight leading-none"
                style={{
                  background: 'linear-gradient(135deg, #d4af37 0%, #fff8dc 40%, #d4af37 100%)',
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                  textShadow: 'none',
                  filter: 'drop-shadow(0 0 18px rgba(212,175,55,0.45))',
                }}
              >
                Torneo Finalizado
              </h1>
              <p className="text-slate-500 text-sm font-medium tracking-wide">{data.tournamentName}</p>
              <p className="text-[11px] text-slate-600">Gracias por participar</p>
            </div>

            {/* ── CHAMPION ── */}
            {visible('champion') && (
              <div
                className="relative rounded-2xl border overflow-hidden anim-scale-in gold-pulse"
                style={{ borderColor: 'rgba(212,175,55,0.35)', background: 'rgba(212,175,55,0.06)' }}
              >
                {/* Diagonal texture */}
                <div className="absolute inset-0 opacity-[0.025] pointer-events-none"
                  style={{
                    backgroundImage: 'repeating-linear-gradient(45deg,#d4af37 0,#d4af37 1px,transparent 0,transparent 14px)',
                    backgroundSize: '14px 14px',
                  }}
                />
                <div className="relative p-5 text-center space-y-3">
                  <span className="inline-block text-[9px] font-black uppercase tracking-[0.22em] px-2.5 py-1 rounded-full border"
                    style={{ background: 'rgba(212,175,55,0.12)', borderColor: 'rgba(212,175,55,0.40)', color: '#d4af37' }}>
                    🏆 Campeones
                  </span>

                  {/* Trophy + Avatar */}
                  <div className="flex items-center justify-center gap-3">
                    {data.trophyImageUrl && (
                      <img src={data.trophyImageUrl} alt="Trophy" className="w-12 h-12 object-contain drop-shadow-lg" />
                    )}
                    {data.winner.avatar ? (
                      <img src={data.winner.avatar} alt={data.winner.name}
                        className="w-14 h-14 rounded-full object-cover border-2"
                        style={{ borderColor: 'rgba(212,175,55,0.60)', boxShadow: '0 0 20px rgba(212,175,55,0.35)' }}
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-full border-2 flex items-center justify-center text-xl font-black"
                        style={{ borderColor: 'rgba(212,175,55,0.60)', background: 'rgba(212,175,55,0.10)', color: '#d4af37' }}>
                        {data.winner.name[0]}
                      </div>
                    )}
                  </div>

                  <h2 className="text-xl font-black text-white tracking-tight">{data.winner.name}</h2>

                  {data.winner.prize > 0 && (
                    <div>
                      <div className="text-2xl font-black tabular-nums leading-none"
                        style={{ color: '#d4af37', textShadow: '0 0 20px rgba(212,175,55,0.45)' }}>
                        +<CountUp target={data.winner.prize} duration={1600} /> Coins
                      </div>
                      {data.winner.players.length > 1 && (
                        <p className="text-[10px] text-yellow-600/70 mt-0.5">
                          {data.winner.prizePerPlayer.toLocaleString()} coins por jugador
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ── RUNNER-UP ── */}
            {visible('runnerup') && (
              <div
                className="relative rounded-xl border overflow-hidden anim-fade-up silver-pulse"
                style={{ borderColor: 'rgba(180,180,180,0.20)', background: 'rgba(180,180,180,0.04)' }}
              >
                <div className="relative px-4 py-3.5 flex items-center gap-3">
                  <span className="text-[9px] font-black uppercase tracking-[0.18em] shrink-0 px-2 py-0.5 rounded-full border"
                    style={{ background: 'rgba(180,180,180,0.10)', borderColor: 'rgba(180,180,180,0.25)', color: '#b0b0b0' }}>
                    🥈 2do Puesto
                  </span>
                  {data.runnerUp.avatar ? (
                    <img src={data.runnerUp.avatar} alt={data.runnerUp.name}
                      className="w-8 h-8 rounded-full object-cover border shrink-0"
                      style={{ borderColor: 'rgba(180,180,180,0.35)' }}
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-full border shrink-0 flex items-center justify-center text-xs font-bold text-slate-400"
                      style={{ borderColor: 'rgba(180,180,180,0.25)', background: 'rgba(180,180,180,0.08)' }}>
                      {data.runnerUp.name[0]}
                    </div>
                  )}
                  <span className="text-sm font-bold text-slate-300 flex-1 truncate">{data.runnerUp.name}</span>
                  {data.runnerUp.prize > 0 && (
                    <span className="text-sm font-black tabular-nums shrink-0" style={{ color: '#b0b0b0' }}>
                      +<CountUp target={data.runnerUp.prize} duration={1200} /> Coins
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* ── STATS ── */}
            {visible('stats') && (
              <div className="space-y-3 anim-fade-up">
                <p className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-500">
                  Estadísticas del Torneo
                </p>

                {/* Champions roster */}
                {data.winner.players.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider px-1"
                      style={{ color: '#d4af37' }}>
                      🏆 {data.winner.name}
                    </p>
                    {data.winner.players.map((p, i) => (
                      <PlayerCard key={p.faceitId} player={p} rank={i} isWinner />
                    ))}
                  </div>
                )}

                {/* Runner-up roster */}
                {data.runnerUp.players.length > 0 && (
                  <div className="space-y-1.5 mt-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider px-1 text-slate-500">
                      🥈 {data.runnerUp.name}
                    </p>
                    {data.runnerUp.players.map((p, i) => (
                      <PlayerCard key={p.faceitId} player={p} rank={i} isWinner={false} />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ── CHAMPION PATH ── */}
            {visible('path') && data.championPath.length > 0 && (
              <div className="space-y-2 anim-fade-up">
                <p className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-500">
                  Camino del Campeón
                </p>
                <div className="space-y-1">
                  {data.championPath.map((step, i) => {
                    const isFinal = i === data.championPath.length - 1
                    return (
                      <div key={i} className="flex items-center gap-2.5 text-xs">
                        {/* connector line */}
                        <div className="flex flex-col items-center shrink-0 w-4">
                          <span className="text-[10px]">{isFinal ? '🏆' : '✔'}</span>
                          {!isFinal && <div className="w-px flex-1 bg-slate-800 mt-0.5" style={{ minHeight: 12 }} />}
                        </div>
                        <span className="text-[9px] text-slate-600 w-20 shrink-0">{step.phase}</span>
                        <span className={`font-medium truncate ${isFinal ? 'text-yellow-400' : 'text-slate-400'}`}>
                          vs {step.opponent}
                        </span>
                        {step.score && (
                          <span className="ml-auto shrink-0 tabular-nums font-bold text-[10px]"
                            style={{ color: isFinal ? '#d4af37' : '#64748b' }}>
                            {step.score}
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* ── CTA ── */}
            {visible('cta') && (
              <div className="flex flex-col sm:flex-row gap-2 pt-2 anim-fade-up">
                <button
                  onClick={onClose}
                  className="flex-1 py-2.5 rounded-xl text-sm font-bold border border-slate-700 text-slate-300 hover:bg-slate-800/60 transition-colors"
                >
                  Ver Torneo
                </button>
                <button
                  onClick={handleShare}
                  className="flex-1 py-2.5 rounded-xl text-sm font-bold transition-all"
                  style={{
                    background: copied ? 'rgba(34,197,94,0.15)' : 'rgba(212,175,55,0.12)',
                    border: `1px solid ${copied ? 'rgba(34,197,94,0.40)' : 'rgba(212,175,55,0.35)'}`,
                    color: copied ? '#22c55e' : '#d4af37',
                  }}
                >
                  {copied ? '✓ Link copiado' : '🔗 Compartir Resultados'}
                </button>
              </div>
            )}

          </div>
        </div>
      )}
    </div>,
    document.body
  )
}
