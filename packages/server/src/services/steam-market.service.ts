import axios from 'axios'

// ─── Types ───────────────────────────────────────────────────────────────────

export interface PriceResult {
  lowestUSD: number | null
  fetchedAt: number
  failed?:   boolean  // true = transient error, NOT "genuinely no price"
  source?:   'csfloat' | 'csgotrader'
}

// ─── Per-item cache ───────────────────────────────────────────────────────────

const ITEM_CACHE_TTL = 30 * 60 * 1000  // 30 min — success
const ITEM_FAIL_TTL  =      60 * 1000  // 1 min  — failure → retry fast

const itemCache = new Map<string, PriceResult>()

// ─── CSFloat API (primary price source) ──────────────────────────────────────
//
// Endpoint: GET https://csfloat.com/api/v1/listings
//   ?market_hash_name={name}&type=buy_now&sort_by=lowest_price&limit=5
//
// Auth:   Authorization: <CSFLOAT_API_KEY>   (no "Bearer" prefix)
// Prices: returned in USD cents → divide by 100 for USD.
// Rate:   2 s between calls (0.5 req/s) — conservative to avoid 429s.
//
// Requires CSFLOAT_API_KEY in Railway env vars.
// Without it every request falls straight through to the CSGOTrader fallback.

const CSFLOAT_BASE        = 'https://csfloat.com/api/v1'
const CSFLOAT_RL_MS       = 2_000               // 0.5 req/s
const CSFLOAT_COOLDOWN_MS = 5 * 60 * 1000       // 5 min after 3× 429s
const CSFLOAT_TRIP_COUNT  = 3

let csfloatLastReq       = 0
let csfloatConsec429     = 0
let csfloatCooldownUntil = 0

// Log key status at startup so it's visible in Railway logs.
const _startupKey = process.env.CSFLOAT_API_KEY
if (!_startupKey) {
  console.warn('[CSFloat] CSFLOAT_API_KEY is not set — all prices will use CSGOTrader fallback. Add the key in Railway → Variables.')
} else {
  console.log(`[CSFloat] API key loaded: ${_startupKey.slice(0, 6)}… (${_startupKey.length} chars)`)
}

async function fetchCSFloat(name: string): Promise<number | null> {
  const apiKey = process.env.CSFLOAT_API_KEY
  if (!apiKey) return null

  // Circuit breaker
  if (Date.now() < csfloatCooldownUntil) return null

  const wait = Math.max(0, csfloatLastReq + CSFLOAT_RL_MS - Date.now())
  if (wait > 0) await new Promise(r => setTimeout(r, wait))
  csfloatLastReq = Date.now()

  try {
    const { data } = await axios.get(`${CSFLOAT_BASE}/listings`, {
      headers: { Authorization: apiKey },
      params: {
        market_hash_name: name,
        type:    'buy_now',
        sort_by: 'lowest_price',
        limit:   5,
      },
      timeout: 10_000,
    })

    csfloatConsec429 = 0

    const listings: any[] = data?.data ?? []
    if (!listings.length) return null

    // Median of top-5 listings — avoids outlier low-ballers skewing the price
    const prices = listings.map((l: any) => l.price as number).sort((a, b) => a - b)
    const mid    = Math.floor(prices.length / 2)
    const median = prices.length % 2 !== 0
      ? prices[mid]
      : (prices[mid - 1] + prices[mid]) / 2

    return median / 100  // cents → USD

  } catch (err: any) {
    const status = err?.response?.status
    if (status === 403) {
      // Key invalid or revoked — silence CSFloat for 24 h to avoid spam.
      // Fix: regenerate key at csfloat.com → Developer → API Keys,
      //      update CSFLOAT_API_KEY in Railway → Variables, redeploy.
      csfloatCooldownUntil = Date.now() + 24 * 60 * 60 * 1000
      console.error('[CSFloat] 403 Forbidden — API key invalid/revoked. CSFloat disabled until next deploy. Regenerate the key and update CSFLOAT_API_KEY in Railway.')
    } else if (status === 429) {
      csfloatConsec429++
      if (csfloatConsec429 >= CSFLOAT_TRIP_COUNT) {
        csfloatCooldownUntil = Date.now() + CSFLOAT_COOLDOWN_MS
        console.warn(`[CSFloat] Rate-limited ${csfloatConsec429}× in a row — pausing 5 min, falling back to CSGOTrader`)
        csfloatConsec429 = 0
      } else {
        console.warn(`[CSFloat] 429 for "${name}" (${csfloatConsec429}/${CSFLOAT_TRIP_COUNT} before cooldown)`)
      }
    } else {
      console.warn(`[CSFloat] fetch failed for "${name}": HTTP ${status ?? err?.message}`)
    }
    return null
  }
}

