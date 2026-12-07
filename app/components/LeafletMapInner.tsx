'use client'

import { useEffect, useRef, useState } from 'react'
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet'
import L from 'leaflet'
import { BASEMAPS, DEFAULT_BASEMAP, tileOptions, type BasemapKey } from '@/lib/map/basemaps'
import { popupHtml } from '@/lib/map/popup'
import { pinIcon } from '@/lib/map/markers'
import BasemapToggle from './map/BasemapToggle'
import type { Hotspot } from './ImpactMap'
import type { SatelliteWaterData } from '../actions/industrial'

// Fix Leaflet broken default icons in Next.js
// Moved to useEffect inside the component to prevent SSR errors

// Markers come from the shared map kit (lib/map): one style on every map.
// A factory's severity badge follows the same risk language as before:
// in the plume at Critical/High → red "!", other in-plume → amber "!", out of plume → none.
function factoryPin(inPlume: boolean, riskLevel: string) {
  const severity = !inPlume ? 1 : riskLevel === 'Critical' || riskLevel === 'High' ? 3 : 2
  return pinIcon({ kind: 'factory', severity, size: 34 })
}

// Compute pie-slice wedge polygon points
// windToDeg: direction wind blows TOWARD (0=N, 90=E, 180=S, 270=W)
function computePlumeWedge(
  factoryLat: number, factoryLng: number,
  windToDeg: number, radiusKm: number, halfAngleDeg: number,
  numPoints = 32
): [number, number][] {
  const R = 6371
  const toRad = (d: number) => (d * Math.PI) / 180
  const toDeg = (r: number) => (r * 180) / Math.PI
  const points: [number, number][] = [[factoryLat, factoryLng]]
  for (let i = 0; i <= numPoints; i++) {
    const bearing = toRad((windToDeg - halfAngleDeg) + (i / numPoints) * (halfAngleDeg * 2))
    const lat1 = toRad(factoryLat), lng1 = toRad(factoryLng), d = radiusKm / R
    const lat2 = Math.asin(
      Math.sin(lat1) * Math.cos(d) +
      Math.cos(lat1) * Math.sin(d) * Math.cos(bearing)
    )
    const lng2 = lng1 + Math.atan2(
      Math.sin(bearing) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(lat2)
    )
    points.push([toDeg(lat2), toDeg(lng2)])
  }
  points.push([factoryLat, factoryLng])
  return points
}

// Draws all plume wedges + reach circles using Leaflet imperatively
function PlumeLayer({ hotspots }: { hotspots: Hotspot[] }) {
  const map = useMap()
  const layersRef = useRef<(L.Polygon | L.Circle)[]>([])

  useEffect(() => {
    layersRef.current.forEach(l => l.remove())
    layersRef.current = []

    hotspots.forEach(spot => {
      // Skip any rows that somehow slipped through with bad coords
      if (!spot.factory_lat || !spot.factory_lng) return

      // Enhanced visibility for reach circle
      const reach = L.circle([spot.factory_lat, spot.factory_lng], {
        radius:      spot.max_plume_km * 1000,
        color:       spot.is_in_plume ? '#6b7280' : '#9ca3af', // Darker when active
        fillColor:   spot.is_in_plume ? '#6b7280' : '#9ca3af',
        fillOpacity: spot.is_in_plume ? 0.08 : 0.04,  // Slightly more visible
        weight:      spot.is_in_plume ? 1.5 : 1,     // Thicker border when active
        dashArray:   '8 6', // Better dash pattern
      }).addTo(map)
      layersRef.current.push(reach)

      // Directional wedge = actual wind plume direction
      const halfAngle  = (spot.plume_cone_deg ?? 60) / 2
      const windToDeg  = spot.wind_to_deg ?? 0
      const wedgePoints = computePlumeWedge(
        spot.factory_lat, spot.factory_lng,
        windToDeg, spot.max_plume_km, halfAngle
      )
      const color = spot.is_in_plume
        ? (spot.risk_level === 'Critical' ? '#dc2626' : spot.risk_level === 'High' ? '#ea580c' : '#f59e0b')
        : '#94a3b8'

      // Enhanced visibility for plume cones with dynamic CSS classes
      const plumeClassName = spot.is_in_plume
        ? (spot.risk_level === 'Critical' ? 'critical-plume' : 'danger-plume')
        : 'safe-plume'

      const wedge = L.polygon(wedgePoints, {
        color,
        fillColor:   color,
        fillOpacity: spot.is_in_plume ? 0.45 : 0.15,  // Increased from 0.20/0.06
        weight:      spot.is_in_plume ? 2.5  : 1.5,   // Increased stroke weight
        dashArray:   spot.is_in_plume ? undefined : '6 6', // Better dash pattern
        className:   plumeClassName, // Dynamic CSS classes for animation
      }).addTo(map)
      layersRef.current.push(wedge)
    })

    return () => {
      layersRef.current.forEach(l => l.remove())
      layersRef.current = []
    }
  }, [hotspots, map])

  return null
}

