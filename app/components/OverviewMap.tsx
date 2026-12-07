'use client'

import { loadLeaflet } from '@/lib/map/loadLeaflet'
/**
 * OverviewMap — unified overview Leaflet map for AgroSentinel dashboard
 *
 * Renders on ONE map canvas:
 *   🌾  আমার খামার  — pulsing blue GPS marker (farm centroid / manual location)
 *   📐  জমির সীমানা  — each farmer_land polygon, labelled, colour-coded by risk
 *   🏭  কারখানা      — industrial hotspot markers with plume wedges
 *   💨  বাতাসের প্রভাব — wind arrows + per-LAND plume membership (not just farm point)
 *   🧪  pH / স্প্রে  — tooltip shows survey pH + active spray for each plot
 *
 * Per-land wind calculation:
 *   For each land polygon we compute its centroid client-side (mean of vertices
 *   from GeoJSON), then run is_in_plume_client() — same bearing + cone math
 *   the SQL RPC uses — to tell whether THAT LAND (not just the farm house)
 *   is inside a factory's downwind plume cone.  This lets a farmer see that
 *   "my north field is safe but my south field is directly downwind."
 *
 * GPS / manual location:
 *   Accepts optional farmerLat/Lng from the server (saved location).
 *   LiveGPS button inside the map panel calls browser geolocation and
 *   flyTo.  Manual lat/lng inputs also flyTo.  Both update a local ref
 *   so the farm marker moves without a full page reload.
 */

import { useEffect, useRef, useState, useCallback, useImperativeHandle, forwardRef, useMemo } from 'react'
import WaterSourceMapLayer from './WaterSourceMapLayer'
import BasemapToggle from './map/BasemapToggle'
import { BASEMAPS, DEFAULT_BASEMAP, tileOptions, type BasemapKey } from '@/lib/map/basemaps'
import { KIND_META, escapeHtml, pinHtml, pinIconOptions } from '@/lib/map/pinSvg'
import { popupHtml } from '@/lib/map/popup'
import { CATEGORY_LABELS, SEVERITY_LABELS } from '@/lib/field/labels'
import type { Category } from '@/lib/field/validate'
import type { WaterSource } from '@/app/types/water'
import type { SatelliteWaterData } from '../actions/industrial'

// ─── Types ─────────────────────────────────────────────────────────────────

export interface LandPlotOverview {
  land_id:          string
  land_name:        string
  land_name_bn:     string | null
  area_bigha:       number
  area_sqm:         number
  crop_id:          string | null
  zone_id:          string | null
  spray_active:     boolean
  chemical_name:    string | null
  risk_level:       'red' | 'yellow' | 'green'
  spray_expires:    string | null
  boundary_geojson: string   // GeoJSON Feature or Geometry
  // from farmer_land_profile (weekly survey result):
  soil_ph?:         number | null
  soil_moisture?:   string | null
  pest_pressure?:   string | null
  last_survey_days?: number | null
}

export interface CommunitySprayPlot {
  spray_id:         string
  land_name:        string
  chemical_name:    string
  chemical_type:    string
  risk_level:       'red' | 'yellow'
  expires_at:       string
  hours_remaining:  number
  harm_radius_m:    number
  distance_m:       number
  boundary_geojson:  string
  buffer_geojson:    string
  nearest_own_land?: string
}

export interface HotspotOverview {
  hotspot_id:       string
  factory_name:     string
  factory_name_bn:  string
  industry_type:    string
  factory_lat:      number
  factory_lng:      number
  distance_km:      number
  max_plume_km:     number
  plume_cone_deg:   number
  wind_to_deg:      number   // (wind_from + 180) % 360
  is_in_plume:      boolean  // true = FARM CENTROID is in plume
  primary_pollutant: string
  risk_level:       string
}

// ─── Geo helpers (mirrors SQL is_in_pollution_plume logic) ─────────────────

const toRad = (d: number) => (d * Math.PI) / 180
const toDeg = (r: number) => (r * 180) / Math.PI

/** Haversine distance in km */
function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371
  const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1)
  const a = Math.sin(dLat / 2) ** 2
          + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

/** Initial bearing from point A to point B, degrees 0–360 */
function bearingDeg(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const φ1 = toRad(lat1), φ2 = toRad(lat2), Δλ = toRad(lng2 - lng1)
  const y = Math.sin(Δλ) * Math.cos(φ2)
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ)
  return (toDeg(Math.atan2(y, x)) + 360) % 360
}

/** Angular difference between two bearings (0–180) */
function angleDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % 360
  return d > 180 ? 360 - d : d
}

/**
 * Client-side port of SQL is_in_pollution_plume.
 * Returns true if `targetLat/Lng` lies inside the downwind plume cone
 * of a factory at `factoryLat/Lng`, given wind blowing FROM `windFromDeg`.
 */
function isInPlumeClient(
  factoryLat: number, factoryLng: number,
  targetLat:  number, targetLng:  number,
  windFromDeg: number, windSpeedKmh: number,
  maxPlumeKm: number, plumeConeHalfDeg: number
): boolean {
  if (windSpeedKmh < 1) return false // calm wind — no directional plume
  const distKm = haversineKm(factoryLat, factoryLng, targetLat, targetLng)
  if (distKm > maxPlumeKm) return false
  const windToDeg = (windFromDeg + 180) % 360
  const bearing   = bearingDeg(factoryLat, factoryLng, targetLat, targetLng)
  return angleDiff(bearing, windToDeg) <= plumeConeHalfDeg
}

/** Compute centroid of a GeoJSON polygon (first ring only) as [lat, lng] */
function geojsonCentroid(geojson: unknown): [number, number] | null {
  try {
    let coords: [number, number][] = []

    const base = geojson && typeof geojson === 'object' ? (geojson as Record<string, unknown>) : null
    const geom = base?.geometry
    const g = geom && typeof geom === 'object' ? (geom as Record<string, unknown>) : base

    const type = g?.type
    const coordinates = g?.coordinates

    if (type === 'Polygon' && Array.isArray(coordinates) && Array.isArray(coordinates[0])) {
      coords = coordinates[0] as [number, number][]
    } else if (type === 'MultiPolygon' && Array.isArray(coordinates) && Array.isArray(coordinates[0]) && Array.isArray(coordinates[0][0])) {
      coords = coordinates[0][0] as [number, number][]
    } else if (type === 'GeometryCollection') {
      const geometries = g?.geometries
      const poly = Array.isArray(geometries)
        ? (geometries.find((x) => (x as { type?: unknown })?.type === 'Polygon') as Record<string, unknown> | undefined)
        : undefined

      const polyCoords = poly?.coordinates
      if (Array.isArray(polyCoords) && Array.isArray(polyCoords[0])) {
        coords = polyCoords[0] as [number, number][]
      }
    }

    if (coords.length === 0) return null
    // GeoJSON is [lng, lat]
    const lng = coords.reduce((s, c) => s + c[0], 0) / coords.length
    const lat = coords.reduce((s, c) => s + c[1], 0) / coords.length
    return [lat, lng]
  } catch {
    return null
  }
}

