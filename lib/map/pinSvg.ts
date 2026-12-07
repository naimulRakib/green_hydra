// Pure (no Leaflet, no DOM) half of the map kit: what each marker kind looks
// like. Safe to import from server components and from tests.
//
// Style rules, applied everywhere:
//  - teardrop pin, flat fill in the kind's colour, 2.5 px white outline
//  - a white line glyph inside, hand-drawn SVG (never emoji: those render
//    differently on every OS and projector)
//  - severity is a small badge top right (1 none, 2 amber, 3 red) and always
//    carries a "!" so it never relies on colour alone
//  - no gradients, no glow; the only motion is a 120 ms hover scale (CSS)

export const PIN_KINDS = [
  'farm', 'factory', 'water', 'observation',
  'scan_biotic', 'scan_chem', 'scan_metal', 'worker', 'zone', 'camera',
] as const
export type PinKind = (typeof PIN_KINDS)[number]

export interface KindMeta {
  color: string
  label: { en: string; bn: string }
  /** 24x24 viewBox, stroke-only path data (stroke is set to white by the pin). */
  glyph: string
}

// Cause colours match the design tokens in globals.css (--biotic, --chem, --metal).
export const KIND_META: Record<PinKind, KindMeta> = {
  farm:        { color: '#1d3b29', label: { en: 'Farm',               bn: 'খামার' },         glyph: 'M3 11l9-7 9 7M5 10v10h14V10M10 20v-5h4v5' },
  factory:     { color: '#44524a', label: { en: 'Factory',            bn: 'কারখানা' },       glyph: 'M3 20V9l6 4V9l6 4V4h3v16H3zM8 20v-3m4 3v-3' },
  water:       { color: '#1f5f8b', label: { en: 'Water source',       bn: 'পানির উৎস' },     glyph: 'M12 3s6 6.5 6 11a6 6 0 01-12 0c0-4.5 6-11 6-11z' },
  observation: { color: '#1b6f6a', label: { en: 'Field report',       bn: 'মাঠ রিপোর্ট' },   glyph: 'M9 4h6l1 2h3v14H5V6h3l1-2zM9 13l2 2 4-4' },
  scan_biotic: { color: '#2f7d3f', label: { en: 'Scan: disease',      bn: 'স্ক্যান: রোগ' },  glyph: 'M5 19c0-8 5-14 14-14 0 9-6 14-14 14zM5 19l8-8' },
  scan_chem:   { color: '#b25d0c', label: { en: 'Scan: chemical',     bn: 'স্ক্যান: রাসায়নিক' }, glyph: 'M9 3h6M10 3v6l-5 9a2 2 0 002 3h10a2 2 0 002-3l-5-9V3M8 15h8' },
  scan_metal:  { color: '#5a4f8f', label: { en: 'Scan: heavy metal',  bn: 'স্ক্যান: ভারী ধাতু' }, glyph: 'M12 3l7.5 4.5v9L12 21l-7.5-4.5v-9L12 3zM12 8v8M8.5 10l7 4M15.5 10l-7 4' },
  worker:      { color: '#2c4a7a', label: { en: 'Field worker',       bn: 'মাঠকর্মী' },      glyph: 'M12 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM5 21c0-4 3-6.5 7-6.5s7 2.5 7 6.5' },
  camera:      { color: '#8a6d3b', label: { en: 'Camera',             bn: 'ক্যামেরা' },      glyph: 'M4 8h3l2-3h6l2 3h3v11H4V8zM12 17a3.5 3.5 0 100-7 3.5 3.5 0 000 7z' },
  zone:        { color: '#5d6c61', label: { en: 'Zone',               bn: 'জোন' },           glyph: 'M12 8v8M8 12h8' },
}

export const SEVERITY_COLOR = { 2: '#d9892b', 3: '#a62a22' } as const

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

export interface PinOptions {
  kind: PinKind
  severity?: 1 | 2 | 3
  label?: string
  size?: number
}

/** Pin box for a given size: the teardrop is 36 wide by 46 tall at size 36. */
export function pinBox(size = 36): { w: number; h: number } {
  const w = Math.max(20, Math.round(size))
  return { w, h: Math.round(w * (46 / 36)) }
}

export function pinHtml({ kind, severity, label, size = 36 }: PinOptions): string {
  const meta = KIND_META[kind]
  const { w, h } = pinBox(size)
  const badge = severity === 2 || severity === 3
    ? `<circle cx="29" cy="7" r="6" fill="${SEVERITY_COLOR[severity]}" stroke="#fff" stroke-width="1.8"/>` +
      `<text x="29" y="9.8" text-anchor="middle" font-size="8" font-weight="700" fill="#fff" font-family="system-ui,sans-serif">!</text>`
    : ''
  const svg =
    `<svg class="as-pin-svg" width="${w}" height="${h}" viewBox="0 0 36 46" style="overflow:visible" aria-hidden="true" focusable="false">` +
    `<path d="M18 1.5C9.3 1.5 2.5 8.3 2.5 17c0 10.5 11.5 21 15.5 27.5C22 38 33.5 27.5 33.5 17 33.5 8.3 26.7 1.5 18 1.5z" fill="${meta.color}" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/>` +
    `<g transform="translate(10 9) scale(.667)" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${meta.glyph}"/></g>` +
    badge +
    `</svg>`
  const chip = label ? `<span class="as-pin-label">${escapeHtml(label)}</span>` : ''
  return `<div class="as-pin" style="width:${w}px;height:${h}px">${svg}${chip}</div>`
}

export interface BubbleStyle {
  radiusM: number
  color: string
  fillOpacity: number
  weight: number
}

/**
 * Size and colour of a zone bubble. Area grows with the report count (radius
 * with its square root, so one busy zone does not swallow the map), clamped.
 * Colour is the share of high-severity reports: green < 25 %, amber < 50 %,
 * red otherwise. Zero reports gets a neutral grey so "no data" never looks "safe".
 */
export function bubbleStyle(count: number, highShare: number): BubbleStyle {
  const n = Number.isFinite(count) && count > 0 ? count : 0
  const share = Number.isFinite(highShare) ? Math.min(1, Math.max(0, highShare)) : 0
  const radiusM = Math.min(6000, 1500 + Math.sqrt(n) * 600)
  const color = n === 0 ? '#5d6c61' : share < 0.25 ? '#2f7d3f' : share < 0.5 ? '#b8731a' : '#a62a22'
  return { radiusM, color, fillOpacity: 0.18, weight: 2.5 }
}

/**
 * Options for L.divIcon, as a plain object, so code that only has the global
 * `window.L` (OverviewMap loads Leaflet from a CDN) shares the exact same pin
 * as everything else without importing leaflet:
 *   L.divIcon(pinIconOptions({ kind: 'farm', size: 40 }))
 * The tip of the pin sits on the coordinate.
 */
export function pinIconOptions(opts: PinOptions) {
  const size = opts.size ?? 36
  const { w, h } = pinBox(size)
  return {
    className: 'as-pin-wrap',
    html: pinHtml({ ...opts, size }),
    iconSize: [w, h] as [number, number],
    iconAnchor: [w / 2, h - 2] as [number, number],
    popupAnchor: [0, -(h - 8)] as [number, number],
  }
}
