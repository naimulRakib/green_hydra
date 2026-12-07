'use client'

import dynamic from 'next/dynamic'
import type { EvidenceMiniMapProps } from './EvidenceMiniMap'

export type { EvidenceFactory } from './EvidenceMiniMap'

const Mini = dynamic(() => import('./EvidenceMiniMap'), {
  ssr: false,
  loading: () => <div style={{ height: 240, borderRadius: 'var(--radius)', background: 'var(--surface-2)' }} aria-hidden />,
})

/** Where the plot and nearby factories are, and which way the wind carries their smoke. Today's data, not the scan's. */
export default function EvidenceMiniMapClient(props: EvidenceMiniMapProps) {
  if (props.factories.length === 0) return null
  return (
    <figure className="card m-0 grid gap-2 p-3" aria-label="Nearby factories and wind direction">
      <figcaption className="text-sm font-semibold">
        Factories near this plot and the wind today · এই জমির কাছের কারখানা ও আজকের বাতাস
      </figcaption>
      <Mini {...props} />
      <p className="m-0 text-xs text-[var(--ink-3)]">
        Shaded areas show where wind is carrying smoke now; red means this plot is inside one. This is current map data, not a record of the day the leaf was photographed. · লাল মানে জমি ধোঁয়ার পথে। এটি বর্তমান তথ্য।
      </p>
    </figure>
  )
}
