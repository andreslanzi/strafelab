import { Router, Response } from 'express'
import { prisma, Prisma } from '../lib/prisma'
import { requireAuth, requireAdmin, optionalAuth, AuthRequest } from '../middleware/auth'
import { getSocketServer } from '../socket'
import { generatePlayoffMatches, tryGenerateNextSwissRound, assignTeamToDeMatch } from '../services/bracket.service'
import { assertCanManage, assertCanManageMatches, assertTestModeVisible } from './tournaments'
import { notifyMatchResult, type TournamentForNotify } from '../services/discord.service'
import type { Browser } from 'playwright'

export const matchesRouter = Router()

// ── Playwright browser singleton ─────────────────────────────────────────────
// Used to bypass Cloudflare on the FACEIT internal stats API.
// A real Chromium browser has a legitimate TLS fingerprint and passes JS challenges.
let _pwBrowser: Browser | null = null

async function getPwBrowser(): Promise<Browser> {
  if (_pwBrowser?.isConnected()) return _pwBrowser
  let chromium: typeof import('playwright')['chromium']
  try {
    chromium = (await import('playwright')).chromium
  } catch (e) {
    throw new Error(`[Playwright] Module not found — run: pnpm exec playwright install chromium\n${e}`)
  }
  console.log('[Playwright] Launching Chromium…')
  _pwBrowser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  })
  console.log('[Playwright] Chromium launched successfully')
  return _pwBrowser
}

/** Fetches a JSON URL through a real Chromium browser (bypasses Cloudflare bot detection). */
async function fetchJsonViaBrowser(url: string, timeoutMs = 20_000): Promise<any> {
  let browser: Browser
  try {
    browser = await getPwBrowser()
  } catch (e) {
    console.error('[Playwright]', (e as Error).message)
    return null
  }
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    extraHTTPHeaders: {
      'Accept':          'application/json, text/plain, */*',
      'Accept-Language': 'en-US,en;q=0.9',
      'Referer':         'https://www.faceit.com/',
      'Origin':          'https://www.faceit.com',
    },
  })
  const page = await context.newPage()
  try {
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs })
    if (!response) { console.warn('[Playwright] No response for:', url); return null }
    const status = response.status()
    // 404 and 403 both mean "round doesn't exist for this match" on FACEIT — skip silently
    if (status === 404 || status === 403) return null
    const text = await response.text()
    if (text.includes('Just a moment') || text.includes('cf-browser-verification')) {
      console.warn('[Playwright] Cloudflare challenge still present for:', url)
      return null
    }
    if (status !== 200) { console.warn(`[Playwright] HTTP ${status} for:`, url); return null }
    try {
      return JSON.parse(text)
    } catch {
      // Browser wraps JSON in <html><body><pre>…</pre></body></html> — extract inner text
      const inner = await page.locator('pre').first().textContent().catch(() => null)
      return inner ? JSON.parse(inner) : null
    }
  } catch (err) {
    console.error('[Playwright] Error fetching', url, err)
    return null
  } finally {
    await page.close()
    await context.close()
  }
}

// ── Extended stats fetching ───────────────────────────────────────────────────
//
// Two-tier approach:
// 1. FACEIT internal stats API (www.faceit.com/api/statistics/v1/...?statsType=2)
//    → Full data: Rating, Swing, KAST, RWS, Entry/Trade/Clutch stats, crosshair code, etc.
//    → Blocked by Cloudflare on data-center IPs. Works if server IP is residential/unlisted.
// 2. Official FACEIT Data API (open.faceit.com/data/v4/matches/{id}/stats)
//    → Basic extended: K/R, MVPs, Triple/Quadro/Penta kills, ADR
//    → Always accessible with API key.
//
// The refresh endpoint tries (1) first. Raw stats object saved as advancedStats JSON.
// If (1) fails, falls back to (2) for the columns we can get.

interface ExtendedStat {
  // From official API (always available)
  kr:          number
  mvps:        number
  aces:        number
  quadKills:   number
  tripleKills: number
  doubleKills: number
  _rounds:     number
  // From internal API (when not Cloudflare-blocked)
  faceitRating?: number
  ratingSwing?:  number
  kast?:         number
  // Raw stats object to save as advancedStats JSON
  rawStats?:     Record<string, unknown>
}

/** Wraps a promise with a hard timeout; resolves null instead of hanging. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    promise,
    new Promise<null>(resolve => setTimeout(() => resolve(null), ms)),
  ])
}

async function fetchExtendedStats(
  faceitMatchIds: string[],
  apiKey: string,
  skipInternal = false,
  playwrightTimeoutMs = 20_000,
): Promise<Map<string, ExtendedStat>> {
  const map = new Map<string, ExtendedStat>()

  // ── Attempt 1: FACEIT internal stats API via Playwright (bypasses Cloudflare) ─
  // Uses a real Chromium browser so the TLS fingerprint and JS challenges pass.
  // Tries rounds 1–5 per match; 404 rounds return null (normal for BO1).
  // Skipped when skipInternal=true (e.g. bulk sync — avoids 20s timeouts × N matches).
  if (skipInternal) {
    console.log('[ExtStats] Skipping internal API (bulk mode), going straight to official API')
  }
  const internalResults = skipInternal ? [] : await Promise.allSettled(
    faceitMatchIds.flatMap(matchId =>
      [1, 2, 3, 4, 5].map(async round => {
        const url = `https://www.faceit.com/api/statistics/v1/cs2/matches/${matchId}/match-rounds/${round}/scoreboard-summary?statsType=2`
        const data = await fetchJsonViaBrowser(url, playwrightTimeoutMs).catch(() => null)
        return data   // null for missing rounds or errors — handled below
      })
    )
  )

  let gotInternalData = false
  for (const result of internalResults) {
    const data = result.status === 'fulfilled' ? (result.value as any) : null
    if (!data?.payload?.cs2) continue
    gotInternalData = true
    for (const team of data.payload.cs2.teams ?? []) {
      for (const player of team.players ?? []) {
        const pid: string = player.player_id
        const s = player.stats ?? {}
        const rounds: number = s.rounds_played ?? 1
        const existing = map.get(pid)
        if (existing) {
          const total = existing._rounds + rounds
          existing.faceitRating = ((existing.faceitRating ?? 0) * existing._rounds + (s.faceit_rating ?? 0) * rounds) / total
          existing.kr           = (existing.kr * existing._rounds + (s.kr    ?? 0) * rounds) / total
          existing.kast         = ((existing.kast ?? 0) * existing._rounds   + (s.kast ?? 0) * rounds) / total
          existing.ratingSwing  = (existing.ratingSwing ?? 0) + (s.faceit_rating_swing ?? 0)
          existing.mvps        += s.mvps          ?? 0
          existing.aces        += s.aces          ?? 0
          existing.quadKills   += s.quadra_kills  ?? 0
          existing.tripleKills += s.triple_kills  ?? 0
          existing.doubleKills += s.double_kills  ?? 0
          existing._rounds      = total
          // Merge raw stats (sum numeric fields, keep last for string fields)
          if (existing.rawStats) {
            for (const [k, v] of Object.entries(s)) {
              const cur = existing.rawStats[k]
              if (typeof v === 'number' && typeof cur === 'number') {
                existing.rawStats[k] = cur + v
              } else {
                existing.rawStats[k] = v
              }
            }
            // player-level fields: keep last value (don't sum)
            if (player.elo       != null) existing.rawStats.elo       = player.elo
            if (player.crosshair != null) existing.rawStats.crosshair = player.crosshair
          }
        } else {
          map.set(pid, {
            faceitRating: s.faceit_rating       ?? undefined,
            ratingSwing:  s.faceit_rating_swing ?? undefined,
            kr:           s.kr                  ?? 0,
            kast:         s.kast                ?? undefined,
            mvps:         s.mvps                ?? 0,
            aces:         s.aces                ?? 0,
            quadKills:    s.quadra_kills         ?? 0,
            tripleKills:  s.triple_kills         ?? 0,
            doubleKills:  s.double_kills         ?? 0,
            _rounds:      rounds,
            // player.elo and player.crosshair are at the player level, NOT inside player.stats
            rawStats:     {
              ...s,
              ...(player.elo        != null && { elo:       player.elo }),
              ...(player.crosshair  != null && { crosshair: player.crosshair }),
            },
          })
        }
      }
    }
  }

  if (gotInternalData) {
    console.log(`[ExtStats] Internal API success — got data for ${map.size} players`)
    return map
  }

  // ── Fallback: official FACEIT Data API ──────────────────────────────────────
  // Official API uses Title Case string values ("K/R Ratio": "1.04").
  // Normalize field names to snake_case so the frontend's adv() helper can read them
  // with the same keys as the internal API (kr, kast, mvps, triple_kills, etc.).
  if (!skipInternal) {
    console.log('[ExtStats] Internal API unavailable, falling back to official API')
  }

  const OFFICIAL_TO_SNAKE: Record<string, string> = {
    'Kills': 'kills', 'Deaths': 'deaths', 'Assists': 'assists',
    'Headshots': 'headshots', 'Headshots %': 'headshot_percentage',
    'K/D Ratio': 'kd', 'K/R Ratio': 'kr', 'MVPs': 'mvps',
    'Triple Kills': 'triple_kills', 'Quadro Kills': 'quadra_kills',
    'Penta Kills': 'aces', 'Double Kills': 'double_kills',
    'ADR': 'adr', 'KAST': 'kast', 'Result': 'result',
    'Flash Assists': 'flash_assists', 'Utility Damage': 'utility_damage',
    'Sniper Kills': 'sniper_kills', 'Sniper Kill Headshots': 'sniper_kill_headshots',
    'Sniper Kills per Round': 'sniper_kills_per_round',
    'Sniper Kill Rate': 'sniper_kill_rate',
    'First Kills': 'entry_kills', 'First Deaths': 'entry_deaths',
    'Clutch Kills': 'clutch_wins',
    '1v1Wins': 'clutch_1v1', '1v2Wins': 'clutch_1v2',
    '1v3Wins': 'clutch_1v3', '1v4Wins': 'clutch_1v4', '1v5Wins': 'clutch_1v5',
  }

  const officialResults = await Promise.allSettled(
    faceitMatchIds.map(matchId =>
      withTimeout(
        fetch(`https://open.faceit.com/data/v4/matches/${matchId}/stats`, {
          headers: { Authorization: `Bearer ${apiKey}` },
        })
          .then(async r => {
            if (!r.ok) { console.error(`[ExtStats] Official API ${r.status} for ${matchId}`); return null }
            return r.json() as Promise<any>
          })
          .catch(() => null),
        10_000,
      )
    )
  )

  for (const result of officialResults) {
    const data = result.status === 'fulfilled' ? (result.value as any) : null
    if (!data?.rounds) continue
    for (const round of data.rounds) {
      const roundsPlayed = parseInt(round.round_stats?.Rounds ?? '1', 10) || 1
      for (const team of round.teams ?? []) {
        for (const player of team.players ?? []) {
          const pid: string = player.player_id
          const s = player.player_stats ?? {}

          // Normalize Title Case keys → snake_case, parse string numbers → float
          const normalized: Record<string, unknown> = {}
          for (const [k, v] of Object.entries(s)) {
            const snakeKey = OFFICIAL_TO_SNAKE[k] ?? k.toLowerCase().replace(/[\s/%-]+/g, '_').replace(/_+/g, '_')
            normalized[snakeKey] = typeof v === 'string' ? (isNaN(parseFloat(v)) ? v : parseFloat(v)) : v
          }

          const kr          = (normalized['kr']          as number) || 0
          const mvps        = (normalized['mvps']         as number) || 0
          const aces        = (normalized['aces']         as number) || 0
          const quadKills   = (normalized['quadra_kills'] as number) || 0
          const tripleKills = (normalized['triple_kills'] as number) || 0
          const doubleKills = (normalized['double_kills'] as number) || 0

          const existing = map.get(pid)
          if (existing) {
            const total = existing._rounds + roundsPlayed
            existing.kr = (existing.kr * existing._rounds + kr * roundsPlayed) / total
            existing.mvps += mvps; existing.aces += aces
            existing.quadKills += quadKills; existing.tripleKills += tripleKills; existing.doubleKills += doubleKills
            existing._rounds = total
            // Merge normalized stats into rawStats
            if (existing.rawStats) {
              for (const [k, v] of Object.entries(normalized)) {
                const cur = existing.rawStats[k]
                existing.rawStats[k] = (typeof v === 'number' && typeof cur === 'number') ? cur + v : v
              }
            }
          } else {
            map.set(pid, {
              kr, mvps, aces, quadKills, tripleKills, doubleKills,
              _rounds: roundsPlayed,
              rawStats: { ...normalized },
            })
          }
        }
      }
    }
  }
  console.log(`[ExtStats] Official API fallback — got data for ${map.size} players`)
  return map
}

/**
 * Deletes the entire playoff bracket (ELIMINATION / SEMI_FINAL / FINAL matches)
 * for a GROUP_STAGE tournament, including child MapResults and PlayerMatchStats.
 * Called whenever a group-phase result changes so the bracket can be regenerated
 * from scratch with correct seeding.
 */
