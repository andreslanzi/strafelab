import type { SponsorDTO } from '@drxft/shared'

// Sponsor logos shown as fixed vertical rails that fill the lateral space beside
// the centered content on wide screens, and as a horizontal carousel at the
// bottom on narrower ones. One list is split evenly between the two rails; both
// auto-scroll (marquee) when there are enough logos. Tiles use a light backdrop
// so dark logos stay readable on the dark page. Respects prefers-reduced-motion.

// Half of the page content width (max-w-5xl = 1024px) plus an 8px gap — used to
// pin each rail's inner edge right next to the centered content column.
const CONTENT_HALF = 'calc(50% + 520px)'

function hideTile(e: React.SyntheticEvent<HTMLImageElement>) {
  const tile = (e.target as HTMLImageElement).closest('[data-sponsor]') as HTMLElement | null
  if (tile) tile.style.display = 'none'
}

function Tile({ s, imgClass }: { s: SponsorDTO; imgClass: string }) {
  const img = <img src={s.imageUrl} alt="" loading="lazy" className={imgClass} onError={hideTile} />
  const inner = s.linkUrl ? (
    <a href={s.linkUrl} target="_blank" rel="noopener noreferrer sponsored" className="flex w-full items-center justify-center">
      {img}
    </a>
  ) : (
    img
  )
  return (
    <div
      data-sponsor
      className="w-full rounded-xl bg-white/60 hover:bg-white/90 shadow-sm shadow-black/20 ring-1 ring-white/10 p-3 flex items-center justify-center transition-colors duration-300"
    >
      {inner}
    </div>
  )
}

function SideRail({ side, items }: { side: 'left' | 'right'; items: SponsorDTO[] }) {
  if (items.length === 0) return null
  const marquee = items.length >= 3
  const style: React.CSSProperties =
    side === 'left' ? { left: '1rem', right: CONTENT_HALF } : { right: '1rem', left: CONTENT_HALF }
  const durStyle = marquee ? ({ ['--sponsor-dur' as any]: `${Math.max(18, items.length * 7)}s` } as React.CSSProperties) : undefined
  return (
    <aside aria-label="Sponsors" className="hidden min-[1440px]:block fixed top-24 bottom-8 z-20" style={style}>
      <div className="h-full overflow-hidden px-2 [mask-image:linear-gradient(to_bottom,transparent,black_6%,black_94%,transparent)]">
        <div
          className={`mx-auto w-full max-w-[210px] flex flex-col items-center gap-4 ${marquee ? 'sponsor-marquee-y' : 'justify-center'}`}
          style={durStyle}
        >
          {items.map((s, i) => (
            <Tile key={i} s={s} imgClass="w-full h-auto max-h-28 object-contain" />
          ))}
          {marquee && items.map((s, i) => <Tile key={`dup-${i}`} s={s} imgClass="w-full h-auto max-h-28 object-contain" />)}
        </div>
      </div>
    </aside>
  )
}

function BottomCarousel({ items }: { items: SponsorDTO[] }) {
  const marquee = items.length >= 2
  const durStyle = marquee ? ({ ['--sponsor-dur' as any]: `${Math.max(14, items.length * 6)}s` } as React.CSSProperties) : undefined
  return (
    <div className="min-[1440px]:hidden pt-2">
      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-2 text-center">Sponsors</p>
      <div className="overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_5%,black_95%,transparent)]">
        <div
          className={marquee ? 'sponsor-marquee-x flex items-center gap-4 w-max' : 'flex items-center justify-center gap-4 flex-wrap'}
          style={durStyle}
        >
          {items.map((s, i) => (
            <div key={i} className="shrink-0 w-40">
              <Tile s={s} imgClass="h-14 w-auto max-w-full object-contain" />
            </div>
          ))}
          {marquee &&
            items.map((s, i) => (
              <div key={`dup-${i}`} className="shrink-0 w-40">
                <Tile s={s} imgClass="h-14 w-auto max-w-full object-contain" />
              </div>
            ))}
        </div>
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
