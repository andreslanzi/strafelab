import axios from 'axios'

// Steam Community Market price overview endpoint.
// Currency codes: 1 = USD, 34 = ARS, 5 = RUB, etc.
// Returns: { success: bool, lowest_price: "$1.23", median_price: "$1.20", volume: "42" }
//
// NOTE: this endpoint is rate-limited fairly aggressively (~20 req/min from one IP).
// We serialize requests with a 200ms delay and cache aggressively (30 min) to avoid
// rate-limiting when many users load their inventories simultaneously.

interface PriceResult {
  lowestUSD: number | null
  medianUSD: number | null
  volume: number | null
  fetchedAt: number
  failed?: boolean // true when the fetch failed (rate-limit, network) — cache with short TTL
}

const CACHE = new Map<string, PriceResult>()
const CACHE_TTL_MS       = 30 * 60 * 1000  // 30 min for successful fetches
const CACHE_FAIL_TTL_MS  =      60 * 1000  // 1 min for failed/rate-limited fetches (so retry is fast)
const RATE_LIMIT_MS = 500 // ~2 req/s — safer for burst inventory loads
const MAX_RETRIES = 3
const RETRY_DELAY_MS = 1_500

let lastRequestAt = 0

/**
 * Parse a Steam price string like "$1,299.99", "1 299,99 €", etc. into a float USD number.
 * Strategy: strip everything that isn't a digit, period, or comma; then remove all commas
 * (they're always thousands separators in USD responses), then parseFloat.
 */
function parsePrice(raw: string | undefined): number | null {
  if (!raw) return null
  // Keep only digits, dots and commas; then remove all commas (thousands sep in USD)
  const cleaned = raw.replace(/[^0-9.,]/g, '').replace(/,/g, '')
  const num = parseFloat(cleaned)
  return isNaN(num) ? null : num
}

async function fetchSteamMarketPrice(marketHashName: string, attempt = 0): Promise<PriceResult> {
  // Throttle to avoid bans
  const now = Date.now()
  const wait = Math.max(0, lastRequestAt + RATE_LIMIT_MS - now)
  if (wait > 0) await new Promise(r => setTimeout(r, wait))
  lastRequestAt = Date.now()

  try {
    const { data } = await axios.get('https://steamcommunity.com/market/priceoverview/', {
      params: {
        appid: 730,
        currency: 1, // USD
        market_hash_name: marketHashName,
      },
      timeout: 12_000,
    })

    if (!data?.success) {
      // Steam sometimes returns success:false for items with no listings (truly no price)
      // Cache as a real "no price" result (full TTL) so we don't hammer it
      return { lowestUSD: null, medianUSD: null, volume: null, fetchedAt: Date.now(), failed: false }
    }

    return {
      lowestUSD: parsePrice(data.lowest_price),
      medianUSD: parsePrice(data.median_price),
      volume: data.volume ? parseInt(String(data.volume).replace(/,/g, '')) || 0 : 0,
      fetchedAt: Date.now(),
      failed: false,
    }
  } catch (err: any) {
    const status = err?.response?.status
    console.warn(`[SteamMarket] fetch failed for "${marketHashName}" (attempt ${attempt + 1}): HTTP ${status ?? err?.message}`)

    // 429 / 403 = rate limited → retry after a longer pause
    if ((status === 429 || status === 403) && attempt < MAX_RETRIES) {
      await new Promise(r => setTimeout(r, RETRY_DELAY_MS * (attempt + 1)))
      return fetchSteamMarketPrice(marketHashName, attempt + 1)
    }

    // Return a "failed" result — cached with short TTL so next inventory load retries
    return { lowestUSD: null, medianUSD: null, volume: null, fetchedAt: Date.now(), failed: true }
  }
}

export async function getMarketPrice(marketHashName: string): Promise<PriceResult> {
  const cached = CACHE.get(marketHashName)
  if (cached) {
    const ttl = cached.failed ? CACHE_FAIL_TTL_MS : CACHE_TTL_MS
    if (Date.now() - cached.fetchedAt < ttl) return cached
  }
  const fresh = await fetchSteamMarketPrice(marketHashName)
  CACHE.set(marketHashName, fresh)
  return fresh
}

/** Force-refresh a single price, bypassing cache. Used by admin when re-validating before accepting trade. */
export async function refreshMarketPrice(marketHashName: string): Promise<PriceResult> {
  CACHE.delete(marketHashName)
  return getMarketPrice(marketHashName)
}

export async function getMarketPriceBatch(names: string[]): Promise<Map<string, PriceResult>> {
  const result = new Map<string, PriceResult>()
  // Sequential due to rate limit. For ~20 items this takes ~4s if all uncached, ~instant if cached.
  for (const name of names) {
    result.set(name, await getMarketPrice(name))
  }
  return result
}