async function deletePlayoffBracket(tournamentId: string): Promise<void> {
  const playoffMatches = await prisma.match.findMany({
    where: { tournamentId, phase: { in: ['ELIMINATION', 'SEMI_FINAL', 'FINAL'] } },
    select: { id: true },
  })
  if (playoffMatches.length === 0) return

  const ids = playoffMatches.map(m => m.id)
  await prisma.$transaction([
    prisma.mapResult.deleteMany({ where: { matchId: { in: ids } } }),
    prisma.playerMatchStat.deleteMany({ where: { matchId: { in: ids } } }),
    prisma.match.deleteMany({ where: { id: { in: ids } } }),
  ])
  console.log(`[Playoffs] Deleted ${ids.length} playoff match(es) for tournament ${tournamentId} — will regenerate when all group matches are done`)
}

/** Builds a human-readable score string from map round results.
 *  BO1 → "13–2"
 *  BO3/BO5 → "13–2  ·  7–13  ·  13–11"
 */
function buildRoundScore(mapResults: { rounds1: number; rounds2: number }[]): string {
  return mapResults.map(r => `${r.rounds1}–${r.rounds2}`).join('  ·  ')
}

// POST /api/matches/sync-all-extended-stats?tournamentId=X — admin or creator
// Skips matches that already have advanced stats (faceitRating set on any playerStat).
// Each press makes incremental progress — Playwright succeeds for the first ~3 matches
// before FACEIT rate-limits; subsequent presses pick up where the last left off.
// Returns { ok, total, alreadyAdvanced, advanced, basicOnly, skipped, errors[] }
matchesRouter.post('/sync-all-extended-stats', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { tournamentId } = req.query as { tournamentId?: string }
    if (!tournamentId) return res.status(400).json({ error: 'tournamentId requerido' })
    if (!await assertCanManageMatches(req, res, tournamentId)) return

    const apiKey = process.env.FACEIT_API_KEY
    if (!apiKey) return res.status(503).json({ error: 'FACEIT_API_KEY no configurada en el servidor.' })

    const allMatches = await prisma.match.findMany({
      where: { tournamentId, faceitMatchId: { not: null } },
      select: {
        id:           true,
        faceitMatchId: true,
        // Include faceitRating so we can skip matches that already have advanced stats
        playerStats:  { select: { id: true, faceitId: true, faceitRating: true } },
      },
    })

    // A match already has advanced stats if ANY of its players has faceitRating set
    const matchHasAdvanced = (m: typeof allMatches[0]) =>
      m.playerStats.some(ps => ps.faceitRating != null)

    const withStats      = allMatches.filter(m => m.faceitMatchId && m.playerStats.length > 0)
    const alreadyAdvanced = withStats.filter(matchHasAdvanced).length
    // Only process matches that don't have advanced stats yet — preserves Playwright slots
    const eligible       = withStats.filter(m => !matchHasAdvanced(m))

    let advanced = 0, basicOnly = 0, skipped = 0
    const errors: string[] = []

    console.log(`[BulkSync] Start — total=${withStats.length} alreadyAdvanced=${alreadyAdvanced} pending=${eligible.length}`)

    for (const match of eligible) {
      // Pause between matches — first match gets a longer gap so the IP rate-limit
      // has time to partially reset if the user pressed the button again quickly.
      const delay = (advanced + basicOnly + skipped + errors.length === 0) ? 1500 : 800
      await new Promise(r => setTimeout(r, delay))

      try {
        // Try internal API first (Playwright, 8 s timeout) — gives faceitRating, KAST, advancedStats.
        // Falls back to official FACEIT Data API automatically when Playwright gets 429.
        const extStats = await fetchExtendedStats([match.faceitMatchId!], apiKey, false, 8_000)
        if (extStats.size === 0) { skipped++; continue }

        const gotAdvanced = [...extStats.values()].some(e => e.faceitRating != null)
        let updated = 0
        await Promise.all(
          match.playerStats.map(async ps => {
            const ext = extStats.get(ps.faceitId)
            if (!ext) return
            await prisma.playerMatchStat.update({
              where: { id: ps.id },
              data: {
                kr:          ext.kr,
                mvps:        ext.mvps,
                aces:        ext.aces,
                quadKills:   ext.quadKills,
                tripleKills: ext.tripleKills,
                doubleKills: ext.doubleKills,
                ...(ext.faceitRating != null && { faceitRating: ext.faceitRating }),
                ...(ext.ratingSwing  != null && { ratingSwing:  ext.ratingSwing  }),
                ...(ext.kast         != null && { kast:         ext.kast         }),
                ...(ext.rawStats     != null && { advancedStats: ext.rawStats as Prisma.InputJsonValue }),
              },
            })
            updated++
          })
        )
        if (updated > 0) {
          if (gotAdvanced) advanced++; else basicOnly++
        } else {
          skipped++
          console.log(`[BulkSync] Match ${match.faceitMatchId} skipped — extStats.size=${extStats.size} updated=0`)
        }
      } catch (err) {
        errors.push(`${match.faceitMatchId ?? match.id}: ${String(err)}`)
        console.error(`[BulkSync] Error on ${match.faceitMatchId}:`, err)
      }
    }

    console.log(`[BulkSync] Done — pending=${eligible.length} advanced=${advanced} basicOnly=${basicOnly} skipped=${skipped} errors=${errors.length}`)
    res.json({ ok: true, total: withStats.length, alreadyAdvanced, advanced, basicOnly, skipped, errors })
  } catch (err) {
    console.error('[Sync all extended stats] Error:', err)
    res.status(500).json({ error: String(err) })
  }
})

// GET /api/matches/:id/demo — proxy a FACEIT demo download via the Downloads API.
// FACEIT demo files are private; direct links don't work. This endpoint:
//   1. Validates the requested URL belongs to this match in our DB
//   2. Exchanges the resource URL for a signed download URL via FACEIT's Downloads API
//   3. Redirects the client to the signed URL (triggers browser download)
//
// Requires env var: FACEIT_DOWNLOADS_TOKEN (separate from FACEIT_API_KEY —
// apply at https://fce.gg/downloads-api-application)
matchesRouter.get('/:id/demo', async (req: AuthRequest, res: Response) => {
  try {
    const { url: resourceUrl } = req.query as { url?: string }

    if (!resourceUrl || !resourceUrl.startsWith('http')) {
      return res.status(400).json({ error: 'Missing or invalid demo URL' })
    }

    // Validate the URL actually belongs to this match (prevents probing arbitrary URLs)
    const match = await prisma.match.findUnique({
      where: { id: req.params.id },
      select: { demoUrls: true },
    })
    if (!match) return res.status(404).json({ error: 'Match not found' })
    if (!match.demoUrls.includes(resourceUrl)) {
      return res.status(403).json({ error: 'Demo URL does not belong to this match' })
    }

    const token = process.env.FACEIT_DOWNLOADS_TOKEN
    if (!token) {
      return res.status(503).json({ error: 'Demo downloads not configured on this server' })
    }

    // Exchange resource URL for a signed download URL
    const faceitRes = await fetch('https://api.faceit.com/download/v2/demos/download', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ resource_url: resourceUrl }),
    })

    if (!faceitRes.ok) {
      const errText = await faceitRes.text().catch(() => '')
      console.error('[Demo] FACEIT Downloads API error:', faceitRes.status, errText)
      return res.status(502).json({ error: 'FACEIT could not generate a download URL' })
    }

    const data = await faceitRes.json() as { payload?: { download_url?: string } }
    const signedUrl = data.payload?.download_url
    if (!signedUrl) {
      return res.status(502).json({ error: 'Invalid response from FACEIT Downloads API' })
    }

    // Redirect browser to the signed URL — triggers the download
    res.redirect(302, signedUrl)
  } catch (err) {
    console.error('[Demo] Proxy error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /api/matches/:id/refresh-extended-stats — admin, tournament creator, or moderator
// Tries FACEIT internal stats API first (full data: Rating, KAST, Entry, Clutch…),
// falls back to official FACEIT Data API (K/R, MVPs, multi-kills).
// Raw internal stats object is saved as advancedStats JSON for display in the UI.
matchesRouter.post('/:id/refresh-extended-stats', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const match = await prisma.match.findUnique({
      where: { id: req.params.id },
      select: {
        tournamentId:  true,
        faceitMatchId: true,
        playerStats:   { select: { id: true, faceitId: true } },
      },
    })

    if (!match) return res.status(404).json({ error: 'Match not found' })
    if (!await assertCanManageMatches(req, res, match.tournamentId)) return
    if (!match.faceitMatchId) return res.status(400).json({ error: 'Este match no tiene faceitMatchId. Re-importá el resultado primero.' })
    if (match.playerStats.length === 0) return res.status(400).json({ error: 'No hay stats de jugadores para este match.' })

    const apiKey = process.env.FACEIT_API_KEY
    if (!apiKey) return res.status(503).json({ error: 'FACEIT_API_KEY no configurada en el servidor.' })

    const extStats = await fetchExtendedStats([match.faceitMatchId], apiKey)

    if (extStats.size === 0) {
      return res.status(502).json({ error: 'FACEIT API no devolvió stats. Verificá que el match esté completo.', faceitMatchId: match.faceitMatchId })
    }

    const gotAdvanced = [...extStats.values()].some(e => e.faceitRating != null)
    console.log(`[ExtStats] Fetched ${extStats.size} players (${gotAdvanced ? 'full internal API' : 'official API fallback'}) for ${match.faceitMatchId}`)

    let updated = 0
    await Promise.all(
      match.playerStats.map(async ps => {
        const ext = extStats.get(ps.faceitId)
        if (!ext) return
        await prisma.playerMatchStat.update({
          where: { id: ps.id },
          data: {
            kr:           ext.kr,
            mvps:         ext.mvps,
            aces:         ext.aces,
            quadKills:    ext.quadKills,
            tripleKills:  ext.tripleKills,
            doubleKills:  ext.doubleKills,
            ...(ext.faceitRating != null && { faceitRating: ext.faceitRating }),
            ...(ext.ratingSwing  != null && { ratingSwing:  ext.ratingSwing  }),
            ...(ext.kast         != null && { kast:         ext.kast         }),
            ...(ext.rawStats     != null && { advancedStats: ext.rawStats as Prisma.InputJsonValue }),
          },
        })
        updated++
      })
    )

    res.json({ ok: true, updated, total: match.playerStats.length, hasAdvanced: gotAdvanced })
  } catch (err) {
    console.error('[Refresh extended stats] Error:', err)
    res.status(500).json({ error: String(err) })
  }
})

