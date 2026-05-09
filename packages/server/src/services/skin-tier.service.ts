// Tier classification for CS2 items.
// We pay user a percentage of Steam Market lowest_price based on liquidity tier.
// Lower margin to user = higher margin to platform.
//
// Tiers:
//   S (78% return): knives, gloves, or any item ≥ $50 (most liquid, blue-chip)
//   A (72% return): popular weapon families (AK/AWP/M4/USP/Glock/Deagle) priced $5–$50
//   B (65% return): other weapon skins > $5
//   REJECT: < $5, music kits, capsules, charms, agents, viewer pass, graffiti, souvenir packs, sticker capsules

export type SkinTier = 'S' | 'A' | 'B'
export type Classification =
  | { accept: true; tier: SkinTier; marginPct: number }
  | { accept: false; rejectReason: string }

export const MIN_VALUE_USD = 5
export const MAX_VALUE_USD = 200

const POPULAR_WEAPONS_RE = /^(AK-47|AWP|M4A4|M4A1-S|USP-S|Glock-18|Desert Eagle)\b/i

const REJECT_TYPE_KEYWORDS = [
  // Items that aren't standard weapon skins
  'Music Kit',
  'Sticker',          // all stickers (plain + capsules) — format "Sticker | Name"
  'Capsule',          // sticker capsules, autograph capsules, etc.
  'Capsule Card',
  'Graffiti',         // "Sealed Graffiti | ...", "Graffiti | ..."
  'Graffiti Box',
  'Charm',            // CS2 charms — illiquid
  'Agent',            // agents have volatile pricing and are illiquid
  'Pass',             // viewer passes
  'Pin',              // collectible pins
  'Gift',             // souvenir gift packages
  'Patch',            // patch items
]

const REJECT_TYPE_REGEX = new RegExp(REJECT_TYPE_KEYWORDS.map(k => `\\b${k}\\b`).join('|'), 'i')

function isKnife(marketHashName: string): boolean {
  return marketHashName.startsWith('★') && !marketHashName.includes('★ Sport Gloves') && !marketHashName.includes('★ Driver Gloves')
}

function isGloves(marketHashName: string): boolean {
  // Gloves names start with "★" + glove type
  return /^★ (Sport Gloves|Driver Gloves|Specialist Gloves|Bloodhound Gloves|Hand Wraps|Hydra Gloves|Moto Gloves|Broken Fang Gloves)/.test(marketHashName)
}

function isPopularWeapon(marketHashName: string): boolean {
  return POPULAR_WEAPONS_RE.test(marketHashName)
}

export function classifyItem(marketHashName: string, priceUSD: number | null): Classification {
  // No price = no liquidity → reject
  if (priceUSD == null || priceUSD <= 0) {
    return { accept: false, rejectReason: 'Sin precio en Steam Market' }
  }

  // Min value
  if (priceUSD < MIN_VALUE_USD) {
    return { accept: false, rejectReason: `Valor mínimo ${MIN_VALUE_USD} USD (este item: ${priceUSD.toFixed(2)} USD)` }
  }

  // Max value cap — items over $200 exceed our risk threshold for manual liquidation
  if (priceUSD > MAX_VALUE_USD) {
    return { accept: false, rejectReason: `Valor máximo ${MAX_VALUE_USD} USD por item (este item: $${priceUSD.toFixed(2)} USD)` }
  }

  // Reject by name patterns (music kits, capsules, etc)
  if (REJECT_TYPE_REGEX.test(marketHashName)) {
    return { accept: false, rejectReason: 'Tipo de item no aceptado' }
  }

  // Knives & gloves → tier S
  if (isKnife(marketHashName) || isGloves(marketHashName)) {
    return { accept: true, tier: 'S', marginPct: 78 }
  }

  // Anything ≥ $50 → tier S regardless of weapon family
  if (priceUSD >= 50) {
    return { accept: true, tier: 'S', marginPct: 78 }
  }

  // Popular weapons in $5-$50 → tier A
  if (isPopularWeapon(marketHashName)) {
    return { accept: true, tier: 'A', marginPct: 72 }
  }

  // Other weapon skins > $5 → tier B
  // We do a soft check that it looks like a weapon skin (contains | and parens for exterior)
  if (marketHashName.includes('|')) {
    return { accept: true, tier: 'B', marginPct: 65 }
  }

  return { accept: false, rejectReason: 'Tipo de item no aceptado' }
}

/** Compute coins offered for a single item. Conversion: USD → ARS → coins (1 coin = 1 ARS). */
export function computeCoinsOffer(priceUSD: number, marginPct: number, exchangeRateUSDtoARS: number): number {
  const ars = priceUSD * exchangeRateUSDtoARS * (marginPct / 100)
  return Math.floor(ars)
}

/**
 * Fast name-only pre-check — returns true if we can reject this item WITHOUT fetching
 * a price from Steam Market. Used to skip unnecessary API calls for cases, graffiti, etc.
 *
 * Items that pass this check still need a price lookup (to enforce min/max value).
 * Items that fail (return true) are definitely rejected regardless of price.
 */
export function isRejectedByName(marketHashName: string): boolean {
  // Reject by type keywords (music kits, capsules, graffiti, agents, etc.)
  if (REJECT_TYPE_REGEX.test(marketHashName)) return true
  // Must be a knife (★), glove (★), or weapon skin (contains '|' separator like "AK-47 | Redline")
  // Anything else (cases, patches, plain items) is rejected
  if (!isKnife(marketHashName) && !isGloves(marketHashName) && !marketHashName.includes('|')) return true
  return false
}
