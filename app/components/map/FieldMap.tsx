'use client'

// Load through FieldMapClient (next/dynamic, ssr:false): Leaflet needs `window`.
import { useEffect, useMemo, useState } from 'react'
import { CircleMarker, MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import { BASEMAPS, DEFAULT_BASEMAP, tileOptions, type BasemapKey } from '@/lib/map/basemaps'
import { KIND_META, type PinKind } from '@/lib/map/pinSvg'
import { pinIcon, zoneBubble, type ZoneBubbleInput } from '@/lib/map/markers'
import MapLegend from './MapLegend'
import BasemapToggle from './BasemapToggle'

export interface MapPoint {
  id: string
  lat: number
  lng: number
  kind: PinKind
  severity?: 1 | 2 | 3
  title: string
  /** Extra lines for the popup (plain text; React escapes it). */
  details?: string[]
}

export interface PickerProps {
  value: { lat: number; lng: number } | null
  onChange: (lat: number, lng: number) => void
}

export interface FieldMapProps {
  points?: MapPoint[]
  zones?: ZoneBubbleInput[]
  /** Tap the map (or drag the pin) to choose a position. */
  picker?: PickerProps
  height?: number | string
  ariaLabel?: string
}

// Bangladesh centre, used only when there is nothing to frame.
const BD_CENTER: [number, number] = [23.8, 90.4]
// Above this many points, DOM pins get slow on phones: draw canvas dots instead.
const MAX_DOM_PINS = 300

function FitToData({ points, zones, skip }: { points: MapPoint[]; zones: ZoneBubbleInput[]; skip: boolean }) {
  const map = useMap()
  useEffect(() => {
    if (skip) return
    const pts: [number, number][] = [...points.map((p) => [p.lat, p.lng] as [number, number]), ...zones.map((z) => [z.lat, z.lng] as [number, number])]
    if (pts.length === 0) return
    if (pts.length === 1) { map.setView(pts[0], 13); return }
    map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 14 })
  }, [map, points, zones, skip])
  return null
}

function ZoneLayer({ zones }: { zones: ZoneBubbleInput[] }) {
  const map = useMap()
  useEffect(() => {
    if (zones.length === 0) return
    const group = L.layerGroup()
    for (const z of zones) for (const layer of zoneBubble(z)) group.addLayer(layer)
    group.addTo(map)
    return () => { group.remove() }
  }, [map, zones])
  return null
}

function PickerLayer({ picker }: { picker: PickerProps }) {
  const map = useMap()
  useMapEvents({ click: (e) => picker.onChange(e.latlng.lat, e.latlng.lng) })
  useEffect(() => {
    if (picker.value) map.setView([picker.value.lat, picker.value.lng], Math.max(map.getZoom(), 15), { animate: false })
    // Re-centre only when a position first appears, not on every drag.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, picker.value === null])
  if (!picker.value) return null
  return (
    <Marker
      position={[picker.value.lat, picker.value.lng]}
      icon={pinIcon({ kind: 'observation', size: 40 })}
      draggable
      title="Your position. Drag to adjust. · আপনার অবস্থান"
      eventHandlers={{ dragend: (e) => { const ll = (e.target as L.Marker).getLatLng(); picker.onChange(ll.lat, ll.lng) } }}
    />
  )
}

export default function FieldMap({ points = [], zones = [], picker, height = 360, ariaLabel = 'Map' }: FieldMapProps) {
  const [base, setBase] = useState<BasemapKey>(DEFAULT_BASEMAP)
  const bm = BASEMAPS[base]
  const dense = points.length > MAX_DOM_PINS

  const kinds = useMemo(() => {
    const k: PinKind[] = points.map((p) => p.kind)
    if (zones.length) k.push('zone')
    if (picker) k.push('observation')
    return k
  }, [points, zones, picker])
  const hasSeverity = points.some((p) => p.severity === 2 || p.severity === 3)

  return (
    <div role="region" aria-label={ariaLabel} style={{ position: 'relative', height, borderRadius: 'var(--radius)', overflow: 'hidden', border: '1px solid var(--line)' }}>
      <MapContainer
        center={BD_CENTER}
        zoom={7}
        preferCanvas
        scrollWheelZoom={false}
        style={{ height: '100%', width: '100%' }}
      >
        <TileLayer key={base} url={bm.url} {...tileOptions(base)} />
        <FitToData points={points} zones={zones} skip={!!picker} />
        <ZoneLayer zones={zones} />
        {picker && <PickerLayer picker={picker} />}

        {dense
          ? points.map((p) => (
              <CircleMarker key={p.id} center={[p.lat, p.lng]} radius={6}
                pathOptions={{ color: '#fff', weight: 1.5, fillColor: KIND_META[p.kind].color, fillOpacity: 0.95 }}>
                <Popup><strong>{p.title}</strong>{p.details?.map((d, i) => <div key={i}>{d}</div>)}</Popup>
              </CircleMarker>
            ))
          : points.map((p) => (
              <Marker key={p.id} position={[p.lat, p.lng]} icon={pinIcon({ kind: p.kind, severity: p.severity })} title={p.title} alt={p.title}>
                <Popup><strong>{p.title}</strong>{p.details?.map((d, i) => <div key={i}>{d}</div>)}</Popup>
              </Marker>
            ))}
      </MapContainer>

      <div style={{ position: 'absolute', top: 10, right: 10, zIndex: 500 }}>
        <BasemapToggle value={base} onChange={setBase} />
      </div>
      <div style={{ position: 'absolute', left: 10, bottom: 22, zIndex: 500 }}>
        <MapLegend kinds={kinds} showSeverity={hasSeverity} defaultOpen={new Set(kinds).size + (hasSeverity ? 2 : 0) <= 4} />
      </div>
      {picker && !picker.value && (
        <p className="alert alert-info" style={{ position: 'absolute', left: 10, right: 10, top: 10, zIndex: 500, margin: 0, maxWidth: 'calc(100% - 140px)' }} role="status">
          Tap the map to set your position. · অবস্থান ঠিক করতে মানচিত্রে ট্যাপ করুন।
        </p>
      )}
    </div>
  )
}