// Draws the satellite water quality grid blocks
function SatelliteWaterLayer({ satelliteData }: { satelliteData: SatelliteWaterData[] }) {
  const map = useMap()
  const layersRef = useRef<L.Rectangle[]>([])

  useEffect(() => {
    layersRef.current.forEach(l => l.remove())
    layersRef.current = []

    satelliteData.forEach(cell => {
      // Create a small grid cell (approx 1km x 1km box) around the center point
      const offsetLat = 0.0045; // roughly 500m
      const offsetLng = 0.0050; // roughly 500m
      
      const bounds: L.LatLngBoundsExpression = [
        [cell.lat - offsetLat, cell.lng - offsetLng],
        [cell.lat + offsetLat, cell.lng + offsetLng]
      ]

      // Determine color based on suspected pollution
      const color = cell.suspected_pollution ? '#ef4444' : '#3b82f6'

      const rect = L.rectangle(bounds, {
        color: color,
        fillColor: color,
        fillOpacity: 0.3,
        weight: 1,
        dashArray: '3 6'
      })

      // Add a popup with the satellite info
      rect.bindPopup(popupHtml({
        kind: 'water',
        title: 'Satellite water reading',
        rows: [
          { label: 'Turbidity', value: cell.turbidity.toFixed(1) },
          { label: 'Colour estimate', value: cell.color_estimate },
          { label: 'Pollution likelihood', value: cell.suspected_pollution ? 'High' : 'Normal', tone: cell.suspected_pollution ? 'bad' : 'good' },
        ],
        note: 'A remote estimate, not a water test.',
      }))

      rect.addTo(map)
      layersRef.current.push(rect)
    })

    return () => {
      layersRef.current.forEach(l => l.remove())
      layersRef.current = []
    }
  }, [satelliteData, map])

  return null
}

// Wind arrow marker (non-interactive)
function WindArrow({
  lat, lng, windToDeg, speedKmh,
}: {
  lat: number; lng: number; windToDeg: number; speedKmh: number
}) {
  const map = useMap()
  const ref = useRef<L.Marker | null>(null)

  useEffect(() => {
    ref.current?.remove()
    const label = speedKmh < 2 ? 'Calm' : `${speedKmh} km/h`
    const icon = L.divIcon({
      className: '',
      html: `
        <div style="display:flex;flex-direction:column;align-items:center;gap:2px;transform:translate(-50%,-50%)">
          <div style="
            width:32px;height:32px;border-radius:50%;
            background:rgba(255,255,255,0.95);border:1.5px solid #94a3b8;
            box-shadow:0 1px 6px rgba(0,0,0,0.15);
            display:flex;align-items:center;justify-content:center;
            transform:rotate(${windToDeg}deg);font-size:16px;
          ">↑</div>
          <span style="
            font-size:9px;font-weight:600;color:#475569;
            background:white;padding:1px 5px;border-radius:4px;
            border:1px solid #e2e8f0;white-space:nowrap;
          ">${label}</span>
        </div>`,
      iconSize: [70, 50], iconAnchor: [35, 25],
    })
    ref.current = L.marker([lat, lng], {
      icon, interactive: false, zIndexOffset: -100,
    }).addTo(map)
    return () => { ref.current?.remove() }
  }, [map, lat, lng, windToDeg, speedKmh])

  return null
}

