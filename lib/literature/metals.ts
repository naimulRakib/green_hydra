// Published soil metal measurements (data/literature). Pure: no I/O beyond the bundled JSON.
import raw from '@/data/literature/heavy_metals_bd.json'
import rawLimits from '@/data/literature/limits.json'

export const METALS = ['Cr', 'Pb', 'Cd', 'Ni', 'Cu', 'Zn'] as const
export type Metal = (typeof METALS)[number]

export interface Stat { mean: number; min?: number; max?: number; sd?: number }
export interface Source {
  id: string; authors: string; year: number; title: string; journal: string
  doi: string; url: string; design: string; location_note: string
}
export interface MetalRow {
  source: string; ref: string; site: string; matrix: string; n: number | null
  lat: number | null; lng: number | null; approx_location: boolean; control?: boolean
  values: Partial<Record<Metal, Stat>>
}
export interface MetalDataset { schema: 1; compiled: string; units: string; sources: Source[]; rows: MetalRow[] }
export interface LimitSet { id: string; name: string; cited_in: string; ref: string; values: Partial<Record<Metal, number>> }

/** Throws on anything that could not be traced back to a paper. */
export function parseMetalDataset(input: unknown): MetalDataset {
  const d = input as MetalDataset
  if (!d || d.schema !== 1 || !Array.isArray(d.sources) || !Array.isArray(d.rows)) throw new Error('bad dataset shape')
  const ids = new Set<string>()
  for (const s of d.sources) {
    if (!s.id || !/^10\.\d{4,}\//.test(s.doi) || !s.url?.startsWith('https://')) throw new Error(`source ${s.id}: needs id, DOI and https url`)
    ids.add(s.id)
  }
  for (const r of d.rows) {
    if (!ids.has(r.source)) throw new Error(`row "${r.site}": unknown source ${r.source}`)
    if (!r.ref?.trim()) throw new Error(`row "${r.site}": missing table or section reference`)
    if ((r.lat == null) !== (r.lng == null)) throw new Error(`row "${r.site}": lat and lng must both be set or both null`)
    for (const [m, v] of Object.entries(r.values)) {
      if (!(METALS as readonly string[]).includes(m)) throw new Error(`row "${r.site}": unknown metal ${m}`)
      if (typeof v?.mean !== 'number' || v.mean < 0) throw new Error(`row "${r.site}": ${m} needs a non-negative mean`)
    }
  }
  return d
}

export const DATASET = parseMetalDataset(raw)
export const LIMIT_SETS = (rawLimits.sets as LimitSet[])
export const PRIMARY_LIMITS = LIMIT_SETS.find((s) => s.id === rawLimits.primary)!

export function sourceOf(row: MetalRow): Source {
  return DATASET.sources.find((s) => s.id === row.source)!
}

/** "Mizan et al. 2023" style short citation. */
export function shortCite(s: Source): string {
  const first = s.authors.split(',')[0].trim().split(' ').pop()
  return `${first} et al. ${s.year}`
}

/** Mean divided by the primary guideline value, or null when either is missing. */
export function exceedance(row: MetalRow, metal: Metal, limits: LimitSet = PRIMARY_LIMITS): number | null {
  const v = row.values[metal]?.mean
  const l = limits.values[metal]
  return v == null || !l ? null : v / l
}

export interface MappedSite { key: string; lat: number; lng: number; source: Source; rows: MetalRow[] }

/** Rows with a location, grouped by study area (several zones can share one published centre). */
export function mappedSites(ds: MetalDataset = DATASET): MappedSite[] {
  const map = new Map<string, MappedSite>()
  for (const r of ds.rows) {
    if (r.lat == null || r.lng == null || r.control) continue
    const key = `${r.source}@${r.lat},${r.lng}`
    if (!map.has(key)) map.set(key, { key, lat: r.lat, lng: r.lng, source: ds.sources.find((s) => s.id === r.source)!, rows: [] })
    map.get(key)!.rows.push(r)
  }
  return [...map.values()]
}

export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371, rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

/** Mapped study areas sorted by distance from a point. */
export function nearestSites(p: { lat: number; lng: number }, k = 2): Array<MappedSite & { km: number }> {
  return mappedSites().map((s) => ({ ...s, km: distanceKm(p, s) })).sort((a, b) => a.km - b.km).slice(0, k)
}

/** Highest zone mean for a metal within a site, with its row. */
export function siteMax(site: MappedSite, metal: Metal): { row: MetalRow; mean: number } | null {
  let best: { row: MetalRow; mean: number } | null = null
  for (const r of site.rows) {
    const m = r.values[metal]?.mean
    if (m != null && (!best || m > best.mean)) best = { row: r, mean: m }
  }
  return best
}

/** Map classes for an exceedance ratio (measured mean divided by the guideline value). */
export type ExceedanceClass = 'below' | 'over' | 'far_over'
export const EXCEEDANCE_CLASS: Record<ExceedanceClass, { label: string; color: string }> = {
  below:    { label: 'Below the guideline',        color: '#4a7c59' },
  over:     { label: '1× to 5× the guideline',     color: '#d9892b' },
  far_over: { label: 'More than 5× the guideline', color: '#a62a22' },
}
export function exceedanceClass(ratio: number): ExceedanceClass {
  if (ratio < 1) return 'below'
  if (ratio < 5) return 'over'
  return 'far_over'
}
/** Circle radius in px: grows with the log of the ratio so one extreme site does not swamp the map. */
export function exceedanceRadius(ratio: number): number {
  return Math.round(Math.min(28, 9 + 4 * Math.log2(1 + Math.max(0, ratio))))
}

/** One flat row per published measurement row, for CSV download. */
export function literatureFlatRows(ds: MetalDataset = DATASET): Array<Record<string, string | number | boolean | null>> {
  return ds.rows.map((r) => {
    const s = ds.sources.find((x) => x.id === r.source)!
    const out: Record<string, string | number | boolean | null> = {
      source_id: s.id, citation: `${shortCite(s)} (${s.year}) ${s.journal}`, doi: s.doi, table_ref: r.ref,
      site: r.site, matrix: r.matrix, samples: r.n, lat: r.lat, lng: r.lng,
      approx_location: r.approx_location, control: r.control === true,
    }
    for (const m of METALS) {
      out[`${m}_mean`] = r.values[m]?.mean ?? null
      out[`${m}_min`] = r.values[m]?.min ?? null
      out[`${m}_max`] = r.values[m]?.max ?? null
    }
    return out
  })
}
