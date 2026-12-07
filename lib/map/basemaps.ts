// Shared base maps. "illustrated" is the default everywhere: a light, flat,
// friendly style that keeps our coloured pins readable. "satellite" is an
// opt-in toggle (the plume view keeps it). Pure data: safe on server and client.

export type BasemapKey = 'illustrated' | 'satellite'

export interface Basemap {
  url: string
  attribution: string
  subdomains?: string
  maxZoom: number
  label: { en: string; bn: string }
}

export const BASEMAPS: Record<BasemapKey, Basemap> = {
  illustrated: {
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
    subdomains: 'abcd',
    maxZoom: 20,
    label: { en: 'Map', bn: 'মানচিত্র' },
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxZoom: 19,
    label: { en: 'Satellite', bn: 'স্যাটেলাইট' },
  },
}

export const DEFAULT_BASEMAP: BasemapKey = 'illustrated'

/** Options object for L.tileLayer / <TileLayer>, without the url. */
export function tileOptions(key: BasemapKey = DEFAULT_BASEMAP) {
  const b = BASEMAPS[key]
  return {
    attribution: b.attribution,
    maxZoom: b.maxZoom,
    ...(b.subdomains ? { subdomains: b.subdomains } : {}),
  }
}
