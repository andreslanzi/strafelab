import axios from 'axios'

// USD → ARS exchange rate via dolarapi.com (free, no auth, public).
// Cached 1h. Falls back to a sane default if API fails.

const FALLBACK_RATE = 1000 // ARS per USD (sensible fallback if API is down)
const CACHE_TTL_MS = 60 * 60 * 1000

let cached: { rate: number; fetchedAt: number } | null = null

export async function getUSDtoARS(): Promise<number> {
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.rate
  }

  try {
    // Endpoint returns: { compra: 1100, venta: 1150, fechaActualizacion: "..." }
    // We use `venta` (selling rate, what user effectively pays for USD)
    const { data } = await axios.get('https://dolarapi.com/v1/dolares/oficial', { timeout: 8_000 })
    const venta = Number(data?.venta)
    if (!isFinite(venta) || venta <= 0) throw new Error('invalid response')
    cached = { rate: venta, fetchedAt: Date.now() }
    console.log(`[ExchangeRate] USD→ARS = ${venta} (oficial)`)
    return venta
  } catch (err: any) {
    console.error('[ExchangeRate] error fetching from dolarapi:', err?.message)
    if (cached) return cached.rate // stale cache is better than fallback
    return FALLBACK_RATE
  }
}