// GET /api/matches/:id/public — public, no auth required
matchesRouter.get('/:id/public', async (req: AuthRequest, res: Response) => {
  try {
    const match = await prisma.match.findUnique({
      where: { id: req.params.id },
      select: {
        id: true,
        phase: true,
        format: true,
        status: true,
        scheduledAt: true,
        completedAt: true,
        faceitMatchId: true,
        demoUrls: true,
        tournament: {
          select: { id: true, name: true, format: true, type: true, status: true, bannerImageUrl: true, isOfficial: true },
        },
        team1: {
          select: {
            id: true, name: true, teamNumber: true,
            captain: { select: { steamUsername: true, faceitNickname: true, faceitLevel: true, steamAvatar: true } },
            members: {
              select: {
                user: {
                  select: { id: true, steamUsername: true, steamAvatar: true, faceitLevel: true, faceitNickname: true, steamId: true },
                },
              },
            },
          },
        },
        team2: {
          select: {
            id: true, name: true, teamNumber: true,
            captain: { select: { steamUsername: true, faceitNickname: true, faceitLevel: true, steamAvatar: true } },
            members: {
              select: {
                user: {
                  select: { id: true, steamUsername: true, steamAvatar: true, faceitLevel: true, faceitNickname: true, steamId: true },
                },
              },
            },
          },
        },
        winner: { select: { id: true, name: true } },
        mapResults: {
          select: { mapNumber: true, mapName: true, rounds1: true, rounds2: true },
          orderBy: { mapNumber: 'asc' },
        },
        playerStats: {
          select: {
            id: true, kills: true, deaths: true, assists: true, headshots: true,
            hsPercent: true, kd: true, adr: true, teamId: true, nickname: true, faceitAvatar: true,
            kr: true, kast: true, mvps: true, aces: true, quadKills: true,
            tripleKills: true, doubleKills: true, faceitRating: true, ratingSwing: true,
            advancedStats: true,
            user: {
              select: { steamUsername: true, steamAvatar: true, faceitLevel: true, faceitNickname: true, steamId: true, faceitElo: true },
            },
          },
          orderBy: { kills: 'desc' },
        },
      },
    })

    if (!match) return res.status(404).json({ error: 'Match not found' })

    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300')
    res.json(match)
  } catch (err) {
    console.error('Public match error', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// GET /api/matches (with tournamentId query)
matchesRouter.get('/', optionalAuth, async (req: AuthRequest, res: Response) => {
  const { tournamentId } = req.query
  if (!tournamentId) return res.status(400).json({ error: 'tournamentId required' })

  if (!await assertTestModeVisible(req, res, String(tournamentId))) return

  const matches = await prisma.match.findMany({
    where: { tournamentId: String(tournamentId) },
    include: {
      team1: true,
      team2: true,
      winner: true,
      mapResults: { orderBy: { mapNumber: 'asc' } },
      playerStats: { orderBy: { kills: 'desc' } },
    },
    orderBy: [{ phase: 'asc' }, { matchOrder: 'asc' }],
  })

  res.json(matches)
})

// PATCH /api/matches/:id/format — change BO format without touching results [ADMIN/CREATOR/MOD]
matchesRouter.patch('/:id/format', requireAuth, async (req: AuthRequest, res: Response) => {
  const { format } = req.body as { format: string }
  if (!['BO1', 'BO3', 'BO5'].includes(format)) {
    return res.status(400).json({ error: 'format must be BO1, BO3 or BO5' })
  }
  const match = await prisma.match.findUnique({ where: { id: req.params.id } })
  if (!match) return res.status(404).json({ error: 'Match not found' })
  if (!await assertCanManageMatches(req, res, match.tournamentId)) return

  const updated = await prisma.match.update({
    where: { id: req.params.id },
    data: { format: format as 'BO1' | 'BO3' | 'BO5' },
  })
  res.json(updated)
})

// PUT /api/matches/:id/result [ADMIN or TOURNAMENT CREATOR]
matchesRouter.put('/:id/result', requireAuth, async (req: AuthRequest, res: Response) => {
  const { mapResults } = req.body as {
    mapResults: { mapNumber: number; rounds1: number; rounds2: number }[]
  }

  if (!Array.isArray(mapResults) || mapResults.length === 0) {
    return res.status(400).json({ error: 'mapResults array required' })
  }

  const match = await prisma.match.findUnique({
    where: { id: req.params.id },
    include: { mapResults: true },
  })
  if (!match) return res.status(404).json({ error: 'Match not found' })
  if (!await assertCanManageMatches(req, res, match.tournamentId)) return

  // Calculate winner from map results
  const required = { BO1: 1, BO3: 2, BO5: 3 }[match.format]
  const mapsT1 = mapResults.filter(r => r.rounds1 > r.rounds2).length
  const mapsT2 = mapResults.filter(r => r.rounds2 > r.rounds1).length
  const winnerId =
    mapsT1 >= required ? match.team1Id :
    mapsT2 >= required ? match.team2Id :
    null

  // Delete old map results and re-insert
  await prisma.mapResult.deleteMany({ where: { matchId: match.id } })

  await prisma.$transaction([
    prisma.mapResult.createMany({
      data: mapResults.map(r => ({
        matchId: match.id,
        mapNumber: r.mapNumber,
        rounds1: r.rounds1,
        rounds2: r.rounds2,
      })),
    }),
    prisma.match.update({
      where: { id: match.id },
      data: {
        status: winnerId ? 'COMPLETED' : 'ONGOING',
        winnerId,
        completedAt: winnerId ? new Date() : null,
      },
    }),
  ])

  // Phase progression / winner change propagation
  if (winnerId) {
    const prevWinnerId = match.winnerId
    if (match.phase === 'GROUP') {
      // Group result changed — delete existing playoff bracket so the admin
      // can review and confirm the new seeding via the PlayoffBracketEditor.
      await deletePlayoffBracket(match.tournamentId)
    } else if (prevWinnerId && prevWinnerId !== winnerId) {
      // Non-group winner changed — propagate to downstream bracket slot
      if (['UPPER', 'LOWER', 'GRAND_FINAL'].includes(match.phase)) {
        await repropagateDeResult(match.id, match.tournamentId, prevWinnerId, winnerId)
      } else {
        await propagateWinnerChange(match.tournamentId, prevWinnerId, winnerId)
      }
    } else if (!prevWinnerId) {
      // First time setting a winner — create downstream matches
      if (match.phase === 'SWISS')  await tryGenerateNextSwissRound(match.tournamentId)
      if (!['GROUP', 'SWISS'].includes(match.phase)) {
        if (['UPPER', 'LOWER', 'GRAND_FINAL'].includes(match.phase)) {
          await tryAdvanceDoubleElimination(match.id, winnerId, match.tournamentId)
        } else {
          await tryAdvanceBracket(match.tournamentId, match.matchOrder)
        }
      }
    }
    // prevWinnerId === winnerId → same winner, nothing to do
  }

  const updated = await prisma.match.findUnique({
    where: { id: match.id },
    include: {
      team1: true,
      team2: true,
      winner: true,
      mapResults: { orderBy: { mapNumber: 'asc' } },
    },
  })

  const io = getSocketServer()
  io.to(`tournament:${match.tournamentId}`).emit('match:result_updated', {
    matchId: match.id,
    winnerId: winnerId ?? '',
  })

  // Discord: notify match result.
  // Own webhook → all phases; global-only → only semi/final to avoid noise.
  if (winnerId && updated) {
    const tournament = await prisma.tournament.findUnique({
      where: { id: match.tournamentId },
      select: { id: true, name: true, format: true, type: true, maxPlayers: true, entryFee: true, prizePool: true, discordWebhookUrl: true },
    })
    if (tournament) {
      const hasOwnWebhook = !!tournament.discordWebhookUrl
      const importantPhases = ['SEMI_FINAL', 'FINAL', 'GRAND_FINAL']
      if (hasOwnWebhook || importantPhases.includes(match.phase)) {
        const score = buildRoundScore(mapResults)
        const t: TournamentForNotify = { ...tournament }
        void notifyMatchResult(t, match.phase, updated.team1?.name ?? 'Team 1', score, updated.team2?.name ?? 'Team 2')
      }
    }
  }

  res.json(updated)
})

// POST /api/matches/:id/faceit-result [ADMIN or TOURNAMENT CREATOR]
// Accepts either:
//   { faceitMatchUrl: string }          — single room (all maps in one room, for BO1 or hubs with built-in BO3)
//   { faceitMatchUrls: string[] }       — one URL per map (for BO3/BO5 with separate rooms per map)
matchesRouter.post('/:id/faceit-result', requireAuth, async (req: AuthRequest, res: Response) => {
  const { faceitMatchUrl, faceitMatchUrls, force = false } = req.body as {
    faceitMatchUrl?: string
    faceitMatchUrls?: string[]
    force?: boolean
  }

  // Normalize to an array of URLs
  const urls: string[] = (faceitMatchUrls?.filter(Boolean) ?? []).length > 0
    ? faceitMatchUrls!.filter(Boolean)
    : faceitMatchUrl ? [faceitMatchUrl] : []

  if (urls.length === 0) {
    return res.status(400).json({ error: 'Se requiere al menos una URL de FACEIT' })
  }

  // Extract match IDs from each URL
  const faceitMatchIds = urls.map(url => {
    const m = url.match(/room\/(1-[a-zA-Z0-9-]+)/)
    return m ? m[1] : null
  })
  if (faceitMatchIds.some(id => !id)) {
    return res.status(400).json({ error: 'Una o más URLs de FACEIT son inválidas. Deben contener /room/1-...' })
  }

  const match = await prisma.match.findUnique({
    where: { id: req.params.id },
    include: {
      team1: { include: { captain: true, members: { include: { user: true } } } },
      team2: { include: { captain: true, members: { include: { user: true } } } },
    },
  })
  if (!match) return res.status(404).json({ error: 'Match not found' })
  if (!await assertCanManageMatches(req, res, match.tournamentId)) return

  const headers = { Authorization: `Bearer ${process.env.FACEIT_API_KEY}` }

  // Fetch all rooms in parallel
  const roomData = await Promise.all(
    faceitMatchIds.map(async (faceitMatchId) => {
      const [matchRes, statsRes] = await Promise.all([
        fetch(`https://open.faceit.com/data/v4/matches/${faceitMatchId}`, { headers }),
        fetch(`https://open.faceit.com/data/v4/matches/${faceitMatchId}/stats`, { headers }),
      ])
      if (!matchRes.ok) throw new Error(`FACEIT API error ${matchRes.status} para match ${faceitMatchId}`)
      const faceitMatch = await matchRes.json()
      const faceitStats = statsRes.ok ? await statsRes.json() : { rounds: [] }
      return { faceitMatchId, faceitMatch, faceitStats }
    })
  ).catch((err: Error) => {
    return res.status(400).json({ error: err.message }) as any
  })

  if (!match.team1 || !match.team2) {
    return res.status(400).json({ error: 'El partido no tiene equipos asignados todavía' })
  }

  // Determine faction → team mapping using the first room (teams are the same across all rooms)
  const firstFaceitMatch = (roomData as any[])[0].faceitMatch
  const team1FaceitIds = new Set(
    [match.team1.captain.faceitId, ...match.team1.members.map(m => m.user.faceitId)].filter(Boolean)
  )
  const team2FaceitIds = new Set(
    [match.team2.captain.faceitId, ...match.team2.members.map(m => m.user.faceitId)].filter(Boolean)
  )
  const faction1Roster: any[] = firstFaceitMatch.teams?.faction1?.roster ?? []
  const faction2Roster: any[] = firstFaceitMatch.teams?.faction2?.roster ?? []
  // FACEIT returns player IDs as `player_id` in standard matches but as `id` in hub/premade matches.
  // Support both formats.
  const rosterPlayerId = (p: any): string => p.player_id ?? p.id ?? ''
  const faction1Ids = new Set<string>(faction1Roster.map(rosterPlayerId).filter(Boolean))
  const faction2Ids = new Set<string>(faction2Roster.map(rosterPlayerId).filter(Boolean))

  // Build player_id → avatar map from FACEIT roster (used for players not in our DB)
  const playerAvatarMap = new Map<string, string>()
  for (const p of [...faction1Roster, ...faction2Roster]) {
    const pid = rosterPlayerId(p)
    if (pid && p.avatar) playerAvatarMap.set(pid, p.avatar)
  }

  // Individual overlaps for each team × faction combination
  const t1f1 = [...team1FaceitIds].filter(id => faction1Ids.has(id as string)).length
  const t1f2 = [...team1FaceitIds].filter(id => faction2Ids.has(id as string)).length
  const t2f1 = [...team2FaceitIds].filter(id => faction1Ids.has(id as string)).length
  const t2f2 = [...team2FaceitIds].filter(id => faction2Ids.has(id as string)).length

  // scoreA: team1=faction1, team2=faction2 | scoreB: team1=faction2, team2=faction1
  const scoreA = t1f1 + t2f2
  const scoreB = t1f2 + t2f1

  let team1IsFaction1 = scoreA >= scoreB

  // Primary: match FACEIT faction names against our DB team names — ALWAYS, not just on tie.
  // Hub/premade matches preserve team names (e.g. "seems easy") so this is highly reliable.
  // Name detection overrides the overlap-based default whenever a clear match is found.
  // Variables are declared here so they can also be reused in the cross-check below.
  const f1name = (firstFaceitMatch.teams?.faction1?.name ?? '').toLowerCase().trim()
  const f2name = (firstFaceitMatch.teams?.faction2?.name ?? '').toLowerCase().trim()
  const t1name = (match.team1.name ?? '').toLowerCase().trim()
  const t2name = (match.team2.name ?? '').toLowerCase().trim()
  if      (t1name && f1name && f1name === t1name) team1IsFaction1 = true   // faction1 name = team1 name
  else if (t1name && f2name && f2name === t1name) team1IsFaction1 = false  // faction2 name = team1 name
  else if (t2name && f1name && f1name === t2name) team1IsFaction1 = false  // faction1 name = team2 name → team1 is faction2
  else if (t2name && f2name && f2name === t2name) team1IsFaction1 = true   // faction2 name = team2 name → team1 is faction1
  // If no name match found, keep the overlap-based value (scoreA >= scoreB)

  const team1Overlap = team1IsFaction1 ? t1f1 : t1f2
  const team2Overlap = team1IsFaction1 ? t2f2 : t2f1

  const MIN_OVERLAP = 3

  if (team1Overlap === 0 && team2Overlap === 0) {
    return res.status(400).json({
      error: 'No se pudo determinar qué equipo corresponde a qué faction de FACEIT. Verificá que los jugadores tengan FACEIT vinculado en sus perfiles.',
    })
  }

  if (!force && (team1Overlap < MIN_OVERLAP || team2Overlap < MIN_OVERLAP)) {
    const t1Name = match.team1.name ?? `Equipo 1`
    const t2Name = match.team2.name ?? `Equipo 2`
    return res.status(400).json({
      error: `El match no corresponde a este enfrentamiento del torneo. Se requieren al menos ${MIN_OVERLAP}/5 jugadores coincidentes por equipo — ${t1Name}: ${team1Overlap}/5, ${t2Name}: ${team2Overlap}/5.`,
      canForce: true,
    })
  }
  const team1Faction = team1IsFaction1 ? 'faction1' : 'faction2'
  const team2Faction = team1IsFaction1 ? 'faction2' : 'faction1'
  // Hub/premade matches use `id` instead of `faction_id` on the team object
  const team1FactionId: string = firstFaceitMatch.teams?.[team1Faction]?.faction_id
    ?? firstFaceitMatch.teams?.[team1Faction]?.id ?? ''
  const team2FactionId: string = firstFaceitMatch.teams?.[team2Faction]?.faction_id
    ?? firstFaceitMatch.teams?.[team2Faction]?.id ?? ''

  // Build mapResults and aggregate player stats across all rooms.
  // Single-room mode: use all rounds[] from that one room (each round = one map).
  // Multi-room mode: each room has one map; use rounds[0] from each room.
  const mapResults: { mapNumber: number; rounds1: number; rounds2: number; mapName: string | null }[] = []
  const allRoundsWithMap: { round: any; mapNumber: number }[] = []

  function prettifyMap(raw: string): string | null {
    if (!raw) return null
    return raw.replace(/^de_/, '').replace(/^(.)/, (c: string) => c.toUpperCase())
  }

  if (urls.length === 1) {
    // Single room — all maps are in stats.rounds[]
    const rounds: any[] = (roomData as any[])[0].faceitStats.rounds ?? []
    rounds.forEach((round: any, i: number) => {
      allRoundsWithMap.push({ round, mapNumber: i + 1 })
      const t1Team = (round.teams ?? []).find((t: any) => t.team_id === team1FactionId)
      const t2Team = (round.teams ?? []).find((t: any) => t.team_id === team2FactionId)
      const rawMap: string = round.round_stats?.['Map'] ?? ''
      mapResults.push({
        mapNumber: i + 1,
        rounds1: Number(t1Team?.team_stats?.['Final Score'] ?? 0),
        rounds2: Number(t2Team?.team_stats?.['Final Score'] ?? 0),
        mapName: prettifyMap(rawMap),
      })
    })
  } else {
    // Multi-room — one room per map, take rounds[0] from each
    ;(roomData as any[]).forEach(({ faceitStats, faceitMatch }, i) => {
      const round = (faceitStats.rounds ?? [])[0]
      if (!round) return
      const mapNumber = i + 1
      allRoundsWithMap.push({ round, mapNumber })
      const t1Team = (round.teams ?? []).find((t: any) => t.team_id === team1FactionId)
      const t2Team = (round.teams ?? []).find((t: any) => t.team_id === team2FactionId)
      const rawMap: string = round.round_stats?.['Map'] ?? faceitMatch?.voting?.map?.pick?.[0] ?? ''
      mapResults.push({
        mapNumber,
        rounds1: Number(t1Team?.team_stats?.['Final Score'] ?? 0),
        rounds2: Number(t2Team?.team_stats?.['Final Score'] ?? 0),
        mapName: prettifyMap(rawMap),
      })
    })
  }

  const faceitMatchId = (roomData as any[])[0].faceitMatchId

  // Collect demo URLs from all rooms.
  // FACEIT returns demo_url as string[] in standard matches, but sometimes as a
  // single string on hub/premade matches. Handle both forms and filter empty values.
  const demoUrls: string[] = (roomData as any[]).flatMap(({ faceitMatch }) => {
    const raw = faceitMatch.demo_url
    if (Array.isArray(raw)) return raw
    if (typeof raw === 'string' && raw.startsWith('http')) return [raw]
    return []
  }).filter((u: string) => u?.startsWith('http'))

  // ── Format validation ────────────────────────────────────────────────────────
  // Guard against importing a BO3/BO5 FACEIT room into a BO1 match (and vice versa).
  // Two complementary checks:
  //   1. FACEIT's own `best_of` field on the match object ("1", "3", "5").
  //   2. Number of maps actually played, which must not exceed the match format's maximum.
  const faceitBestOf: string | number | undefined = firstFaceitMatch.best_of
  const expectedMaxMaps = ({ BO1: 1, BO3: 3, BO5: 5 } as Record<string, number>)[match.format] ?? 1

  if (faceitBestOf !== undefined) {
    const faceitBo = Number(faceitBestOf)
    if (!isNaN(faceitBo) && faceitBo !== expectedMaxMaps) {
      const faceitLabel = `BO${faceitBo}`
      return res.status(400).json({
        error: `El link de FACEIT corresponde a un ${faceitLabel}, pero este enfrentamiento es ${match.format}. Verificá que pegaste el link correcto.`,
      })
    }
  }

  // Fallback: even if best_of is missing, reject if more maps were played than the format allows
  if (urls.length === 1 && mapResults.length > expectedMaxMaps) {
    return res.status(400).json({
      error: `Este match de FACEIT tiene ${mapResults.length} mapa(s) jugados, pero este enfrentamiento es ${match.format} (máximo ${expectedMaxMaps}). Verificá que pegaste el link correcto.`,
    })
  }
  // ────────────────────────────────────────────────────────────────────────────

  // Calculate winner
  const required = { BO1: 1, BO3: 2, BO5: 3 }[match.format]
  const mapsT1 = mapResults.filter(r => r.rounds1 > r.rounds2).length
  const mapsT2 = mapResults.filter(r => r.rounds2 > r.rounds1).length
  let winnerId: string | null =
    mapsT1 >= required ? match.team1Id :
    mapsT2 >= required ? match.team2Id :
    null

  // Aggregate per-player stats across all maps
  const playerStatMap = new Map<string, {
    faceitId: string; nickname: string; teamId: string
    kills: number; deaths: number; assists: number; headshots: number
    _maps: number; _hsSum: number; _adrSum: number
  }>()

  for (const { round } of allRoundsWithMap) {
    for (const team of (round.teams ?? [])) {
      const isTeam1 = team.team_id === team1FactionId
      const teamId = (isTeam1 ? match.team1Id : match.team2Id)!
      for (const player of (team.players ?? [])) {
        const ps = player.player_stats ?? {}
        const existing = playerStatMap.get(player.player_id)
        if (existing) {
          existing.kills     += Number(ps['Kills'] ?? 0)
          existing.deaths    += Number(ps['Deaths'] ?? 0)
          existing.assists   += Number(ps['Assists'] ?? 0)
          existing.headshots += Number(ps['Headshots'] ?? 0)
          existing._maps++
          existing._hsSum  += Number(ps['Headshots %'] ?? 0)
          existing._adrSum += Number(ps['ADR'] ?? ps['Average Damage per Round'] ?? 0)
        } else {
          playerStatMap.set(player.player_id, {
            faceitId:  player.player_id,
            nickname:  player.nickname,
            teamId,
            kills:     Number(ps['Kills'] ?? 0),
            deaths:    Number(ps['Deaths'] ?? 0),
            assists:   Number(ps['Assists'] ?? 0),
            headshots: Number(ps['Headshots'] ?? 0),
            _maps:     1,
            _hsSum:    Number(ps['Headshots %'] ?? 0),
            _adrSum:   Number(ps['ADR'] ?? ps['Average Damage per Round'] ?? 0),
          })
        }
      }
    }
  }

  // Cross-check computed winner against FACEIT's official result.
  // Only safe for single-room imports — in multi-room mode summaryResults.winner of
  // the first room is the map-1 winner, not the series winner.
  //
  // IMPORTANT: this cross-check is intentionally independent of team1IsFaction1.
  // Using team1IsFaction1 to interpret the FACEIT winner is circular: if the mapping
  // is wrong, the cross-check would also reach the wrong conclusion and not flip.
  // Instead we check directly which of our DB teams overlaps more with the winning faction.
  if (urls.length === 1) {
    const faceitWinnerFaction = (
      firstFaceitMatch.summaryResults?.winner ??
      (Array.isArray(firstFaceitMatch.results) ? undefined : firstFaceitMatch.results?.winner)
    ) as string | undefined

    if (faceitWinnerFaction === 'faction1' || faceitWinnerFaction === 'faction2') {
      const winnerFacIds = faceitWinnerFaction === 'faction1' ? faction1Ids : faction2Ids

      // Count how many of each DB team's players are in the winning faction
      const t1inWinner = [...team1FaceitIds].filter(id => winnerFacIds.has(id as string)).length
      const t2inWinner = [...team2FaceitIds].filter(id => winnerFacIds.has(id as string)).length

      // Name-based winner detection (primary — reuses f1name/f2name/t1name/t2name from above)
      const winnerFacName = faceitWinnerFaction === 'faction1' ? f1name : f2name
      const loserFacName  = faceitWinnerFaction === 'faction1' ? f2name : f1name

      let faceitCorrectWinnerId: string | null = null
      // Primary: match winning/losing faction name against our DB team names
      if      (winnerFacName && t1name && winnerFacName === t1name) faceitCorrectWinnerId = match.team1Id!
      else if (winnerFacName && t2name && winnerFacName === t2name) faceitCorrectWinnerId = match.team2Id!
      else if (loserFacName  && t1name && loserFacName  === t1name) faceitCorrectWinnerId = match.team2Id!
      else if (loserFacName  && t2name && loserFacName  === t2name) faceitCorrectWinnerId = match.team1Id!
      // Fallback: player-overlap count in the winning faction
      else if (t1inWinner > t2inWinner) faceitCorrectWinnerId = match.team1Id!
      else if (t2inWinner > t1inWinner) faceitCorrectWinnerId = match.team2Id!
      else {
        // Last resort: use team1IsFaction1 interpretation
        const isTeam1Winner = (faceitWinnerFaction === 'faction1') === team1IsFaction1
        faceitCorrectWinnerId = isTeam1Winner ? match.team1Id! : match.team2Id!
      }

      if (faceitCorrectWinnerId !== winnerId) {
        for (const r of mapResults) {
          const tmp = r.rounds1; r.rounds1 = r.rounds2; r.rounds2 = tmp
        }
        for (const entry of playerStatMap.values()) {
          entry.teamId = entry.teamId === match.team1Id ? match.team2Id! : match.team1Id!
        }
        winnerId = faceitCorrectWinnerId
      }
    }
  }

  // Resolve faceitId → userId
  const allFaceitIds = [...playerStatMap.keys()]
  const dbUsers = allFaceitIds.length
    ? await prisma.user.findMany({
        where: { faceitId: { in: allFaceitIds } },
        select: { id: true, faceitId: true },
      })
    : []
  const faceitToUserId = new Map(dbUsers.map(u => [u.faceitId!, u.id]))

  // Fetch extended stats from FACEIT statistics API (rating, KAST, K/R, multi-kills, MVPs)
  // Non-critical — if it fails, we still save the basic stats
  let extStats: Map<string, ExtendedStat> | null = null
  try {
    const roomIds = (roomData as any[]).map((r: any) => r.faceitMatchId as string)
    extStats = await fetchExtendedStats(roomIds, process.env.FACEIT_API_KEY!)
    console.log(`[Extended stats] Fetched for ${extStats.size} players`)
  } catch (err) {
    console.error('[Extended stats] Failed, continuing without:', err)
  }

  const playerStatsData = [...playerStatMap.values()].map(p => {
    const ext = extStats?.get(p.faceitId)
    return {
      matchId:      match.id,
      faceitId:     p.faceitId,
      nickname:     p.nickname,
      teamId:       p.teamId,
      userId:       faceitToUserId.get(p.faceitId) ?? null,
      kills:        p.kills,
      deaths:       p.deaths,
      assists:      p.assists,
      headshots:    p.headshots,
      hsPercent:    p._maps > 0 ? p._hsSum / p._maps : 0,
      kd:           p.deaths > 0 ? p.kills / p.deaths : p.kills,
      adr:          p._maps > 0 ? p._adrSum / p._maps : 0,
      faceitAvatar: playerAvatarMap.get(p.faceitId) ?? null,
      // Extended stats (null when API unavailable)
      kr:           ext?.kr                ?? null,
      mvps:         ext?.mvps              ?? null,
      aces:         ext?.aces              ?? null,
      quadKills:    ext?.quadKills         ?? null,
      tripleKills:  ext?.tripleKills       ?? null,
      doubleKills:  ext?.doubleKills       ?? null,
      kast:         ext?.kast              ?? null,
      faceitRating: ext?.faceitRating      ?? null,
      ratingSwing:  ext?.ratingSwing       ?? null,
      advancedStats: ext?.rawStats ? (ext.rawStats as Prisma.InputJsonValue) : Prisma.DbNull,
    }
  })

  // Save everything in a transaction
  await prisma.$transaction([
    prisma.mapResult.deleteMany({ where: { matchId: match.id } }),
    prisma.playerMatchStat.deleteMany({ where: { matchId: match.id } }),
    prisma.mapResult.createMany({
      data: mapResults.map(r => ({ matchId: match.id, ...r })),
    }),
    ...(playerStatsData.length ? [prisma.playerMatchStat.createMany({ data: playerStatsData })] : []),
    prisma.match.update({
      where: { id: match.id },
      data: {
        faceitMatchId,
        demoUrls,
        status: winnerId ? 'COMPLETED' : 'ONGOING',
        winnerId,
        completedAt: winnerId ? new Date() : null,
      },
    }),
  ])

  // Downstream triggers / winner change propagation
  if (winnerId) {
    const prevWinnerId = match.winnerId
    if (match.phase === 'GROUP') {
      // Group result changed — delete existing playoff bracket so the admin
      // can review and confirm the new seeding via the PlayoffBracketEditor.
      await deletePlayoffBracket(match.tournamentId)
    } else if (prevWinnerId && prevWinnerId !== winnerId) {
      // Non-group winner changed — propagate to downstream bracket slot
      if (['UPPER', 'LOWER', 'GRAND_FINAL'].includes(match.phase)) {
        await repropagateDeResult(match.id, match.tournamentId, prevWinnerId, winnerId)
      } else {
        await propagateWinnerChange(match.tournamentId, prevWinnerId, winnerId)
      }
    } else if (!prevWinnerId) {
      // First time setting a winner — create downstream matches
      if (match.phase === 'SWISS')  await tryGenerateNextSwissRound(match.tournamentId)
      if (!['GROUP', 'SWISS'].includes(match.phase)) {
        if (['UPPER', 'LOWER', 'GRAND_FINAL'].includes(match.phase)) {
          await tryAdvanceDoubleElimination(match.id, winnerId, match.tournamentId)
        } else {
          await tryAdvanceBracket(match.tournamentId, match.matchOrder)
        }
      }
    }
    // prevWinnerId === winnerId → same winner, nothing to do
  }

  const io = getSocketServer()
  io.to(`tournament:${match.tournamentId}`).emit('match:result_updated', {
    matchId: match.id,
    winnerId: winnerId ?? '',
  })

  const updated = await prisma.match.findUnique({
    where: { id: match.id },
    include: {
      team1: true,
      team2: true,
      winner: true,
      mapResults: { orderBy: { mapNumber: 'asc' } },
      playerStats: { orderBy: { kills: 'desc' } },
    },
  })

  // Discord: notify match result.
  // Own webhook → all phases; global-only → only semi/final to avoid noise.
  if (winnerId && updated) {
    const tournament = await prisma.tournament.findUnique({
      where: { id: match.tournamentId },
      select: { id: true, name: true, format: true, type: true, maxPlayers: true, entryFee: true, prizePool: true, discordWebhookUrl: true },
    })
    if (tournament) {
      const hasOwnWebhook = !!tournament.discordWebhookUrl
      const importantPhases = ['SEMI_FINAL', 'FINAL', 'GRAND_FINAL']
      if (hasOwnWebhook || importantPhases.includes(match.phase)) {
        const t: TournamentForNotify = { ...tournament }
        void notifyMatchResult(t, match.phase, updated.team1?.name ?? 'Team 1', buildRoundScore(mapResults), updated.team2?.name ?? 'Team 2')
      }
    }
  }

  res.json(updated)
})

// DELETE /api/matches/:id/result [ADMIN, TOURNAMENT CREATOR, or MODERATOR]
// Clears map results, player stats, winner and resets status to ONGOING.
// Also propagates the clearing downstream: removes the old winner from their next bracket slot.
matchesRouter.delete('/:id/result', requireAuth, async (req: AuthRequest, res: Response) => {
  const match = await prisma.match.findUnique({ where: { id: req.params.id } })
  if (!match) return res.status(404).json({ error: 'Match not found' })
  if (!await assertCanManageMatches(req, res, match.tournamentId)) return

  const oldWinnerId = match.winnerId

  await prisma.$transaction([
    prisma.mapResult.deleteMany({ where: { matchId: match.id } }),
    prisma.playerMatchStat.deleteMany({ where: { matchId: match.id } }),
    prisma.match.update({
      where: { id: match.id },
      data: { status: 'ONGOING', winnerId: null, completedAt: null, faceitMatchId: null },
    }),
  ])

  // Propagate clearing downstream — remove the old winner (and loser for UPPER DE) from their next slots
  if (oldWinnerId && match.phase !== 'GROUP') {
    if (['UPPER', 'LOWER', 'GRAND_FINAL'].includes(match.phase)) {
      const oldLoserId = match.team1Id === oldWinnerId ? match.team2Id : match.team1Id
      await clearDeResultPropagation(match.id, match.tournamentId, oldWinnerId, oldLoserId)
    } else {
      await clearTeamFromBracket(match.tournamentId, oldWinnerId, match.id)
    }
  }

  // If a group match result is cleared, the playoff bracket seeding is now stale — delete it.
  // It will regenerate automatically once all group matches have a result again.
  if (match.phase === 'GROUP') {
    await deletePlayoffBracket(match.tournamentId)
  }

  const io = getSocketServer()
  io.to(`tournament:${match.tournamentId}`).emit('match:result_updated', { matchId: match.id, winnerId: '' })

  res.json({ ok: true })
})

// POST /api/matches/generate-playoffs [ADMIN or TOURNAMENT CREATOR] — fallback manual trigger
matchesRouter.post('/generate-playoffs', requireAuth, async (req: AuthRequest, res: Response) => {
  const { tournamentId, orderedTeamIds } = req.body
  if (!tournamentId) return res.status(400).json({ error: 'tournamentId required' })
  if (!await assertCanManage(req, res, tournamentId)) return

  const groupMatches = await prisma.match.findMany({
    where: { tournamentId, phase: 'GROUP' },
  })
  if (groupMatches.length > 0 && !groupMatches.every(m => m.status === 'COMPLETED')) {
    return res.status(400).json({ error: 'Hay partidos de grupo sin completar' })
  }

  const playoffExists = await prisma.match.findFirst({
    where: { tournamentId, phase: { in: ['SEMI_FINAL', 'FINAL', 'ELIMINATION'] } },
  })
  if (playoffExists) return res.status(409).json({ error: 'Los playoffs ya fueron generados' })

  await generatePlayoffMatches(tournamentId, orderedTeamIds)

  const matches = await prisma.match.findMany({
    where: { tournamentId },
    include: { team1: true, team2: true, winner: true, mapResults: { orderBy: { mapNumber: 'asc' } } },
    orderBy: [{ phase: 'asc' }, { matchOrder: 'asc' }],
  })
  res.json(matches)
})

/**
 * When a match result is edited and the winner changes (oldWinnerId → newWinnerId),
 * find the downstream bracket match where `oldWinnerId` is slotted as team1 or team2
 * and replace it with `newWinnerId`.
 *
 * If that downstream match had already been completed with `oldWinnerId` as winner,
 * it means the cascade propagated too far — reset it to PENDING and recurse so
 * the same swap is applied further down the bracket.
 */
async function propagateWinnerChange(
  tournamentId: string,
  oldWinnerId: string,
  newWinnerId: string,
  visited = new Set<string>()
) {
  // Guard against infinite loops in corrupted data
  if (visited.has(oldWinnerId)) return
  visited.add(oldWinnerId)

  // Find the downstream match that has oldWinnerId as a participant
  const downstream = await prisma.match.findFirst({
    where: {
      tournamentId,
      OR: [{ team1Id: oldWinnerId }, { team2Id: oldWinnerId }],
    },
    include: { mapResults: true },
  })

  if (!downstream) return

  const isTeam1 = downstream.team1Id === oldWinnerId
  const cascadeWinner = downstream.winnerId === oldWinnerId

  // Replace the old team slot with the new winner
  await prisma.match.update({
    where: { id: downstream.id },
    data: {
      ...(isTeam1 ? { team1Id: newWinnerId } : { team2Id: newWinnerId }),
      // If old winner had already "won" this match, roll it back to PENDING
      ...(cascadeWinner
        ? {
            winnerId: null,
            status: 'PENDING',
            completedAt: null,
          }
        : {}),
    },
  })

  // Also clear map results if we're resetting the match
  if (cascadeWinner && downstream.mapResults.length > 0) {
    await prisma.mapResult.deleteMany({ where: { matchId: downstream.id } })
    await prisma.playerMatchStat.deleteMany({ where: { matchId: downstream.id } })
  }

  // Emit socket update for this downstream match too
  const io = getSocketServer()
  io.to(`tournament:${tournamentId}`).emit('match:result_updated', {
    matchId: downstream.id,
    winnerId: cascadeWinner ? '' : downstream.winnerId ?? '',
  })

  // If the cascade propagated further (old winner had won this match too), keep going
  if (cascadeWinner) {
    await propagateWinnerChange(tournamentId, oldWinnerId, newWinnerId, visited)
  }
}

// ── Clear-result propagation ─────────────────────────────────────────────────
//
// When a match result is *deleted* (cleared), the old winner is still sitting
// in the next bracket slot. These functions remove it (null out the slot),
// reset the downstream match to PENDING, and cascade further if the team had
// already won there too.

/**
 * Non-DE brackets (ELIMINATION, SEMI_FINAL, FINAL, SWISS…):
 * Find the downstream match where `teamId` was placed as team1/team2,
 * null that slot, reset the match to PENDING, and recurse if needed.
 */
async function clearTeamFromBracket(
  tournamentId: string,
  teamId: string,
  excludeMatchId: string,
): Promise<void> {
  const downstream = await prisma.match.findFirst({
    where: {
      tournamentId,
      id: { not: excludeMatchId },
      OR: [{ team1Id: teamId }, { team2Id: teamId }],
    },
  })
  if (!downstream) return

  const wasWinner = downstream.winnerId === teamId
  const slotUpdate = downstream.team1Id === teamId ? { team1Id: null } : { team2Id: null }

  await prisma.match.update({
    where: { id: downstream.id },
    data: { ...slotUpdate, status: 'PENDING', winnerId: null, completedAt: null },
  })
  await prisma.mapResult.deleteMany({ where: { matchId: downstream.id } })
  await prisma.playerMatchStat.deleteMany({ where: { matchId: downstream.id } })

  const io = getSocketServer()
  io.to(`tournament:${tournamentId}`).emit('match:result_updated', { matchId: downstream.id, winnerId: '' })

  // If the team had also won the downstream match, continue cascading
  if (wasWinner) {
    await clearTeamFromBracket(tournamentId, teamId, downstream.id)
  }
}

/**
 * DE brackets: clear the old winner from the winner-path slot and
 * (for UPPER matches) the old loser from the loser-path slot.
 */
async function clearDeResultPropagation(
  matchId: string,
  tournamentId: string,
  oldWinnerId: string,
  oldLoserId: string | null,
): Promise<void> {
  const rows = await prisma.$queryRawUnsafe<any[]>(
    `SELECT "id","phase","winnerNextMatchId","loserNextMatchId" FROM "Match" WHERE "id" = $1`,
    matchId,
  )
  const match = rows[0]
  if (!match) return

  if (match.winnerNextMatchId) {
    await clearTeamFromDeMatch(match.winnerNextMatchId, tournamentId, oldWinnerId)
  }
  if (match.phase === 'UPPER' && match.loserNextMatchId && oldLoserId) {
    await clearTeamFromDeMatch(match.loserNextMatchId, tournamentId, oldLoserId)
  }
}

/**
 * Nulls out a team's slot in a DE match, resets it to PENDING, and cascades
 * further down the winner path if the team had already won there too.
 */
async function clearTeamFromDeMatch(
  matchId: string,
  tournamentId: string,
  teamId: string,
  visited = new Set<string>(),
): Promise<void> {
  if (visited.has(matchId)) return
  visited.add(matchId)

  const rows = await prisma.$queryRawUnsafe<any[]>(
    `SELECT "id","team1Id","team2Id","winnerId","winnerNextMatchId" FROM "Match" WHERE "id" = $1`,
    matchId,
  )
  const match = rows[0]
  if (!match) return

  const isTeam1 = match.team1Id === teamId
  const isTeam2 = match.team2Id === teamId
  if (!isTeam1 && !isTeam2) return

  const wasWinner = match.winnerId === teamId

  if (isTeam1) {
    await prisma.$executeRawUnsafe(`UPDATE "Match" SET "team1Id" = NULL WHERE "id" = $1`, matchId)
  } else {
    await prisma.$executeRawUnsafe(`UPDATE "Match" SET "team2Id" = NULL WHERE "id" = $1`, matchId)
  }

  await prisma.match.update({
    where: { id: matchId },
    data: { winnerId: null, status: 'PENDING', completedAt: null },
  })
  await prisma.mapResult.deleteMany({ where: { matchId } })
  await prisma.playerMatchStat.deleteMany({ where: { matchId } })

  const io = getSocketServer()
  io.to(`tournament:${tournamentId}`).emit('match:result_updated', { matchId, winnerId: '' })

  if (wasWinner && match.winnerNextMatchId) {
    await clearTeamFromDeMatch(match.winnerNextMatchId, tournamentId, teamId, visited)
  }
}

// ── Double Elimination re-propagation (result edit) ─────────────────────────
//
// When a DE match result is *edited* (prevWinnerId → newWinnerId) we must:
//  1. Update the winner slot in winnerNextMatchId (replace old winner with new winner)
//  2. For UPPER bracket matches: also update the loser slot in loserNextMatchId
//     (the old loser becomes the new winner, and the new loser must take the old
//     loser's slot — otherwise the LB goes stale)
//
// Both paths cascade if the downstream match was already completed.

/**
 * Swap `oldTeamId` → `newTeamId` inside a specific DE match.
 * If that match had already been completed with `oldTeamId` as winner,
 * reset it to PENDING and cascade the swap further downstream (winner path only,
 * since LOWER bracket matches have no loser path).
 */
async function swapTeamInDeMatch(
  matchId: string,
  tournamentId: string,
  oldTeamId: string,
  newTeamId: string,
  visited = new Set<string>(),
): Promise<void> {
  if (visited.has(matchId)) return
  visited.add(matchId)

  const rows = await prisma.$queryRawUnsafe<any[]>(
    `SELECT "id","phase","team1Id","team2Id","winnerId","status","winnerNextMatchId","loserNextMatchId"
     FROM "Match" WHERE "id" = $1`,
    matchId,
  )
  const match = rows[0]
  if (!match) return

  const isTeam1 = match.team1Id === oldTeamId
  const isTeam2 = match.team2Id === oldTeamId
  if (!isTeam1 && !isTeam2) return // oldTeamId not present in this match

  const wasWinner = match.winnerId === oldTeamId

  // Swap the slot
  if (isTeam1) {
    await prisma.$executeRawUnsafe(`UPDATE "Match" SET "team1Id" = $1 WHERE "id" = $2`, newTeamId, matchId)
  } else {
    await prisma.$executeRawUnsafe(`UPDATE "Match" SET "team2Id" = $1 WHERE "id" = $2`, newTeamId, matchId)
  }

  // If the old team had already won this match, roll it back and cascade
  if (wasWinner) {
    await prisma.match.update({
      where: { id: matchId },
      data: { winnerId: null, status: 'PENDING', completedAt: null },
    })
    await prisma.mapResult.deleteMany({ where: { matchId } })
    await prisma.playerMatchStat.deleteMany({ where: { matchId } })

    // Cascade the winner path swap further downstream
    if (match.winnerNextMatchId) {
      await swapTeamInDeMatch(match.winnerNextMatchId, tournamentId, oldTeamId, newTeamId, visited)
    }
  }

  const io = getSocketServer()
  io.to(`tournament:${tournamentId}`).emit('match:result_updated', {
    matchId,
    winnerId: wasWinner ? '' : (match.winnerId ?? ''),
  })
}

/**
 * Full DE re-propagation when a match result is edited.
 * Handles both the winner path and (for UPPER matches) the loser path.
 */
async function repropagateDeResult(
  matchId: string,
  tournamentId: string,
  prevWinnerId: string,
  newWinnerId: string,
): Promise<void> {
  const rows = await prisma.$queryRawUnsafe<any[]>(
    `SELECT "id","phase","team1Id","team2Id","winnerNextMatchId","loserNextMatchId"
     FROM "Match" WHERE "id" = $1`,
    matchId,
  )
  const match = rows[0]
  if (!match) return

  // prevLoserId is the team that LOST in the old result (now becomes new winner)
  // newLoserId  is the team that LOSES in the new result (was old winner)
  const prevLoserId: string | null = match.team1Id === prevWinnerId ? match.team2Id : match.team1Id
  const newLoserId: string | null  = match.team1Id === newWinnerId  ? match.team2Id : match.team1Id

  // 1. Winner path: old winner → new winner
  if (match.winnerNextMatchId) {
    await swapTeamInDeMatch(match.winnerNextMatchId, tournamentId, prevWinnerId, newWinnerId)
  }

  // 2. Loser path (UPPER bracket only): old loser → new loser
  //    prevLoserId was placed in the LB slot; replace with newLoserId (the demoted winner)
  if (match.phase === 'UPPER' && match.loserNextMatchId && prevLoserId && newLoserId) {
    await swapTeamInDeMatch(match.loserNextMatchId, tournamentId, prevLoserId, newLoserId)
  }
}

// ── Double Elimination advancement ───────────────────────────────────────────

export async function tryAdvanceDoubleElimination(
  matchId: string,
  winnerId: string,
  tournamentId: string,
): Promise<void> {
  // Fetch match with DE routing fields via raw query
  const rows = await prisma.$queryRawUnsafe<any[]>(
    `SELECT "id","phase","team1Id","team2Id","status","winnerNextMatchId","loserNextMatchId"
     FROM "Match" WHERE "id" = $1`,
    matchId,
  )
  const match = rows[0]
  if (!match) return

  const isBye = match.team1Id !== null && match.team1Id === match.team2Id
  const loserId = match.team1Id === winnerId ? match.team2Id : match.team1Id

  // Route winner to next match
  if (match.winnerNextMatchId) {
    await assignTeamToDeMatch(match.winnerNextMatchId, winnerId, tournamentId)
  }

  // Route loser to lower bracket (only for UPPER bracket, non-bye matches)
  if (match.phase === 'UPPER' && !isBye && match.loserNextMatchId && loserId) {
    await assignTeamToDeMatch(match.loserNextMatchId, loserId, tournamentId)
  }
  // LOWER bracket losers are eliminated — no routing needed
}

// ── Generic bracket advancement ──────────────────────────────────────────────
// Replaces tryCreateSemifinals + tryCreateFinal with a single function that
// handles any bracket depth using matchOrder ranges as round identifiers.
//
// matchOrder batch ranges:
//   0 – 999   : round 0  (first ELIMINATION; or direct-elimination seed 0)
//   1000–1999 : round 0' (GROUP_STAGE playoff seeds start here)
//   2000–2999 : round 1
//   3000–3999 : round 2
//   4000–4999 : round 3
//   5000–8999 : round 4+  (supports up to 64-slot brackets)
//   9999      : championship / final (1 match, no further advancement)
//
// After each completed batch the next batch is seeded:
//   N winners → ceil(N/2) matches in next batch.
//   phase/format is chosen by next-round match count:
//     1 match  → FINAL        (formatFinal)
//     2 matches→ SEMI_FINAL   (formatSemiFinal)
//     3+matches→ ELIMINATION  (formatElimination ?? BO1)

function getBracketBatchBounds(mo: number): { start: number; end: number } {
  if (mo >= 9999) return { start: 9999, end: 9999 }
  if (mo >= 5000) return { start: 5000, end: 8999 }
  if (mo >= 4000) return { start: 4000, end: 4999 }
  if (mo >= 3000) return { start: 3000, end: 3999 }
  if (mo >= 2000) return { start: 2000, end: 2999 }
  if (mo >= 1000) return { start: 1000, end: 1999 }
  return { start: 0, end: 999 }
}

function getNextBracketBatchStart(batchStart: number): number {
  if (batchStart === 0)    return 2000
  if (batchStart === 1000) return 2000 // GROUP_STAGE playoff
  if (batchStart === 2000) return 3000
  if (batchStart === 3000) return 4000
  if (batchStart === 4000) return 5000
  return 9999 // 5000+ → championship final
}

export async function tryAdvanceBracket(tournamentId: string, completedMatchOrder: number) {
  const { start, end } = getBracketBatchBounds(completedMatchOrder)

  // Fetch all matches in this batch
  const batchMatches = await prisma.match.findMany({
    where: { tournamentId, matchOrder: { gte: start, lte: end } },
    orderBy: { matchOrder: 'asc' },
  })
  if (batchMatches.length === 0) return
  // Wait until every match in the batch is done
  if (batchMatches.some(m => m.status !== 'COMPLETED' || !m.winnerId)) return

  // Guard: if ANY match with matchOrder ≥ nextStart already exists, next round was
  // already created (or this is old data where tryCreateFinal wrote to 9999).
  const nextStart = getNextBracketBatchStart(start)
  const nextExists = await prisma.match.findFirst({
    where: { tournamentId, matchOrder: { gte: nextStart } },
  })
  if (nextExists) return

  const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId } })
  if (!tournament) return

  const winners = batchMatches.map(m => m.winnerId!)
  if (winners.length < 2) return // championship already decided

  // Determine next round's phase and format from how many matches it will have.
  //   nextCount == 1 → Final          (use formatFinal)
  //   nextCount == 2 → Semi-final     (use formatSemiFinal)
  //   nextCount >= 3 → Elimination    (use formatElimination)
  // This avoids assigning BO3 to early elimination rounds in large brackets.
  const nextCount = Math.ceil(winners.length / 2)
  const phase = nextCount === 1 ? 'FINAL'
              : nextCount === 2 ? 'SEMI_FINAL'
              : 'ELIMINATION'
  const format = nextCount === 1 ? (tournament.formatFinal        ?? 'BO1')
               : nextCount === 2 ? (tournament.formatSemiFinal    ?? 'BO1')
               :                   (tournament.formatElimination  ?? 'BO1')

  let mo = nextStart
  for (let i = 0; i + 1 < winners.length; i += 2) {
    await prisma.match.create({
      data: {
        tournamentId,
        phase,
        team1Id: winners[i],
        team2Id: winners[i + 1],
        format,
        matchOrder: mo++,
      },
    })
  }
}

// ── Legacy helpers (kept for reference; no longer called directly) ─────────────

async function tryCreateFinal(tournamentId: string) {
  const semis = await prisma.match.findMany({
    where: { tournamentId, phase: 'SEMI_FINAL' },
    orderBy: { matchOrder: 'asc' },
  })

  // Need at least 2 semi-final records (real or bye) and all must be completed
  if (semis.length < 2) return
  if (semis.some(s => s.status !== 'COMPLETED' || !s.winnerId)) return

  // Check final doesn't already exist
  const existingFinal = await prisma.match.findFirst({
    where: { tournamentId, phase: 'FINAL' },
  })
  if (existingFinal) return

  const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId } })
  if (!tournament) return

  // Collect unique winners (the bye synthetic match has team1=team2=winner, just dedupe)
  const winners = [...new Set(semis.map(s => s.winnerId!))]
  if (winners.length < 2) return

  await prisma.match.create({
    data: {
      tournamentId,
      phase: 'FINAL',
      team1Id: winners[0],
      team2Id: winners[1],
      format: tournament.formatFinal,
      matchOrder: 9999,
    },
  })
}