const INDUSTRY: Record<string, string> = {
  Brick_Kiln: 'Brick kiln', Garment_Factory: 'Garment factory', Tannery: 'Tannery',
}

interface Props {
  hotspots:     Hotspot[]
  satelliteData?: SatelliteWaterData[]
  farmerLat:    number
  farmerLng:    number
  windFromDeg:  number
  windSpeedKmh: number
}

export default function LeafletMapInner({
  hotspots, satelliteData = [], farmerLat, farmerLng, windFromDeg, windSpeedKmh,
}: Props) {
  useEffect(() => {
    // Fix Leaflet broken default icons in Next.js (client-side only)
    if (typeof window !== 'undefined' && L.Icon?.Default?.prototype) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (L.Icon.Default.prototype as any)._getIconUrl
      L.Icon.Default.mergeOptions({
        iconUrl:       '/leaflet/marker-icon.png',
        iconRetinaUrl: '/leaflet/marker-icon-2x.png',
        shadowUrl:     '/leaflet/marker-shadow.png',
      })
    }
  }, [])

  const [base, setBase] = useState<BasemapKey>(DEFAULT_BASEMAP)
  const windToDeg = (windFromDeg + 180) % 360

  return (
    <div style={{ position: 'relative' }}>
    <MapContainer
      center={[farmerLat, farmerLng]}
      zoom={13}
      style={{
        height: 'clamp(350px, 45vh, 480px)',
        width: '100%',
        minHeight: '350px'
      }}
      scrollWheelZoom={false}
    >
      <TileLayer key={base} url={BASEMAPS[base].url} {...tileOptions(base)} />

      <SatelliteWaterLayer satelliteData={satelliteData} />
      <PlumeLayer hotspots={hotspots} />

      <WindArrow
        lat={farmerLat + 0.013}
        lng={farmerLng - 0.020}
        windToDeg={windToDeg}
        speedKmh={windSpeedKmh}
      />

      {/* Farmer marker */}
      <Marker position={[farmerLat, farmerLng]} icon={pinIcon({ kind: 'farm', size: 40 })} title="Your farm">
        <Popup>
          <div dangerouslySetInnerHTML={{ __html: popupHtml({ kind: 'farm', title: 'Your farm', subtitle: `${farmerLat.toFixed(4)}, ${farmerLng.toFixed(4)}` }) }} />
        </Popup>
      </Marker>

      {/* Factory markers — coords guaranteed valid by ImpactMap filter */}
      {hotspots.map(spot => (
        <Marker
          key={spot.hotspot_id}
          position={[spot.factory_lat, spot.factory_lng]}
          icon={factoryPin(spot.is_in_plume, spot.risk_level)}
          title={spot.factory_name || spot.factory_name_bn}
        >
          <Popup maxWidth={260}>
            <div dangerouslySetInnerHTML={{ __html: popupHtml({
              kind: 'factory',
              title: spot.factory_name || spot.factory_name_bn,
              subtitle: INDUSTRY[spot.industry_type] ?? spot.industry_type,
              rows: [
                { label: 'Distance', value: `${spot.distance_km} km` },
                { label: 'Plume reach', value: `${spot.max_plume_km} km` },
                { label: 'Plume angle', value: `${spot.plume_cone_deg}°` },
                { label: 'Main pollutant', value: spot.primary_pollutant },
                { label: 'Risk level', value: spot.risk_level, tone: spot.risk_level === 'Critical' ? 'bad' : spot.risk_level === 'High' ? 'warn' : 'neutral' },
                { label: 'Smoke toward you', value: spot.is_in_plume ? 'Yes' : 'No', tone: spot.is_in_plume ? 'bad' : 'good' },
              ],
            }) }} />
          </Popup>
        </Marker>
      ))}
    </MapContainer>
    <div style={{ position: 'absolute', top: 10, right: 10, zIndex: 500 }}><BasemapToggle value={base} onChange={setBase} /></div>
    </div>
  )
}
