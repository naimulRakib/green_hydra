'use client'

import dynamic from 'next/dynamic'
import type { FieldMapProps } from './FieldMap'

export type { MapPoint, PickerProps, FieldMapProps } from './FieldMap'

// Leaflet is browser-only, so the map is loaded client-side with a fixed-height
// placeholder: no layout shift while it loads.
const FieldMap = dynamic(() => import('./FieldMap'), {
  ssr: false,
  loading: () => (
    <div role="status" style={{ height: 360, display: 'grid', placeItems: 'center', borderRadius: 'var(--radius)', border: '1px solid var(--line)', background: 'var(--surface-2)', color: 'var(--ink-3)' }}>
      Loading map… · মানচিত্র লোড হচ্ছে…
    </div>
  ),
})

export default function FieldMapClient(props: FieldMapProps) {
  return <FieldMap {...props} />
}
