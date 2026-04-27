interface Team {
  teamId: string
  name: string
  avatar: string | null
}

interface FaceitTeamPickerProps {
  teams: Team[]
  loading: boolean
  selectedTeamId: string
  onSelect: (teamId: string, name: string, avatar: string | null) => void
}

function Skeleton() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      {[0, 1].map(i => (
        <div key={i} className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-slate-700 bg-slate-800/20 animate-pulse">
          <div className="w-9 h-9 rounded-full bg-slate-700 shrink-0" />
          <div className="h-3.5 bg-slate-700 rounded flex-1" />
        </div>
      ))}
    </div>
  )
}

export function FaceitTeamPicker({ teams, loading, selectedTeamId, onSelect }: FaceitTeamPickerProps) {
  if (loading) return <Skeleton />

  if (teams.length === 0) {
    return (
      <p className="text-slate-500 text-sm py-1">
        No tenés equipos de CS2 en FACEIT, o tu cuenta FACEIT no está vinculada.
      </p>
    )
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      {teams.map(team => {
        const isSelected = team.teamId === selectedTeamId
        return (
          <button
            key={team.teamId}
            type="button"
            onClick={() => onSelect(team.teamId, team.name, team.avatar)}
            className={`flex items-center gap-3 px-3 py-2.5 rounded-lg border text-left transition-all duration-150 ${
              isSelected
                ? 'border-brand-500 bg-brand-50 dark:bg-brand-950/60 ring-2 ring-brand-500/30 dark:shadow-md dark:shadow-brand-950/30'
                : 'border-slate-700 bg-slate-800/20 hover:border-slate-500 hover:bg-slate-800/50'
            }`}
          >
            <div className="shrink-0 w-9 h-9 rounded-full overflow-hidden bg-slate-700 border border-slate-600/60 ring-1 ring-slate-600/40">
              {team.avatar ? (
                <img src={team.avatar} alt={team.name} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-slate-400 text-sm font-bold select-none">
                  {team.name.charAt(0).toUpperCase()}
                </div>
              )}
            </div>

            <span className={`text-sm font-medium truncate flex-1 ${isSelected ? 'text-slate-100' : 'text-slate-300'}`}>
              {team.name}
            </span>

            {isSelected && (
              <span className="shrink-0 flex items-center justify-center w-4 h-4 rounded-full bg-brand-500 text-white text-[9px] font-bold">
                ✓
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
