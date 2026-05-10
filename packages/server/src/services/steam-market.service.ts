import axios from 'axios'

// ─── Types ───────────────────────────────────────────────────────────────────

export interface PriceResult {
  lowestUSD: number | null
  medianUSD: number | null
  volume:    number | null
  fetchedAt: number
  failed?:   boolean  // true = transient error (network/rate-limit), NOT "genuinely no price"
}

// ─── Per-item cache ───────────────────────────────────────────────────────────

const ITEM_CACHE_TTL = 30 * 60 * 1000  // 30 min — success
const ITEM_FAIL_TTL  =      60 * 1000  // 1 min  — transient failure → retry fast

const itemCache = new Map<string, PriceResult>()

// ─── CSFloat API (primary price source) ──────────────────────────────────────
//
// Endpoint: GET https://csfloat.com/api/v1/listings
//   ?market_hash_name={name}&type=buy_now&sort_by=price&order=asc&limit=5
//
// Auth:   Authorization: <CSFLOAT_API_KEY>   (no "Bearer" prefix)
// Prices: returned in USD cents → divide by 100 for USD.
// Rate:   conservative 600 ms between calls (~1.6 req/s).
//
// Requires CSFLOAT_API_KEY in .env. Without it the service falls straight
// through to the CSGOTrader bulk DB fallback.

const CSFLOAT_BASE        = 'https://csfloat.com/api/v1'
const CSFLOAT_RL_MS       = 2_000  // 0.5 req/s — conservative to avoid 429s
const CSFLOAT_COOLDOWN_MS = 5 * 60 * 1000  // 5 min pause after circuit opens
const CSFLOAT_TRIP_COUNT  = 3              // consecutive 429s before tripping

let csfloatLastReq      = 0
let csfloatConsec429    = 0       // consecutive 429 counter
let csfloatCooldownUntil = 0      // epoch ms — circuit open until this time

