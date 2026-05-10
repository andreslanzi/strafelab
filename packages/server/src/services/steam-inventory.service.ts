import axios from 'axios'

// Steam Community public inventory endpoint:
// GET https://steamcommunity.com/inventory/{steamId}/730/2?l=english&count=2000
// Returns: { assets: [{ assetid, classid, instanceid, ... }], descriptions: [{ classid, instanceid, market_hash_name, icon_url, tradable, marketable, type, tags }] }
//
// Requires the user's Steam profile + inventory to be PUBLIC. If private, returns 403.

const STEAM_INVENTORY_URL = 'https://steamcommunity.com/inventory'
const CS2_APP_ID = 730
const INVENTORY_CONTEXT = 2

export interface SteamInventoryItem {
  assetId: string
  classId: string
  marketHashName: string
  iconUrl: string  // partial URL — needs prefix
  tradable: boolean
  marketable: boolean
  type: string     // e.g. "Covert Rifle", "★ Knife"
  exterior: string | null  // "Field-Tested", "Factory New", etc — null for items without exteriors
  tags: { category: string; internalName: string; localizedName: string }[]
}

export class InventoryFetchError extends Error {
  constructor(public readonly code: 'PRIVATE' | 'NOT_FOUND' | 'RATE_LIMITED' | 'NETWORK', message: string) {
    super(message)
    this.name = 'InventoryFetchError'
  }
}

const ICON_BASE = 'https://community.cloudflare.steamstatic.com/economy/image/'

// Short-lived server-side inventory cache per steamId.
// Avoids a second Steam API call when the user submits a deposit shortly after loading inventory.
const INVENTORY_CACHE = new Map<string, { items: SteamInventoryItem[]; fetchedAt: number }>()
const INVENTORY_CACHE_TTL_MS = 3 * 60 * 1000 // 3 minutes

export function getCachedInventory(steamId: string): SteamInventoryItem[] | null {
  const hit = INVENTORY_CACHE.get(steamId)
  if (hit && Date.now() - hit.fetchedAt < INVENTORY_CACHE_TTL_MS) return hit.items
  return null
}

export async function getInventory(steamId: string, bypassCache = false): Promise<SteamInventoryItem[]> {
  if (!bypassCache) {
    const cached = getCachedInventory(steamId)
    if (cached) return cached
  }
  try {
    const url = `${STEAM_INVENTORY_URL}/${steamId}/${CS2_APP_ID}/${INVENTORY_CONTEXT}`
    console.log(`[SteamInventory] Fetching ${url}`)
    const { data } = await axios.get(url, {
      params: { l: 'english', count: 2000 },
      timeout: 15_000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'application/json,text/javascript,*/*;q=0.01',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    })

    console.log(`[SteamInventory] Response — success:${data?.success} assets:${data?.assets?.length ?? 0} descriptions:${data?.descriptions?.length ?? 0}`)

    if (!data || data.success === false) {
      // Steam returns success:false for private inventories AND when rate-limiting
      // server IPs. Log the raw response to distinguish them.
      console.warn(`[SteamInventory] success=false for steamId=${steamId} — raw:`, JSON.stringify(data)?.slice(0, 200))
      throw new InventoryFetchError('PRIVATE', 'Inventario privado o vacío')
    }

    const assets: any[] = data.assets ?? []
    const descriptions: any[] = data.descriptions ?? []

    // Index descriptions by classid_instanceid
    const descMap = new Map<string, any>()
    for (const d of descriptions) {
      descMap.set(`${d.classid}_${d.instanceid}`, d)
    }

    let nonTradable = 0
    const items: SteamInventoryItem[] = []
    for (const a of assets) {
      const desc = descMap.get(`${a.classid}_${a.instanceid}`)
      if (!desc) continue
      if (!desc.market_hash_name) continue
      if (desc.tradable !== 1) { nonTradable++; continue }

      const tags: any[] = desc.tags ?? []
      const exteriorTag = tags.find((t: any) => t.category === 'Exterior')

      items.push({
        assetId: String(a.assetid),
        classId: String(a.classid),
        marketHashName: String(desc.market_hash_name),
        iconUrl: desc.icon_url ? `${ICON_BASE}${desc.icon_url}` : '',
        tradable: true,
        marketable: desc.marketable === 1,
        type: desc.type ?? '',
        exterior: exteriorTag?.localized_tag_name ?? exteriorTag?.name ?? null,
        tags: tags.map((t: any) => ({
          category: t.category,
          internalName: t.internal_name,
          localizedName: t.localized_tag_name ?? t.name,
        })),
      })
    }

    console.log(`[SteamInventory] steamId=${steamId} — ${items.length} tradable items (${nonTradable} skipped: non-tradable/hold)`)
    INVENTORY_CACHE.set(steamId, { items, fetchedAt: Date.now() })
    return items
  } catch (err: any) {
    if (err instanceof InventoryFetchError) throw err
    const status = err?.response?.status
    console.error(`[SteamInventory] HTTP ${status ?? err?.message} for steamId=${steamId}`)
    if (status === 403) throw new InventoryFetchError('PRIVATE', 'Tu inventario de Steam debe ser público')
    if (status === 429) throw new InventoryFetchError('RATE_LIMITED', 'Steam rate-limited — intentá en unos minutos')
    if (status === 404) throw new InventoryFetchError('NOT_FOUND', 'Inventario no encontrado')
    throw new InventoryFetchError('NETWORK', 'Error consultando inventario de Steam')
  }
}
