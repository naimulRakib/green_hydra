'use client'
/**
 * LandDigest — client wrapper for OverviewMap + land cards.
 *
 * BUG FIX: `forwardRef: true` is NOT a valid option for next/dynamic in
 * Next.js 13+ App Router. Dynamic imports forward refs automatically when
 * the underlying component uses React.forwardRef. Removed the invalid option.
 */

import { useRef } from 'react'
import dynamic from 'next/dynamic'
import type { OverviewMapHandle, LandPlotOverview, HotspotOverview, CommunitySprayPlot, FieldReport } from './OverviewMap'
import type { WaterSource } from '@/app/types/water'
import type { SatelliteWaterData } from '../actions/industrial'

// forwardRef: true removed — invalid in Next.js 13+, refs work automatically
const OverviewMapDynamic = dynamic(() => import('./OverviewMap'), {
  ssr: false,
  loading: () => (
    <div
      className="bg-white rounded-2xl border border-gray-100 shadow-sm flex flex-col items-center justify-center gap-3"
      style={{ height: 'clamp(320px, 50vh, 520px)', minHeight: '320px' }}
    >
      <div className="w-8 h-8 border-3 border-green-600 border-t-transparent rounded-full animate-spin" />
      <p className="text-sm text-gray-500 font-medium">Loading the plot map</p>
    </div>
  ),
})

const CROP_LABEL: Record<string, string> = {
  rice_boro:      'Boro rice',
  rice_aman:      'Aman rice',
  rice_brri51:    'BRRI dhan51',
  rice_brri47:    'BRRI dhan47',
  rice_brri56:    'BRRI dhan56',
  jute:           'Jute',
  maize:          'Maize',
  mustard_tori7:  'Mustard',
  bitter_gourd:   'Bitter gourd',
}

const PH_LABEL: Record<string, string>  = { Acidic: 'Acidic', Normal: 'Normal', Alkaline: 'Alkaline' }
const PH_COLOR: Record<string, string>  = { Acidic: 'text-orange-600', Normal: 'text-green-600', Alkaline: 'text-blue-600' }
const PEST_LABEL: Record<string, string> = { medium: 'Medium', high: 'High' }
const PEST_COLOR: Record<string, string> = { medium: 'text-amber-600', high: 'text-red-600' }

interface ProfileData {
  land_id:        string
  soil_ph?:       string | null
  pest_level?:    string | null
  water_color?:   string | null
  smoke_exposure?: string | null
}

interface RiskPlot {
  land_id:       string
  land_name:     string
  land_name_bn:  string | null
  chemical_name: string | null
  spray_expires: string | null
  risk_level:    string
}

interface Props {
  farmerId:         string
  farmerLat:        number | null
  farmerLng:        number | null
  windFromDeg:      number
  windSpeedKmh:     number
  hotspots:         HotspotOverview[]
  plots:            LandPlotOverview[]
  profileMap:       Record<string, ProfileData>
  completedLandIds: string[]
  totalBigha:       number
  activeSprays:     number
  communitySpray:   CommunitySprayPlot[]
  riskPlots:        RiskPlot[]
  waterSources:     WaterSource[]
  satelliteData:    SatelliteWaterData[]
  fieldReports?:    FieldReport[]
}

