// Leaflet half of the map kit. Imports `leaflet`, which touches `window`, so
// import this ONLY from client components that are themselves loaded with
// next/dynamic({ ssr: false }) (see app/components/MapWrappers.tsx). The pure
// parts (what a pin looks like) live in ./pinSvg and are safe anywhere.
import L from 'leaflet'
import { KIND_META, bubbleStyle, escapeHtml, pinIconOptions, type PinKind, type PinOptions } from './pinSvg'

const iconCache = new Map<string, L.DivIcon>()

/**
 * One marker style for every map. Icons without a label are cached by
 * kind|severity|size, so 500 pins of the same kind share one DivIcon.
 * Give the marker `{ title, alt }` at the call site for screen readers.
 */
export function pinIcon(opts: PinOptions): L.DivIcon {
  const size = opts.size ?? 36
  const key = `${opts.kind}|${opts.severity ?? 1}|${size}`
  if (!opts.label) {
    const hit = iconCache.get(key)
    if (hit) return hit
  }
  const icon = L.divIcon(pinIconOptions({ ...opts, size }))
  if (!opts.label) iconCache.set(key, icon)
  return icon
}

export interface ZoneBubbleInput {
  lat: number
  lng: number
  nameEn: string
  nameBn?: string | null
  count: number
  highShare: number
}

/** A soft circle sized by report count, coloured by severity share, plus a name chip. */
export function zoneBubble(z: ZoneBubbleInput): [L.Circle, L.Marker] {
  const s = bubbleStyle(z.count, z.highShare)
  const circle = L.circle([z.lat, z.lng], {
    radius: s.radiusM, color: s.color, weight: s.weight, fillColor: s.color, fillOpacity: s.fillOpacity,
  })
  // English only; nameBn is used only when there is no English name.
  const name = z.nameEn || z.nameBn || ''
  // Name chip sits on the bubble's southern edge so it never covers pins at the centre.
  const chipLat = z.lat - s.radiusM / 111_320
  const chip = L.marker([chipLat, z.lng], {
    interactive: false,
    keyboard: false,
    icon: L.divIcon({
      className: 'as-pin-wrap',
      html: `<span class="as-chip" style="border-color:${s.color}">${escapeHtml(name)}<b>${z.count}</b></span>`,
      iconSize: [0, 0],
    }),
  })
  return [circle, chip]
}

export type { PinKind }
export { KIND_META }
