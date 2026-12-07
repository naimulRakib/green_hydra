'use client'

import { BASEMAPS, type BasemapKey } from '@/lib/map/basemaps'

/**
 * Map ⇄ Satellite switch. Place it in a wrapper over the map, e.g.
 *   <div style={{ position: 'absolute', top: 10, right: 10, zIndex: 500 }}>
 * The label names what you will SWITCH TO, which is clearer than naming the current view.
 */
export default function BasemapToggle({ value, onChange }: { value: BasemapKey; onChange: (k: BasemapKey) => void }) {
  const next: BasemapKey = value === 'illustrated' ? 'satellite' : 'illustrated'
  const l = BASEMAPS[next].label
  return (
    <button
      type="button"
      className="btn-ghost"
      style={{ minHeight: 36, padding: '0 12px', fontSize: 13 }}
      onClick={() => onChange(next)}
      aria-label={`Switch to ${l.en} view`}
    >
      {l.en} · {l.bn}
    </button>
  )
}
