import { useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { FaceitLevelBadge } from './FaceitBadge'
import { ROLE_LABELS, ROLE_COLORS, type PlayerRole } from '@drxft/shared'

interface UserPopoverProps {
  steamId: string
  steamUsername: string
  steamAvatar?: string | null
  children: React.ReactNode
  /** Extra classes for the trigger wrapper */
  className?: string
}

export function UserPopover({ steamId, steamUsername, steamAvatar, children, className }: UserPopoverProps) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ x: 0, y: 0, flip: false })
  const triggerRef = useRef<HTMLSpanElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  const { data: profile, isLoading } = useQuery({
    queryKey: ['user-popover', steamId],
    queryFn: () => api.get(`/users/${steamId}`).then(r => r.data),
    enabled: open,
    staleTime: 5 * 60 * 1000,
  })

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const CARD_W = 232
    const CARD_H = 250   // conservative max-height estimate
    const GAP    = 8

    // Horizontal: keep inside viewport
    const x = rect.left + CARD_W > window.innerWidth - GAP
      ? Math.max(GAP, rect.right - CARD_W)
      : rect.left

    // Vertical: open downward unless there isn't enough space, then flip up
    const spaceBelow = window.innerHeight - rect.bottom - GAP
    const flip = spaceBelow < CARD_H && rect.top > CARD_H
    const y = flip
      ? rect.top - GAP   // anchor point for "flip" mode — popover grows upward via translateY(-100%)
      : rect.bottom + GAP

    setPos({ x, y, flip })
    setOpen(v => !v)
  }

  useEffect(() => {
    if (!open) return
    const handleOutside = (e: MouseEvent) => {
      if (
        popoverRef.current && !popoverRef.current.contains(e.target as Node) &&
        triggerRef.current && !triggerRef.current.contains(e.target as Node)
      ) {
        setOpen(false)
      }
    }
    const handleEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEsc)
    }
  }, [open])

  return (
    <>
      <span
        ref={triggerRef}
        onClick={handleClick}
        className={`cursor-pointer ${className ?? ''}`}
      >
        {children}
      </span>

      {open && createPortal(
        <div
          ref={popoverRef}
          style={{
            position: 'fixed',
            left: pos.x,
            top: pos.y,
            zIndex: 9999,
            width: 232,
            transform: pos.flip ? 'translateY(-100%)' : undefined,
          }}
          className="bg-slate-900 border border-slate-700/80 rounded-xl shadow-2xl p-3 space-y-2.5"
        >
          {/* Header: avatar + names */}
          <div className="flex items-center gap-2.5">
            {steamAvatar
              ? <img src={steamAvatar} alt={steamUsername} className="w-11 h-11 rounded-full shrink-0 ring-1 ring-slate-600" />
              : <div className="w-11 h-11 rounded-full bg-slate-700 shrink-0" />
            }
            <div className="min-w-0">
              <p className="font-semibold text-sm text-slate-100 truncate">{steamUsername}</p>
              {profile?.faceitNickname && (
                <a
                  href={`https://www.faceit.com/en/players/${profile.faceitNickname}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-slate-500 hover:text-brand-400 transition-colors inline-flex items-center gap-1 truncate"
                  onClick={e => e.stopPropagation()}
                >
                  FACEIT: {profile.faceitNickname}
                  <svg className="w-2.5 h-2.5 opacity-60 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                    <polyline points="15 3 21 3 21 9" />
                    <line x1="10" y1="14" x2="21" y2="3" />
                  </svg>
                </a>
              )}
            </div>
          </div>

          {/* Loading skeleton */}
          {isLoading && (
            <div className="space-y-1.5 animate-pulse">
              <div className="h-4 bg-slate-800 rounded w-3/4" />
              <div className="h-4 bg-slate-800 rounded w-1/2" />
            </div>
          )}

          {/* FACEIT stats row */}
          {!isLoading && profile?.faceitLevel && (
            <div className="flex items-center gap-2.5 text-xs text-slate-400">
              <FaceitLevelBadge level={profile.faceitLevel} size="sm" />
              {profile.faceitElo && (
                <span className="font-semibold text-slate-300">{profile.faceitElo.toLocaleString()} ELO</span>
              )}
              {profile.kd && (
                <span className="text-slate-500">K/D {profile.kd.toFixed(2)}</span>
              )}
            </div>
          )}

          {/* Roles */}
          {!isLoading && (profile?.primaryRole || profile?.secondaryRole) && (
            <div className="flex gap-1 flex-wrap">
              {profile.primaryRole && (
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full border font-medium ${ROLE_COLORS[profile.primaryRole as PlayerRole]}`}>
                  {ROLE_LABELS[profile.primaryRole as PlayerRole]}
                </span>
              )}
              {profile.secondaryRole && (
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full border opacity-70 ${ROLE_COLORS[profile.secondaryRole as PlayerRole]}`}>
                  {ROLE_LABELS[profile.secondaryRole as PlayerRole]}
                </span>
              )}
            </div>
          )}

          {/* No FACEIT linked */}
          {!isLoading && profile && !profile.faceitLevel && (
            <p className="text-xs text-slate-500">Sin cuenta FACEIT vinculada</p>
          )}

          {/* CTA */}
          <a
            href={`/profile/${steamId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary block text-center text-xs py-1.5 w-full"
            onClick={() => setOpen(false)}
          >
            Ver perfil →
          </a>
        </div>,
        document.body
      )}
    </>
  )
}