export default function LandDigest({
  farmerId, farmerLat, farmerLng,
  windFromDeg, windSpeedKmh,
  hotspots, plots,
  profileMap, completedLandIds,
  totalBigha, activeSprays, riskPlots, communitySpray, waterSources, satelliteData, fieldReports,
}: Props) {
  const mapRef = useRef<OverviewMapHandle>(null)

  function flyTo(plot: LandPlotOverview) {
    mapRef.current?.flyToPlot(plot)
    document.getElementById('overview-map-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const stats = [
    { label: 'Plots',         value: plots.length,          unit: '',        color: '#3b82f6' },
    { label: 'Total area',    value: totalBigha.toFixed(2), unit: 'bigha',   color: '#8b5cf6' },
    { label: 'Active sprays', value: activeSprays,          unit: 'plots',   color: '#ef4444' },
  ]

  return (
    <div className="space-y-4">

      {/* ── Overview Map ── */}
      <div id="overview-map-anchor">
        <OverviewMapDynamic
          ref={mapRef}
          farmerId={farmerId}
          farmerLat={farmerLat}
          farmerLng={farmerLng}
          windFromDeg={windFromDeg}
          windSpeedKmh={windSpeedKmh}
          hotspots={hotspots}
          plots={plots}
          communitySpray={communitySpray}
          waterSources={waterSources}
          satelliteData={satelliteData}
          fieldReports={fieldReports}
        />
      </div>

      {/* ── Land digest cards ── */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-gray-800">Your plots</h2>
          <a href="?tab=land" className="text-xs text-green-600 font-medium hover:underline">All plots →</a>
        </div>

        {/* Stats row */}
        <div className="grid grid-cols-3 gap-3">
          {stats.map((s, i) => (
            <div key={i} className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 relative overflow-hidden">
              <div className="absolute top-0 left-0 right-0 h-1" style={{ background: s.color }} />
              <div className="text-2xl font-bold mt-1" style={{ color: s.color }}>{s.value}</div>
              <div className="text-xs text-gray-500 mt-1">{s.label}</div>
              <div className="text-xs text-gray-400">{s.unit}</div>
            </div>
          ))}
        </div>

        {/* Active spray warning list */}
        {riskPlots.length > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
            <p className="text-xs font-semibold text-amber-800 mb-2">Active spray warnings</p>
            <div className="space-y-2">
              {riskPlots.map(p => (
                <div
                  key={p.land_id}
                  className="flex items-center justify-between text-xs bg-white rounded-lg px-3 py-2 border border-amber-100"
                >
                  <div>
                    <span className="font-semibold text-gray-800">{p.land_name || p.land_name_bn}</span>
                    {p.chemical_name && <span className="text-gray-400 ml-2">{p.chemical_name}</span>}
                  </div>
                  <span className="text-amber-600 font-medium">
                    {p.spray_expires
                      ? new Date(p.spray_expires).toLocaleDateString('en-GB')
                      : 'n/a'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Land cards */}
        {plots.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {plots.map(plot => {
              const prof      = profileMap[plot.land_id]
              const surveyed  = completedLandIds.includes(plot.land_id)
              const riskColor = ({ red: '#ef4444', yellow: '#f59e0b', green: '#22c55e' } as Record<string, string>)[plot.risk_level] ?? '#22c55e'
              const phStatus  = prof?.soil_ph

              return (
                <div key={plot.land_id} className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
                  <div className="h-1" style={{ background: riskColor }} />
                  <div className="p-4">

                    {/* Title row */}
                    <div className="flex items-start justify-between mb-3">
                      <div>
                        <p className="font-semibold text-gray-900 text-sm">{plot.land_name || plot.land_name_bn}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => flyTo(plot)}
                          className="flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-lg bg-blue-50 text-blue-600 border border-blue-200 hover:bg-blue-100 active:scale-95 transition-all"
                          title={`Show ${plot.land_name || plot.land_name_bn} on the map`}
                        >
                          <span>Show on map</span>
                        </button>
                        <div className="flex flex-col items-end gap-0.5">
                          <span className="text-xs font-medium text-gray-500">{plot.area_bigha?.toFixed(2)} bigha</span>
                          {surveyed
                            ? <span className="text-xs text-green-600 font-semibold">Surveyed</span>
                            : <span className="text-xs text-amber-600">No survey yet</span>}
                        </div>
                      </div>
                    </div>

                    {/* Details */}
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs mb-3">
                      {plot.zone_id && (
                        <><span className="text-gray-400">zone</span><span className="font-mono text-gray-700">{plot.zone_id}</span></>
                      )}
                      {plot.crop_id && (
                        <><span className="text-gray-400">Crop</span><span className="text-gray-700">{CROP_LABEL[plot.crop_id] ?? plot.crop_id}</span></>
                      )}
                      {phStatus && (
                        <><span className="text-gray-400">Soil pH (survey)</span>
                        <span className={`font-semibold ${PH_COLOR[phStatus] ?? 'text-gray-700'}`}>
                          {PH_LABEL[phStatus] ?? phStatus}
                        </span></>
                      )}
                      {prof?.pest_level && prof.pest_level !== 'Low' && (
                        <><span className="text-gray-400">Pest pressure</span>
                        <span className={`font-semibold ${PEST_COLOR[prof.pest_level.toLowerCase()] ?? 'text-gray-600'}`}>
                          {PEST_LABEL[prof.pest_level.toLowerCase()] ?? prof.pest_level}
                        </span></>
                      )}
                      {prof?.water_color && prof.water_color !== 'clear' && (
                        <><span className="text-gray-400">Water colour</span>
                        <span className="text-amber-600 font-semibold">{prof.water_color}</span></>
                      )}
                      {prof?.smoke_exposure && (
                        <><span className="text-gray-400">Smoke</span><span className="text-red-600 font-semibold">Reported recently</span></>
                      )}
                    </div>

                    {/* Spray badge */}
                    {plot.spray_active && plot.chemical_name && (
                      <div
                        className="text-xs px-2.5 py-1.5 rounded-lg font-medium"
                        style={{ background: riskColor + '18', color: riskColor }}
                      >
                        {plot.chemical_name}
                        {plot.spray_expires && `, until ${new Date(plot.spray_expires).toLocaleDateString('en-GB')}`}
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-dashed border-gray-200 p-8 text-center">
            <p className="text-sm font-medium text-gray-700 mb-1">No plots registered yet</p>
            <p className="text-xs text-gray-400 mb-3">Open the Land tab and draw the boundary of your plot.</p>
            <a
              href="?tab=land"
              className="inline-block px-4 py-2 text-xs font-semibold bg-green-600 text-white rounded-lg hover:bg-green-700"
            >
              Add a plot
            </a>
          </div>
        )}
      </div>
    </div>
  )
}
