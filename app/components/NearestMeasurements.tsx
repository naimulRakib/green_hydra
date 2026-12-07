import { METALS, PRIMARY_LIMITS, nearestSites, shortCite, siteMax, type Metal } from '@/lib/literature/metals'

/**
 * Published soil metal measurements nearest to a plot. These are other researchers'
 * samples near this area, never a test of this field, and the panel says so.
 */
export default function NearestMeasurements({ lat, lng, metals = ['Cr', 'Cd', 'Pb', 'Ni'] }: { lat: number; lng: number; metals?: Metal[] }) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  const sites = nearestSites({ lat, lng }, 2)
  if (sites.length === 0) return null
  return (
    <section className="card grid gap-3 p-4" aria-labelledby="nm-title">
      <div>
        <h4 id="nm-title" className="m-0 text-sm font-semibold">Nearest published soil measurements</h4>
        <p className="m-0 mt-1 text-xs text-[var(--ink-3)]">
          Samples taken by other researchers near this plot. They show what has been measured in this area, not what is in your field.
          Only a soil test of your own plot can tell you that.
        </p>
      </div>
      {sites.map((s) => (
        <div key={s.key} className="grid gap-1.5">
          <p className="m-0 text-xs">
            <strong>{shortCite(s.source)}</strong>, {s.km.toFixed(1)} km away, highest zone mean shown
          </p>
          <table className="w-full text-xs" style={{ borderCollapse: 'collapse' }}>
            <thead>
              <tr className="text-left text-[var(--ink-3)]">
                <th className="py-1 font-medium">Metal</th>
                <th className="py-1 font-medium">Mean, mg/kg</th>
                <th className="py-1 font-medium">Guideline</th>
                <th className="py-1 font-medium">Ratio</th>
              </tr>
            </thead>
            <tbody>
              {metals.filter((m) => (METALS as readonly string[]).includes(m)).map((m) => {
                const best = siteMax(s, m)
                const limit = PRIMARY_LIMITS.values[m]
                if (!best) return null
                const ratio = limit ? best.mean / limit : null
                return (
                  <tr key={m} className="border-t border-[var(--line)]">
                    <td className="py-1">{m}</td>
                    <td className="py-1 tabular-nums">{best.mean.toLocaleString('en-US')}</td>
                    <td className="py-1 tabular-nums">{limit ?? 'not set'}</td>
                    <td className="py-1 tabular-nums" style={{ color: ratio != null && ratio > 1 ? 'var(--danger)' : undefined, fontWeight: ratio != null && ratio > 1 ? 600 : 400 }}>
                      {ratio == null ? 'n/a' : `${ratio.toFixed(ratio >= 10 ? 0 : 1)}×`}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="m-0 text-[11px] text-[var(--ink-3)]">
            {s.source.journal}, <a href={`https://doi.org/${s.source.doi}`} target="_blank" rel="noreferrer">doi:{s.source.doi}</a>. Guideline: {PRIMARY_LIMITS.name}, as printed in {PRIMARY_LIMITS.cited_in === s.source.id ? 'this paper' : 'Mizan et al. 2023'}.
          </p>
        </div>
      ))}
    </section>
  )
}
