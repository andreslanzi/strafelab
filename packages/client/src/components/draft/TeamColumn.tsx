import { useDroppable } from '@dnd-kit/core'
import type { DraftTeam } from '@drxft/shared'
import { PlayerCard } from './PlayerCard'

interface Props {
  team: DraftTeam
  isCurrentTurn: boolean
  droppable: boolean
}

export function TeamColumn({ team, isCurrentTurn, droppable }: Props) {
  const { setNodeRef, isOver } = useDroppable({
    id: team.id,
    disabled: !droppable,
  })

  const membersCount = team.members.length + 1 // +1 for captain

  return (
    <div
      ref={setNodeRef}
      className={`card min-h-48 transition-colors ${
        isCurrentTurn ? 'border-brand-500' : isOver ? 'border-green-500' : ''
      }`}
    >
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-bold text-slate-100">
          Team {team.teamNumber}
          {isCurrentTurn && <span className="ml-2 text-xs text-green-400 animate-pulse">● Elige</span>}
        </h3>
        <span className="text-xs text-slate-500">{membersCount}/5</span>
      </div>

      <div className="space-y-1">
        {/* Captain */}
        <div className="relative">
          <PlayerCard player={team.captain} draggable={false} />
          <span className="absolute top-1 right-2 text-xs text-brand-400 font-medium">C</span>
        </div>

        {/* Picked members */}
        {team.members.map(member => (
          <PlayerCard key={member.id} player={member.user} draggable={false} />
        ))}

        {/* Empty slots */}
        {Array.from({ length: 4 - team.members.length }).map((_, i) => (
          <div
            key={`empty-${i}`}
            className={`h-10 rounded-lg border-2 border-dashed flex items-center justify-center text-xs
              ${isCurrentTurn && droppable
                ? 'border-brand-600 text-brand-600'
                : 'border-slate-700 text-slate-700'}
            `}
          >
            Slot vacío
          </div>
        ))}
      </div>
    </div>
  )
}