/** Compute pie-slice wedge polygon for Leaflet */
function computeWedge(
  factoryLat: number, factoryLng: number,
  windToDeg: number, radiusKm: number, halfAngleDeg: number,
  n = 32
): [number, number][] {
  const R = 6371
  const pts: [number, number][] = [[factoryLat, factoryLng]]
  for (let i = 0; i <= n; i++) {
    const bearing = toRad((windToDeg - halfAngleDeg) + (i / n) * halfAngleDeg * 2)
    const lat1 = toRad(factoryLat), lng1 = toRad(factoryLng), d = radiusKm / R
    const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(bearing))
    const lng2 = lng1 + Math.atan2(
      Math.sin(bearing) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(lat2)
    )
    pts.push([toDeg(lat2), toDeg(lng2)])
  }
  pts.push([factoryLat, factoryLng])
  return pts
}

const RISK_COLOR: Record<string, string> = {
  red:    '#ef4444',
  yellow: '#f59e0b',
  green:  '#22c55e',
}
const FACTORY_COLOR: Record<string, string> = {
  Critical: '#dc2626', High: '#ea580c', Moderate: '#f59e0b',
}
const CROP_LABEL: Record<string, string> = {
  rice_boro: 'Boro rice', rice_aman: 'Aman rice', rice_brri51: 'BRRI-51',
  rice_brri47: 'BRRI-47', rice_brri56: 'BRRI-56',
  jute: 'Jute', maize: 'Maize', mustard_tori7: 'Mustard', bitter_gourd: 'Bitter gourd',
}


// ─── Component ─────────────────────────────────────────────────────────────

// Handle exposed to parent via ref so land cards can trigger flyToPlot
export interface OverviewMapHandle {
  flyToPlot: (plot: LandPlotOverview) => void
}

export interface FieldReport {
  category: string
  severity: number
  observed_at: string
  lat: number
  lng: number
}

interface Props {
  farmerId:     string
  farmerLat:    number | null  // from DB (saved location)
  farmerLng:    number | null
  windFromDeg:  number
  windSpeedKmh: number
  hotspots:     HotspotOverview[]
  plots:        LandPlotOverview[]
  communitySpray: CommunitySprayPlot[]
  waterSources: WaterSource[]
  satelliteData: SatelliteWaterData[]
  /** Verified field-team reports near the farm (A6). No worker identity. Optional. */
  fieldReports?: FieldReport[]
}

