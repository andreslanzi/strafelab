/**
 * Shared helpers for parsing FACEIT match data.
 *
 * The per-player stat aggregation here mirrors the logic that the tournament
 * webhook/poll importers use (tournamentFaceitWebhook.service.ts, tournamentPoll.ts,
 * matches.ts). It is kept provider-pure (no network) — callers fetch the FACEIT
 * `/matches/{id}/stats` payload and pass its `rounds` array in.
 */

import { prisma } from '../lib/prisma'

export interface FaceitPlayerAgg {
  faceitId: string
  nickname: string
  faceitAvatar: string | null
  factionId: string // FACEIT round team_id the player played for
  kills: number
  deaths: number
  assists: number
  headshots: number
  hsPercent: number // averaged over maps (0..100)
  kd: number
  adr: number // averaged over maps
}

/** Extract FACEIT player ids from a team/faction object (roster or players array). */
export function extractRosterPlayerIds(team: any): string[] {
  return (team?.roster ?? team?.players ?? [])
    .map((p: any) => p.player_id ?? p.id ?? '')
    .filter(Boolean)
}

/** Build a faceitId → avatar map from a `/matches/{id}` details payload. */
export function buildAvatarMapFromDetails(details: any): Map<string, string> {
  const m = new Map<string, string>()
  const rosters = [
    ...(details?.teams?.faction1?.roster ?? details?.teams?.faction1?.players ?? []),
    ...(details?.teams?.faction2?.roster ?? details?.teams?.faction2?.players ?? []),
  ]
  for (const p of rosters) {
    const pid = p.player_id ?? p.id ?? ''
    if (pid && p.avatar) m.set(pid, p.avatar)
  }
  return m
}

/**
 * Aggregate per-player CS2 stats across all rounds (maps) of a FACEIT match.
 * Keyed by FACEIT player_id. Averages (hsPercent, adr) are computed over maps.
 */
export function aggregatePlayerStatsFromRounds(
  rounds: any[],
  avatarMap?: Map<string, string>,
): Map<string, FaceitPlayerAgg> {
  type Acc = FaceitPlayerAgg & { _maps: number; _hsSum: number; _adrSum: number }
  const acc = new Map<string, Acc>()

  for (const round of rounds ?? []) {
    for (const team of round.teams ?? []) {
      const factionId: string = team.team_id ?? ''
      for (const player of team.players ?? []) {
        const ps = player.player_stats ?? {}
        const pid = player.player_id ?? player.id ?? ''
        if (!pid) continue
        const existing = acc.get(pid)
        if (existing) {
          existing.kills += Number(ps['Kills'] ?? 0)
          existing.deaths += Number(ps['Deaths'] ?? 0)
          existing.assists += Number(ps['Assists'] ?? 0)
          existing.headshots += Number(ps['Headshots'] ?? 0)
          existing._maps++
          existing._hsSum += Number(ps['Headshots %'] ?? 0)
          existing._adrSum += Number(ps['ADR'] ?? ps['Average Damage per Round'] ?? 0)
        } else {
          acc.set(pid, {
            faceitId: pid,
            nickname: player.nickname ?? '',
            faceitAvatar: avatarMap?.get(pid) ?? null,
            factionId,
            kills: Number(ps['Kills'] ?? 0),
            deaths: Number(ps['Deaths'] ?? 0),
            assists: Number(ps['Assists'] ?? 0),
            headshots: Number(ps['Headshots'] ?? 0),
            hsPercent: 0,
            kd: 0,
            adr: 0,
            _maps: 1,
            _hsSum: Number(ps['Headshots %'] ?? 0),
            _adrSum: Number(ps['ADR'] ?? ps['Average Damage per Round'] ?? 0),
          })
        }
      }
    }
  }

  const out = new Map<string, FaceitPlayerAgg>()
  for (const [pid, p] of acc) {
    out.set(pid, {
      faceitId: p.faceitId,
      nickname: p.nickname,
      faceitAvatar: p.faceitAvatar,
      factionId: p.factionId,
      kills: p.kills,
      deaths: p.deaths,
      assists: p.assists,
      headshots: p.headshots,
      hsPercent: p._maps > 0 ? p._hsSum / p._maps : 0,
      kd: p.deaths > 0 ? p.kills / p.deaths : p.kills,
      adr: p._maps > 0 ? p._adrSum / p._maps : 0,
    })
  }
  return out
}

/** Resolve a list of FACEIT player ids to a faceitId → platform userId map. */
export async function resolveFaceitToUserId(faceitIds: string[]): Promise<Map<string, string>> {
  if (!faceitIds.length) return new Map()
  const users = await prisma.user.findMany({
    where: { faceitId: { in: faceitIds } },
    select: { id: true, faceitId: true },
  })
  return new Map(users.map((u) => [u.faceitId!, u.id]))
}
