import { useParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import axios from 'axios'
import { useAuth } from '../hooks/useAuth'
import { FaceitLevelBadge, FaceitRankingBadge, FACEIT_LEVEL_COLORS } from '../components/FaceitBadge'

// ── Stat categories sourced from FACEIT lifetime stats keys ──────────────────

type StatDef = { key: string; label: string; suffix?: string; decimals?: number }

const STAT_CATEGORIES: { title: string; stats: StatDef[] }[] = [
  {
    title: 'Entrada y Clutch',
    stats: [
      { key: 'Entry Success Rate', label: 'Entry Success Rate', suffix: '%', decimals: 1 },
      { key: '1v1 Win Rate', label: '1v1 Win Rate', suffix: '%', decimals: 1 },
      { key: '1v2 Win Rate', label: '1v2 Win Rate', suffix: '%', decimals: 1 },
    ],
  },
  {
    title: 'Utilidad',
    stats: [
      { key: 'Utility Dmg per Round', label: 'Utility Dmg per Round', decimals: 1 },
      { key: 'Utility Success Rate', label: 'Utility Success Rate', suffix: '%', decimals: 1 },
      { key: 'Utility Dmg Success Rate', label: 'Utility Dmg Success Rate', suffix: '%', decimals: 1 },
      { key: 'Utility Usage per Round', label: 'Utility Usage per Round', decimals: 2 },
    ],
  },
  {
    title: 'Flash',
    stats: [
      { key: 'Flash Success Rate', label: 'Flash Success Rate', suffix: '%', decimals: 1 },
      { key: 'Flashes per Round', label: 'Flashes per Round', decimals: 2 },
      { key: 'Enemies Flashed per Round', label: 'Enemies Flashed per Round', decimals: 2 },
    ],
  },
  {
    title: 'Sniper',
    stats: [
      { key: 'Sniper Kill Rate', label: 'Sniper Kill Rate', suffix: '%', decimals: 1 },
      { key: 'Sniper Kill Rate per Round', label: 'Sniper Kill Rate per Round', decimals: 2 },
    ],
  },
]

function formatStatValue(raw: string | number, def: StatDef): string {
  const num = typeof raw === 'number' ? raw : parseFloat(String(raw))
  if (isNaN(num)) return String(raw)
  const formatted = def.decimals != null ? num.toFixed(def.decimals) : String(raw)
  return def.suffix ? `${formatted}${def.suffix}` : formatted
}

export function ProfilePage() {
  const { steamId } = useParams<{ steamId?: string }>()
  const { user: me } = useAuth()
  const queryClient = useQueryClient()

  const isOwnProfile = !steamId || steamId === me?.steamId

  const { data: profile, isLoading } = useQuery({
    queryKey: ['profile', steamId ?? me?.steamId],
    queryFn: () => {
      if (isOwnProfile) return axios.get('/auth/me', { withCredentials: true }).then(r => r.data)
      return api.get(`/users/${steamId}`).then(r => r.data)
    },
    enabled: !!me || !!steamId,
  })

  const syncMutation = useMutation({
    mutationFn: () => api.post('/users/me/sync-faceit'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['profile'] }),
  })

  const syncError: string | null = syncMutation.isError
    ? ((syncMutation.error as any)?.response?.data?.error ?? 'Error al actualizar')
    : null

  if (!me && !steamId) {
    return (
      <div className="text-center py-16">
        <p className="text-slate-400 mb-4">Iniciá sesión para ver tu perfil.</p>
        <a href="/auth/steam" className="btn-primary">Login con Steam</a>
      </div>
    )
  }

  if (isLoading) return <div className="animate-pulse card h-64" />
  if (!profile) return <div className="text-slate-400">Perfil no encontrado.</div>

  const levelColor = profile.faceitLevel ? FACEIT_LEVEL_COLORS[profile.faceitLevel] : null

  return (
    <div className="max-w-2xl space-y-6">
      {/* Header */}
      <div className="card flex items-center gap-4">
        {profile.steamAvatar && (
          <img src={profile.steamAvatar} alt={profile.steamUsername} className="w-16 h-16 rounded-full" />
        )}
        <div className="flex-1">
          <h1 className="text-2xl font-bold">{profile.steamUsername}</h1>
          {profile.faceitNickname && (
            <p className="text-slate-400 text-sm">FACEIT: {profile.faceitNickname}</p>
          )}
        </div>
        <div className="text-right">
          <div className="text-2xl font-bold text-yellow-400">{profile.coins.toLocaleString()}</div>
          <div className="text-xs text-slate-500">Coins</div>
        </div>
      </div>

      {/* FACEIT Stats */}
      <div className="card space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-slate-200">STATS</h2>
          {isOwnProfile && (
            <div className="flex flex-col items-end gap-1">
              <button
                onClick={() => syncMutation.mutate()}
                disabled={syncMutation.isPending}
                className="btn-ghost text-xs"
              >
                {syncMutation.isPending ? 'Actualizando...' : '↻ Actualizar'}
              </button>
              {syncError && (
                <p className="text-xs text-red-400">{syncError}</p>
              )}
            </div>
          )}
        </div>

        {!profile.faceitId ? (
          <p className="text-slate-500 text-sm">
            No se encontró cuenta FACEIT vinculada a este Steam ID.
          </p>
        ) : (
          <>
            {/* Level + Ranking highlight row */}
            {/* <div className="flex items-center gap-6 py-2">
              {profile.faceitRanking && (
                <FaceitRankingBadge
                  ranking={profile.faceitRanking}
                  elo={profile.faceitElo}
                />
              )}
              {profile.faceitLevel && (
                <FaceitLevelBadge
                  level={profile.faceitLevel}
                  elo={profile.faceitElo}
                  size="lg"
                  ranking={profile.faceitRanking}
                />
              )}
            </div> */}

            {/* Core stats highlight */}
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">General</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 grid-auto-rows-[6rem]">
              <StatCard
                label="Nivel"
                value={profile.faceitLevel ?? '—'}
                color={levelColor ?? undefined}
              />
              <StatCard label="ELO" value={profile.faceitElo?.toLocaleString() ?? '—'} color={levelColor ?? undefined} />

              {/* RANK (SA) — badge variant for top 1000, plain text otherwise */}
              {profile.faceitRanking && profile.faceitRanking <= 1000 ? (
                <div className="bg-slate-800 rounded-lg p-3 flex flex-col items-center justify-center gap-1 h-full min-h-[6rem] min-w-[5.5rem]">
                  <FaceitRankingBadge ranking={profile.faceitRanking} />
                </div>
              ) : (
                <StatCard
                  label="RANK (SA)"
                  value={profile.faceitRanking ? `#${profile.faceitRanking.toLocaleString()}` : '—'}
                />
              )}

              <StatCard label="K/D" value={profile.kd?.toFixed(2) ?? '—'} />
              <StatCard label="% Victorias" value={profile.winRate ? `${profile.winRate}%` : '—'} />
              <StatCard label="HS%" value={profile.hsPercent ? `${profile.hsPercent}%` : '—'} />
              <StatCard label="ADR" value={profile.adr?.toFixed(1) ?? '—'} />
            </div>

            {/* Categorized lifetime stats */}
            {profile.faceitStats && (
              <div className="space-y-4 pt-2 border-t border-slate-700">
                {STAT_CATEGORIES.map(category => {
                  const available = category.stats.filter(
                    def => profile.faceitStats![def.key] != null
                  )
                  if (available.length === 0) return null
                  return (
                    <div key={category.title}>
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                        {category.title}
                      </h3>
                      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 grid-auto-rows-[6rem]">
                        {available.map(def => (
                          <StatCard
                            key={def.key}
                            label={def.label}
                            value={formatStatValue(profile.faceitStats![def.key], def)}
                            small
                          />
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Medals */}
      {profile.medals?.length > 0 && (
        <div className="card space-y-3">
          <h2 className="font-semibold text-slate-200">Medallas</h2>
          <div className="flex flex-wrap gap-2">
            {profile.medals.map((medal: any) => (
              <div
                key={medal.id}
                className={`px-3 py-1.5 rounded-full text-xs font-medium ${
                  medal.placement === 1
                    ? 'bg-yellow-900 text-yellow-300 border border-yellow-700'
                    : 'bg-slate-700 text-slate-300 border border-slate-600'
                }`}
              >
                {medal.placement === 1 ? '🥇' : '🥈'} {medal.tournamentName}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function StatCard({
  label,
  value,
  color,
  small = false,
}: {
  label: string
  value: string | number
  color?: string
  small?: boolean
}) {
  return (
    <div className="bg-slate-800 rounded-lg p-3 text-center h-full min-h-[6rem] min-w-[5.5rem] flex flex-col items-center">
      <div className="h-8 flex items-end justify-center">
        <div
          className={`font-bold tabular-nums ${small ? 'text-base' : 'text-xl'}`}
          style={{ color: color ?? '#f1f5f9' }}
        >
          {value}
        </div>
      </div>
      <div className="text-xs text-slate-500 mt-0.5 leading-tight">{label}</div>
    </div>
  )
}
