// Shared base maps. "illustrated" is the default everywhere: a light, flat,
// muted style that keeps our coloured pins readable. "satellite" is an
// opt-in toggle (the plume view keeps it). Pure data: safe on server and client.

export type BasemapKey = 'illustrated' | 'satellite'

export interface Basemap {
  url: string
  attribution: string
  subdomains?: string
  maxZoom: number
  /** Highest zoom the provider really has tiles for; beyond it Leaflet upscales instead of showing blanks. */
  maxNativeZoom: number
  label: { en: string; bn: string }
}

export const BASEMAPS: Record<BasemapKey, Basemap> = {
  // Esri World Topo: muted pastel colours so our pins stand out, English place
  // labels, no API key. (CARTO's free basemaps now stamp "API KEY REQUIRED"
  // over every tile, so they are not an option.)
  illustrated: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Esri, TomTom, Garmin, FAO, NOAA, USGS, &copy; OpenStreetMap contributors, and the GIS User Community',
    maxZoom: 18,
    maxNativeZoom: 16,
    label: { en: 'Map', bn: 'মানচিত্র' },
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    maxZoom: 19,
    maxNativeZoom: 17,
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
    maxNativeZoom: b.maxNativeZoom,
    ...(b.subdomains ? { subdomains: b.subdomains } : {}),
  }
}
