export interface Sponsor {
  imageUrl: string
  linkUrl: string | null
}

/** Sanitize a sponsors payload into a clean [{ imageUrl, linkUrl }] array (image required, max 30). */
export function parseSponsors(raw: any): Sponsor[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((s: any) => ({
      imageUrl: typeof s?.imageUrl === 'string' ? s.imageUrl.trim() : '',
      linkUrl: typeof s?.linkUrl === 'string' && s.linkUrl.trim() ? s.linkUrl.trim() : null,
    }))
    .filter((s) => s.imageUrl)
    .slice(0, 30)
}
