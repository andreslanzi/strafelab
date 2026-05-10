import axios from 'axios'

// ─── Types ───────────────────────────────────────────────────────────────────

export interface PriceResult {
  lowestUSD: number | null
  fetchedAt: number
  failed?:   boolean
}

// ─── Per-item cache ───────────────────────────────────────────────────────────

const ITEM_CACHE_TTL = 30 * 60 * 1000  // 30 min
const ITEM_FAIL_TTL  =      60 * 1000  // 1 min on failure

const itemCache = new Map<string, PriceResult>()

// ─── CSFloat API (primary) ────────────────────────────────────────────────────
//
// Auth: Authorization: <key>  (no Bearer prefix)
// Prices in USD cents → / 100 for USD
// Rate limit: 2 s between calls

const CSFLOAT_BASE        = 'https://csfloat.com/api/v1'
const CSFLOAT_RL_MS       = 2_000
const CSFLOAT_COOLDOWN_MS = 5 * 60 * 1000
const CSFLOAT_TRIP_COUNT  = 3

let csfloatLastReq       = 0
let csfloatConsec429     = 0
let csfloatCooldownUntil = 0

if (!process.env.CSFLOAT_API_KEY) {
  console.warn('[CSFloat] CSFLOAT_API_KEY not set — will use CSGOTrader fallback for all prices')
} else {
  const k = process.env.CSFLOAT_API_KEY
  console.log(`[CSFloat] Key loaded: ${k.slice(0, 4)}…${k.slice(-4)} (${k.length} chars)`)
}

async function fetchCSFloat(name: string): Promise<number | null> {
  const apiKey = process.env.CSFLOAT_API_KEY
  if (!apiKey) return null
  if (Date.now() < csfloatCooldownUntil) return null

  const wait = Math.max(0, csfloatLastReq + CSFLOAT_RL_MS - Date.now())
  if (wait > 0) await new Promise(r => setTimeout(r, wait))
  csfloatLastReq = Date.now()

  try {
    const { data } = await axios.get(`${CSFLOAT_BASE}/listings`, {
      headers: { Authorization: apiKey },
      params: { market_hash_name: name, type: 'buy_now', sort_by: 'lowest_price', limit: 5 },
      timeout: 10_000,
    })

    csfloatConsec429 = 0
    const listings: any[] = data?.data ?? []
    if (!listings.length) return null

    const prices = listings.map((l: any) => l.price as number).sort((a, b) => a - b)
    const mid    = Math.floor(prices.length / 2)
    const median = prices.length % 2 !== 0
      ? prices[mid]
      : (prices[mid - 1] + prices[mid]) / 2

    return median / 100

  } catch (err: any) {
    const status = err?.response?.status
    if (status === 403) {
      // Key invalid or revoked — trip for 1 h so logs don't spam.
      // If this keeps happening after updating the key in Railway:
      //   1. Generate a fresh key on csfloat.com → Developer → API Keys
      //   2. Update CSFLOAT_API_KEY in Railway → Variables
      //   3. Redeploy — do NOT regenerate again before the deploy finishes
      csfloatCooldownUntil = Date.now() + 60 * 60 * 1000
      const k = apiKey
      console.error(`[CSFloat] 403 — key ${k.slice(0, 4)}…${k.slice(-4)} rejected. Pausing 1 h. Update CSFLOAT_API_KEY in Railway and redeploy.`)
    } else if (status === 429) {
      csfloatConsec429++
      if (csfloatConsec429 >= CSFLOAT_TRIP_COUNT) {
        csfloatCooldownUntil = Date.now() + CSFLOAT_COOLDOWN_MS
        console.warn(`[CSFloat] Rate-limited ${csfloatConsec429}× — pausing 5 min`)
        csfloatConsec429 = 0
      } else {
        console.warn(`[CSFloat] 429 for "${name}" (${csfloatConsec429}/${CSFLOAT_TRIP_COUNT})`)
      }
    } else {
      console.warn(`[CSFloat] Error for "${name}": HTTP ${status ?? err?.message}`)
    }
    return null
  }
}

// ─── CSGOTrader bulk DB (fallback) ────────────────────────────────────────────

// Primary bulk URL — if it fails we fall back to the GitHub mirror
const BULK_URLS = [
  'https://prices.csgotrader.app/latest/prices_v6.json',
  'https://raw.githubusercontent.com/somespecialist/csgo-prices/master/prices.json', // mirror placeholder
]
const BULK_CACHE_TTL = 60 * 60 * 1000

let bulkPrices:   Map<string, number> | null = null
let bulkFetchedAt = 0
let bulkPromise:   Promise<void> | null = null

async function refreshBulkPrices(): Promise<void> {
  console.log('[CSGOTrader] Fetching bulk price DB from', BULK_URLS[0])
  try {
    const { data, status } = await axios.get<Record<string, any>>(BULK_URLS[0], {
      timeout: 30_000,
      // No Accept-Encoding: gzip — let axios handle it automatically to avoid decode issues
    })
    console.log(`[CSGOTrader] HTTP ${status}, keys in response: ${Object.keys(data ?? {}).length}`)

    const map = new Map<string, number>()
    for (const [name, val] of Object.entries(data)) {
      const steam = val?.steam
      const price: number | undefined =
        steam?.last_7d ?? steam?.last_24h ?? steam?.last_30d ?? undefined
      if (price && price > 0) map.set(name, price)
    }
    bulkPrices    = map
    bulkFetchedAt = Date.now()
    // Log a sample entry to confirm the name format matches Steam inventory names
    const sample = [...map.entries()].find(([k]) => k.startsWith('AK-47'))
    console.log(`[CSGOTrader] Bulk DB loaded: ${map.size} items. Sample: ${sample ? `"${sample[0]}" → $${sample[1]}` : 'no AK-47 found'}`)
  } catch (err: any) {
    console.error('[CSGOTrader] Bulk DB fetch FAILED:', err?.response?.status ?? err?.message)
    // bulkPrices stays null — every lookup will return null until next retry
  }
}

