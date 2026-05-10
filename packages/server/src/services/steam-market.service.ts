import axios from 'axios'

// ─── Types ───────────────────────────────────────────────────────────────────

export interface PriceResult {
  lowestUSD: number | null
  medianUSD: number | null
  volume:    number | null
  fetchedAt: number
  failed?:   boolean  // true = transient error (rate-limit/network), not "genuinely no price"
}

// ─── Bulk price cache (ISteamEconomy/GetAssetPrices) ─────────────────────────
//
// ONE request returns all CS2 tradeable items with their USD prices.
// Prices are in cents in the API response (e.g. "599" = $5.99).
// Cached for 30 min; individual item lookups become instant Map gets.

const BULK_CACHE_TTL_MS  = 30 * 60 * 1000
const ITEM_CACHE_TTL_MS  = 30 * 60 * 1000  // per-item fallback (successful)
const ITEM_FAIL_TTL_MS   =       60 * 1000  // per-item fallback (failed) — retry fast

let bulkPrices:   Map<string, number> | null = null
let bulkFetchedAt = 0
let bulkPromise:   Promise<void> | null = null

// Per-item fallback cache for items missing from bulk data (very new skins, etc.)
const itemCache = new Map<string, PriceResult>()

// ─── Bulk fetch ───────────────────────────────────────────────────────────────

async function refreshBulkPrices(): Promise<void> {
  const key = process.env.STEAM_API_KEY
  if (!key) {
    console.warn('[SteamMarket] STEAM_API_KEY not set — bulk prices unavailable, falling back to per-item')
    return
  }

  try {
    console.log('[SteamMarket] Fetching bulk CS2 prices via GetAssetPrices…')
    const { data } = await axios.get('https://api.steampowered.com/ISteamEconomy/GetAssetPrices/v1/', {
      params: { appid: 730, currency: 1, key },
      timeout: 30_000,
    })

    if (!data?.result?.success) {
      console.warn('[SteamMarket] GetAssetPrices returned success:false')
      return
    }

    const map = new Map<string, number>()
    for (const asset of data.result.assets ?? []) {
      const name     = asset.name as string | undefined
      const usdCents = asset.prices?.USD as string | undefined
      if (name && usdCents) {
        const price = parseInt(usdCents, 10) / 100
        if (price > 0) map.set(name, price)
      }
    }

    bulkPrices   = map
    bulkFetchedAt = Date.now()
    console.log(`[SteamMarket] Bulk cache loaded: ${map.size} CS2 items`)
  } catch (err: any) {
    console.warn('[SteamMarket] Bulk price fetch failed:', err?.response?.status ?? err?.message)
    // Don't clear existing cache — keep stale data if available
  }
}

/** Get (or refresh) the bulk price map. Deduplicates concurrent refreshes. */
async function getBulkPrices(): Promise<Map<string, number>> {
  if (bulkPrices && Date.now() - bulkFetchedAt < BULK_CACHE_TTL_MS) {
    return bulkPrices
  }
  // Deduplicate concurrent refreshes
  if (!bulkPromise) {
    bulkPromise = refreshBulkPrices().finally(() => { bulkPromise = null })
  }
  await bulkPromise
  return bulkPrices ?? new Map()
}

/** Pre-warm the bulk cache at server startup. Fire-and-forget. */
export function warmBulkPriceCache(): void {
  getBulkPrices().catch(() => {})
}

/** Schedule automatic re-fetch every 30 min. */
export function scheduleBulkPriceRefresh(): void {
  setInterval(() => {
    bulkFetchedAt = 0  // force refresh on next access
    getBulkPrices().catch(() => {})
  }, BULK_CACHE_TTL_MS)
}

// ─── Per-item fallback (priceoverview) ───────────────────────────────────────
//
// Used for items not in the bulk data (e.g. very new skins not yet in GetAssetPrices).
// Rate-limited: ~1 req/s sustained.

