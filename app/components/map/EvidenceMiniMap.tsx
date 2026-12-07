'use client'

// Static (non-interactive) map: the plot, nearby factories and each factory's downwind cone.
// Load through EvidenceMiniMapClient. Renders nothing when there is nothing to show.
import { MapContainer, Marker, Polygon, TileLayer } from 'react-leaflet'
import L from 'leaflet'
import { BASEMAPS, tileOptions } from '@/lib/map/basemaps'
import { pinIcon } from '@/lib/map/markers'
import { wedgePoints } from '@/lib/map/geo'

export interface EvidenceFactory {
  id: string
  name: string
  lat: number
  lng: number
  distance_km: number
  wind_to_deg: number
  max_plume_km: number
  plume_cone_deg: number
  is_in_plume: boolean
}

export interface EvidenceMiniMapProps {
  farm: { lat: number; lng: number }
  factories: EvidenceFactory[]
}

export default function EvidenceMiniMap({ farm, factories }: EvidenceMiniMapProps) {
  if (!Number.isFinite(farm.lat) || !Number.isFinite(farm.lng) || factories.length === 0) return null
  const cones = factories.map((f) => ({ f, pts: wedgePoints(f.lat, f.lng, f.wind_to_deg, f.max_plume_km, (f.plume_cone_deg ?? 90) / 2) }))
  const bounds = L.latLngBounds([[farm.lat, farm.lng], ...factories.map((f) => [f.lat, f.lng] as [number, number])])
  return (
    <MapContainer
      bounds={bounds} boundsOptions={{ padding: [28, 28], maxZoom: 14 }}
      dragging={false} scrollWheelZoom={false} doubleClickZoom={false} touchZoom={false}
      boxZoom={false} keyboard={false} zoomControl={false}
      style={{ height: 240, width: '100%', borderRadius: 'var(--radius)' }}
    >
      <TileLayer url={BASEMAPS.illustrated.url} {...tileOptions('illustrated')} />
      {cones.map(({ f, pts }) => (
        <Polygon key={`c-${f.id}`} positions={pts} interactive={false}
          pathOptions={f.is_in_plume
            ? { color: '#a62a22', fillColor: '#a62a22', fillOpacity: 0.2, weight: 1.5 }
            : { color: '#6b7280', fillColor: '#6b7280', fillOpacity: 0.07, weight: 1, dashArray: '4 6' }} />
      ))}
      {factories.map((f) => (
        <Marker key={`f-${f.id}`} position={[f.lat, f.lng]} interactive={false}
          icon={pinIcon({ kind: 'factory', size: 30, severity: f.is_in_plume ? 3 : 1, label: `${f.distance_km} km` })} />
      ))}
      <Marker position={[farm.lat, farm.lng]} interactive={false} icon={pinIcon({ kind: 'farm', size: 34 })} />
    </MapContainer>
  )
}
