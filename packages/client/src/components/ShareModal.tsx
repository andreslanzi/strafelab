import { useRef, useState, useCallback, useEffect } from 'react'
import { createPortal } from 'react-dom'
import html2canvas from 'html2canvas'

// ── helpers ──────────────────────────────────────────────────────────────────
const abbrPhase = (s: string) =>
  /grupo|group/i.test(s) ? 'Grupos'
  : /cuarto|quarter/i.test(s) ? 'Cuartos'
  : /semi/i.test(s) ? 'Semifinal'
  : /final/i.test(s) ? 'Final'
  : s

/** Fetch an external image and return a base64 data-URL (CORS-safe for canvas export). */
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

// ── ShareCard — the actual 540×N card that gets captured ──────────────────────
interface CardProps {
  isChamp: boolean
  tournamentName: string
  trophyUrl: string       // data-url or empty
  teamName: string | null | undefined
  teamAvatarUrl: string   // data-url or empty
  players: Player[]
  playerAvatars: Record<string, string> // steamId → data-url
  coinsActive: number
  mvpId?: string | null
  championPath: Array<{ phase: string; opponent?: string; score?: string }>
}

function ShareCard({
  isChamp, tournamentName, trophyUrl,
  teamName, teamAvatarUrl, players, playerAvatars,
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
    <div style={{
      width: 540,
      background: bg,
      position: 'relative',
      overflow: 'hidden',
      fontFamily: 'Inter, sans-serif',
      display: 'flex',
      flexDirection: 'column',
    }}>
      {/* Top accent line */}
      <div style={{
        position: 'absolute', top: 0, left: 0, right: 0, height: 2,
        background: `linear-gradient(90deg, transparent 0%, rgba(${acc.r},0.85) 50%, transparent 100%)`,
      }} />

      {/* Atmosphere radial */}
      <div style={{
        position: 'absolute', inset: 0, pointerEvents: 'none',
        background: `radial-gradient(ellipse 75% 55% at 78% 18%, rgba(${acc.r},0.17) 0%, transparent 60%)`,
      }} />
      <div style={{
        position: 'absolute', inset: 0, pointerEvents: 'none',
        background: `radial-gradient(ellipse 45% 50% at 10% 85%, rgba(${acc.r},0.07) 0%, transparent 55%)`,
      }} />

      {/* ── HEADER ── */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '18px 28px 14px',
        borderBottom: `1px solid rgba(${acc.r},0.10)`,
        position: 'relative',
      }}>
        <span style={{
          fontFamily: 'Barlow Condensed, sans-serif',
          fontWeight: 900, fontSize: 22, letterSpacing: '-0.02em',
          color: `rgba(${acc.r},0.80)`,
        }}>
          StrafeLab
        </span>
        <span style={{
          fontSize: 10, fontWeight: 700, color: 'rgba(255,255,255,0.22)',
          letterSpacing: '0.10em', textTransform: 'uppercase',
          maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {tournamentName}
        </span>
      </div>

      {/* ── TITLE BLOCK ── */}
      <div style={{ textAlign: 'center', padding: '28px 28px 12px', position: 'relative' }}>
        {/* Champion / Runner-up label */}
        <div style={{
          fontSize: 10, fontWeight: 900, letterSpacing: '0.45em',
          textTransform: 'uppercase', color: `rgba(${acc.r},0.55)`,
          marginBottom: 14,
        }}>
          {isChamp ? 'Campeón' : 'Subcampeón'}
        </div>

        {/* Team avatar + name row */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          {teamAvatarUrl && (
            <img src={teamAvatarUrl} alt=""
              style={{ width: 38, height: 38, borderRadius: 8, objectFit: 'cover', opacity: 0.80, flexShrink: 0 }} />
          )}
          {/* Glow behind name */}
          <div style={{ position: 'relative' }}>
            <div style={{
              position: 'absolute', inset: '-20px -40px',
              background: `radial-gradient(ellipse at center, rgba(${acc.r},0.22) 0%, transparent 65%)`,
              filter: 'blur(20px)', pointerEvents: 'none',
            }} />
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
      </div>

      {/* ── PLAYER ROW ── */}
      <div style={{
        display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
        gap: 14, padding: '10px 24px 28px', flexWrap: 'wrap',
        position: 'relative',
      }}>
        {/* Floor glow bar behind avatars */}
        <div style={{
          position: 'absolute', bottom: 18, left: '15%', right: '15%', height: 40,
          background: `radial-gradient(ellipse at center, rgba(${acc.r},0.12) 0%, transparent 70%)`,
          filter: 'blur(18px)', pointerEvents: 'none',
        }} />

        {players.map(p => {
          const isMVP = mvpId === p.steamId
          const avatarSrc = playerAvatars[p.steamId] ?? ''
          return (
            <div key={p.steamId} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5 }}>
              {/* MVP badge row */}
              <div style={{ height: 18, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {isMVP && (
                  <span style={{
                    fontSize: 8, fontWeight: 900, letterSpacing: '0.16em',
                    padding: '2px 7px', borderRadius: 9999,
                    background: `rgba(${acc.r},0.18)`,
                    border: `1px solid rgba(${acc.r},0.36)`,
                    color: acc.hi, textTransform: 'uppercase',
                  }}>★ MVP</span>
                )}
              </div>

              {/* Avatar */}
              <div style={{ position: 'relative', width: 76, height: 76 }}>
                {/* Outer ring glow */}
                <div style={{
                  position: 'absolute', inset: -10,
                  borderRadius: '50%',
                  background: `radial-gradient(circle, rgba(${acc.r},${isMVP ? '0.30' : '0.14'}) 0%, transparent 58%)`,
                  filter: 'blur(10px)',
                }} />
                {/* Ring */}
                <div style={{
                  position: 'absolute', inset: -3, borderRadius: '50%',
                  border: `1.5px solid rgba(${acc.r},${isMVP ? '0.55' : '0.25'})`,
                }} />
                {avatarSrc ? (
                  <img src={avatarSrc} alt={p.steamUsername}
                    style={{
                      width: 76, height: 76, borderRadius: '50%', objectFit: 'cover',
                      border: `2px solid rgba(${acc.r},${isMVP ? '0.70' : '0.35'})`,
                      position: 'relative', zIndex: 1,
                    }} />
                ) : (
                  <div style={{
                    width: 76, height: 76, borderRadius: '50%',
                    background: `rgba(${acc.r},0.15)`,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 26, fontWeight: 900, color: acc.hi,
                    border: `2px solid rgba(${acc.r},0.35)`,
                    position: 'relative', zIndex: 1,
                  }}>
                    {(p.steamUsername ?? '?').charAt(0).toUpperCase()}
                  </div>
                )}
                {/* Floor shadow */}
                <div style={{
                  position: 'absolute', bottom: -6, left: '50%', transform: 'translateX(-50%)',
                  width: 46, height: 12,
                  background: `radial-gradient(ellipse at center, rgba(${acc.r},${isMVP ? '0.38' : '0.18'}) 0%, transparent 70%)`,
                  filter: 'blur(5px)',
                }} />
              </div>

              {/* Name */}
              <span style={{
                fontSize: 11, fontWeight: 700, letterSpacing: '-0.01em',
                color: isMVP ? acc.hi : 'rgba(255,255,255,0.60)',
                maxWidth: 82, textAlign: 'center',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                textShadow: isMVP ? `0 0 10px rgba(${acc.r},0.35)` : 'none',
              }}>
                {p.steamUsername}
              </span>

              {/* Faceit level chip */}
              {p.faceitLevel != null && (
                <span style={{
                  fontSize: 9, fontWeight: 800, letterSpacing: '0.06em',
                  padding: '1px 5px', borderRadius: 4,
                  background: 'rgba(255,255,255,0.07)',
                  color: 'rgba(255,165,0,0.85)',
                  textTransform: 'uppercase',
                }}>
                  Lv {p.faceitLevel}
                </span>
              )}
            </div>
          )
        })}
      </div>

      {/* ── DIVIDER ── */}
      <div style={{
        margin: '0 28px',
        height: 1,
        background: `linear-gradient(90deg, transparent, rgba(${acc.r},0.22) 50%, transparent)`,
      }} />

      {/* ── CHAMPION PATH (champion only) ── */}
      {isChamp && championPath.length > 0 && (
        <div style={{ padding: '18px 24px 14px' }}>
          <div style={{
            fontSize: 8, fontWeight: 900, letterSpacing: '0.38em',
            textTransform: 'uppercase', color: `rgba(${acc.r},0.38)`,
            textAlign: 'center', marginBottom: 12,
          }}>
            Camino al Título
          </div>
          <div style={{
            display: 'flex', alignItems: 'stretch', justifyContent: 'center',
            gap: 5, flexWrap: 'wrap',
          }}>
            {championPath.map((step, i) => {
              const isFinal = i === championPath.length - 1
              const mapScores = step.score ? step.score.split(' · ') : []
              return (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <div style={{
                    width: 96, minHeight: 58,
                    display: 'flex', flexDirection: 'column',
                    alignItems: 'center', justifyContent: 'center', gap: 3,
                    padding: '7px 9px',
                    borderRadius: 10,
                    background: isFinal ? `rgba(${acc.r},0.13)` : 'rgba(255,255,255,0.04)',
                    border: isFinal ? `1px solid rgba(${acc.r},0.30)` : '1px solid rgba(255,255,255,0.08)',
                  }}>
                    <span style={{
                      fontSize: 7, fontWeight: 900, letterSpacing: '0.20em',
                      textTransform: 'uppercase',
                      color: isFinal ? `rgba(${acc.r},0.88)` : 'rgba(255,255,255,0.28)',
                    }}>
                      {abbrPhase(step.phase)}
                    </span>
                    {step.opponent && (
                      <span style={{
                        fontSize: 10, fontWeight: 700, textAlign: 'center',
                        maxWidth: 88, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                        color: isFinal ? 'rgba(255,255,255,0.92)' : 'rgba(255,255,255,0.52)',
                      }}>
                        vs {step.opponent}
                      </span>
                    )}
                    {mapScores.length > 0 && (
                      <span style={{
                        fontSize: 11, fontWeight: 900, letterSpacing: '-0.02em',
                        color: isFinal ? acc.hi : 'rgba(255,255,255,0.42)',
                        textShadow: isFinal ? `0 0 16px rgba(${acc.r},0.65), 0 0 8px rgba(${acc.r},0.35)` : 'none',
                      }}>
                        {mapScores.join(' · ')}
                      </span>
                    )}
                  </div>
                  {i < championPath.length - 1 && (
                    <span style={{ color: 'rgba(255,255,255,0.22)', fontSize: 11, fontWeight: 900, flexShrink: 0 }}>›</span>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* ── DIVIDER 2 ── */}
      <div style={{
        margin: '0 28px',
        height: 1,
        background: `linear-gradient(90deg, transparent, rgba(${acc.r},0.15) 50%, transparent)`,
      }} />

      {/* ── PRIZE ── */}
      {coinsActive > 0 && (
        <div style={{
          display: 'flex', flexDirection: 'column', alignItems: 'center',
          padding: '20px 24px 22px', gap: 3, position: 'relative',
        }}>
          {/* Prize radial glow */}
          <div style={{
            position: 'absolute', inset: 0, pointerEvents: 'none',
            background: `radial-gradient(ellipse 60% 80% at 50% 50%, rgba(${acc.r},0.08) 0%, transparent 65%)`,
          }} />
          <span style={{
            fontSize: 8, fontWeight: 900, letterSpacing: '0.32em',
            textTransform: 'uppercase', color: `rgba(${acc.r},0.45)`,
            position: 'relative',
          }}>
            Premio del {isChamp ? 'Campeón' : 'Subcampeón'}
          </span>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 7, marginTop: 5, position: 'relative' }}>
            {/* Coin icon placeholder (simple circle) */}
            <span style={{
              fontSize: 20, lineHeight: 1,
              filter: `drop-shadow(0 0 8px rgba(${acc.r},0.60))`,
            }}>🪙</span>
            <span style={{
              fontSize: 44, fontWeight: 900, letterSpacing: '-0.035em', lineHeight: 1,
              color: acc.hi,
              textShadow: `0 0 50px rgba(${acc.r},0.70), 0 0 22px rgba(${acc.r},0.45), 0 3px 0 rgba(0,0,0,0.95)`,
            }}>
              {coinsActive.toLocaleString()}
            </span>
            <span style={{
              fontSize: 14, fontWeight: 600, color: `rgba(${acc.r},0.40)`,
              marginBottom: 6, alignSelf: 'flex-end',
            }}>
              coins
            </span>
          </div>
        </div>
      )}

      {/* ── FOOTER ── */}
      <div style={{
        padding: '12px 28px 14px',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        borderTop: `1px solid rgba(${acc.r},0.08)`,
        marginTop: 'auto',
      }}>
        <span style={{
          fontFamily: 'Barlow Condensed, sans-serif',
          fontSize: 18, fontWeight: 900, letterSpacing: '-0.01em',
          color: `rgba(${acc.r},0.38)`,
        }}>
          StrafeLab
        </span>
        <span style={{
          fontSize: 11, color: 'rgba(255,255,255,0.18)',
          fontWeight: 500, letterSpacing: '0.04em',
        }}>
          strafe.gg
        </span>
      </div>
    </div>
  )
}

// ── ShareModal — portal wrapper with toggle, preview, download ────────────────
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
  const [view, setView]           = useState<'champion' | 'runnerUp'>(initialView)
  const [downloading, setDl]      = useState(false)
  const [imagesReady, setImgReady] = useState(false)
  const cardRef                   = useRef<HTMLDivElement>(null)

  // ── Pre-fetched data-URLs ─────────────────────────────────────────────────
  const [trophyDU,    setTrophyDU]    = useState('')
  const [wAvatarDU,   setWAvatarDU]   = useState('')
  const [ruAvatarDU,  setRuAvatarDU]  = useState('')
  const [wPlayerDUs,  setWPlayerDUs]  = useState<Record<string, string>>({})
  const [ruPlayerDUs, setRuPlayerDUs] = useState<Record<string, string>>({})

  // Pre-fetch all external images when modal opens
  useEffect(() => {
    if (!open) return
    setImgReady(false)
    let cancelled = false

    const fetch = async () => {
      const [trophy, wAvatar, ruAvatar] = await Promise.all([
        trophyImageUrl   ? toDataUrl(trophyImageUrl)   : Promise.resolve(''),
        winnerTeamAvatar ? toDataUrl(winnerTeamAvatar) : Promise.resolve(''),
        runnerUpTeamAvatar ? toDataUrl(runnerUpTeamAvatar) : Promise.resolve(''),
      ])
      const wPlayers = Object.fromEntries(
        await Promise.all(
          winners.map(async p => [p.steamId, p.steamAvatar ? await toDataUrl(p.steamAvatar) : ''])
        )
      )
      const ruPlayers = Object.fromEntries(
        await Promise.all(
          runnerUp.map(async p => [p.steamId, p.steamAvatar ? await toDataUrl(p.steamAvatar) : ''])
        )
      )
      if (cancelled) return
      setTrophyDU(trophy)
      setWAvatarDU(wAvatar)
      setRuAvatarDU(ruAvatar)
      setWPlayerDUs(wPlayers)
      setRuPlayerDUs(ruPlayers)
      setImgReady(true)
    }
    fetch()
    return () => { cancelled = true }
  }, [open, trophyImageUrl, winnerTeamAvatar, runnerUpTeamAvatar, winners, runnerUp])

  // Sync view when initialView prop changes (e.g. user clicked Compartir on runner-up banner)
  useEffect(() => {
    if (open) setView(initialView)
  }, [open, initialView])

  const isChamp       = view === 'champion'
  const hasRunnerUp   = runnerUp.length > 0

  const handleDownload = useCallback(async () => {
    if (!cardRef.current || !imagesReady) return
    setDl(true)
    try {
      await document.fonts.ready
      const canvas = await html2canvas(cardRef.current, {
        scale: 2,
        useCORS: true,
        allowTaint: false,
        backgroundColor: null,
        logging: false,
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
    trophyUrl: trophyDU,
    teamName:       isChamp ? winnerTeamName  : runnerUpTeamName,
    teamAvatarUrl:  isChamp ? wAvatarDU       : ruAvatarDU,
    players:        isChamp ? winners         : runnerUp,
    playerAvatars:  isChamp ? wPlayerDUs      : ruPlayerDUs,
    coinsActive:    isChamp ? coinsWinner     : coinsRunnerUp,
    mvpId:          isChamp ? mvpWinnerId     : mvpRunnerUpId,
    championPath:   (isChamp ? championPath   : null) ?? [],
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[300] flex items-center justify-center bg-black/85 backdrop-blur-md p-4"
      onClick={onClose}
    >
      <div
        className="relative flex flex-col items-center gap-4"
        style={{ maxHeight: '95vh' }}
        onClick={e => e.stopPropagation()}
      >
        {/* Close */}
        <button
          onClick={onClose}
          className="absolute -top-2 -right-2 z-10 w-8 h-8 rounded-full bg-slate-700 hover:bg-slate-600 flex items-center justify-center text-slate-300 hover:text-white transition-colors text-sm"
        >
          ✕
        </button>

        {/* Toggle */}
        {hasRunnerUp && (
          <div className="flex items-center gap-1 rounded-xl p-1 shrink-0"
            style={{ background: 'rgba(0,0,0,0.50)', border: '1px solid rgba(255,255,255,0.08)' }}>
            <button
              onClick={() => setView('champion')}
              className="px-5 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wider transition-all"
              style={view === 'champion'
                ? { background: 'rgba(212,175,55,0.14)', color: '#f5d060', border: '1px solid rgba(212,175,55,0.30)' }
                : { color: 'rgba(255,255,255,0.30)' }}
            >
              Campeón
            </button>
            <button
              onClick={() => setView('runnerUp')}
              className="px-5 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wider transition-all"
              style={view === 'runnerUp'
                ? { background: 'rgba(100,116,139,0.20)', color: '#e2e8f0', border: '1px solid rgba(100,116,139,0.35)' }
                : { color: 'rgba(255,255,255,0.30)' }}
            >
              Subcampeón
            </button>
          </div>
        )}

        {/* Card preview — scrollable container */}
        <div
          className="overflow-y-auto bracket-scroll rounded-xl"
          style={{ maxHeight: 'calc(95vh - 130px)' }}
        >
          {/* Loading overlay while pre-fetching images */}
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
          <button
            onClick={handleDownload}
            disabled={downloading || !imagesReady}
            className="flex items-center gap-2 px-6 py-2.5 rounded-full text-sm font-bold uppercase tracking-wider transition-all disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
              background: isChamp ? 'rgba(212,175,55,0.18)' : 'rgba(100,116,139,0.22)',
              border: isChamp ? '1px solid rgba(212,175,55,0.35)' : '1px solid rgba(100,116,139,0.40)',
              color: isChamp ? '#f5d060' : '#e2e8f0',
            }}
          >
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
