import { useRef, useState, useCallback, useEffect } from 'react'
import { createPortal } from 'react-dom'
import html2canvas from 'html2canvas'

// ── helpers ───────────────────────────────────────────────────────────────────
const abbrPhase = (s: string) =>
  /grupo|group/i.test(s) ? 'Grupos'
  : /cuarto|quarter/i.test(s) ? 'Cuartos'
  : /semi/i.test(s) ? 'Semifinal'
  : /final/i.test(s) ? 'Final'
  : s

const FACEIT_COLORS: Record<number, string> = {
  1: '#CCCCCC', 2: '#1CE400', 3: '#1CE400', 4: '#FFC800', 5: '#FFC800',
  6: '#FFC800', 7: '#F5A623', 8: '#FF6309', 9: '#FF3A3A', 10: '#FF0000',
}
const GAUGE_D = 'M 8.5 27.5 A 13.5 13.5 0 1 1 27.5 27.5'

function FaceitGauge({ level, size = 28 }: { level: number; size?: number }) {
  const color = FACEIT_COLORS[level] ?? '#CCCCCC'
  const fontSize = level === 10 ? 11 : 13
  return (
    <svg width={size} height={size} viewBox="0 0 36 36">
      <path d={GAUGE_D} fill="none" stroke="#1e293b" strokeWidth="3.5" strokeLinecap="round" />
      <path d={GAUGE_D} fill="none" stroke={color} strokeWidth="3.5" strokeLinecap="round" />
      <text x="18" y="21" textAnchor="middle" dominantBaseline="middle"
        fill={color} fontSize={fontSize} fontWeight="700"
        fontFamily="Inter, Arial, sans-serif">
        {level}
      </text>
    </svg>
  )
}

async function toDataUrl(url: string): Promise<string> {
  try {
    const res = await fetch(url, { mode: 'cors' })
    const blob = await res.blob()
    return await new Promise<string>((resolve, reject) => {
      const r = new FileReader()
      r.onload = () => resolve(r.result as string)
      r.onerror = reject
      r.readAsDataURL(blob)
    })
  } catch {
    return ''
  }
}

// ── types ─────────────────────────────────────────────────────────────────────
interface Player {
  steamId: string
  steamUsername: string
  steamAvatar?: string | null
  faceitLevel?: number | null
}

export interface ShareModalProps {
  open: boolean
  onClose: () => void
  tournamentName: string
  trophyImageUrl?: string | null
  initialView?: 'champion' | 'runnerUp'
  winners: Player[]
  runnerUp: Player[]
  winnerTeamName?: string | null
  winnerTeamAvatar?: string | null
  runnerUpTeamName?: string | null
  runnerUpTeamAvatar?: string | null
  coinsWinner: number
  coinsRunnerUp: number
  mvpWinnerId?: string | null
  mvpRunnerUpId?: string | null
  championPath?: Array<{ phase: string; opponent?: string; score?: string }> | null
}

interface CardProps {
  isChamp: boolean
  tournamentName: string
  trophyUrl: string
  teamName: string | null | undefined
  players: Player[]
  playerAvatars: Record<string, string>
  coinsActive: number
  mvpId?: string | null
  championPath: Array<{ phase: string; opponent?: string; score?: string }>
}

