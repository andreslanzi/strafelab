import { useState } from 'react'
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

  // Expandido automáticamente cuando es el turno del equipo
  const [open, setOpen] = useState(false)
  const isOpen = open || isCurrentTurn

  const membersCount = team.members.length + 1 // +1 for captain
  const filledSlots = team.members.length        // sin contar capitán

  return (
    <div
      ref={setNodeRef}
      className={`card transition-colors ${
        isCurrentTurn ? 'border-brand-500' : isOver ? 'border-green-500' : ''
      }`}
    >
      {/* ── Header — siempre visible, clickeable ── */}
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between gap-2 group"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className={`transition-transform text-slate-500 text-[10px] ${isOpen ? 'rotate-90' : ''}`}>▶</span>
          <span className="font-bold text-slate-100 truncate">
            {`Team ${team.teamNumber}`}
          </span>
          {isCurrentTurn && (
            <span className="text-xs text-green-400 animate-pulse shrink-0">● Elige</span>
          )}
        </div>
        <span className="text-xs text-slate-500 shrink-0">{membersCount}/5</span>
      </button>

      {/* ── Contenido colapsable ── */}
      {isOpen && (
        <div className="mt-3 space-y-1">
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
          {Array.from({ length: 4 - filledSlots }).map((_, i) => (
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
      )}
    </div>
  )
}
