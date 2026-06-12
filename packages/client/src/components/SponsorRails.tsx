import type { SponsorDTO } from '@drxft/shared'

// Sponsor logos shown as fixed vertical rails that fill the lateral space beside
// the centered content on wide screens, and as a horizontal carousel at the
// bottom on narrower ones. One list is split evenly between the two rails.
//
// Seamless loop: the scrolling track is the logo set repeated enough times to
// overfill the viewport, rendered twice and translated by -50%. Because a full
// "group" is always taller/wider than the visible area, a logo leaving one edge
// is immediately replaced from the other — no empty gap. Respects reduced-motion.

const CONTENT_HALF = 'calc(50% + 520px)'

function hideTile(e: React.SyntheticEvent<HTMLImageElement>) {
  const tile = (e.target as HTMLImageElement).closest('[data-sponsor]') as HTMLElement | null
  if (tile) tile.style.display = 'none'
}

/** Repeat the logos until there are at least `min` tiles, so the scroll group overfills the viewport. */
function fill(items: SponsorDTO[], min: number): SponsorDTO[] {
  if (items.length === 0) return []
  const out: SponsorDTO[] = []
  while (out.length < min) out.push(...items)
  return out
}

function Logo({ s }: { s: SponsorDTO }) {
  const img = <img src={s.imageUrl} alt="" loading="lazy" className="max-w-full max-h-full object-contain" onError={hideTile} />
  return s.linkUrl ? (
    <a href={s.linkUrl} target="_blank" rel="noopener noreferrer sponsored" className="flex items-center justify-center w-full h-full">
      {img}
    </a>
  ) : (
    img
  )
}

function VTile({ s }: { s: SponsorDTO }) {
  return (
    <div
      data-sponsor
      className="w-full h-24 rounded-xl bg-white/60 hover:bg-white/90 shadow-sm shadow-black/20 ring-1 ring-white/10 p-3 flex items-center justify-center transition-colors duration-300"
    >
      <Logo s={s} />
    </div>
  )
}

function HTile({ s }: { s: SponsorDTO }) {
  return (
    <div
      data-sponsor
      className="shrink-0 w-40 h-16 rounded-xl bg-white/60 hover:bg-white/90 shadow-sm shadow-black/20 ring-1 ring-white/10 px-4 flex items-center justify-center transition-colors duration-300"
    >
      <Logo s={s} />
    </div>
  )
}

function SideRail({ side, items }: { side: 'left' | 'right'; items: SponsorDTO[] }) {
  if (items.length === 0) return null
  const marquee = items.length >= 3
  const style: React.CSSProperties =
    side === 'left' ? { left: '1rem', right: CONTENT_HALF } : { right: '1rem', left: CONTENT_HALF }
  const group = marquee ? fill(items, 16) : items
  const dur = { ['--sponsor-dur' as any]: `${group.length * 3}s` } as React.CSSProperties
  return (
    <aside aria-label="Sponsors" className="hidden min-[1440px]:block fixed top-24 bottom-8 z-20" style={style}>
      <div className="h-full overflow-hidden px-2 [mask-image:linear-gradient(to_bottom,transparent,black_6%,black_94%,transparent)]">
        <div className="mx-auto w-full max-w-[200px] h-full">
          {marquee ? (
            <div className="sponsor-marquee-y flex flex-col items-center gap-4 will-change-transform" style={dur}>
              {group.map((s, i) => (
                <VTile key={`a-${i}`} s={s} />
              ))}
              {group.map((s, i) => (
                <VTile key={`b-${i}`} s={s} />
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-4 h-full">
              {items.map((s, i) => (
                <VTile key={i} s={s} />
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  )
}

function BottomCarousel({ items }: { items: SponsorDTO[] }) {
  const marquee = items.length >= 2
  const group = marquee ? fill(items, 12) : items
  const dur = { ['--sponsor-dur' as any]: `${Math.round(group.length * 2.4)}s` } as React.CSSProperties
  return (
    <div className="min-[1440px]:hidden pt-2">
      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-2 text-center">Sponsors</p>
      <div className="overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_5%,black_95%,transparent)]">
        {marquee ? (
          <div className="sponsor-marquee-x flex items-center gap-4 w-max will-change-transform" style={dur}>
            {group.map((s, i) => (
              <HTile key={`a-${i}`} s={s} />
            ))}
            {group.map((s, i) => (
              <HTile key={`b-${i}`} s={s} />
            ))}
          </div>
        ) : (
          <div className="flex items-center justify-center gap-4 flex-wrap">
            {items.map((s, i) => (
              <HTile key={i} s={s} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export function SponsorRails({ sponsors }: { sponsors?: SponsorDTO[] | null }) {
  const list = (sponsors ?? []).filter((s) => s && s.imageUrl)
  if (list.length === 0) return null
  const left = list.filter((_, i) => i % 2 === 0)
  const right = list.filter((_, i) => i % 2 === 1)
  return (
    <>
      <SideRail side="left" items={left} />
      <SideRail side="right" items={right} />
      <BottomCarousel items={list} />
    </>
  )
}