const OverviewMap = forwardRef<OverviewMapHandle, Props>(function OverviewMap({
  farmerId, farmerLat, farmerLng,
  windFromDeg, windSpeedKmh,
  hotspots = [], plots = [], communitySpray = [], waterSources = [], satelliteData = [], fieldReports = [],
}, ref) {
  void farmerId;
  // ── local GPS state (overrides server-saved location after live GPS / manual) ─
  const [localLat, setLocalLat] = useState<number | null>(farmerLat)
  const [localLng, setLocalLng] = useState<number | null>(farmerLng)
  const [manualLat, setManualLat] = useState(farmerLat?.toFixed(6) ?? '')
  const [manualLng, setManualLng] = useState(farmerLng?.toFixed(6) ?? '')
  const [gpsLoading, setGpsLoading] = useState(false)
  const [mapReady, setMapReady] = useState(() => {
    if (typeof window === 'undefined') return false
    return !!(window as unknown as { L?: unknown }).L
  })
  const [mapInitialized, setMapInitialized] = useState(false)
  const [leafletMap, setLeafletMap] = useState<LeafletMapLike | null>(null)
  // Illustrated map by default; satellite is an opt-in toggle (plume view still works on both).
  const [base, setBase] = useState<BasemapKey>(DEFAULT_BASEMAP)
  const tileRef = useRef<{ remove: () => void } | null>(null)
  const [activeLandId, setActiveLandId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  type LeafletMapLike = {
    remove: () => void
    removeLayer: (layer: unknown) => void
    fitBounds: (...args: unknown[]) => void
    flyTo: (...args: unknown[]) => void
  }

  type LeafletLayerLike = {
    bindPopup: (html: string, opts?: Record<string, unknown>) => LeafletLayerLike
    bindTooltip: (html: string, opts?: Record<string, unknown>) => LeafletLayerLike
    addTo: (map: LeafletMapLike) => LeafletLayerLike
    on?: (event: string, handler: () => void) => LeafletLayerLike
    getBounds?: () => { isValid: () => boolean }
    openPopup?: () => void
  }

  type LeafletGlobal = {
    map: (el: HTMLElement, opts: Record<string, unknown>) => LeafletMapLike
    tileLayer: (url: string, opts: Record<string, unknown>) => { addTo: (map: LeafletMapLike) => void; remove: () => void }
    geoJSON: (geo: unknown, opts?: Record<string, unknown>) => LeafletLayerLike
    divIcon: (opts: Record<string, unknown>) => unknown
    marker: (latlng: [number, number], opts: Record<string, unknown>) => LeafletLayerLike
    circle: (latlng: [number, number], opts: Record<string, unknown>) => LeafletLayerLike
    polygon: (latlngs: [number, number][], opts: Record<string, unknown>) => LeafletLayerLike
    Icon: { Default: { prototype: unknown; mergeOptions: (opts: Record<string, unknown>) => void } }
  }

  const mapDivRef    = useRef<HTMLDivElement>(null)
  const mapRef       = useRef<LeafletMapLike | null>(null)
  const farmMarkerRef = useRef<unknown>(null)
  const farmCircleRef = useRef<unknown>(null)
  const plotLayersRef    = useRef<unknown[]>([])
  const plumeLayers      = useRef<unknown[]>([])
  const plotLayerMapRef        = useRef<Map<string, unknown>>(new Map())
  const communitySprayLayersRef = useRef<unknown[]>([])
  const satelliteLayersRef = useRef<unknown[]>([])
  // Mounted flag — prevents setState on unmounted component
  const mountedRef = useRef(true)
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false } }, [])

  // ── Load the bundled Leaflet once ───────────────────────────────────────────
  useEffect(() => {
    if ((window as unknown as { L?: unknown }).L) return
    loadLeaflet()
      .then(() => { if (mountedRef.current) setMapReady(true) })
      .catch(() => console.error('[OverviewMap] Leaflet failed to load'))
  }, [])

  // ── Inject global CSS animations once ────────────────────────────
  useEffect(() => {
    if (document.getElementById('om-anim')) return
    const s = document.createElement('style')
    s.id = 'om-anim'
    s.textContent = `
      @keyframes omPulse {
        0%  { box-shadow: 0 0 0 0   rgba(59,130,246,.8); }
        70% { box-shadow: 0 0 0 18px rgba(59,130,246,0);  }
        100%{ box-shadow: 0 0 0 0   rgba(59,130,246,0);  }
      }
      @keyframes omSpin { to { transform: rotate(360deg); } }
      @keyframes scan {
        0%   { transform: translateY(0); }
        50%  { transform: translateY(100px); opacity: 0; }
        51%  { transform: translateY(-100px); opacity: 0; }
        100% { transform: translateY(0); opacity: 1; }
      }
    `
    document.head.appendChild(s)
  }, [])

  // ── Base map tiles (separate from init so toggling never rebuilds the map) ──
  useEffect(() => {
    const L = (window as unknown as { L?: LeafletGlobal }).L
    if (!L || !leafletMap) return
    try { tileRef.current?.remove() } catch {}
    const layer = L.tileLayer(BASEMAPS[base].url, { ...tileOptions(base) })
    layer.addTo(leafletMap)
    tileRef.current = layer
    return () => { try { layer.remove() } catch {}; if (tileRef.current === layer) tileRef.current = null }
  }, [leafletMap, base])

  // ── Init map ──────────────────────────────────────────────────────
  useEffect(() => {
    if (!mapReady || !mapDivRef.current) return
    const L = (window as unknown as { L?: LeafletGlobal }).L
    if (!L) return

    if (mapRef.current) { try { mapRef.current.remove() } catch {} }

    delete (L.Icon.Default.prototype as Record<string, unknown>)._getIconUrl
    L.Icon.Default.mergeOptions({
      iconUrl:       '/leaflet/marker-icon.png',
      iconRetinaUrl: '/leaflet/marker-icon-2x.png',
      shadowUrl:     '/leaflet/marker-shadow.png',
    })

    const center: [number, number] = (localLat && localLng)
      ? [localLat, localLng] : [23.8103, 90.2700]

    const map = L.map(mapDivRef.current as HTMLElement, { center, zoom: 13, zoomControl: true })
    mapRef.current = map

    // Use rAF instead of setTimeout so state update is tied to paint cycle
    const raf = requestAnimationFrame(() => {
      if (mountedRef.current) {
        setMapInitialized(true)
        setLeafletMap(map)
      }
    })

    return () => {
      cancelAnimationFrame(raf)
      // Null ref FIRST so any in-flight layer effects see null and bail out
      mapRef.current = null
      plotLayersRef.current = []
      plumeLayers.current   = []
      communitySprayLayersRef.current = []
      satelliteLayersRef.current = []
      // Clear state only if still mounted
      if (mountedRef.current) {
        setMapInitialized(false)
        setLeafletMap(null)
      }
      try { map.remove() } catch {}
    }
    // Map is created once per mapReady; later GPS changes are applied by the marker effects.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady])

  // ── Farm marker + reach circle ────────────────────────────────────
  useEffect(() => {
    const L = (window as unknown as { L?: LeafletGlobal }).L
    const map = mapRef.current
    if (!L || !map) return

    // Remove old
    if (farmMarkerRef.current) { try { map.removeLayer(farmMarkerRef.current) } catch {} }
    if (farmCircleRef.current) { try { map.removeLayer(farmCircleRef.current) } catch {} }

    if (!localLat || !localLng) return

    // Clickable farm marker with enhanced styling
    const icon = L.divIcon(pinIconOptions({ kind: 'farm', size: 40 }))
    const farmMarker = L.marker([localLat, localLng], { icon, zIndexOffset: 1000, title: 'Your farm', alt: 'Your farm' })
      .bindPopup(popupHtml({
        kind: 'farm',
        title: 'Your farm',
        subtitle: `${localLat.toFixed(5)}, ${localLng.toFixed(5)}`,
        note: 'Tap the pin to centre the map here.',
      }))
      .addTo(map)

    // Click to center on farm
    ;(farmMarker as unknown as { on: (event: string, handler: () => void) => void }).on('click', () => {
      map.flyTo([localLat, localLng], 15, { animate: true, duration: 1 })
    })

    farmMarkerRef.current = farmMarker

    // 15km reach circle (light dashed) with distance label
    farmCircleRef.current = L.circle([localLat, localLng], {
      radius: 15000, color: '#3b82f6', fillColor: '#3b82f6',
      fillOpacity: 0.03, weight: 1.5, dashArray: '8 8',
    }).addTo(map)

    // Add distance ring labels (5km, 10km, 15km)
    const distanceRings = [5000, 10000, 15000]
    distanceRings.forEach(radius => {
      const ringLabel = L.divIcon({
        className: '',
        html: `<div style="
          background:rgba(59,130,246,0.9);color:white;
          font-size:9px;font-weight:bold;padding:2px 6px;
          border-radius:10px;white-space:nowrap;
          box-shadow:0 1px 3px rgba(0,0,0,0.2);
        ">${radius/1000} km</div>`,
        iconSize: [1, 1], iconAnchor: [0, 0],
      })
      // Position label at the east edge of each ring
      const labelLat = localLat
      const labelLng = localLng + (radius / 111320) // approx degrees per meter at equator
      L.marker([labelLat, labelLng], { icon: ringLabel, interactive: false, zIndexOffset: -200 })
        .addTo(map)
    })
  }, [localLat, localLng, mapInitialized])

  // ── Plot layers with per-land wind risk ───────────────────────────
  useEffect(() => {
    const L = (window as unknown as { L?: LeafletGlobal }).L
    const map = mapRef.current
    if (!L || !map) return

    plotLayersRef.current.forEach(l => { try { map.removeLayer(l) } catch {} })
    plotLayersRef.current = []
    plotLayerMapRef.current.clear()

    plots.forEach(plot => {
      if (!plot.boundary_geojson) return
      try {
        const geo = typeof plot.boundary_geojson === 'string'
          ? JSON.parse(plot.boundary_geojson) : plot.boundary_geojson

        // Compute per-land plume membership
        const centroid = geojsonCentroid(geo)
        let landInAnyPlume = false
        let worstFactory = ''
        if (centroid && windSpeedKmh >= 1) {
          for (const h of hotspots) {
            if (isInPlumeClient(
              h.factory_lat, h.factory_lng,
              centroid[0], centroid[1],
              windFromDeg, windSpeedKmh,
              h.max_plume_km, (h.plume_cone_deg ?? 90) / 2
            )) {
              landInAnyPlume = true
              worstFactory = h.factory_name || h.factory_name_bn
              break
            }
          }
        }

        const isSelected = plot.land_id === activeLandId
        const fillColor = (landInAnyPlume || isSelected)
          ? '#ef4444'
          : RISK_COLOR[plot.risk_level] ?? '#22c55e'

        const surveyAge = plot.last_survey_days != null
          ? (plot.last_survey_days <= 7 ? 'This week' : `${plot.last_survey_days} days ago`)
          : 'No survey yet'
        const cropText = CROP_LABEL[plot.crop_id ?? ''] ?? plot.crop_id ?? 'Crop not set'

        const plotPopup = popupHtml({
          kind: 'farm',
          title: plot.land_name || plot.land_name_bn || 'Plot',
          subtitle: plot.area_bigha ? `${cropText}, ${plot.area_bigha.toFixed(2)} bigha` : cropText,
          rows: [
            { label: 'Soil pH', value: plot.soil_ph != null ? String(plot.soil_ph) : null },
            { label: 'Moisture', value: plot.soil_moisture || null },
            { label: 'Pest pressure', value: plot.pest_pressure || null },
            { label: 'Last survey', value: surveyAge },
            ...(plot.spray_active && plot.chemical_name ? [{ label: 'Active spray', value: plot.chemical_name, tone: 'warn' as const }] : []),
            ...(landInAnyPlume ? [{ label: 'Smoke plume', value: `from ${worstFactory}`, tone: 'bad' as const }] : []),
          ],
          note: 'Run a scan on this plot for a diagnosis.',
        })

        const layer = L.geoJSON(geo, {
          style: {
            color:       (landInAnyPlume || isSelected) ? '#ff0000' : (fillColor), // NDVI / GIS borders
            fillColor,
            fillOpacity: (plot.spray_active || isSelected) ? 0.70 : 0.40, // High contrast for GIS
            weight:      (landInAnyPlume || isSelected) ? 4 : 2,
            dashArray:   plot.spray_active ? undefined : '4 4',
          },
        })
          .bindPopup(plotPopup, { minWidth: 220 })
          .addTo(map)

        plotLayersRef.current.push(layer)
        plotLayerMapRef.current.set(plot.land_id, layer)

        // Enhanced land name label at centroid with area and crop info
        if (centroid) {
          // Calculate distance from farm to this land
          const distanceFromFarm = (localLat && localLng)
            ? haversineKm(localLat, localLng, centroid[0], centroid[1])
            : null
          const distanceStr = distanceFromFarm !== null
            ? (distanceFromFarm < 1 ? `${Math.round(distanceFromFarm * 1000)} m` : `${distanceFromFarm.toFixed(1)} km`)
            : ''

          const cropName = CROP_LABEL[plot.crop_id ?? ''] ?? ''
          const areaStr = plot.area_bigha ? `${plot.area_bigha.toFixed(1)} bigha` : ''
          const riskDot = landInAnyPlume ? '#a62a22' : (plot.spray_active ? '#d9892b' : '#2f7d3f')

          const labelIcon = L.divIcon({
            className: '',
            html: `<div style="
              background:${landInAnyPlume ? 'rgba(254,226,226,0.95)' : 'rgba(255,255,255,0.95)'};
              border:2px solid ${landInAnyPlume ? '#ef4444' : (plot.spray_active ? '#f59e0b' : '#22c55e')};
              border-radius:8px;padding:4px 8px;
              font-size:11px;font-weight:700;
              color:${landInAnyPlume ? '#991b1b' : '#1f2937'};
              white-space:nowrap;pointer-events:none;
              box-shadow:0 2px 6px rgba(0,0,0,.15);
              display:flex;flex-direction:column;align-items:center;gap:1px;
            ">
              <div style="display:flex;align-items:center;gap:4px;">
                <span style="width:8px;height:8px;border-radius:50%;background:${riskDot};display:inline-block"></span>
                <span>${escapeHtml(plot.land_name || plot.land_name_bn || 'Plot')}</span>
              </div>
              <div style="font-size:9px;font-weight:500;color:#6b7280;display:flex;gap:4px;">
                ${[cropName, areaStr, distanceStr].filter(Boolean).join(', ')}
              </div>
            </div>`,
            iconSize:   [1, 1],
            iconAnchor: [0, 0],
          })
          const label = L.marker(centroid, { icon: labelIcon, interactive: false, zIndexOffset: -500 })
            .addTo(map)
          plotLayersRef.current.push(label)
        }

      } catch {}
    })
    // Cleanup: remove all plot layers on re-run
    const layerMap = plotLayerMapRef.current
    return () => {
      const m = mapRef.current
      if (!m) return
      plotLayersRef.current.forEach(l => { try { (m as LeafletMapLike).removeLayer(l) } catch {} })
      plotLayersRef.current = []
      layerMap.clear()
    }
    // localLat/localLng intentionally omitted: a GPS nudge must not rebuild every plot layer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plots, hotspots, windFromDeg, windSpeedKmh, activeLandId, mapInitialized])

  // ── Community spray layers (other farmers' active sprays) ─────────
  useEffect(() => {
    const L = (window as unknown as { L?: LeafletGlobal }).L
    const map = mapRef.current
    if (!L || !map) return

    communitySprayLayersRef.current.forEach(l => { try { map.removeLayer(l) } catch {} })
    communitySprayLayersRef.current = []

    const leaflet = L as LeafletGlobal // Capture for callback
    communitySpray.forEach(sp => {
      const color = sp.risk_level === 'red' ? '#f97316' : '#eab308'
      try {
        // Land boundary polygon
        if (sp.boundary_geojson) {
          const geo = typeof sp.boundary_geojson === 'string' ? JSON.parse(sp.boundary_geojson) : sp.boundary_geojson
          const layer = leaflet.geoJSON(geo, {
            style: { color, fillColor: color, fillOpacity: 0.30, weight: 2, dashArray: '6 3' },
          }).bindTooltip(
            popupHtml({
              kind: 'farm',
              title: `Neighbour spray: ${sp.land_name}`,
              rows: [
                { label: 'Chemical', value: `${sp.chemical_name} (${sp.chemical_type})` },
                { label: 'Distance', value: `${Math.round(sp.distance_m)} m` },
                { label: 'Time left', value: `${sp.hours_remaining.toFixed(1)} h` },
                ...(sp.nearest_own_land ? [{ label: 'Your nearest plot', value: sp.nearest_own_land }] : []),
                { label: 'Status', value: sp.risk_level === 'red' ? 'Active risk' : 'Ending soon', tone: sp.risk_level === 'red' ? 'bad' as const : 'warn' as const },
              ],
            }),
            { sticky: true, direction: 'top' }
          ).addTo(map)
          communitySprayLayersRef.current.push(layer)
        }
        // Drift/harm buffer ring (dashed)
        if (sp.buffer_geojson) {
          const bufGeo = typeof sp.buffer_geojson === 'string' ? JSON.parse(sp.buffer_geojson) : sp.buffer_geojson
          const bufLayer = L.geoJSON(bufGeo, {
            style: { color, fillColor: color, fillOpacity: 0.07, weight: 1.5, dashArray: '3 6' },
          }).addTo(map)
          communitySprayLayersRef.current.push(bufLayer)
        }
      } catch {}
    })
    return () => {
      const m = mapRef.current
      if (!m) return
      communitySprayLayersRef.current.forEach(l => { try { (m as LeafletMapLike).removeLayer(l) } catch {} })
      communitySprayLayersRef.current = []
    }
  }, [communitySpray, mapInitialized])

  // ── Satellite water data layer ─────────────────────────────────────
  useEffect(() => {
    const L = (window as unknown as { L?: LeafletGlobal }).L
    const map = mapRef.current
    if (!L || !map) return

    satelliteLayersRef.current.forEach(l => { try { map.removeLayer(l) } catch {} })
    satelliteLayersRef.current = []

    if (!satelliteData || satelliteData.length === 0) return

    satelliteData.forEach(sat => {
      const isPolluted = sat.suspected_pollution
      const qualityColor = sat.water_quality_index >= 70 ? '#10b981' :
                          sat.water_quality_index >= 40 ? '#f59e0b' : '#ef4444'
      const statusColor = isPolluted ? '#ef4444' : '#3b82f6'

      // Quality indicator circle
      const radius = Math.max(25, Math.min(60, sat.water_quality_index * 0.6))

      // Outer ring for polluted areas - NON-INTERACTIVE (visual only)
      if (isPolluted) {
        const outerRing = L.circle([sat.lat, sat.lng], {
          radius: radius * 2,
          color: '#ef4444',
          fillColor: '#ef4444',
          fillOpacity: 0.08,
          weight: 1,
          dashArray: '4 4',
          interactive: false, // Don't block clicks to satellite marker
        }).addTo(map)
        satelliteLayersRef.current.push(outerRing)
      }

      // Main satellite data circle - VISUAL ONLY (clickable marker handles interaction)
      const circle = L.circle([sat.lat, sat.lng], {
        radius,
        color: statusColor,
        fillColor: statusColor,
        fillOpacity: isPolluted ? 0.4 : 0.25,
        weight: isPolluted ? 3 : 2,
        interactive: false, // Clickable marker handles interaction
      }).addTo(map)
      satelliteLayersRef.current.push(circle)

      // Calculate distance string BEFORE using it
      const distanceStr = sat.distance_km < 1
        ? `${Math.round(sat.distance_km * 1000)} m`
        : `${sat.distance_km.toFixed(1)} km`

      const popupContent = popupHtml({
        kind: 'water',
        title: 'Satellite water reading',
        subtitle: `${distanceStr} away`,
        rows: [
          { label: 'Status', value: isPolluted ? 'Possible pollution' : 'Looks clear', tone: isPolluted ? 'bad' : 'good' },
          { label: 'Water quality index', value: `${Math.round(sat.water_quality_index)} / 100` },
          { label: 'Turbidity', value: `${sat.turbidity.toFixed(1)} NTU` },
          { label: 'Colour estimate', value: sat.color_estimate },
        ],
        note: isPolluted
          ? 'A remote estimate, not a water test. Report it to the Department of Environment if you see discoloured water or dead fish.'
          : 'A remote estimate, not a water test.',
      })

      // Invisible clickable marker with HIGH z-index for proper click handling
      const clickableIcon = L.divIcon({
        className: '',
        html: `<div style="
          width:${radius * 2}px;
          height:${radius * 2}px;
          border-radius:50%;
          cursor:pointer;
        "></div>`,
        iconSize: [radius * 2, radius * 2],
        iconAnchor: [radius, radius],
      })
      const clickableMarker = L.marker([sat.lat, sat.lng], {
        icon: clickableIcon,
        title: 'Satellite pass',
        alt: 'Satellite pass',
        zIndexOffset: 2000,  // HIGH z-index to be above all other layers
      })
        .bindPopup(popupContent, { maxWidth: 280 })
        .addTo(map)
      satelliteLayersRef.current.push(clickableMarker)

      // Label marker
      const labelIcon = L.divIcon({
        className: '',
        html: `<div style="
          display:flex;flex-direction:column;align-items:center;gap:2px;
          pointer-events:none;
        ">
          ${pinHtml({ kind: 'water', severity: isPolluted ? 3 : 1, size: 30 })}
          <div style="display:flex;flex-direction:column;align-items:center;gap:1px;">
            <span style="
              background:${isPolluted ? '#ef4444' : '#8b5cf6'};
              color:white;font-size:9px;font-weight:bold;
              padding:2px 6px;border-radius:8px;white-space:nowrap;
              box-shadow:0 1px 3px rgba(0,0,0,0.3);
            ">${isPolluted ? 'Possible pollution' : 'Clear'}</span>
            <span style="
              background:${qualityColor};
              color:white;font-size:8px;font-weight:600;
              padding:1px 5px;border-radius:6px;white-space:nowrap;
            ">WQI: ${Math.round(sat.water_quality_index)}</span>
            <span style="
              background:rgba(59,130,246,0.9);
              color:white;font-size:8px;font-weight:600;
              padding:1px 5px;border-radius:6px;white-space:nowrap;
            ">${distanceStr}</span>
          </div>
        </div>`,
        iconSize: [60, 90],
        iconAnchor: [30, 38],  // tip of the water pin sits on the measurement point
      })
      const labelMarker = L.marker([sat.lat, sat.lng], {
        icon: labelIcon,
        interactive: false,
        zIndexOffset: 2100,  // Above clickable marker
      }).addTo(map)
      satelliteLayersRef.current.push(labelMarker)
    })

    return () => {
      const m = mapRef.current
      if (!m) return
      satelliteLayersRef.current.forEach(l => { try { (m as LeafletMapLike).removeLayer(l) } catch {} })
      satelliteLayersRef.current = []
    }
  }, [satelliteData, mapInitialized])

  // ── Industrial plume layers ───────────────────────────────────────
  useEffect(() => {
    const L = (window as unknown as { L?: LeafletGlobal }).L
    const map = mapRef.current
    if (!L || !map) return

    plumeLayers.current.forEach(l => { try { map.removeLayer(l) } catch {} })
    plumeLayers.current = []

    // Add a prominent wind direction indicator at top of map
    if (localLat && localLng && windSpeedKmh >= 1) {
      const windToDeg = (windFromDeg + 180) % 360
      const windDirs = ['north','northeast','east','southeast','south','southwest','west','northwest']
      const windToCardinal = windDirs[Math.round(windToDeg / 45) % 8]

      // Large wind direction indicator
      const windIndicator = L.divIcon({
        className: '',
        html: `<div style="
          display:flex;flex-direction:column;align-items:center;gap:4px;
          background:rgba(255,255,255,0.95);padding:8px 12px;
          border-radius:10px;border:1px solid #c9d3cc;
          box-shadow:0 4px 12px rgba(0,0,0,0.15);
        ">
          <div style="font-size:11px;font-weight:700;color:#1d3b29;">Wind</div>
          <div style="
            width:40px;height:40px;border-radius:50%;
            background:#1d3b29;
            display:flex;align-items:center;justify-content:center;
            transform:rotate(${windToDeg}deg);
            font-size:20px;color:white;
          "><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></div>
          <div style="font-size:10px;font-weight:600;color:#475569;">
            Blowing ${windToCardinal}, ${windSpeedKmh} km/h
          </div>
        </div>`,
        iconSize: [100, 90], iconAnchor: [50, 45],
      })
      const windMarker = L.marker([localLat + 0.015, localLng - 0.02], {
        icon: windIndicator,
        interactive: false,
        zIndexOffset: 500
      }).addTo(map)
      plumeLayers.current.push(windMarker)
    }

    const windToDeg = (windFromDeg + 180) % 360

    hotspots.forEach(h => {
      const color = FACTORY_COLOR[h.risk_level] ?? '#94a3b8'
      const clientInPlume = localLat && localLng && isInPlumeClient(
        h.factory_lat, h.factory_lng, localLat, localLng,
        windFromDeg, windSpeedKmh, h.max_plume_km, (h.plume_cone_deg ?? 90) / 2
      )

      // Dashed reach circle - NON-INTERACTIVE
      const reach = L.circle([h.factory_lat, h.factory_lng], {
        radius: h.max_plume_km * 1000,
        color: '#94a3b8', fillColor: '#94a3b8',
        fillOpacity: 0.05, weight: 1, dashArray: '5 8',
        interactive: false, // Don't block clicks to satellite markers
      }).addTo(map)
      plumeLayers.current.push(reach)

      // Directional plume wedge (downwind)
      const halfAngle = (h.plume_cone_deg ?? 90) / 2
      const wedgePoints = computeWedge(
        h.factory_lat, h.factory_lng,
        windToDeg, h.max_plume_km, halfAngle
      )
      const wedgeColor = clientInPlume ? color : '#94a3b8'
      const wedge = L.polygon(wedgePoints, {
        color: wedgeColor,
        fillColor: wedgeColor,
        fillOpacity: clientInPlume ? 0.18 : 0.06,
        weight: clientInPlume ? 1.3 : 1,
        dashArray: clientInPlume ? undefined : '4 6',
        interactive: false,
      }).addTo(map)
      plumeLayers.current.push(wedge)

      // Factory icon with distance badge
      // Severity badge only when the client is in the plume; the distance rides along as the label chip.
      const fIcon = L.divIcon(pinIconOptions({ kind: 'factory', size: 38, severity: clientInPlume ? 3 : 1, label: `${h.distance_km} km` }))
      const marker = L.marker([h.factory_lat, h.factory_lng], { icon: fIcon, title: 'Factory', alt: 'Factory' })
        .bindPopup(popupHtml({
          kind: 'factory',
          title: h.factory_name || h.factory_name_bn,
          subtitle: h.industry_type,
          rows: [
            { label: 'Distance', value: `${h.distance_km} km` },
            { label: 'Plume reach', value: `${h.max_plume_km} km` },
            { label: 'Main pollutant', value: h.primary_pollutant },
            { label: 'Smoke toward your farm', value: clientInPlume ? 'Yes, with today\'s wind' : 'No, not with today\'s wind', tone: clientInPlume ? 'bad' : 'good' },
          ],
        }))
        .addTo(map)
      plumeLayers.current.push(marker)
    })
    return () => {
      const m = mapRef.current
      if (!m) return
      plumeLayers.current.forEach(l => { try { (m as LeafletMapLike).removeLayer(l) } catch {} })
      plumeLayers.current = []
    }
  }, [hotspots, windFromDeg, windSpeedKmh, localLat, localLng, mapInitialized])

  // ── Verified field-team reports (A6): pins only, no worker identity ──────────
  useEffect(() => {
    const L = (window as unknown as { L?: LeafletGlobal }).L
    if (!L || !mapRef.current || !mapInitialized || fieldReports.length === 0) return
    const map = mapRef.current as LeafletMapLike
    const layers: unknown[] = []
    for (const r of fieldReports) {
      const sev = (r.severity === 2 || r.severity === 3 ? r.severity : 1) as 1 | 2 | 3
      const cat = CATEGORY_LABELS[r.category as Category] ?? { en: 'Report' }
      const date = new Date(r.observed_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
      const title = `Field team report: ${cat.en}`
      const m = L.marker([r.lat, r.lng], {
        icon: L.divIcon(pinIconOptions({ kind: 'observation', size: 32, severity: sev })),
        title, alt: title,
      }).bindPopup(popupHtml({
        kind: 'observation',
        title: 'Field team report',
        subtitle: cat.en,
        rows: [{ label: 'Severity', value: SEVERITY_LABELS[sev].en, tone: sev === 3 ? 'bad' : sev === 2 ? 'warn' : 'neutral' }, { label: 'Observed', value: date }],
        note: 'Checked by a supervisor. Position rounded to about 100 m.',
      })      ).addTo(map)
      layers.push(m)
    }
    return () => { layers.forEach((l) => { try { (map as LeafletMapLike).removeLayer(l) } catch {} }) }
  }, [fieldReports, mapInitialized])

  // ── Expose flyToPlot to parent via ref ──────────────────────────
  useImperativeHandle(ref, () => ({
    flyToPlot(plot: LandPlotOverview) {
      setActiveLandId(plot.land_id)
      const L = (window as unknown as { L?: LeafletGlobal }).L
      if (!L || !mapRef.current) return
      const map = mapRef.current

      // Try stored layer first (instant, no re-parse)
      const layer = plotLayerMapRef.current.get(plot.land_id)
      const layerWithBounds = layer as unknown as {
        getBounds?: () => { isValid: () => boolean }
        openPopup?: () => void
      }
      if (layerWithBounds?.getBounds) {
        try {
          const bounds = layerWithBounds.getBounds()
          if (bounds.isValid()) {
            map.fitBounds(bounds, { padding: [50, 50], maxZoom: 18, animate: true, duration: 0.7 })
            layerWithBounds.openPopup?.()
            return
          }
        } catch {}
      }
      // Fallback: parse GeoJSON fresh
      if (!plot.boundary_geojson) return
      try {
        const geo = typeof plot.boundary_geojson === 'string' ? JSON.parse(plot.boundary_geojson) : plot.boundary_geojson
        const tmp = L.geoJSON(geo)
        const bounds = (tmp as unknown as { getBounds: () => { isValid: () => boolean } }).getBounds()
        if (bounds.isValid()) map.fitBounds(bounds, { padding: [50, 50], maxZoom: 18, animate: true, duration: 0.7 })
      } catch {}
    }
  }))

  // ── Live GPS ──────────────────────────────────────────────────────
  const handleLiveGPS = useCallback(() => {
    if (!navigator.geolocation) { setError('This browser has no GPS support.'); return }
    setGpsLoading(true); setError(null)
    navigator.geolocation.getCurrentPosition(
      pos => {
        const lat = pos.coords.latitude, lng = pos.coords.longitude
        setLocalLat(lat); setLocalLng(lng)
        setManualLat(lat.toFixed(6)); setManualLng(lng.toFixed(6))
        if (mapRef.current) mapRef.current.flyTo([lat, lng], 15, { animate: true, duration: 1.2 })
        setGpsLoading(false)
      },
      err => { setError('GPS failed: ' + err.message); setGpsLoading(false) },
      { enableHighAccuracy: true, timeout: 10000 }
    )
  }, [])

  // ── Manual confirm ────────────────────────────────────────────────
  const handleManualConfirm = useCallback(() => {
    const lat = parseFloat(manualLat), lng = parseFloat(manualLng)
    if (isNaN(lat) || isNaN(lng) || lat < 20 || lat > 27 || lng < 88 || lng > 93) {
      setError('Enter a position in Bangladesh: latitude 20 to 27, longitude 88 to 93.'); return
    }
    setError(null)
    setLocalLat(lat); setLocalLng(lng)
    if (mapRef.current) mapRef.current.flyTo([lat, lng], 15, { animate: true, duration: 1.2 })
  }, [manualLat, manualLng])

  // ── Derived: per-land plume count (memoised — safe from GeoJSON parse errors) ─
  const landsInPlume = useMemo(() => {
    if (windSpeedKmh < 1) return []
    return (plots ?? []).filter(plot => {
      if (!plot.boundary_geojson) return false
      try {
        const geo = typeof plot.boundary_geojson === 'string'
          ? JSON.parse(plot.boundary_geojson) : plot.boundary_geojson
        const c = geojsonCentroid(geo)
        if (!c) return false
        return (hotspots ?? []).some(h => isInPlumeClient(
          h.factory_lat, h.factory_lng, c[0], c[1],
          windFromDeg, windSpeedKmh, h.max_plume_km, (h.plume_cone_deg ?? 90) / 2
        ))
      } catch { return false }
    })
  }, [plots, hotspots, windFromDeg, windSpeedKmh])

  // Re-compute is_in_plume client-side using correct windFromDeg
  // (server-side value may use inverted wind_to_deg)
  const hasPlumeFarm = hotspots.some(h => {
    if (!localLat || !localLng) return false
    return isInPlumeClient(
      h.factory_lat, h.factory_lng,
      localLat, localLng,
      windFromDeg, windSpeedKmh,
      h.max_plume_km, (h.plume_cone_deg ?? 90) / 2
    )
  })
  const windToDeg_display = (windFromDeg + 180) % 360

  const legend: Array<{ color: string; label: string }> = [
    { color: '#22c55e', label: 'Plot, no alert' },
    { color: '#f59e0b', label: 'Spray ending soon' },
    { color: '#ef4444', label: 'Plot in smoke or under spray' },
    { color: KIND_META.factory.color, label: 'Factory' },
    { color: '#f97316', label: 'Neighbour spray' },
    { color: '#a62a22', label: 'Smoke plume reaching you' },
    { color: KIND_META.farm.color, label: 'Your farm' },
    { color: KIND_META.water.color, label: 'Water reading' },
    ...(fieldReports.length > 0 ? [{ color: KIND_META.observation.color, label: 'Field team report' }] : []),
  ]
  const alert = hasPlumeFarm || landsInPlume.length > 0

  return (
    <div className="card overflow-hidden p-0">
      <div className="border-b border-[var(--line)] px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="m-0 flex items-center gap-2 text-[15px] font-semibold">
              <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: alert ? 'var(--danger)' : 'var(--biotic)' }} />
              Your farm, factories and smoke within 15 km
            </h3>
            <p className="m-0 mt-1 text-xs text-[var(--ink-3)]">
              {localLat && localLng ? `Farm at ${localLat.toFixed(4)}, ${localLng.toFixed(4)}. ` : 'Farm position not set. '}
              Wind toward {windToDeg_display}°, {windSpeedKmh < 2 ? 'calm' : `${windSpeedKmh} km/h`}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {landsInPlume.length > 0 && <span className="stat-badge" style={{ background: '#fdecea', color: 'var(--danger)' }}>{landsInPlume.length} {landsInPlume.length === 1 ? 'plot' : 'plots'} in smoke</span>}
            {communitySpray.length > 0 && <span className="stat-badge stat-badge-neutral">{communitySpray.length} neighbour {communitySpray.length === 1 ? 'spray' : 'sprays'}</span>}
            {plots.length > 0 && <span className="stat-badge stat-badge-neutral">{plots.length} {plots.length === 1 ? 'plot' : 'plots'}</span>}
            <span className="stat-badge stat-badge-neutral">{hotspots.length} {hotspots.length === 1 ? 'factory' : 'factories'}</span>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-end gap-2">
          <button type="button" onClick={handleLiveGPS} disabled={gpsLoading} className="btn-ghost" style={{ minHeight: 40 }}>
            {gpsLoading ? 'Finding position' : 'Use my GPS'}
          </button>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 sm:flex-nowrap">
            <label className="sr-only" htmlFor="om-lat">Latitude</label>
            <input id="om-lat" type="number" step="0.000001" placeholder="Latitude" value={manualLat} onChange={e => setManualLat(e.target.value)} className="form-input min-w-[100px] flex-1" />
            <label className="sr-only" htmlFor="om-lng">Longitude</label>
            <input id="om-lng" type="number" step="0.000001" placeholder="Longitude" value={manualLng} onChange={e => setManualLng(e.target.value)} className="form-input min-w-[100px] flex-1" />
            <button type="button" onClick={handleManualConfirm} className="btn-primary whitespace-nowrap" style={{ minHeight: 40 }}>Go</button>
          </div>
          {error && <p role="alert" className="m-0 w-full text-xs text-[var(--danger)]">{error}</p>}
        </div>
      </div>

      <WaterSourceMapLayer map={leafletMap} waterSources={waterSources} mapInitialized={mapInitialized} />
      <div className="relative">
        <div ref={mapDivRef} className="relative w-full" style={{ height: 'clamp(320px, 50vh, 520px)', minHeight: '320px', zIndex: 1 }} />
        <div style={{ position: 'absolute', top: 10, right: 10, zIndex: 500 }}>
          <BasemapToggle value={base} onChange={setBase} />
        </div>
      </div>

      <div className="border-t border-[var(--line)] px-4 py-3">
        <p className="m-0 mb-2 text-xs font-semibold text-[var(--ink-2)]">Legend</p>
        <ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-1.5 p-0 sm:grid-cols-3 md:grid-cols-5">
          {legend.map(({ color, label }) => (
            <li key={label} className="flex items-center gap-2 text-xs text-[var(--ink-2)]">
              <span aria-hidden className="h-3 w-3 shrink-0 rounded-full" style={{ background: color }} />
              {label}
            </li>
          ))}
        </ul>
      </div>

      {landsInPlume.length > 0 && (
        <div className="border-t border-[var(--line)] px-4 py-3">
          <p className="m-0 mb-2 text-xs font-semibold text-[var(--danger)]">These plots are inside a smoke plume right now</p>
          <ul className="m-0 grid list-none gap-1.5 p-0">
            {landsInPlume.map(p => (
              <li key={p.land_id} className="flex items-center justify-between rounded-md px-3 py-1.5 text-xs" style={{ background: '#fdecea' }}>
                <span className="font-semibold">{p.land_name || p.land_name_bn}</span>
                <span className="text-[var(--ink-3)]">{[p.crop_id ? (CROP_LABEL[p.crop_id] ?? p.crop_id) : null, p.area_bigha != null ? `${p.area_bigha.toFixed(2)} bigha` : null].filter(Boolean).join(', ')}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {hasPlumeFarm && (
        <div className="border-t border-[var(--line)] px-4 py-3">
          <p className="m-0 mb-2 text-xs font-semibold text-[var(--chem-ink)]">Factories whose smoke reaches your farm with today&apos;s wind</p>
          <ul className="m-0 grid list-none gap-1.5 p-0">
            {hotspots.filter(h => localLat && localLng && isInPlumeClient(
              h.factory_lat, h.factory_lng, localLat, localLng,
              windFromDeg, windSpeedKmh, h.max_plume_km, (h.plume_cone_deg ?? 90) / 2
            )).map(h => (
              <li key={h.hotspot_id} className="flex items-center justify-between rounded-md border border-[var(--line)] px-3 py-1.5 text-xs">
                <span className="font-semibold">{h.factory_name || h.factory_name_bn}</span>
                <span className="text-[var(--ink-3)]">{h.distance_km} km, {h.primary_pollutant}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {communitySpray.length > 0 && (
        <div className="border-t border-[var(--line)] px-4 py-3">
          <p className="m-0 mb-2 text-xs font-semibold text-[var(--chem-ink)]">Neighbour sprays within 3 km</p>
          <ul className="m-0 grid list-none gap-1.5 p-0">
            {communitySpray.map(sp => (
              <li key={sp.spray_id} className="flex items-center justify-between rounded-md border border-[var(--line)] px-3 py-1.5 text-xs">
                <span><strong>{sp.land_name}</strong> <span className="text-[var(--ink-3)]">{sp.chemical_name}</span></span>
                <span className="text-right">{Math.round(sp.distance_m)} m, {sp.hours_remaining.toFixed(0)} h left</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!alert && hotspots.length > 0 && (
        <p className="m-0 border-t border-[var(--line)] px-4 py-3 text-xs text-[var(--biotic-ink)]">
          With today&apos;s wind, no factory smoke reaches your farm{plots.length > 0 ? ` or any of your ${plots.length} ${plots.length === 1 ? 'plot' : 'plots'}` : ''}.
        </p>
      )}
    </div>
  )
})

export default OverviewMap
