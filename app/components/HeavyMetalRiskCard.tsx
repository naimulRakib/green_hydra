import Link from 'next/link'
import { getHeavyMetalReport, getPreScanMetalPrior } from '../actions/heavyMetalActions'

const METAL_NAME: Record<string, string> = {
  chromium: 'Chromium', lead: 'Lead', arsenic: 'Arsenic', cadmium: 'Cadmium',
  mixed: 'Mixed metals', iron: 'Iron', manganese: 'Manganese', mercury: 'Mercury',
}
const metalName = (m: string) => METAL_NAME[m.toLowerCase()] ?? m

const TONE = {
  critical: { fg: '#7d1d17', bg: 'var(--danger-soft)', label: 'Critical' },
  high:     { fg: 'var(--danger)', bg: 'var(--danger-soft)', label: 'High' },
  moderate: { fg: 'var(--warn)', bg: 'var(--warn-soft)', label: 'Moderate' },
  low:      { fg: 'var(--safe)', bg: 'var(--safe-soft)', label: 'Low' },
  watch:    { fg: 'var(--warn)', bg: 'var(--warn-soft)', label: 'Watch' },
} as const

function Stat({ label, value, sub, color }: { label: string; value: React.ReactNode; sub?: string; color?: string }) {
  return (
    <div className="rounded-[var(--radius-sm)] border border-[var(--line)] bg-white p-3">
      <p className="m-0 text-xs font-semibold text-[var(--ink-3)]">{label}</p>
      <p className="m-0 mt-1 text-xl font-semibold leading-none" style={{ color }}>{value}</p>
      {sub && <p className="m-0 mt-1 text-[11px] text-[var(--ink-3)]">{sub}</p>}
    </div>
  )
}

function MethodNote() {
  return (
    <p className="m-0 text-xs leading-relaxed text-[var(--ink-3)]">
      A risk score counts warning signs. It is not a soil measurement. <Link href="/research#metal" className="underline">How the score is built</Link>
    </p>
  )
}

export default async function HeavyMetalRiskCard({ landId, lat, lng }: { landId: string; lat?: number; lng?: number }) {
  const report = await getHeavyMetalReport(landId)

  if (!report) {
    if (lat != null && lng != null) {
      let prior: Awaited<ReturnType<typeof getPreScanMetalPrior>> | null = null
      try { prior = await getPreScanMetalPrior(landId, lat, lng) } catch { prior = null }

      if (prior && prior.prior_score > 0) {
        const t = TONE[prior.recommendation]
        return (
          <div className="card grid gap-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="m-0 text-[15px] font-semibold">Heavy metal risk before a scan</h3>
                <p className="m-0 mt-1 text-xs text-[var(--ink-3)]">From your zone record, factories on record and soil pH. Scan a leaf for the full score.</p>
              </div>
              <span className="stat-badge shrink-0" style={{ background: t.bg, color: t.fg }}>{t.label}</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Stat label="Prior score" value={prior.prior_score} sub="out of 100" color={t.fg} />
              <Stat label="Zone record" value={prior.zone_risk} sub="points" />
              <Stat label="Factories on record" value={prior.proximity_risk} sub="points, by count" />
            </div>
            <ul className="m-0 grid gap-1 pl-5 text-xs text-[var(--ink-2)]">
              {prior.known_metals.length > 0 && <li>Metals already recorded in this zone: {prior.known_metals.map(metalName).join(', ')}.</li>}
              {prior.arsenic_zone && prior.arsenic_zone !== 'Low' && <li>Arsenic zone class: {prior.arsenic_zone === 'High' ? 'High' : 'Medium'}.</li>}
              {prior.isric_ph != null && (
                <li>Soil pH {prior.isric_ph.toFixed(1)} {prior.isric_source === 'isric_soilgrids' ? '(ISRIC SoilGrids model estimate)' : '(default value, SoilGrids did not answer)'}.</li>
              )}
              <li>The factory points count all active factories on record, not their distance from this plot.</li>
            </ul>
            <MethodNote />
          </div>
        )
      }
    }

    return (
      <div className="card">
        <p className="m-0 text-sm text-[var(--ink-2)]">No heavy metal report for this plot yet. A score appears after a scan.</p>
      </div>
    )
  }

  const sev = (['critical', 'high', 'moderate', 'low'] as const).find((s) => s === report.severity) ?? 'low'
  const t = TONE[sev]
  const scorePct = Math.round(Number(report.confidence_score) * 100)
  const verified = report.verified === true
  const date = new Date(report.reported_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

  return (
    <div className="card grid gap-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="m-0 text-[15px] font-semibold">Heavy metal risk</h3>
          <p className="m-0 mt-1 text-xs text-[var(--ink-3)]">
            {verified ? 'Verified report' : 'Model estimate from your last scan, not verified'}, {date}
          </p>
        </div>
        <span className="stat-badge shrink-0" style={{ background: t.bg, color: t.fg }}>{t.label}</span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Stat label="Likely metal" value={metalName(report.metal_type ?? 'mixed')} />
        <Stat label={verified ? 'Confidence' : 'Risk score'} value={scorePct} sub="out of 100" color={t.fg} />
      </div>

      {verified && report.notes && (
        <p className="m-0 rounded-[var(--radius-sm)] bg-[var(--surface-2)] p-3 text-sm leading-relaxed text-[var(--ink-2)]">{report.notes}</p>
      )}

      {scorePct >= 50 && (
        <div className="alert alert-danger text-sm">
          Crops from this plot may carry heavy metals. Get a laboratory soil or crop test before selling directly.
        </div>
      )}
      <MethodNote />
    </div>
  )
}
