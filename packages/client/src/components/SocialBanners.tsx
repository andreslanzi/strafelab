import { useState } from 'react'
import { FaWhatsapp, FaDiscord } from 'react-icons/fa6'

const WA_URL = 'https://whatsapp.com/channel/0029VbDJuiyInlqXMezKXG08'
const DS_URL = 'https://discord.gg/gYgMAJtWwn'

function storageKey(banner: string, userId?: string) {
  return userId ? `sl-banner-${banner}-${userId}` : `sl-banner-${banner}`
}

function isDismissed(banner: string, userId?: string) {
  try { return localStorage.getItem(storageKey(banner, userId)) === '1' } catch { return false }
}

function dismiss(banner: string, userId?: string) {
  try { localStorage.setItem(storageKey(banner, userId), '1') } catch { /* ignore */ }
}

interface Props {
  userId?: string
  /** Extra classes on the wrapping div (e.g. for spacing) */
  className?: string
  /** Visual size variant — "md" matches TournamentsPage, "lg" matches LandingPage */
  size?: 'md' | 'lg'
}

export function SocialBanners({ userId, className = '', size = 'md' }: Props) {
  const [waHidden, setWaHidden] = useState(() => isDismissed('whatsapp', userId))
  const [dsHidden, setDsHidden] = useState(() => isDismissed('discord', userId))

  const handleDismiss = (banner: 'whatsapp' | 'discord', e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dismiss(banner, userId)
    if (banner === 'whatsapp') setWaHidden(true)
    else setDsHidden(true)
  }

  if (waHidden && dsHidden) return null

  const isLg = size === 'lg'

  const bannerBase = isLg
    ? 'group relative flex items-center gap-3 sm:gap-5 rounded-xl border transition-all duration-200 px-5 py-4 mb-4 max-w-2xl mx-auto w-full'
    : 'group relative flex items-center gap-3 sm:gap-4 rounded-xl border transition-all duration-200 px-4 py-3 sm:px-5'

  const iconBox = isLg
    ? 'flex items-center justify-center w-10 h-10 rounded-full shrink-0'
    : 'flex items-center justify-center w-9 h-9 rounded-full shrink-0'

  const iconSize = isLg ? 'w-5 h-5' : 'w-5 h-5'

  const pill = isLg
    ? 'shrink-0 text-xs font-bold uppercase tracking-wider px-3 py-1.5 rounded-full transition-all duration-200 group-hover:scale-105 hidden sm:inline-flex'
    : 'shrink-0 text-xs font-bold uppercase tracking-wider px-3 py-1.5 rounded-full transition-all duration-200 group-hover:scale-105 hidden sm:inline-flex'

  return (
    <div className={`space-y-2 ${className}`}>

      {/* ── WhatsApp ── */}
      {!waHidden && (
        <a
          href={WA_URL}
          target="_blank"
          rel="noopener noreferrer"
          className={`${bannerBase} border-[#25D366]/25 hover:bg-[#25D366]/10 hover:border-[#25D366]/40`}
          style={{ background: 'rgba(37,211,102,0.07)' }}
        >
          <div className={iconBox} style={{ background: 'rgba(37,211,102,0.15)' }}>
            <FaWhatsapp className={iconSize} style={{ color: '#25D366' }} />
          </div>
          <div className="flex-1 min-w-0 text-left">
            <p className="text-sm font-semibold text-slate-100 leading-tight">
              ¡Sumate al canal de WhatsApp de StrafeLab!
            </p>
            <p className="text-xs text-slate-400 mt-0.5 leading-snug hidden sm:block">
              Recibí avisos de nuevos torneos, inscripciones y novedades antes que nadie.
            </p>
          </div>
          <span className={pill} style={{ background: '#25D366', color: '#fff' }}>
            Unirme
          </span>
          <button
            onClick={e => handleDismiss('whatsapp', e)}
            className="shrink-0 ml-1 p-1 rounded-full text-slate-500 hover:text-slate-300 hover:bg-white/10 transition-colors"
            aria-label="Cerrar banner de WhatsApp"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </a>
      )}

      {/* ── Discord ── */}
      {!dsHidden && (
        <a
          href={DS_URL}
          target="_blank"
          rel="noopener noreferrer"
          className={`${bannerBase} border-[#5865F2]/25 hover:bg-[#5865F2]/10 hover:border-[#5865F2]/40`}
          style={{ background: 'rgba(88,101,242,0.07)' }}
        >
          <div className={iconBox} style={{ background: 'rgba(88,101,242,0.15)' }}>
            <FaDiscord className={iconSize} style={{ color: '#5865F2' }} />
          </div>
          <div className="flex-1 min-w-0 text-left">
            <p className="text-sm font-semibold text-slate-100 leading-tight">
              ¡Unite al servidor de Discord de StrafeLab!
            </p>
            <p className="text-xs text-slate-400 mt-0.5 leading-snug hidden sm:block">
              Chateá con la comunidad, encontrá equipo y enteráte de todo en tiempo real.
            </p>
          </div>
          <span className={pill} style={{ background: '#5865F2', color: '#fff' }}>
            Unirme
          </span>
          <button
            onClick={e => handleDismiss('discord', e)}
            className="shrink-0 ml-1 p-1 rounded-full text-slate-500 hover:text-slate-300 hover:bg-white/10 transition-colors"
            aria-label="Cerrar banner de Discord"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </a>
      )}

    </div>
  )
}
