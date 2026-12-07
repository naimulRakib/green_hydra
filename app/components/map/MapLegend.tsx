import { KIND_META, SEVERITY_COLOR, type PinKind } from '@/lib/map/pinSvg'

/**
 * Small legend card. List only the kinds present on the current map, so it
 * never explains markers the person cannot see. Pure markup: works in server
 * and client components. Place it with a wrapper, e.g.
 *   <div style={{ position: 'absolute', left: 10, bottom: 10, zIndex: 500 }}>
 */
export default function MapLegend({ kinds, showSeverity = false }: { kinds: PinKind[]; showSeverity?: boolean }) {
  const unique = [...new Set(kinds)]
  if (unique.length === 0 && !showSeverity) return null
  return (
    <div className="as-legend" role="group" aria-label="Map legend">
      <ul>
        {unique.map((k) => (
          <li key={k}>
            <span className="as-legend-dot" style={{ background: KIND_META[k].color }} aria-hidden />
            {KIND_META[k].label.en} · {KIND_META[k].label.bn}
          </li>
        ))}
        {showSeverity && (
          <>
            <li><span className="as-legend-dot as-legend-sev" style={{ background: SEVERITY_COLOR[2] }} aria-hidden>!</span>Medium severity · মাঝারি</li>
            <li><span className="as-legend-dot as-legend-sev" style={{ background: SEVERITY_COLOR[3] }} aria-hidden>!</span>High severity · বেশি</li>
          </>
        )}
      </ul>
    </div>
  )
}
