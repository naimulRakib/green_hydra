'use client'

import { KIND_META } from '@/lib/map/pinSvg'
import { useMemo } from 'react'
import dynamic from 'next/dynamic'
import type { SatelliteWaterData } from '../actions/industrial'

const LeafletMap = dynamic(() => import('./LeafletMapInner'), {
  ssr: false,
  loading: () => (
    <div
      role="status"
      className="grid w-full place-items-center bg-[var(--surface-2)] text-sm text-[var(--ink-3)]"
      style={{ height: 'clamp(350px, 45vh, 480px)', minHeight: '350px' }}
    >
      Loading map
    </div>
  ),
})

export interface Hotspot {
  hotspot_id:        string
  factory_name:      string
  factory_name_bn:   string
  industry_type:     string
  factory_lat:       number   // ST_Y(location) from RPC
  factory_lng:       number   // ST_X(location) from RPC
  distance_km:       number
  max_plume_km:      number
  plume_cone_deg:    number
  wind_to_deg:       number   // precomputed in RPC: (wind_from + 180) % 360
  is_in_plume:       boolean
  primary_pollutant: string
  risk_level:        string
  remedy_id:         string | null
}

interface Props {
  hotspots:     Hotspot[]
  satelliteData?: SatelliteWaterData[]
  farmerLat:    number
  farmerLng:    number
  windFromDeg:  number
  windSpeedKmh: number
}

const RISK_LABEL: Record<string, { text: string; color: string }> = {
  Critical: { text: 'Critical', color: 'var(--danger)' },
  High:     { text: 'High', color: 'var(--chem-ink)' },
  Moderate: { text: 'Moderate', color: 'var(--ink-2)' },
}
const INDUSTRY: Record<string, string> = { Brick_Kiln: 'Brick kiln', Garment_Factory: 'Garment factory', Tannery: 'Tannery' }
const DIRS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest']

function Dot({ color, ring }: { color: string; ring?: boolean }) {
  return <span aria-hidden className="h-3 w-3 shrink-0 rounded-full" style={{ background: color, boxShadow: ring ? '0 0 0 1px var(--line-strong)' : undefined }} />
}

export default function ImpactMap({ hotspots, satelliteData = [], farmerLat, farmerLng, windFromDeg, windSpeedKmh }: Props) {
  // Guard: filter out any rows with missing coords before passing to Leaflet
  const validHotspots = useMemo(
    () => hotspots.filter(h =>
      typeof h.factory_lat === 'number' && !isNaN(h.factory_lat) &&
      typeof h.factory_lng === 'number' && !isNaN(h.factory_lng)
    ),
    [hotspots]
  )

  const inPlume = useMemo(() => validHotspots.filter(h => h.is_in_plume), [validHotspots])
  const windToDeg = (windFromDeg + 180) % 360
  const windCardinal = DIRS[Math.round(windToDeg / 45) % 8]

  return (
    <div className="card overflow-hidden p-0">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--line)] px-5 py-4">
        <div>
          <h3 className="m-0 flex items-center gap-2 text-[15px] font-semibold">
            <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: inPlume.length > 0 ? 'var(--danger)' : 'var(--biotic)' }} />
            Factories and smoke within 15 km
          </h3>
          <p className="m-0 mt-1 text-xs text-[var(--ink-3)]">
            Farm at {farmerLat.toFixed(4)}, {farmerLng.toFixed(4)}. Wind blowing {windCardinal} ({windToDeg}°)
            {windSpeedKmh < 2 ? ', calm.' : `, ${windSpeedKmh} km/h.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {inPlume.length > 0 && <span className="stat-badge" style={{ background: '#fdecea', color: 'var(--danger)' }}>{inPlume.length} smoke {inPlume.length === 1 ? 'plume' : 'plumes'} reaching you</span>}
          <span className="stat-badge stat-badge-neutral">{validHotspots.length} {validHotspots.length === 1 ? 'factory' : 'factories'}</span>
        </div>
      </div>

      <LeafletMap
        hotspots={validHotspots}
        satelliteData={satelliteData}
        farmerLat={farmerLat}
        farmerLng={farmerLng}
        windFromDeg={windFromDeg}
        windSpeedKmh={windSpeedKmh}
      />

      <div className="border-t border-[var(--line)] px-4 py-3">
        <p className="m-0 mb-2 text-xs font-semibold text-[var(--ink-2)]">Legend</p>
        <ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-1.5 p-0 text-xs text-[var(--ink-2)] sm:grid-cols-3">
          <li className="flex items-center gap-2"><Dot color={KIND_META.farm.color} ring />Your farm</li>
          <li className="flex items-center gap-2"><Dot color={KIND_META.factory.color} ring />Factory (red mark: smoke reaches you)</li>
          <li className="flex items-center gap-2"><Dot color="#a62a22" />Smoke reaching your farm</li>
          <li className="flex items-center gap-2"><Dot color="#9ca3af" />Smoke blowing elsewhere</li>
          <li className="flex items-center gap-2"><Dot color="#1f5f8b" />Satellite water reading</li>
          <li className="flex items-center gap-2"><Dot color="#c0392b" />Possible water pollution</li>
        </ul>
      </div>

      {inPlume.length > 0 && (
        <div className="border-t border-[var(--line)] px-4 py-3">
          <p className="m-0 mb-2 text-xs font-semibold text-[var(--danger)]">Factories whose smoke reaches your farm now</p>
          <ul className="m-0 grid list-none gap-1.5 p-0">
            {inPlume.map(spot => {
              const r = RISK_LABEL[spot.risk_level]
              return (
                <li key={spot.hotspot_id} className="flex items-center justify-between gap-3 rounded-md border border-[var(--line)] px-3 py-2 text-xs">
                  <div>
                    <p className="m-0 font-semibold">{spot.factory_name || spot.factory_name_bn}</p>
                    <p className="m-0 text-[var(--ink-3)]">{[INDUSTRY[spot.industry_type] ?? spot.industry_type, `${spot.distance_km} km away`, spot.primary_pollutant].filter(Boolean).join(', ')}</p>
                  </div>
                  {r && <span className="font-semibold" style={{ color: r.color }}>{r.text}</span>}
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {validHotspots.length > 0 && inPlume.length === 0 && (
        <p className="m-0 border-t border-[var(--line)] px-4 py-3 text-xs text-[var(--biotic-ink)]">
          With today&apos;s wind, smoke from the {validHotspots.length} nearby {validHotspots.length === 1 ? 'factory does' : 'factories do'} not reach your farm.
        </p>
      )}

      {validHotspots.length === 0 && (
        <p className="m-0 border-t border-[var(--line)] px-4 py-3 text-xs text-[var(--ink-3)]">No active factories are recorded within 15 km.</p>
      )}
    </div>
  )
}