// ── ShareCard ─────────────────────────────────────────────────────────────────
function ShareCard({
  isChamp, tournamentName, trophyUrl,
  teamName, players, playerAvatars,
  coinsActive, mvpId, championPath,
}: CardProps) {
  const acc = isChamp
    ? { r: '212,175,55', hi: '#f5d060', label: '#c9a227', text: 'rgba(253,230,138,0.88)' }
    : { r: '148,163,184', hi: '#e2e8f0', label: '#94a3b8', text: 'rgba(226,232,240,0.80)' }

  const bg = isChamp
    ? 'linear-gradient(160deg, #1a1000 0%, #0f0c00 30%, #080600 65%, #020200 100%)'
    : 'linear-gradient(140deg, #0b0e13 0%, #080a0e 60%, #050608 100%)'

  const nameFontSize = teamName && teamName.length > 16 ? 36 : teamName && teamName.length > 11 ? 44 : 54

  return (
    <div style={{ width: 540, height: 636, background: bg, position: 'relative', overflow: 'hidden',
      fontFamily: 'Inter, sans-serif', display: 'flex', flexDirection: 'column' }}>

      {/* Top accent line */}
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 3,
        background: `linear-gradient(90deg, transparent 0%, rgba(${acc.r},0.90) 50%, transparent 100%)` }} />

      {/* Atmosphere radials */}
      <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none',
        background: `radial-gradient(ellipse 75% 55% at 78% 18%, rgba(${acc.r},0.17) 0%, transparent 60%)` }} />
      <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none',
        background: `radial-gradient(ellipse 45% 50% at 10% 85%, rgba(${acc.r},0.07) 0%, transparent 55%)` }} />

      {/* ── HEADER — tournament name with decorative lines + url ── */}
      <div style={{ padding: '18px 28px 14px', position: 'relative', flexShrink: 0,
        borderBottom: `1px solid rgba(${acc.r},0.14)` }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ flex: 1, height: 1,
            background: `linear-gradient(90deg, transparent, rgba(${acc.r},0.35))` }} />
          <span style={{
            fontFamily: 'Barlow Condensed, sans-serif',
            fontWeight: 900, fontSize: 20,
            letterSpacing: '0.14em', textTransform: 'uppercase',
            color: `rgba(${acc.r},0.70)`,
            textShadow: `0 0 24px rgba(${acc.r},0.40)`,
          }}>
            {tournamentName}
          </span>
          <div style={{ flex: 1, height: 1,
            background: `linear-gradient(90deg, rgba(${acc.r},0.35), transparent)` }} />
        </div>
        <div style={{ textAlign: 'center', marginTop: 5 }}>
          <span style={{ fontSize: 9, fontWeight: 600, letterSpacing: '0.08em',
            color: `rgba(${acc.r},0.35)` }}>
            strafe-lab.com
          </span>
        </div>
      </div>

      {/* ── TITLE BLOCK — champion label + team name ── */}
      <div style={{ textAlign: 'center', padding: '14px 28px 6px', position: 'relative', flexShrink: 0 }}>
        <div style={{ fontSize: 10, fontWeight: 900, letterSpacing: '0.45em',
          textTransform: 'uppercase', color: `rgba(${acc.r},0.55)`, marginBottom: 10 }}>
          {isChamp ? 'Campeón' : 'Subcampeón'}
        </div>
        <div style={{ position: 'relative', display: 'inline-block' }}>
          <div style={{ position: 'absolute', inset: '-20px -40px',
            background: `radial-gradient(ellipse at center, rgba(${acc.r},0.22) 0%, transparent 65%)`,
            filter: 'blur(20px)', pointerEvents: 'none' }} />
          <div style={{
            fontFamily: 'Barlow Condensed, sans-serif',
            fontWeight: 900, fontSize: nameFontSize,
            letterSpacing: '-0.03em', lineHeight: 1.0,
            textTransform: 'uppercase', color: acc.text,
            textShadow: `0 0 80px rgba(${acc.r},0.55), 0 0 30px rgba(${acc.r},0.30), 0 3px 0 rgba(0,0,0,0.95)`,
            position: 'relative',
          }}>
            {teamName ?? '—'}
          </div>
        </div>
      </div>

      {/* ── TROPHY + PRIZE BLOCK (fixed height — same for both cards) ── */}
      <div style={{ height: 180, display: 'flex', flexDirection: 'row', alignItems: 'center',
        justifyContent: 'center', padding: '4px 32px 4px', position: 'relative', flexShrink: 0,
        gap: 20 }}>
        {/* Atmosphere glow */}
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none',
          background: `radial-gradient(ellipse 70% 85% at 50% 50%, rgba(${acc.r},0.14) 0%, transparent 65%)` }} />

        {/* Trophy (champion only) */}
        {trophyUrl && isChamp && (
          <img src={trophyUrl} alt="Trofeo"
            style={{
              width: 162, height: 162, objectFit: 'contain', position: 'relative', zIndex: 1, flexShrink: 0,
              filter: 'drop-shadow(0 0 60px rgba(212,175,55,0.90)) drop-shadow(0 0 30px rgba(180,130,0,0.70)) drop-shadow(0 8px 20px rgba(0,0,0,0.95))',
            }} />
        )}

        {/* Prize coins — vertical stack, centred next to trophy */}
        {coinsActive > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center',
            gap: 4, position: 'relative', zIndex: 1 }}>
            {/* FaCoins SVG — same icon as the rest of the app */}
            <svg viewBox="0 0 512 512"
              style={{ width: 24, height: 24, flexShrink: 0,
                filter: `drop-shadow(0 0 8px rgba(${acc.r},0.70))` }}
              fill={acc.hi}>
              <path d="M512 80c0 18-14.3 34.6-38.4 48c-29.1 16.1-72.5 27.5-122.3 30.9c-3.7-1.8-7.4-3.5-11.3-5C300.6 137.4 248.2 128 192 128c-8.3 0-16.4 .2-24.5 .6l-1.1-.6C142.3 114.6 128 98 128 80c0-44.2 86-80 192-80S512 35.8 512 80zM160.7 161.1c10.2-.7 20.7-1.1 31.3-1.1c62.2 0 117.4 12.3 152.5 31.4C369.3 204.9 384 221.7 384 240c0 4-.7 7.9-2.1 11.7c-4.6 13.2-17 25.3-35 35.5c0 0 0 0 0 0c-.1 .1-.3 .1-.4 .2c0 0 0 0 0 0s0 0 0 0c-.3 .2-.6 .3-.9 .5c-35 19.4-90.8 32-153.6 32c-59.6 0-112.9-11.3-148.2-29.1c-1.9-.9-3.7-1.9-5.5-2.9C14.3 274.6 0 258 0 240c0-34.8 53.4-64.5 128-75.4c10.5-1.5 21.4-2.7 32.7-3.5zM416 240c0-21.9-10.6-39.9-24.1-53.4c28.3-4.4 54.2-11.4 76.2-20.5c16.3-6.8 31.5-15.2 43.9-25.5l0 35.4c0 19.3-16.5 37.1-43.8 50.9c-14.6 7.4-32.4 13.7-52.4 18.5c.1-1.8 .2-3.5 .2-5.3zm-32 96c0 18-14.3 34.6-38.4 48c-1.8 1-3.6 1.9-5.5 2.9C304.9 404.7 251.6 416 192 416c-62.8 0-118.6-12.6-153.6-32C14.3 370.6 0 354 0 336l0-35.4c12.5 10.3 27.6 18.7 43.9 25.5C83.4 342.6 135.8 352 192 352s108.6-9.4 148.1-25.9c7.8-3.2 15.3-6.9 22.4-10.9c6.1-3.4 11.8-7.2 17.2-11.2c1.5-1.1 2.9-2.3 4.3-3.4l0 3.4 0 5.7 0 26.3zm32 0l0-32 0-25.9c19-4.2 36.5-9.5 52.1-16c16.3-6.8 31.5-15.2 43.9-25.5l0 35.4c0 10.5-5 21-14.9 30.9c-16.3 16.3-45 29.7-81.3 38.4c.1-1.7 .2-3.5 .2-5.3zM192 448c56.2 0 108.6-9.4 148.1-25.9c16.3-6.8 31.5-15.2 43.9-25.5l0 35.4c0 44.2-86 80-192 80S0 476.2 0 432l0-35.4c12.5 10.3 27.6 18.7 43.9 25.5C83.4 438.6 135.8 448 192 448z" />
            </svg>
            <span style={{ fontSize: isChamp ? 38 : 44, fontWeight: 900,
              letterSpacing: '-0.035em', lineHeight: '1', color: acc.hi,
              textShadow: `0 0 50px rgba(${acc.r},0.70), 0 0 22px rgba(${acc.r},0.45), 0 3px 0 rgba(0,0,0,0.95)` }}>
              {coinsActive.toLocaleString()}
            </span>
            <span style={{ fontSize: 12, fontWeight: 700, color: `rgba(${acc.r},0.45)`,
              letterSpacing: '0.06em', textTransform: 'uppercase' as const }}>
              coins
            </span>
          </div>
        )}
      </div>

      {/* ── PLAYER ROW ── */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
        gap: 12, padding: '4px 20px 6px', flexWrap: 'wrap', position: 'relative', flex: 1 }}>
        {/* Floor glow */}
        <div style={{ position: 'absolute', bottom: 10, left: '15%', right: '15%', height: 36,
          background: `radial-gradient(ellipse at center, rgba(${acc.r},0.12) 0%, transparent 70%)`,
          filter: 'blur(16px)', pointerEvents: 'none' }} />

        {players.map(p => {
          const isMVP     = mvpId === p.steamId
          const avatarSrc = playerAvatars[p.steamId] ?? ''
          const level     = p.faceitLevel
          const lvlColor  = level ? (FACEIT_COLORS[level] ?? '#CCCCCC') : null

          return (
            <div key={p.steamId} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
              {/* MVP badge */}
              <div style={{ height: 16, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {isMVP && (
                  <span style={{ fontSize: 7, fontWeight: 900, letterSpacing: '0.18em',
                    padding: '2px 8px', borderRadius: 9999,
                    background: `rgba(${acc.r},0.20)`, border: `1px solid rgba(${acc.r},0.40)`,
                    color: acc.hi, textTransform: 'uppercase' as const, lineHeight: '1.4' }}>
                    MVP
                  </span>
                )}
              </div>

              {/* Avatar */}
              <div style={{ position: 'relative', width: 68, height: 68 }}>
                <div style={{ position: 'absolute', inset: -10, borderRadius: '50%',
                  background: `radial-gradient(circle, rgba(${acc.r},${isMVP ? '0.28' : '0.12'}) 0%, transparent 58%)`,
                  filter: 'blur(10px)' }} />
                <div style={{ position: 'absolute', inset: -3, borderRadius: '50%',
                  border: `1.5px solid rgba(${acc.r},${isMVP ? '0.55' : '0.22'})` }} />
                {avatarSrc ? (
                  <img src={avatarSrc} alt={p.steamUsername}
                    style={{ width: 68, height: 68, borderRadius: '50%', objectFit: 'cover',
                      border: `2px solid rgba(${acc.r},${isMVP ? '0.70' : '0.32'})`,
                      position: 'relative', zIndex: 1 }} />
                ) : (
                  <div style={{ width: 68, height: 68, borderRadius: '50%',
                    background: `rgba(${acc.r},0.15)`, display: 'flex', alignItems: 'center',
                    justifyContent: 'center', fontSize: 24, fontWeight: 900, color: acc.hi,
                    border: `2px solid rgba(${acc.r},0.32)`, position: 'relative', zIndex: 1 }}>
                    {(p.steamUsername ?? '?').charAt(0).toUpperCase()}
                  </div>
                )}
                {/* Floor shadow */}
                <div style={{ position: 'absolute', bottom: -6, left: '50%', transform: 'translateX(-50%)',
                  width: 40, height: 10,
                  background: `radial-gradient(ellipse at center, rgba(${acc.r},${isMVP ? '0.38' : '0.16'}) 0%, transparent 70%)`,
                  filter: 'blur(5px)' }} />
                {/* Faceit level gauge */}
                {level && (
                  <div style={{ position: 'absolute', bottom: -4, right: -6, zIndex: 10,
                    background: 'rgba(8,10,16,0.85)', borderRadius: '50%', padding: 1,
                    border: `1px solid rgba(${lvlColor ?? '255,255,255'},0.20)` }}>
                    <FaceitGauge level={level} size={22} />
                  </div>
                )}
              </div>

              {/* Name — JS truncation avoids css ellipsis bugs in html2canvas */}
              <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '-0.01em',
                color: isMVP ? acc.hi : 'rgba(255,255,255,0.60)',
                width: 82, textAlign: 'center', wordBreak: 'break-word' as const,
                textShadow: isMVP ? `0 0 10px rgba(${acc.r},0.35)` : 'none',
                lineHeight: 1.25 }}>
                {p.steamUsername.length > 12 ? p.steamUsername.slice(0, 12) + '…' : p.steamUsername}
              </span>
            </div>
          )
        })}
      </div>

      {/* ── DIVIDER ── */}
      <div style={{ margin: '0 28px', height: 1, flexShrink: 0,
        background: `linear-gradient(90deg, transparent, rgba(${acc.r},0.22) 50%, transparent)` }} />

      {/* ── CHAMPION PATH (fixed height — invisible for runner-up, preserves card dimensions) ── */}
      <div style={{ height: 120, padding: '8px 24px 0', flexShrink: 0,
        visibility: isChamp && championPath.length > 0 ? 'visible' : 'hidden' }}>
        <div style={{ fontSize: 8, fontWeight: 900, letterSpacing: '0.38em',
          textTransform: 'uppercase', color: `rgba(${acc.r},0.38)`,
          textAlign: 'center', marginBottom: 8 }}>
          Camino al Título
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, flexWrap: 'wrap' as const }}>
          {championPath.map((step, i) => {
            const isFinal   = i === championPath.length - 1
            const mapScores = step.score ? step.score.split(' · ') : []
            return (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <div style={{ minWidth: 80, minHeight: 46, display: 'flex', flexDirection: 'column',
                  alignItems: 'center', justifyContent: 'center', gap: 2, padding: '5px 8px',
                  borderRadius: 8,
                  background: isFinal ? `rgba(${acc.r},0.13)` : 'rgba(255,255,255,0.04)',
                  border: isFinal ? `1px solid rgba(${acc.r},0.30)` : '1px solid rgba(255,255,255,0.08)' }}>
                  <span style={{ fontSize: 7, fontWeight: 900, letterSpacing: '0.20em',
                    textTransform: 'uppercase' as const,
                    color: isFinal ? `rgba(${acc.r},0.88)` : 'rgba(255,255,255,0.28)' }}>
                    {abbrPhase(step.phase)}
                  </span>
                  {step.opponent && (
                    <span style={{ fontSize: 9, fontWeight: 700, textAlign: 'center',
                      width: 78, wordBreak: 'break-word' as const, lineHeight: 1.2,
                      color: isFinal ? 'rgba(255,255,255,0.92)' : 'rgba(255,255,255,0.52)' }}>
                      vs {step.opponent.length > 10 ? step.opponent.slice(0, 10) + '…' : step.opponent}
                    </span>
                  )}
                  {mapScores.length > 0 && (
                    <span style={{ fontSize: 10, fontWeight: 900, letterSpacing: '-0.02em',
                      color: isFinal ? acc.hi : 'rgba(255,255,255,0.42)',
                      textShadow: isFinal ? `0 0 16px rgba(${acc.r},0.65), 0 0 8px rgba(${acc.r},0.35)` : 'none' }}>
                      {mapScores.join(' · ')}
                    </span>
                  )}
                </div>
                {i < championPath.length - 1 && (
                  <span style={{ color: 'rgba(255,255,255,0.22)', fontSize: 10, fontWeight: 900, flexShrink: 0 }}>›</span>
                )}
              </div>
            )
          })}
        </div>
      </div>

    </div>
  )
}

