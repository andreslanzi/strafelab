import { useDraggable } from '@dnd-kit/core'
import type { DraftTeam } from '@drxft/shared'
import { FaceitLevelBadge } from '../FaceitBadge'
import { ROLE_LABELS, ROLE_COLORS, type PlayerRole } from '@drxft/shared'

type Player = DraftTeam['captain'] & { primaryRole?: PlayerRole | null }

interface Props {
  player: Player
  draggable?: boolean
  onPick?: () => void
}

export function PlayerCard({ player, draggable, onPick }: Props) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: player.id,
    disabled: !draggable,
  })

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className={`flex items-center gap-2 px-3 py-2 rounded-lg border transition-colors select-none
        ${isDragging ? 'opacity-50' : ''}
        ${draggable ? 'cursor-grab active:cursor-grabbing hover:border-brand-500 border-slate-700 bg-slate-800' : 'border-slate-700 bg-slate-800'}
      `}
    >
      {player.steamAvatar ? (
        <img src={player.steamAvatar} alt={player.steamUsername} className="w-7 h-7 rounded-full shrink-0" />
      ) : (
        <div className="w-7 h-7 rounded-full bg-slate-700 shrink-0" />
      )}
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-slate-100 truncate">{player.steamUsername}</p>
        {player.faceitNickname && (
          <p className="text-xs text-slate-500 truncate">{player.faceitNickname}</p>
        )}
        {player.primaryRole && (
          <span className={`text-[10px] px-1.5 py-0 rounded-full border font-medium mt-0.5 inline-block ${ROLE_COLORS[player.primaryRole]}`}>
            {ROLE_LABELS[player.primaryRole]}
          </span>
        )}
      </div>
      {player.faceitLevel && (
        <FaceitLevelBadge level={player.faceitLevel} elo={player.faceitElo} size="sm" />
      )}
      {onPick && (
        <button
          onClick={onPick}
          className="ml-1 text-xs text-brand-400 hover:text-brand-300"
          title="Pickear"
        >
          ▶
        </button>
      )}
    </div>
  )
}
