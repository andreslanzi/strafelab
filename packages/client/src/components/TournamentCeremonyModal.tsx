/**
 * TournamentCeremonyModal — cinematic closing ceremony
 */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'

interface PlayerStat {
  faceitId: string
  nickname: string
  avatar: string | null
  faceitLevel: number | null
  kills: number
  deaths: number
  assists: number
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

// ── Animated counter ──────────────────────────────────────────────────────────

function CountUp({ target, duration = 1600 }: { target: number; duration?: number }) {
  const [val, setVal] = useState(0)
  useEffect(() => {
    let start: number | null = null
    const step = (ts: number) => {
      if (!start) start = ts
      const p = Math.min((ts - start) / duration, 1)
      setVal(Math.round((1 - Math.pow(1 - p, 3)) * target))
      if (p < 1) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }, [target, duration])
  return <>{val.toLocaleString()}</>
}

// ── Player row ────────────────────────────────────────────────────────────────

// ── Level badge (reused) ──────────────────────────────────────────────────────
function LevelBadge({ level }: { level: number }) {
  const bg = level >= 9 ? '#ff3737' : level >= 7 ? '#ff6600' : level >= 4 ? '#ffc800' : '#5b82c7'
  return (
    <span className="absolute -bottom-0.5 -right-0.5 w-[13px] h-[13px] rounded-full flex items-center justify-center text-[7px] font-black leading-none border"
      style={{ background: bg, borderColor: '#090d17', color: '#fff' }}>
      {level}
    </span>
  )
}

// ── Champion stats table ──────────────────────────────────────────────────────
const STAT_COLS = ['Kills', 'Deaths', 'Assists', 'K/D', 'HS%', 'ADR'] as const

function ChampionStatsTable({ players }: { players: PlayerStat[] }) {
  const sorted = [...players].sort((a, b) => b.kills - a.kills).slice(0, 5)
  const getVal = (p: PlayerStat, col: typeof STAT_COLS[number]) => {
    switch (col) {
      case 'Kills':   return String(p.kills)
      case 'Deaths':  return String(p.deaths)
      case 'Assists': return String(p.assists ?? 0)
      case 'K/D':     return p.kd.toFixed(2)
      case 'HS%':     return `${p.avgHs.toFixed(0)}%`
      case 'ADR':     return p.avgAdr.toFixed(0)
    }
  }

  return (
    <div className="w-full overflow-hidden" style={{ borderTop: '1px solid rgba(212,175,55,0.10)' }}>
      {/* Column headers */}
      <div className="flex items-center px-3 py-1.5" style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
        <div className="w-48 shrink-0" />
        {STAT_COLS.map(col => (
          <div key={col} className="flex-1 text-center text-[8px] font-bold uppercase tracking-widest text-slate-500">{col}</div>
        ))}
      </div>

      {/* Player rows */}
      {sorted.map((p, i) => (
        <div
          key={p.faceitId}
          className="flex items-center px-3 py-1.5"
          style={{
            background: i === 0 ? 'rgba(212,175,55,0.05)' : i % 2 === 0 ? 'rgba(255,255,255,0.015)' : 'transparent',
            borderBottom: i < sorted.length - 1 ? '1px solid rgba(255,255,255,0.03)' : 'none',
          }}
        >
          {/* Identity */}
          <div className="w-48 shrink-0 flex items-center gap-2">
            <span className="text-[9px] font-black tabular-nums text-center w-4 shrink-0"
              style={{ color: 'rgba(212,175,55,0.45)' }}>{i + 1}</span>
            <div className="relative shrink-0">
              {p.avatar
                ? <img src={p.avatar} alt={p.nickname} className="w-6 h-6 rounded-full object-cover" />
                : <div className="w-6 h-6 rounded-full flex items-center justify-center text-[8px] font-bold"
                    style={{ background: 'rgba(212,175,55,0.12)', color: '#d4af37' }}>
                    {p.nickname[0]?.toUpperCase()}
                  </div>
              }
              {p.faceitLevel && <LevelBadge level={p.faceitLevel} />}
            </div>
            <span className="text-[11px] font-semibold text-slate-200 truncate">{p.nickname}</span>
          </div>

          {/* Stats */}
          {STAT_COLS.map(col => (
            <div key={col} className="flex-1 text-center text-[11px] font-bold tabular-nums text-slate-300">
              {getVal(p, col)}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

// ── Runner-up roster (no stats) ───────────────────────────────────────────────
function RunnerUpRoster({ players }: { players: PlayerStat[] }) {
  return (
    <div className="flex items-center gap-4 px-4 py-3 flex-wrap">
      {players.slice(0, 5).map(p => (
        <div key={p.faceitId} className="flex items-center gap-1.5">
          <div className="relative shrink-0">
            {p.avatar
              ? <img src={p.avatar} alt={p.nickname} className="w-6 h-6 rounded-full object-cover" />
              : <div className="w-6 h-6 rounded-full flex items-center justify-center text-[8px] font-bold"
                  style={{ background: 'rgba(160,160,160,0.10)', color: '#a0a0a0' }}>
                  {p.nickname[0]?.toUpperCase()}
                </div>
            }
            {p.faceitLevel && <LevelBadge level={p.faceitLevel} />}
          </div>
          <span className="text-[11px] font-medium text-slate-400">{p.nickname}</span>
        </div>
      ))}
    </div>
  )
}

// ── Main ──────────────────────────────────────────────────────────────────────

export function TournamentCeremonyModal({ tournamentId, onClose }: Props) {
  const [phase, setPhase] = useState(0) // 0=intro 1=champion 2=runnerup 3=path 4=cta
  // Guard: start the phase animation exactly once — prevents resets if React Query
  // creates a new `data` reference via a background refetch on the parent page.
  const phaseStarted = useRef(false)
  const phaseTimers  = useRef<ReturnType<typeof setTimeout>[]>([])

  const { data, isLoading, isError } = useQuery<CeremonyData>({
    queryKey: ['ceremony', tournamentId],
    queryFn: () => api.get(`/tournaments/${tournamentId}/ceremony`).then(r => r.data),
    staleTime: Infinity,
    retry: 1,
  })

  useEffect(() => {
    if (!data || phaseStarted.current) return
    phaseStarted.current = true
    phaseTimers.current = [
      setTimeout(() => setPhase(1), 600),
      setTimeout(() => setPhase(2), 2000),
      setTimeout(() => setPhase(3), 3200),
      setTimeout(() => setPhase(4), 4400),
    ]
  }, [data])

  // Clear timers only on unmount — not on data reference changes
  useEffect(() => () => phaseTimers.current.forEach(clearTimeout), [])

  return createPortal(
    <>
      <style>{`
        @keyframes cer-fade-up  { from{opacity:0;transform:translateY(16px)} to{opacity:1;transform:translateY(0)} }
        @keyframes cer-fade-in  { from{opacity:0} to{opacity:1} }
        @keyframes cer-scale    { from{opacity:0;transform:scale(0.92)} to{opacity:1;transform:scale(1)} }
        @keyframes cer-glow-gold { 0%,100%{box-shadow:0 0 32px rgba(212,175,55,0.20),inset 0 1px 0 rgba(212,175,55,0.12)} 50%{box-shadow:0 0 56px rgba(212,175,55,0.38),inset 0 1px 0 rgba(212,175,55,0.20)} }
        .cer-fade-up  { animation: cer-fade-up  0.55s cubic-bezier(.22,1,.36,1) both }
        .cer-fade-in  { animation: cer-fade-in  0.40s ease both }
        .cer-scale    { animation: cer-scale    0.60s cubic-bezier(.22,1,.36,1) both }
        .cer-glow-gold { animation: cer-glow-gold 4s ease-in-out infinite }
        .cer-scroll::-webkit-scrollbar { width: 4px }
        .cer-scroll::-webkit-scrollbar-track { background: transparent }
        .cer-scroll::-webkit-scrollbar-thumb { background: rgba(212,175,55,0.20); border-radius: 2px }
      `}</style>

      {/* Backdrop */}
      <div
        className="fixed inset-0 z-[200] flex items-center justify-center p-4"
        style={{ background: 'rgba(0,0,0,0.92)', backdropFilter: 'blur(18px)' }}
      >
        {/* Ambient top glow */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[600px] h-[300px] pointer-events-none"
          style={{ background: 'radial-gradient(ellipse at 50% 0%, rgba(212,175,55,0.10) 0%, transparent 65%)' }} />

        {/* Close button — outside the scrollable panel so it's always reachable */}
        <button
          onClick={onClose}
          className="fixed top-5 right-5 z-[201] w-9 h-9 rounded-full flex items-center justify-center text-slate-500 hover:text-white transition-colors"
          style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.10)' }}
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>

        {isLoading && (
          <p className="text-slate-500 text-sm animate-pulse">Cargando ceremonia...</p>
        )}
        {isError && (
          <p className="text-red-400 text-sm">Error al cargar la ceremonia.</p>
        )}

        {data && (
          <div
            className="cer-scroll relative w-full max-w-[95vw] sm:max-w-2xl overflow-y-auto rounded-2xl"
            style={{
              maxHeight: 'calc(100vh - 48px)',
              background: 'linear-gradient(170deg, #0c1018 0%, #080c14 100%)',
              border: '1px solid rgba(212,175,55,0.18)',
              boxShadow: '0 32px 80px rgba(0,0,0,0.70)',
            }}
          >
            <div className="px-6 pt-8 pb-7 space-y-5">

              {/* ── Trophy + title ── */}
              <div className="flex flex-col items-center text-center gap-3 cer-fade-in">
                {data.trophyImageUrl ? (
                  <img
                    src={data.trophyImageUrl}
                    alt="Trophy"
                    className="w-32 h-32 object-contain drop-shadow-2xl"
                    style={{ filter: 'drop-shadow(0 0 24px rgba(212,175,55,0.45))' }}
                  />
                ) : (
                  <div className="text-7xl" style={{ filter: 'drop-shadow(0 0 18px rgba(212,175,55,0.5))' }}>🏆</div>
                )}

                <div>
                  <h1
                    className="text-3xl font-black uppercase tracking-tight leading-none"
                    style={{
                      background: 'linear-gradient(135deg,#d4af37 0%,#ffe87c 50%,#b8860b 100%)',
                      WebkitBackgroundClip: 'text',
                      WebkitTextFillColor: 'transparent',
                      filter: 'drop-shadow(0 2px 12px rgba(212,175,55,0.30))',
                    }}
                  >
                    {data.tournamentName}
                  </h1>
                </div>
              </div>

              {/* ── Champion ── */}
              {phase >= 1 && (
                <div
                  className="rounded-xl overflow-hidden cer-scale cer-glow-gold"
                  style={{ border: '1px solid rgba(212,175,55,0.28)', background: 'rgba(212,175,55,0.05)' }}
                >
                  {/* Header */}
                  <div className="px-4 pt-4 pb-3 flex items-center justify-between"
                    style={{ borderBottom: '1px solid rgba(212,175,55,0.10)' }}>
                    <div className="flex items-center gap-3">
                      {data.winner.avatar
                        ? <img src={data.winner.avatar} alt={data.winner.name}
                            className="w-10 h-10 rounded-full object-cover"
                            style={{ border: '1.5px solid rgba(212,175,55,0.55)' }} />
                        : <div className="w-10 h-10 rounded-full flex items-center justify-center text-sm font-black"
                            style={{ background: 'rgba(212,175,55,0.12)', border: '1.5px solid rgba(212,175,55,0.40)', color: '#d4af37' }}>
                            {data.winner.name[0]}
                          </div>
                      }
                      <div>
                        <p className="text-[9px] font-black uppercase tracking-[0.18em]" style={{ color: 'rgba(212,175,55,0.65)' }}>Campeones</p>
                        <p className="text-base font-black text-white leading-tight">{data.winner.name}</p>
                      </div>
                    </div>

                    {data.winner.prize > 0 && (
                      <div className="text-right">
                        <p className="text-lg font-black tabular-nums leading-none" style={{ color: '#d4af37' }}>
                          +<CountUp target={data.winner.prize} /> <span className="text-sm">Coins</span>
                        </p>
                        {data.winner.players.length > 1 && (
                          <p className="text-[9px] mt-0.5" style={{ color: 'rgba(212,175,55,0.45)' }}>
                            {data.winner.prizePerPlayer.toLocaleString()} c/u
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Stats table */}
                  {data.winner.players.length > 0 && (
                    <ChampionStatsTable players={data.winner.players} />
                  )}
                </div>
              )}

              {/* ── Runner-up ── */}
              {phase >= 2 && (
                <div
                  className="rounded-xl overflow-hidden cer-fade-up"
                  style={{ border: '1px solid rgba(160,160,160,0.18)', background: 'rgba(160,160,160,0.04)' }}
                >
                  <div className="px-4 pt-3.5 pb-3 flex items-center justify-between"
                    style={{ borderBottom: '1px solid rgba(160,160,160,0.08)' }}>
                    <div className="flex items-center gap-3">
                      {data.runnerUp.avatar
                        ? <img src={data.runnerUp.avatar} alt={data.runnerUp.name}
                            className="w-8 h-8 rounded-full object-cover"
                            style={{ border: '1.5px solid rgba(160,160,160,0.40)' }} />
                        : <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-black"
                            style={{ background: 'rgba(160,160,160,0.10)', border: '1.5px solid rgba(160,160,160,0.28)', color: '#a0a0a0' }}>
                            {data.runnerUp.name[0]}
                          </div>
                      }
                      <div>
                        <p className="text-[9px] font-black uppercase tracking-[0.18em]" style={{ color: 'rgba(160,160,160,0.55)' }}>2do Puesto</p>
                        <p className="text-sm font-bold text-slate-300 leading-tight">{data.runnerUp.name}</p>
                      </div>
                    </div>
                    {data.runnerUp.prize > 0 && (
                      <p className="text-sm font-black tabular-nums" style={{ color: '#a0a0a0' }}>
                        +<CountUp target={data.runnerUp.prize} duration={1200} /> <span className="text-xs">Coins</span>
                      </p>
                    )}
                  </div>

                  {/* Roster only — no stats */}
                  {data.runnerUp.players.length > 0 && (
                    <RunnerUpRoster players={data.runnerUp.players} />
                  )}
                </div>
              )}

              {/* ── Champion path ── */}
              {phase >= 3 && data.championPath.length > 0 && (
                <div className="cer-fade-up space-y-2">
                  <p className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 px-1">
                    Camino del Campeón
                  </p>
                  <div className="space-y-0">
                    {data.championPath.map((step, i) => {
                      const isFinal = i === data.championPath.length - 1
                      return (
                        <div key={i} className="relative flex items-start gap-3 py-1.5 px-1">
                          {/* vertical line */}
                          {!isFinal && (
                            <div className="absolute left-[14px] top-7 bottom-0 w-px"
                              style={{ background: 'rgba(212,175,55,0.12)' }} />
                          )}
                          {/* icon */}
                          <div className="shrink-0 w-5 h-5 rounded-full flex items-center justify-center mt-0.5"
                            style={{
                              background: isFinal ? 'rgba(212,175,55,0.15)' : 'rgba(255,255,255,0.04)',
                              border: `1px solid ${isFinal ? 'rgba(212,175,55,0.35)' : 'rgba(255,255,255,0.08)'}`,
                            }}>
                            <span className="text-[8px]">{isFinal ? '🏆' : '✓'}</span>
                          </div>
                          <div className="flex-1 flex items-center justify-between min-w-0">
                            <div>
                              <p className="text-[9px] text-slate-400 uppercase tracking-wider leading-none">{step.phase}</p>
                              <p className={`text-[12px] font-semibold leading-tight mt-px ${isFinal ? 'text-yellow-400' : 'text-slate-400'}`}>
                                vs {step.opponent}
                              </p>
                            </div>
                            {step.score && (
                              <span className="text-[11px] font-black tabular-nums ml-4 shrink-0"
                                style={{ color: isFinal ? '#d4af37' : 'rgba(100,116,139,0.7)' }}>
                                {step.score}
                              </span>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* ── CTA ── */}
              {phase >= 4 && (
                <button
                  onClick={onClose}
                  className="cer-fade-up w-full py-3 rounded-xl text-sm font-bold text-slate-300 transition-colors hover:text-white"
                  style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.09)' }}
                >
                  Ver Torneo
                </button>
              )}

            </div>
          </div>
        )}
      </div>
    </>,
    document.body
  )
}