// ── ShareModal ────────────────────────────────────────────────────────────────
export function ShareModal({
  open, onClose,
  tournamentName, trophyImageUrl,
  initialView = 'champion',
  winners, runnerUp,
  winnerTeamName, winnerTeamAvatar,
  runnerUpTeamName, runnerUpTeamAvatar,
  coinsWinner, coinsRunnerUp,
  mvpWinnerId, mvpRunnerUpId,
  championPath,
}: ShareModalProps) {
  const [view, setView]            = useState<'champion' | 'runnerUp'>(initialView)
  const [downloading, setDl]       = useState(false)
  const [imagesReady, setImgReady] = useState(false)
  const cardRef                    = useRef<HTMLDivElement>(null)

  const [trophyDU,    setTrophyDU]    = useState('')
  const [wAvatarDU,   setWAvatarDU]   = useState('')
  const [ruAvatarDU,  setRuAvatarDU]  = useState('')
  const [wPlayerDUs,  setWPlayerDUs]  = useState<Record<string, string>>({})
  const [ruPlayerDUs, setRuPlayerDUs] = useState<Record<string, string>>({})

  useEffect(() => {
    if (!open) return
    setImgReady(false)
    let cancelled = false

    const go = async () => {
      const [trophy, wAvatar, ruAvatar] = await Promise.all([
        trophyImageUrl     ? toDataUrl(trophyImageUrl)     : Promise.resolve(''),
        winnerTeamAvatar   ? toDataUrl(winnerTeamAvatar)   : Promise.resolve(''),
        runnerUpTeamAvatar ? toDataUrl(runnerUpTeamAvatar) : Promise.resolve(''),
      ])
      const wPlayers = Object.fromEntries(
        await Promise.all(winners.map(async p =>
          [p.steamId, p.steamAvatar ? await toDataUrl(p.steamAvatar) : '']
        ))
      )
      const ruPlayers = Object.fromEntries(
        await Promise.all(runnerUp.map(async p =>
          [p.steamId, p.steamAvatar ? await toDataUrl(p.steamAvatar) : '']
        ))
      )
      if (cancelled) return
      setTrophyDU(trophy); setWAvatarDU(wAvatar); setRuAvatarDU(ruAvatar)
      setWPlayerDUs(wPlayers); setRuPlayerDUs(ruPlayers)
      setImgReady(true)
    }
    go()
    return () => { cancelled = true }
  }, [open, trophyImageUrl, winnerTeamAvatar, runnerUpTeamAvatar, winners, runnerUp])

  useEffect(() => { if (open) setView(initialView) }, [open, initialView])

  const isChamp     = view === 'champion'
  const hasRunnerUp = runnerUp.length > 0

  const handleDownload = useCallback(async () => {
    if (!cardRef.current || !imagesReady) return
    setDl(true)
    try {
      await document.fonts.ready
      const canvas = await html2canvas(cardRef.current, {
        scale: 2, useCORS: true, allowTaint: false, backgroundColor: null, logging: false,
      })
      const a = document.createElement('a')
      a.download = `${tournamentName.replace(/\s+/g, '_')}_${isChamp ? 'campeon' : 'subcampeon'}.png`
      a.href = canvas.toDataURL('image/png')
      a.click()
    } finally {
      setDl(false)
    }
  }, [isChamp, imagesReady, tournamentName])

  if (!open) return null

  const cardProps: CardProps = {
    isChamp,
    tournamentName,
    trophyUrl:     isChamp ? trophyDU : '',   // trophy only for champion card
    teamName:      isChamp ? winnerTeamName  : runnerUpTeamName,
    players:       isChamp ? winners         : runnerUp,
    playerAvatars: isChamp ? wPlayerDUs      : ruPlayerDUs,
    coinsActive:   isChamp ? coinsWinner     : coinsRunnerUp,
    mvpId:         isChamp ? mvpWinnerId     : mvpRunnerUpId,
    championPath:  (isChamp ? championPath   : null) ?? [],
  }

  return createPortal(
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/85 backdrop-blur-md p-4"
      onClick={onClose}>
      <div className="relative flex flex-col items-center gap-4"
        style={{ maxHeight: '95vh' }} onClick={e => e.stopPropagation()}>

        {/* Close */}
        <button onClick={onClose}
          className="absolute -top-2 -right-2 z-10 w-8 h-8 rounded-full bg-slate-700 hover:bg-slate-600 flex items-center justify-center text-slate-300 hover:text-white transition-colors text-sm">
          ✕
        </button>

        {/* Toggle */}
        {hasRunnerUp && (
          <div className="flex items-center gap-1 rounded-xl p-1 shrink-0"
            style={{ background: 'rgba(0,0,0,0.50)', border: '1px solid rgba(255,255,255,0.08)' }}>
            <button onClick={() => setView('champion')}
              className="px-5 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wider transition-all"
              style={view === 'champion'
                ? { background: 'rgba(212,175,55,0.14)', color: '#f5d060', border: '1px solid rgba(212,175,55,0.30)' }
                : { color: 'rgba(255,255,255,0.30)' }}>
              Campeón
            </button>
            <button onClick={() => setView('runnerUp')}
              className="px-5 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wider transition-all"
              style={view === 'runnerUp'
                ? { background: 'rgba(100,116,139,0.20)', color: '#e2e8f0', border: '1px solid rgba(100,116,139,0.35)' }
                : { color: 'rgba(255,255,255,0.30)' }}>
              Subcampeón
            </button>
          </div>
        )}

        {/* Card preview */}
        <div className="overflow-y-auto bracket-scroll rounded-xl"
          style={{ maxHeight: 'calc(95vh - 130px)' }}>
          {!imagesReady ? (
            <div style={{ width: 540 }}
              className="flex flex-col items-center justify-center gap-3 py-20 bg-slate-900/80 rounded-xl border border-slate-800">
              <div className="w-8 h-8 border-2 border-slate-600 border-t-yellow-500 rounded-full animate-spin" />
              <span className="text-xs text-slate-500 font-medium">Preparando imagen...</span>
            </div>
          ) : (
            <div ref={cardRef}>
              <ShareCard {...cardProps} />
            </div>
          )}
        </div>

        {/* Action row */}
        <div className="flex items-center gap-3 shrink-0">
          <span className="text-[10px] text-slate-600 font-medium">1080 × 1350 px · Instagram 4:5</span>
          <button onClick={handleDownload} disabled={downloading || !imagesReady}
            className="flex items-center gap-2 px-6 py-2.5 rounded-full text-sm font-bold uppercase tracking-wider transition-all disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
              background: isChamp ? 'rgba(212,175,55,0.18)' : 'rgba(100,116,139,0.22)',
              border: isChamp ? '1px solid rgba(212,175,55,0.35)' : '1px solid rgba(100,116,139,0.40)',
              color: isChamp ? '#f5d060' : '#e2e8f0',
            }}>
            {downloading ? (
              <>
                <div className="w-4 h-4 border-2 border-current/30 border-t-current rounded-full animate-spin" />
                Generando...
              </>
            ) : (
              <>
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
                Descargar PNG
              </>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