const RATE_LIMIT_MS = 600
const MAX_RETRIES   = 2
const RETRY_DELAY   = 1_500

let lastReqAt = 0

function parsePrice(raw: string | undefined): number | null {
  if (!raw) return null
  const cleaned = raw.replace(/[^0-9.,]/g, '').replace(/,/g, '')
  const num = parseFloat(cleaned)
  return isNaN(num) || num <= 0 ? null : num
}

async function fetchPerItem(name: string, attempt = 0): Promise<PriceResult> {
  const now  = Date.now()
  const wait = Math.max(0, lastReqAt + RATE_LIMIT_MS - now)
  if (wait > 0) await new Promise(r => setTimeout(r, wait))
  lastReqAt = Date.now()

  try {
    const { data } = await axios.get('https://steamcommunity.com/market/priceoverview/', {
      params: { appid: 730, currency: 1, market_hash_name: name },
      timeout: 12_000,
    })

    if (!data?.success) {
      // success:false = no listings (truly no price) — cache with full TTL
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
    console.warn(`[SteamMarket] per-item fetch failed for "${name}" (attempt ${attempt + 1}): HTTP ${status ?? err?.message}`)

    if ((status === 429 || status === 403) && attempt < MAX_RETRIES) {
      await new Promise(r => setTimeout(r, RETRY_DELAY * (attempt + 1)))
      return fetchPerItem(name, attempt + 1)
    }

    return { lowestUSD: null, medianUSD: null, volume: null, fetchedAt: Date.now(), failed: true }
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Get price for a single item.
 * Checks bulk cache first (instant), falls back to per-item priceoverview.
 */
export async function getMarketPrice(name: string): Promise<PriceResult> {
  const bulk = await getBulkPrices()
  if (bulk.has(name)) {
    return { lowestUSD: bulk.get(name)!, medianUSD: null, volume: null, fetchedAt: bulkFetchedAt, failed: false }
  }

  // Not in bulk — check per-item cache
  const cached = itemCache.get(name)
  if (cached) {
    const ttl = cached.failed ? ITEM_FAIL_TTL_MS : ITEM_CACHE_TTL_MS
    if (Date.now() - cached.fetchedAt < ttl) return cached
  }

  const fresh = await fetchPerItem(name)
  itemCache.set(name, fresh)
  return fresh
}

/**
 * Batch price lookup — vastly faster than before:
 * • Items found in bulk cache: instant (0 HTTP calls)
 * • Items missing from bulk: sequential per-item calls (rare — only very new skins)
 */
export async function getMarketPriceBatch(names: string[]): Promise<Map<string, PriceResult>> {
  const result  = new Map<string, PriceResult>()
  const bulk    = await getBulkPrices()
  const missing: string[] = []

  for (const name of names) {
    if (bulk.has(name)) {
      result.set(name, { lowestUSD: bulk.get(name)!, medianUSD: null, volume: null, fetchedAt: bulkFetchedAt, failed: false })
    } else {
      // Check per-item cache before queuing a network request
      const cached = itemCache.get(name)
      if (cached) {
        const ttl = cached.failed ? ITEM_FAIL_TTL_MS : ITEM_CACHE_TTL_MS
        if (Date.now() - cached.fetchedAt < ttl) { result.set(name, cached); continue }
      }
      missing.push(name)
    }
  }

  if (missing.length) {
    console.log(`[SteamMarket] Bulk miss for ${missing.length} items — falling back to per-item: ${missing.join(', ')}`)
    for (const name of missing) {
      const r = await fetchPerItem(name)
      itemCache.set(name, r)
      result.set(name, r)
    }
  }

  return result
}

/** Force-refresh a single price, bypassing all caches. Used by admin re-validation. */
export async function refreshMarketPrice(name: string): Promise<PriceResult> {
  itemCache.delete(name)
  // Also check bulk (may have stale data for this item)
  const fresh = await fetchPerItem(name)
  itemCache.set(name, fresh)
  return fresh
}
