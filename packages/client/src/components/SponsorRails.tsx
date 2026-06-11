import type { SponsorDTO } from '@drxft/shared'

// Sponsor logos shown as fixed vertical rails on wide screens (left/right of the
// centered content) and as a horizontal carousel at the bottom on narrower ones.
// A single list is split evenly between the two rails; rails/carousel auto-scroll
// (marquee) when there are enough logos. Respects prefers-reduced-motion.

function hideTile(e: React.SyntheticEvent<HTMLImageElement>) {
  const tile = (e.target as HTMLImageElement).closest('[data-sponsor]') as HTMLElement | null
  if (tile) tile.style.display = 'none'
}

function VerticalTile({ s }: { s: SponsorDTO }) {
  const img = (
    <img src={s.imageUrl} alt="" loading="lazy" className="w-full h-auto max-h-24 object-contain" onError={hideTile} />
  )
  return (
    <div data-sponsor className="rounded-xl border border-slate-800 bg-slate-900/40 p-3 flex items-center justify-center">
      {s.linkUrl ? (
        <a href={s.linkUrl} target="_blank" rel="noopener noreferrer sponsored" className="block w-full">
          {img}
        </a>
      ) : (
        img
      )}
    </div>
  )
}

function HorizontalTile({ s }: { s: SponsorDTO }) {
  const img = (
    <img src={s.imageUrl} alt="" loading="lazy" className="h-12 w-auto max-w-[160px] object-contain" onError={hideTile} />
  )
  return (
    <div data-sponsor className="shrink-0 rounded-xl border border-slate-800 bg-slate-900/40 px-4 py-3 flex items-center justify-center">
      {s.linkUrl ? (
        <a href={s.linkUrl} target="_blank" rel="noopener noreferrer sponsored" className="block">
          {img}
        </a>
      ) : (
        img
      )}
    </div>
  )
}

function SideRail({ side, items }: { side: 'left' | 'right'; items: SponsorDTO[] }) {
  if (items.length === 0) return null
  const marquee = items.length >= 3
  const dur = { ['--sponsor-dur' as any]: `${Math.max(18, items.length * 7)}s` }
  return (
    <aside
      aria-label="Sponsors"
      className={`hidden min-[1440px]:block fixed top-24 bottom-8 z-20 w-32 ${side === 'left' ? 'left-4' : 'right-4'}`}
    >
      <div className="h-full overflow-hidden [mask-image:linear-gradient(to_bottom,transparent,black_8%,black_92%,transparent)]">
        <div className={`flex flex-col gap-4 ${marquee ? 'sponsor-marquee-y' : ''}`} style={marquee ? dur : undefined}>
          {items.map((s, i) => (
            <VerticalTile key={i} s={s} />
          ))}
          {marquee && items.map((s, i) => <VerticalTile key={`dup-${i}`} s={s} />)}
        </div>
      </div>
    </aside>
  )
}

function BottomCarousel({ items }: { items: SponsorDTO[] }) {
  const marquee = items.length >= 2
  const dur = { ['--sponsor-dur' as any]: `${Math.max(14, items.length * 6)}s` }
  return (
    <div className="min-[1440px]:hidden pt-2">
      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-2 text-center">Sponsors</p>
      <div className="overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_6%,black_94%,transparent)]">
        <div
          className={marquee ? 'sponsor-marquee-x flex items-center gap-4 w-max' : 'flex items-center justify-center gap-4 flex-wrap'}
          style={marquee ? dur : undefined}
        >
          {items.map((s, i) => (
            <HorizontalTile key={i} s={s} />
          ))}
          {marquee && items.map((s, i) => <HorizontalTile key={`dup-${i}`} s={s} />)}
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