// ─── CSGOTrader bulk DB (fallback) ────────────────────────────────────────────
//
// Single ~5 MB JSON with 7-day average prices for every CS2 item.
// Used when CSFloat returns no listing (item unlisted on CSFloat marketplace).
// Fetched once on startup and refreshed every hour.

const BULK_URL       = 'https://prices.csgotrader.app/latest/prices_v6.json'
const BULK_CACHE_TTL = 60 * 60 * 1000

let bulkPrices:   Map<string, number> | null = null
let bulkFetchedAt = 0
let bulkPromise:   Promise<void> | null = null

async function refreshBulkPrices(): Promise<void> {
  try {
    console.log('[CSGOTrader] Refreshing bulk price DB…')
    const { data } = await axios.get<Record<string, any>>(BULK_URL, {
      timeout: 30_000,
      headers: { 'Accept-Encoding': 'gzip' },
    })
    const map = new Map<string, number>()
    for (const [name, val] of Object.entries(data)) {
      const steam = val?.steam
      const price: number | undefined =
        steam?.last_7d ?? steam?.last_24h ?? steam?.last_30d ?? undefined
      if (price && price > 0) map.set(name, price)
    }
    bulkPrices    = map
    bulkFetchedAt = Date.now()
    console.log(`[CSGOTrader] Bulk DB loaded: ${map.size} items`)
  } catch (err: any) {
    console.warn('[CSGOTrader] Bulk DB fetch failed:', err?.response?.status ?? err?.message)
  }
}

async function getBulkPrice(name: string): Promise<number | null> {
  if (!bulkPrices || Date.now() - bulkFetchedAt >= BULK_CACHE_TTL) {
    if (!bulkPromise) {
      bulkPromise = refreshBulkPrices().finally(() => { bulkPromise = null })
    }
    await bulkPromise
  }
  return bulkPrices?.get(name) ?? null
}

export function warmBulkPriceCache(): void {
  if (!bulkPromise) {
    bulkPromise = refreshBulkPrices().finally(() => { bulkPromise = null })
  }
}

export function scheduleBulkPriceRefresh(): void {
  setInterval(() => {
    bulkFetchedAt = 0  // force next getBulkPrice() call to refresh
  }, BULK_CACHE_TTL)
}

// ─── Waterfall: CSFloat → CSGOTrader bulk ─────────────────────────────────────

async function fetchPerItem(name: string): Promise<PriceResult> {
  // 1. CSFloat — real-time listings (primary)
  const csfloatUSD = await fetchCSFloat(name)
  if (csfloatUSD !== null) {
    console.log(`[CSFloat] "${name}" → $${csfloatUSD.toFixed(2)}`)
    return { lowestUSD: csfloatUSD, fetchedAt: Date.now(), failed: false, source: 'csfloat' }
  }

  // 2. CSGOTrader 7-day average — fallback when CSFloat has no active listing
  const bulkUSD = await getBulkPrice(name)
  if (bulkUSD !== null) {
    console.log(`[CSGOTrader] "${name}" → $${bulkUSD.toFixed(2)}`)
    return { lowestUSD: bulkUSD, fetchedAt: Date.now(), failed: false, source: 'csgotrader' }
  }

  // No price found from any source
  console.warn(`[Pricing] No price found for "${name}" from CSFloat or CSGOTrader`)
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
    console.log(`[Pricing] Fetching ${missing.length} item(s) via ${src}: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''}`)
    for (const name of missing) {
      const r = await fetchPerItem(name)
      itemCache.set(name, r)
      result.set(name, r)
    }
  }

  return result
}

/** Force-refresh a single price (used by admin before accepting trade). */
export async function refreshMarketPrice(name: string): Promise<PriceResult> {
  itemCache.delete(name)
  const fresh = await fetchPerItem(name)
  itemCache.set(name, fresh)
  return fresh
}
