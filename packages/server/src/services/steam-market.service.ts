import axios from 'axios'

// ─── Types ───────────────────────────────────────────────────────────────────

export interface PriceResult {
  lowestUSD: number | null
  fetchedAt: number
  failed?:   boolean  // true = transient error, NOT "genuinely no price"
}

// ─── Per-item cache ───────────────────────────────────────────────────────────

const ITEM_CACHE_TTL = 30 * 60 * 1000  // 30 min — success
const ITEM_FAIL_TTL  =      60 * 1000  // 1 min  — failure → retry fast

const itemCache = new Map<string, PriceResult>()

// ─── CSGOTrader bulk DB (sole price source) ───────────────────────────────────
//
// Single ~5 MB JSON with 7-day average Steam Market prices for every CS2 item.
// Downloaded once on startup and refreshed every hour.
// URL: https://prices.csgotrader.app/latest/prices_v6.json
//
// Note: CSFloat API blocks cloud-provider IPs (Railway, AWS, etc.) so it cannot
// be used server-side. CSGOTrader 7-day averages are stable and sufficient for
// skin deposit pricing.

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

// ─── Fetch ────────────────────────────────────────────────────────────────────

async function fetchPerItem(name: string): Promise<PriceResult> {
  const price = await getBulkPrice(name)
  if (price !== null) {
    console.log(`[CSGOTrader] "${name}" → $${price.toFixed(2)}`)
    return { lowestUSD: price, fetchedAt: Date.now(), failed: false }
  }
  console.warn(`[CSGOTrader] No price found for "${name}"`)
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
    console.log(`[CSGOTrader] Fetching ${missing.length} item(s): ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''}`)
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