export async function tryGeneratePlayoffs(tournamentId: string) {
  const groupMatches = await prisma.match.findMany({
    where: { tournamentId, phase: 'GROUP' },
  })

  const allDone = groupMatches.every(m => m.status === 'COMPLETED')
  if (!allDone) return

  // Guard against all playoff phases, not just SEMI_FINAL/FINAL
  const playoffExists = await prisma.match.findFirst({
    where: { tournamentId, phase: { in: ['ELIMINATION', 'SEMI_FINAL', 'FINAL'] } },
  })
  if (playoffExists) return

  await generatePlayoffMatches(tournamentId)
}

// Called when an ELIMINATION match completes — advances winners to SEMI_FINAL (or FINAL).
// Uses consecutive pairing [0,1], [2,3]... which is correct because generateEliminationFromPool
// already places matches in bracket order (seed 1 and 2 on opposite halves).
async function tryCreateSemifinals(tournamentId: string) {
  const elimMatches = await prisma.match.findMany({
    where: { tournamentId, phase: 'ELIMINATION' },
    orderBy: { matchOrder: 'asc' },
  })
  if (elimMatches.length === 0) return
  if (elimMatches.some(m => m.status !== 'COMPLETED' || !m.winnerId)) return

  const nextPhaseExists = await prisma.match.findFirst({
    where: { tournamentId, phase: { in: ['SEMI_FINAL', 'FINAL'] } },
  })
  if (nextPhaseExists) return

  const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId } })
  if (!tournament) return

  // Winners in matchOrder sequence — bracket order is preserved from generation
  const winners = elimMatches.map(m => m.winnerId!)

  // If only 2 winners, skip SEMI_FINAL and create the FINAL directly
  const phase = winners.length <= 2 ? 'FINAL' : 'SEMI_FINAL'
  const format = phase === 'FINAL' ? tournament.formatFinal : tournament.formatSemiFinal
  let matchOrder = 2000

  // Consecutive pairing: [W0 vs W1], [W2 vs W3], ...
  // Bracket order from ELIMINATION guarantees correct halves (seed 1 opposite to seed 2)
  for (let i = 0; i + 1 < winners.length; i += 2) {
    await prisma.match.create({
      data: {
        tournamentId,
        phase,
        team1Id: winners[i],
        team2Id: winners[i + 1],
        format,
        matchOrder: matchOrder++,
      },
    })
  }
}

