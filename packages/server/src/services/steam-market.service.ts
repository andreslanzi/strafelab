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
}

const CACHE = new Map<string, PriceResult>()
const CACHE_TTL_MS = 30 * 60 * 1000 // 30 min
const RATE_LIMIT_MS = 220

let lastRequestAt = 0

function parsePrice(raw: string | undefined): number | null {
  if (!raw) return null
  // Strip currency symbol, commas, etc.
  const cleaned = raw.replace(/[^0-9.,]/g, '').replace(',', '.')
  const num = parseFloat(cleaned)
  return isNaN(num) ? null : num
}

async function fetchSteamMarketPrice(marketHashName: string): Promise<PriceResult> {
  // Throttle to avoid bans
  const now = Date.now()
  const wait = Math.max(0, lastRequestAt + RATE_LIMIT_MS - now)
  if (wait > 0) await new Promise(r => setTimeout(r, wait))
  lastRequestAt = Date.now()

  try {
    const { data } = await axios.get('https://steamcommunity.com/market/priceoverview/', {
      params: {
        appid: 730, // CS2/CS:GO
        currency: 1, // USD
        market_hash_name: marketHashName,
      },
      timeout: 10_000,
    })

    if (!data?.success) {
      return { lowestUSD: null, medianUSD: null, volume: null, fetchedAt: Date.now() }
    }

    return {
      lowestUSD: parsePrice(data.lowest_price),
      medianUSD: parsePrice(data.median_price),
      volume: data.volume ? parseInt(String(data.volume).replace(/,/g, '')) || 0 : 0,
      fetchedAt: Date.now(),
    }
  } catch (err: any) {
    console.error(`[SteamMarket] error for "${marketHashName}":`, err?.response?.status ?? err?.message)
    return { lowestUSD: null, medianUSD: null, volume: null, fetchedAt: Date.now() }
  }
}

export async function getMarketPrice(marketHashName: string): Promise<PriceResult> {
  const cached = CACHE.get(marketHashName)
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached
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
