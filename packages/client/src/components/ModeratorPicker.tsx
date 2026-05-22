import { useState, useRef, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'

interface UserResult {
  id: string
  steamUsername: string | null
  steamAvatar: string | null
  faceitNickname: string | null
  faceitLevel: number | null
}

interface ModeratorPickerProps {
  value: string[]           // array of userId strings
  onChange: (ids: string[]) => void
  // Optional: provide pre-loaded user objects for display (e.g. when editing)
  preloadedUsers?: UserResult[]
}

export function ModeratorPicker({ value, onChange, preloadedUsers = [] }: ModeratorPickerProps) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [loadedUsers, setLoadedUsers] = useState<UserResult[]>(preloadedUsers)
  const inputRef = useRef<HTMLInputElement>(null)

  // Keep preloaded users in state so we can show names for existing moderators
  useEffect(() => {
    setLoadedUsers(prev => {
      const map = new Map(prev.map(u => [u.id, u]))
      for (const u of preloadedUsers) map.set(u.id, u)
      return [...map.values()]
    })
  }, [preloadedUsers])

  const { data: results = [] } = useQuery<UserResult[]>({
    queryKey: ['user-search', q],
    queryFn: () => api.get(`/tournaments/users/search?q=${encodeURIComponent(q)}`).then(r => r.data),
    enabled: q.length >= 2,
    staleTime: 10000,
  })

  // Keep result users in local cache so we can show names
  useEffect(() => {
    if (results.length > 0) {
      setLoadedUsers(prev => {
        const map = new Map(prev.map(u => [u.id, u]))
        for (const u of results) map.set(u.id, u)
        return [...map.values()]
      })
    }
  }, [results])

  const addMod = (user: UserResult) => {
    if (!value.includes(user.id)) {
      onChange([...value, user.id])
    }
    setQ('')
    setOpen(false)
  }

  const removeMod = (id: string) => onChange(value.filter(v => v !== id))

  const getUserName = (id: string) => {
    const u = loadedUsers.find(u => u.id === id)
    return u ? (u.faceitNickname ?? u.steamUsername ?? id) : id
  }

  const getUserAvatar = (id: string) => loadedUsers.find(u => u.id === id)?.steamAvatar ?? null

  return (
    <div className="space-y-2">
      {/* Current moderators */}
      {value.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {value.map(id => (
            <div key={id} className="flex items-center gap-1.5 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1">
              {getUserAvatar(id) && (
                <img src={getUserAvatar(id)!} className="w-5 h-5 rounded-full shrink-0" />
              )}
              <span className="text-xs text-slate-200">{getUserName(id)}</span>
              <button
                type="button"
                onClick={() => removeMod(id)}
                className="text-slate-500 hover:text-red-400 transition-colors ml-0.5"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Search input */}
      <div className="relative">
        <input
          ref={inputRef}
          className="input text-sm w-full"
          placeholder="Buscar usuario por nombre..."
          value={q}
          onChange={e => { setQ(e.target.value); setOpen(true) }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
        />
        {open && q.length >= 2 && results.length > 0 && (
          <div className="absolute z-50 top-full mt-1 left-0 right-0 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden">
            {results
              .filter(u => !value.includes(u.id))
              .map(user => (
                <button
                  key={user.id}
                  type="button"
                  onMouseDown={() => addMod(user)}
                  className="w-full flex items-center gap-2.5 px-3 py-2 hover:bg-slate-800 transition-colors text-left"
                >
                  {user.steamAvatar
                    ? <img src={user.steamAvatar} className="w-7 h-7 rounded-full shrink-0" />
                    : <div className="w-7 h-7 rounded-full bg-slate-700 shrink-0" />
                  }
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-slate-200 truncate">{user.faceitNickname ?? user.steamUsername}</p>
                    {user.faceitNickname && user.steamUsername && (
                      <p className="text-xs text-slate-500 truncate">{user.steamUsername}</p>
                    )}
                  </div>
                  {user.faceitLevel != null && (
                    <span className="text-xs font-bold text-slate-400 shrink-0">LVL {user.faceitLevel}</span>
                  )}
                </button>
              ))}
          </div>
        )}
      </div>
    </div>
  )
}
