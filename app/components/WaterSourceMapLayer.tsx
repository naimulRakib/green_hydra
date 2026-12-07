'use client'

import { useEffect, useRef } from 'react'
import { RISK_CONFIG, WATER_TYPE_CONFIG, COLOR_OPTIONS } from '@/app/types/water'
import { popupHtml } from '@/lib/map/popup'
import { escapeHtml, pinHtml } from '@/lib/map/pinSvg'
import type { WaterSource, WaterColor } from '@/app/types/water'

type LeafletLatLngTuple = [number, number]

type LayerGroupLike = {
  clearLayers: () => void
  addTo: (m: unknown) => LayerGroupLike
}

type CircleLike = {
  addTo: (g: unknown) => CircleLike
  bindPopup: (html: string, opts?: Record<string, unknown>) => void
}

type MarkerLike = {
  addTo: (g: unknown) => MarkerLike
}

type LeafletGlobal = {
  layerGroup: () => LayerGroupLike
  circle: (latlng: LeafletLatLngTuple, opts: Record<string, unknown>) => CircleLike
  divIcon: (opts: Record<string, unknown>) => unknown
  marker: (latlng: LeafletLatLngTuple, opts: Record<string, unknown>) => MarkerLike
}

// Helper to get color label
const getColorLabel = (color: WaterColor | null): string => {
  if (!color) return 'Unknown'
  const option = COLOR_OPTIONS.find(c => c.value === color)
  return option?.label_bn ?? color
}

interface Props {
  map:            unknown       // Leaflet map instance
  waterSources:   WaterSource[]
  mapInitialized: boolean
}

export default function WaterSourceMapLayer({
  map,
  waterSources,
  mapInitialized,
}: Props) {
  const layerGroupRef = useRef<LayerGroupLike | null>(null)

  useEffect(() => {
    if (!mapInitialized || !map) return
    const L = (window as unknown as { L?: LeafletGlobal }).L
    if (!L) return

    // Clear previous layer
    if (layerGroupRef.current) {
      layerGroupRef.current.clearLayers()
    } else {
      layerGroupRef.current = L.layerGroup().addTo(map)
    }

    waterSources.forEach(src => {
      const cfg      = RISK_CONFIG[src.risk_zone]
      const typeInfo = WATER_TYPE_CONFIG[src.source_type]

      // Circle size based on how many farmers use it
      const radius = Math.max(40, Math.min(100, src.verified_count * 18))

      // Pulsing circle for danger/warning zones
      const isPulsing = src.risk_zone === 'danger' || src.risk_zone === 'warning'

      // Format distance
      const distanceStr = src.distance_m < 1000
        ? `${Math.round(src.distance_m)} m`
        : `${(src.distance_m / 1000).toFixed(1)} km`

      // Outer pulse ring (danger only)
      if (isPulsing) {
        L.circle([src.lat, src.lng], {
          radius:      radius * 2.5,
          color:       cfg.mapColor,
          fillColor:   cfg.mapColor,
          fillOpacity: 0.06,
          weight:      1,
          dashArray:   '4 4',
        }).addTo(layerGroupRef.current)
      }

      // Main circle marker
      const circle = L.circle([src.lat, src.lng], {
        radius,
        color:       cfg.mapColor,
        fillColor:   cfg.mapColor,
        fillOpacity: src.risk_zone === 'safe' ? 0.25 : 0.4,
        weight:      src.risk_zone === 'danger' ? 4 : 2.5,
      }).addTo(layerGroupRef.current)

      // Enhanced label marker with distance & status
      const hasSatelliteData = /satellite/i.test(src.risk_reason ?? '')
      const hasSurveyData = src.verified_count > 0 || src.last_color_report

      const labelIcon = L.divIcon({
        html: `
          <div style="display:flex;flex-direction:column;align-items:center;gap:2px;pointer-events:none;">
            ${pinHtml({ kind: 'water', size: 28, severity: src.risk_zone === 'danger' ? 3 : src.risk_zone === 'warning' ? 2 : 1 })}
            <span style="background:${cfg.mapColor};color:#fff;font-size:10px;font-weight:600;padding:1px 7px;border-radius:9px;white-space:nowrap;">${escapeHtml(cfg.label)}</span>
            <span style="background:#fff;color:#1f2a22;font-size:9px;font-weight:600;padding:1px 6px;border-radius:8px;white-space:nowrap;border:1px solid #d9dfda;">${distanceStr}${hasSatelliteData ? ', satellite' : ''}${hasSurveyData ? ', survey' : ''}</span>
          </div>`,
        iconSize:   [80, 70],
        iconAnchor: [40, 35],
        className:  '',
      })

      L.marker([src.lat, src.lng], { icon: labelIcon, interactive: false })
        .addTo(layerGroupRef.current)

      // Enhanced popup with satellite + survey data
      const sources = [hasSatelliteData ? 'satellite' : null, hasSurveyData ? 'farmer survey' : null].filter(Boolean).join(' and ')
      circle.bindPopup(popupHtml({
        kind: 'water',
        title: src.source_name_bn || typeInfo.label_bn,
        subtitle: `${typeInfo.label_bn}, ${distanceStr} away`,
        rows: [
          { label: 'Status', value: cfg.label, tone: src.risk_zone === 'safe' ? 'good' : src.risk_zone === 'watch' ? 'warn' : 'bad' },
          { label: 'Farmers reporting', value: src.verified_count },
          { label: 'Dead fish reports', value: src.fish_kill_reports > 0 ? src.fish_kill_reports : 'None', tone: src.fish_kill_reports > 0 ? 'bad' : 'neutral' },
          ...(src.last_color_report ? [{ label: 'Water colour (survey)', value: getColorLabel(src.last_color_report) }] : []),
          ...(src.factory_name_bn ? [{ label: 'Nearest factory', value: `${src.factory_name_bn}${src.distance_to_hotspot_m ? `, ${Math.round(src.distance_to_hotspot_m)} m` : ''}` }] : []),
          ...(sources ? [{ label: 'Based on', value: sources }] : []),
        ],
        note: src.risk_zone !== 'safe'
          ? 'Avoid using this water until it is checked. Report it to the Department of Environment.'
          : 'No warning signs reported for irrigation use.',
      }), { maxWidth: 280 })
    })

    return () => {
      if (layerGroupRef.current) {
        layerGroupRef.current.clearLayers()
      }
    }
  }, [map, waterSources, mapInitialized])

  return null  // No DOM output — works directly on Leaflet map
}