async function getBulkPrice(name: string): Promise<number | null> {
  if (!bulkPrices || Date.now() - bulkFetchedAt >= BULK_CACHE_TTL) {
    if (!bulkPromise) {
      bulkPromise = refreshBulkPrices().finally(() => { bulkPromise = null })
    }
    await bulkPromise
  }
  if (!bulkPrices) {
    console.warn(`[CSGOTrader] Bulk DB not loaded — no price for "${name}"`)
    return null
  }
  const price = bulkPrices.get(name) ?? null
  if (price === null && name.includes('|')) {
    // Weapon skin not found in bulk DB — log once for debugging
    console.warn(`[CSGOTrader] Miss: "${name}" (DB has ${bulkPrices.size} items)`)
  }
  return price
}

export function warmBulkPriceCache(): void {
  if (!bulkPromise) {
    bulkPromise = refreshBulkPrices().finally(() => { bulkPromise = null })
  }
}

export function scheduleBulkPriceRefresh(): void {
  setInterval(() => { bulkFetchedAt = 0 }, BULK_CACHE_TTL)
}

// ─── Waterfall: CSGOTrader pre-filter → CSFloat (if ≥ threshold) ─────────────
//
// Strategy: CSFloat requires 2 s between calls, so we must minimize how many
// items hit it. The bulk DB resolves instantly (in-memory Map).
//
// Logic per item:
//  1. Check bulk DB. If price < CSFLOAT_MIN_USD → return bulk price immediately.
//     These items will be rejected by tier classification anyway ($5 minimum),
//     so spending a CSFloat slot on them is wasteful.
//  2. If bulk price ≥ CSFLOAT_MIN_USD (or not in bulk DB) → fetch CSFloat for
//     real-time accuracy, then fall back to bulk if CSFloat has no listing.
//
// CSFLOAT_MIN_USD = MIN_VALUE_USD / PRICE_BUFFER = 5 / 0.85 ≈ 5.9
// Using 6.0 as a round safe threshold.

// Items below this bulk price are skipped for CSFloat (they'd be rejected anyway).
// Must be well below MIN_VALUE_USD (5) to avoid cutting off borderline items:
//   bulk $3 → after 15% buffer → $2.55 → always rejected → safe to skip CSFloat
//   bulk $3–$6 zone → still sent to CSFloat for accurate real-time pricing
const CSFLOAT_MIN_USD = 3.0

async function fetchPerItem(name: string): Promise<PriceResult> {
  // Step 1 — bulk DB check (instant, no network call)
  const bulkUSD = await getBulkPrice(name)

  if (bulkUSD !== null && bulkUSD < CSFLOAT_MIN_USD) {
    // Definitely too cheap after the 15% buffer — skip CSFloat entirely
    console.log(`[CSGOTrader] "${name}" → $${bulkUSD.toFixed(2)} (below threshold, CSFloat skipped)`)
    return { lowestUSD: bulkUSD, fetchedAt: Date.now(), failed: false }
  }

  // Step 2 — CSFloat for items that could be worth depositing
  const csfloatUSD = await fetchCSFloat(name)
  if (csfloatUSD !== null) {
    console.log(`[CSFloat] "${name}" → $${csfloatUSD.toFixed(2)}`)
    return { lowestUSD: csfloatUSD, fetchedAt: Date.now(), failed: false }
  }

  // Step 3 — CSFloat had no listing, use bulk as fallback
  if (bulkUSD !== null) {
    console.log(`[CSGOTrader] "${name}" → $${bulkUSD.toFixed(2)} (CSFloat had no listing)`)
    return { lowestUSD: bulkUSD, fetchedAt: Date.now(), failed: false }
  }

  console.warn(`[Pricing] No price found for "${name}"`)
  return { lowestUSD: null, fetchedAt: Date.now(), failed: true }
}

// ─── Public API ───────────────────────────────────────────────────────────────

export async function getMarketPrice(name: string): Promise<PriceResult> {
  const cached = itemCache.get(name)
  if (cached) {
    const ttl = cached.failed ? ITEM_FAIL_TTL : ITEM_CACHE_TTL
    if (Date.now() - cached.fetchedAt < ttl) return cached
  }
  const fresh = await fetchPerItem(name)
  itemCache.set(name, fresh)
  return fresh
}

export async function getMarketPriceBatch(names: string[]): Promise<Map<string, PriceResult>> {
  const result  = new Map<string, PriceResult>()
  const missing: string[] = []

  for (const name of names) {
    const cached = itemCache.get(name)
    if (cached) {
      const ttl = cached.failed ? ITEM_FAIL_TTL : ITEM_CACHE_TTL
      if (Date.now() - cached.fetchedAt < ttl) { result.set(name, cached); continue }
    }
    missing.push(name)
  }

  if (missing.length) {
    const src = process.env.CSFLOAT_API_KEY ? 'CSFloat' : 'CSGOTrader'
    console.log(`[Pricing] ${missing.length} item(s) via ${src}: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''}`)
    for (const name of missing) {
      const r = await fetchPerItem(name)
      itemCache.set(name, r)
      result.set(name, r)
    }
  }

  return result
}

export async function refreshMarketPrice(name: string): Promise<PriceResult> {
  itemCache.delete(name)
  const fresh = await fetchPerItem(name)
  itemCache.set(name, fresh)
  return fresh
}