// POST /api/matches/sync-hub-matches?tournamentId=X  [admin, creator, or moderator]
// Fetches finished matches from all hubQueueIds linked to the tournament,
// cross-references player faceitIds against DraftTeam members, and
// imports results for matching pending matches.
matchesRouter.post('/sync-hub-matches', requireAuth, async (req: AuthRequest, res: Response) => {
  const { tournamentId } = req.query as { tournamentId?: string }
  if (!tournamentId) return res.status(400).json({ error: 'tournamentId required' })
  if (!await assertCanManageMatches(req, res, tournamentId)) return

  const tournament = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    select: { id: true, hubQueueIds: true },
  })
  if (!tournament) return res.status(404).json({ error: 'Tournament not found' })
  if (!tournament.hubQueueIds.length) return res.status(400).json({ error: 'Este torneo no tiene hub queue IDs configurados' })

  // Load all draft teams with their members' faceitIds
  const draftTeams = await prisma.draftTeam.findMany({
    where: { tournamentId },
    include: {
      captain: { select: { id: true, faceitId: true } },
      members: { include: { user: { select: { id: true, faceitId: true } } } },
    },
  })

  // Build faceitId → teamId lookup
  const faceitToTeam = new Map<string, string>()
  for (const team of draftTeams) {
    if (team.captain.faceitId) faceitToTeam.set(team.captain.faceitId, team.id)
    for (const m of team.members) {
      if (m.user.faceitId) faceitToTeam.set(m.user.faceitId, team.id)
    }
  }

  if (faceitToTeam.size === 0) {
    return res.status(400).json({ error: 'Ningún jugador tiene FACEIT vinculado. Verificá los equipos primero.' })
  }

  // Load all pending/ongoing matches for this tournament
  const pendingMatches = await prisma.match.findMany({
    where: { tournamentId, status: { in: ['PENDING', 'ONGOING'] } },
    select: { id: true, team1Id: true, team2Id: true, faceitMatchId: true, format: true, phase: true, matchOrder: true },
  })

  // Also track already-imported faceitMatchIds to skip duplicates
  const importedFaceitIds = new Set(
    (await prisma.match.findMany({
      where: { tournamentId, faceitMatchId: { not: null } },
      select: { faceitMatchId: true },
    })).map(m => m.faceitMatchId!)
  )

  const headers = { Authorization: `Bearer ${process.env.FACEIT_API_KEY}` }
  const FACEIT_API_BASE = 'https://open.faceit.com/data/v4'
  const MIN_OVERLAP = 3

  let imported = 0
  let skipped = 0
  let alreadyDone = 0
  const errors: string[] = []

  function prettifyMap(raw: string): string | null {
    if (!raw) return null
    return raw.replace(/^de_/, '').replace(/^(.)/, (c: string) => c.toUpperCase())
  }

  for (const queueId of tournament.hubQueueIds) {
    let offset = 0
    const limit = 100
    let hasMore = true

    while (hasMore) {
      const { faceitService } = await import('../services/faceit.service')
      const items: any[] = await faceitService.getHubMatches(queueId, 'past', limit, offset)
      if (items.length < limit) hasMore = false
      offset += limit

      for (const hubMatch of items) {
        if (hubMatch.status !== 'FINISHED') { skipped++; continue }
        const faceitMatchId: string = hubMatch.match_id
        if (!faceitMatchId) { skipped++; continue }
        if (importedFaceitIds.has(faceitMatchId)) { alreadyDone++; continue }

        // Extract player IDs from both factions
        const rosterPlayerId = (p: any): string => p.player_id ?? p.id ?? ''
        const f1Roster: any[] = hubMatch.teams?.faction1?.roster ?? hubMatch.teams?.faction1?.players ?? []
        const f2Roster: any[] = hubMatch.teams?.faction2?.roster ?? hubMatch.teams?.faction2?.players ?? []
        const f1Ids = f1Roster.map(rosterPlayerId).filter(Boolean)
        const f2Ids = f2Roster.map(rosterPlayerId).filter(Boolean)

        if (f1Ids.length < 5 || f2Ids.length < 5) { skipped++; continue }

        // Map factions to tournament teams via overlap
        const teamOverlap = new Map<string, { f1: number; f2: number }>()
        for (const fid of f1Ids) {
          const tid = faceitToTeam.get(fid)
          if (tid) { const e = teamOverlap.get(tid) ?? { f1: 0, f2: 0 }; e.f1++; teamOverlap.set(tid, e) }
        }
        for (const fid of f2Ids) {
          const tid = faceitToTeam.get(fid)
          if (tid) { const e = teamOverlap.get(tid) ?? { f1: 0, f2: 0 }; e.f2++; teamOverlap.set(tid, e) }
        }

        // Find the two teams: one dominant in f1, other dominant in f2
        let f1TeamId: string | null = null
        let f2TeamId: string | null = null
        let bestF1 = 0, bestF2 = 0

        for (const [tid, { f1, f2 }] of teamOverlap) {
          if (f1 >= MIN_OVERLAP && f1 > bestF1) { bestF1 = f1; f1TeamId = tid }
          if (f2 >= MIN_OVERLAP && f2 > bestF2) { bestF2 = f2; f2TeamId = tid }
        }

        if (!f1TeamId || !f2TeamId || f1TeamId === f2TeamId) { skipped++; continue }

        // Find the pending drxft match for this team pair (order-agnostic)
        const drxftMatch = pendingMatches.find(m =>
          (m.team1Id === f1TeamId && m.team2Id === f2TeamId) ||
          (m.team1Id === f2TeamId && m.team2Id === f1TeamId)
        )

        if (!drxftMatch) { skipped++; continue }

        // Determine which team is team1 in drxft
        const team1IsFaction1 = drxftMatch.team1Id === f1TeamId

        try {
          // Fetch full match data and stats from FACEIT
          const [matchRes, statsRes] = await Promise.all([
            fetch(`${FACEIT_API_BASE}/matches/${faceitMatchId}`, { headers }),
            fetch(`${FACEIT_API_BASE}/matches/${faceitMatchId}/stats`, { headers }),
          ])
          if (!matchRes.ok) throw new Error(`FACEIT match fetch failed: ${matchRes.status}`)

          const faceitMatchData: any = await matchRes.json()
          const faceitStats: any = statsRes.ok ? await statsRes.json() : { rounds: [] }
          const rounds: any[] = faceitStats.rounds ?? []

          const f1FactionId: string = faceitMatchData.teams?.faction1?.faction_id ?? faceitMatchData.teams?.faction1?.id ?? ''
          const f2FactionId: string = faceitMatchData.teams?.faction2?.faction_id ?? faceitMatchData.teams?.faction2?.id ?? ''
          const team1FactionId = team1IsFaction1 ? f1FactionId : f2FactionId
          const team2FactionId = team1IsFaction1 ? f2FactionId : f1FactionId

          // Build map results
          const mapResults: { mapNumber: number; rounds1: number; rounds2: number; mapName: string | null }[] = []
          for (let i = 0; i < rounds.length; i++) {
            const round = rounds[i]
            const t1Team = (round.teams ?? []).find((t: any) => t.team_id === team1FactionId)
            const t2Team = (round.teams ?? []).find((t: any) => t.team_id === team2FactionId)
            const rawMap: string = round.round_stats?.['Map'] ?? ''
            mapResults.push({
              mapNumber: i + 1,
              rounds1: Number(t1Team?.team_stats?.['Final Score'] ?? 0),
              rounds2: Number(t2Team?.team_stats?.['Final Score'] ?? 0),
              mapName: prettifyMap(rawMap),
            })
          }

          // Fallback: if stats rounds empty, use results.score
          if (mapResults.length === 0) {
            const score = faceitMatchData.results?.score ?? faceitMatchData.summaryResults?.score ?? {}
            const s1 = Number(team1IsFaction1 ? score.faction1 : score.faction2) || 0
            const s2 = Number(team1IsFaction1 ? score.faction2 : score.faction1) || 0
            mapResults.push({ mapNumber: 1, rounds1: s1, rounds2: s2, mapName: null })
          }

          // Calculate winner
          const required = ({ BO1: 1, BO3: 2, BO5: 3 } as Record<string, number>)[drxftMatch.format] ?? 1
          const mapsT1 = mapResults.filter(r => r.rounds1 > r.rounds2).length
          const mapsT2 = mapResults.filter(r => r.rounds2 > r.rounds1).length
          const winnerId = mapsT1 >= required ? drxftMatch.team1Id : mapsT2 >= required ? drxftMatch.team2Id : null

          // Build player stat map
          const playerStatMap = new Map<string, {
            faceitId: string; nickname: string; teamId: string
            kills: number; deaths: number; assists: number; headshots: number
            _maps: number; _hsSum: number; _adrSum: number; faceitAvatar: string | null
          }>()

          for (const round of rounds) {
            for (const team of (round.teams ?? [])) {
              const isTeam1 = team.team_id === team1FactionId
              const teamId = (isTeam1 ? drxftMatch.team1Id : drxftMatch.team2Id)!
              for (const player of (team.players ?? [])) {
                const ps = player.player_stats ?? {}
                const pid: string = player.player_id ?? player.id ?? ''
                if (!pid) continue
                const existing = playerStatMap.get(pid)
                if (existing) {
                  existing.kills     += Number(ps['Kills'] ?? 0)
                  existing.deaths    += Number(ps['Deaths'] ?? 0)
                  existing.assists   += Number(ps['Assists'] ?? 0)
                  existing.headshots += Number(ps['Headshots'] ?? 0)
                  existing._maps++
                  existing._hsSum  += Number(ps['Headshots %'] ?? 0)
                  existing._adrSum += Number(ps['ADR'] ?? ps['Average Damage per Round'] ?? 0)
                } else {
                  playerStatMap.set(pid, {
                    faceitId: pid,
                    nickname: player.nickname ?? pid,
                    teamId,
                    kills:     Number(ps['Kills'] ?? 0),
                    deaths:    Number(ps['Deaths'] ?? 0),
                    assists:   Number(ps['Assists'] ?? 0),
                    headshots: Number(ps['Headshots'] ?? 0),
                    _maps: 1,
                    _hsSum:  Number(ps['Headshots %'] ?? 0),
                    _adrSum: Number(ps['ADR'] ?? ps['Average Damage per Round'] ?? 0),
                    faceitAvatar: player.avatar ?? null,
                  })
                }
              }
            }
          }

          // Write to DB in a transaction
          await prisma.$transaction(async (tx) => {
            // Delete old map results and stats for this match
            await tx.mapResult.deleteMany({ where: { matchId: drxftMatch.id } })
            await tx.playerMatchStat.deleteMany({ where: { matchId: drxftMatch.id } })

            // Insert map results
            for (const mr of mapResults) {
              await tx.mapResult.create({
                data: { matchId: drxftMatch.id, mapNumber: mr.mapNumber, rounds1: mr.rounds1, rounds2: mr.rounds2, mapName: mr.mapName },
              })
            }

            // Insert player stats
            for (const [, s] of playerStatMap) {
              const maps = s._maps || 1
              const kd = s.deaths > 0 ? Math.round((s.kills / s.deaths) * 100) / 100 : s.kills
              await tx.playerMatchStat.create({
                data: {
                  matchId: drxftMatch.id,
                  faceitId: s.faceitId,
                  nickname: s.nickname,
                  teamId: s.teamId,
                  kills: s.kills,
                  deaths: s.deaths,
                  assists: s.assists,
                  headshots: s.headshots,
                  hsPercent: Math.round(s._hsSum / maps * 10) / 10,
                  adr: Math.round(s._adrSum / maps * 10) / 10,
                  kd,
                  faceitAvatar: s.faceitAvatar,
                },
              })
            }

            // Update the match
            await tx.match.update({
              where: { id: drxftMatch.id },
              data: {
                status: winnerId ? 'COMPLETED' : 'ONGOING',
                winnerId,
                faceitMatchId,
                completedAt: winnerId ? new Date() : null,
              },
            })
          })

          importedFaceitIds.add(faceitMatchId)
          imported++

          // Advance bracket if winner determined and phase is SWISS
          if (winnerId && drxftMatch.phase === 'SWISS') {
            await tryGenerateNextSwissRound(tournamentId).catch(() => {})
          }

          // Socket notify
          const io = getSocketServer()
          io.to(`tournament:${tournamentId}`).emit('match:result_updated', { matchId: drxftMatch.id, winnerId: winnerId ?? '' })

        } catch (err: any) {
          errors.push(`${faceitMatchId}: ${err.message ?? String(err)}`)
        }
      }

      if (items.length === 0) break
    }
  }

  return res.json({ ok: true, imported, skipped, alreadyDone, errors })
})
