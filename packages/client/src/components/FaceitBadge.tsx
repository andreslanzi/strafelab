// Exact FACEIT level colors
export const FACEIT_LEVEL_COLORS: Record<number, string> = {
  1:  '#CCCCCC',
  2:  '#1CE400',
  3:  '#1CE400',
  4:  '#FFC800',
  5:  '#FFC800',
  6:  '#FFC800',
  7:  '#F5A623',
  8:  '#FF6309',
  9:  '#FF3A3A',
  10: '#FF0000',
}

// Gauge arc: 270° with 90° gap at the bottom
// viewBox 0 0 36 36, center (18,18), radius 13.5
// Start 135° (lower-left) → clockwise over top → End 45° (lower-right)
const GAUGE_D = 'M 8.5 27.5 A 13.5 13.5 0 1 1 27.5 27.5'

interface FaceitLevelBadgeProps {
  level: number
  elo?: number | null
  size?: 'sm' | 'md' | 'lg'
  ranking?: boolean
}

export function FaceitLevelBadge({ level, elo, size = 'md', ranking = false }: FaceitLevelBadgeProps) {
  const color = FACEIT_LEVEL_COLORS[level] ?? '#CCCCCC'
  const dims = { sm: 28, md: 36, lg: 48 }[size]
  // font size in SVG units (viewBox is 36×36, scales with dims)
  const fontSize = level === 10 ? 12 : 14

  return (
    <div className="flex items-center gap-2">
      {!ranking && (
        <svg width={dims} height={dims} viewBox="0 0 36 36">
          {/* Background track */}
          <path
            d={GAUGE_D}
            fill="none"
            stroke="#1e293b"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          {/* Colored arc */}
          <path
            d={GAUGE_D}
            fill="none"
            stroke={color}
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          {/* Level number — slightly above center to account for bottom gap */}
          <text
            x="18"
            y="21"
            textAnchor="middle"
            dominantBaseline="middle"
            fill={color}
            fontSize={fontSize}
            fontWeight="700"
            fontFamily="Inter, Arial, sans-serif"
          >
            {level}
          </text>
        </svg>
      )}
      {elo != null && (
        <span className="font-mono font-semibold tabular-nums" style={{ color }}>
          {elo.toLocaleString()}
        </span>
      )}
    </div>
  )
}

interface FaceitRankingBadgeProps {
  ranking: number
  elo?: number | null
}

export function FaceitRankingBadge({ ranking, elo }: FaceitRankingBadgeProps) {
  const dims = 48

  return (
    <div className="flex items-center gap-3">
      <div className="flex flex-col items-center gap-0.5">
        {/* Gauge-style ranking badge in crimson */}
        <svg width={dims} height={dims} viewBox="0 0 36 36">
          {/* Background track */}
          <path
            d={GAUGE_D}
            fill="none"
            stroke="#3b1010"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          {/* Crimson arc */}
          <path
            d={GAUGE_D}
            fill="none"
            stroke="#AA1111"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          {/* Clock hands inside */}
          <circle cx="18" cy="18" r="1.5" fill="#AA1111" />
          <line x1="18" y1="18" x2="18" y2="11" stroke="#AA1111" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="18" y1="18" x2="22" y2="20" stroke="#AA1111" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <span className="text-xs font-bold tabular-nums" style={{ color: '#AA1111' }}>
          #{ranking.toLocaleString()}
        </span>
      </div>
    </div>
  )
}