async function fetchCSFloat(name: string): Promise<number | null> {
  const apiKey = process.env.CSFLOAT_API_KEY
  if (!apiKey) return null

  // Circuit breaker — skip CSFloat entirely while in cooldown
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

    csfloatConsec429 = 0  // successful call resets the counter

    // { data: [{ price: <cents>, ... }, ...] }
    const listings: any[] = data?.data ?? []
    if (!listings.length) return null

    // Median of available listings — avoids outlier low-ballers skewing the price
    const prices = listings.map((l: any) => l.price as number).sort((a, b) => a - b)
    const mid    = Math.floor(prices.length / 2)
    const median = prices.length % 2 !== 0
      ? prices[mid]
      : (prices[mid - 1] + prices[mid]) / 2

    return median / 100  // cents → USD
  } catch (err: any) {
    const status = err?.response?.status
    if (status === 403) {
      // 403 = API key invalid/revoked. Disable CSFloat for this process run to avoid
      // spamming useless requests. Fix: regenerate key at csfloat.com → Developer and
      // update CSFLOAT_API_KEY in Railway env vars, then redeploy.
      csfloatCooldownUntil = Date.now() + 24 * 60 * 60 * 1000  // silence for 24h
      console.error('[CSFloat] 403 Forbidden — API key is invalid or revoked. CSFloat disabled until restart. Update CSFLOAT_API_KEY env var and redeploy.')
    } else if (status === 429) {
      csfloatConsec429++
      if (csfloatConsec429 >= CSFLOAT_TRIP_COUNT) {
        csfloatCooldownUntil = Date.now() + CSFLOAT_COOLDOWN_MS
        console.warn(`[CSFloat] Rate-limited ${csfloatConsec429}× in a row — pausing CSFloat for 5 min, using CSGOTrader fallback`)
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
// Single ~5 MB JSON with 7-day average Steam Market prices for every CS2 item.
// Used only when CSFloat returns no listing (unlisted / brand-new skin).
// Downloaded once per hour, kept in memory as a Map for O(1) lookups.

const BULK_URL       = 'https://prices.csgotrader.app/latest/prices_v6.json'
const BULK_CACHE_TTL = 60 * 60 * 1000

let bulkPrices:   Map<string, number> | null = null
let bulkFetchedAt = 0
let bulkPromise:   Promise<void> | null = null

async function refreshBulkPrices(): Promise<void> {
  try {
    console.log('[SteamMarket] Refreshing CSGOTrader bulk price DB…')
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
    console.log(`[SteamMarket] CSGOTrader DB loaded: ${map.size} items (fallback ready)`)
  } catch (err: any) {
    console.warn('[SteamMarket] CSGOTrader DB fetch failed:', err?.response?.status ?? err?.message)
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
    bulkFetchedAt = 0   // force next getBulkPrice() call to refresh
  }, BULK_CACHE_TTL)
}

// ─── Steam priceoverview (last resort) ───────────────────────────────────────

const STEAM_RL_MS = 800
const MAX_RETRIES = 2
const RETRY_DELAY = 1_500
let steamLastReq  = 0

function parsePrice(raw: string | undefined): number | null {
  if (!raw) return null
  const num = parseFloat(raw.replace(/[^0-9.,]/g, '').replace(/,/g, ''))
  return isNaN(num) || num <= 0 ? null : num
}

async function fetchSteamPerItem(name: string, attempt = 0): Promise<PriceResult> {
  const wait = Math.max(0, steamLastReq + STEAM_RL_MS - Date.now())
  if (wait > 0) await new Promise(r => setTimeout(r, wait))
  steamLastReq = Date.now()

  try {
    const { data } = await axios.get('https://steamcommunity.com/market/priceoverview/', {
      params: { appid: 730, currency: 1, market_hash_name: name },
      timeout: 12_000,
    })
    if (!data?.success) {
      return { lowestUSD: null, medianUSD: null, volume: null, fetchedAt: Date.now(), failed: false }
    }
    return {
      lowestUSD: parsePrice(data.lowest_price),
      medianUSD: parsePrice(data.median_price),
      volume:    data.volume ? parseInt(String(data.volume).replace(/,/g, '')) || 0 : 0,
      fetchedAt: Date.now(),
      failed:    false,
    }
  } catch (err: any) {
    const status = err?.response?.status
    console.warn(`[SteamMarket] priceoverview failed for "${name}" (attempt ${attempt + 1}): HTTP ${status ?? err?.message}`)
    if ((status === 429 || status === 403) && attempt < MAX_RETRIES) {
      await new Promise(r => setTimeout(r, RETRY_DELAY * (attempt + 1)))
      return fetchSteamPerItem(name, attempt + 1)
    }
    return { lowestUSD: null, medianUSD: null, volume: null, fetchedAt: Date.now(), failed: true }
  }
}

// ─── Waterfall: CSFloat → CSGOTrader bulk → Steam priceoverview ───────────────

async function fetchPerItem(name: string): Promise<PriceResult> {
  // 1. CSFloat (real-time lowest ask from the marketplace)
  const csfloatUSD = await fetchCSFloat(name)
  if (csfloatUSD !== null) {
    console.log(`[CSFloat] "${name}" → $${csfloatUSD.toFixed(2)}`)
    return { lowestUSD: csfloatUSD, medianUSD: null, volume: null, fetchedAt: Date.now(), failed: false }
  }

  // 2. CSGOTrader 7-day average (item might simply have no current CSFloat listing)
  const bulkUSD = await getBulkPrice(name)
  if (bulkUSD !== null) {
    console.log(`[CSGOTrader] "${name}" → $${bulkUSD.toFixed(2)} (CSFloat had no listing)`)
    return { lowestUSD: bulkUSD, medianUSD: null, volume: null, fetchedAt: Date.now(), failed: false }
  }

  // 3. Steam Market priceoverview (last resort)
  console.log(`[SteamMarket] "${name}" → falling back to priceoverview`)
  return fetchSteamPerItem(name)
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
    const src = process.env.CSFLOAT_API_KEY ? 'CSFloat' : 'CSGOTrader/Steam'
    console.log(`[SteamMarket] Fetching ${missing.length} item(s) via ${src}: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''}`)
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
