import type { Metadata } from 'next'
import Link from 'next/link'
import { createClient } from '@/app/utils/supabase/server'
import HeavyMetalMap from '../components/HeavyMetalMap'
import FeedExplorer from './FeedExplorer'
import {
  DATASET, LIMIT_SETS, PRIMARY_LIMITS, METALS, mappedSites, shortCite, sourceOf, exceedance, literatureFlatRows,
  type Metal, type MetalRow,
} from '@/lib/literature/metals'
import { toCsv } from '@/lib/partners/feed'

export const metadata: Metadata = {
  title: 'Data sharing',
  description: 'Who can use AgroSentinel data, the partner API, and the published soil measurements behind the heavy metal map.',
}

const ROLES = [
  {
    role: 'Government', id: 'government',
    gets: 'Factories on record with plume settings, heavy metal reports marked verified or model estimate, satellite water flags, and the published soil reference.',
    use: 'Choose where to send an inspection team or a soil sampling trip.',
  },
  {
    role: 'Insurance', id: 'insurance',
    gets: 'Per plot: crop, area, latest risk score and level, the main threat, and whether an example trigger rule would fire.',
    use: 'Test a parametric cover idea against real risk scores before writing a policy.',
  },
  {
    role: 'Exporter', id: 'export',
    gets: 'Per plot screening checklist from survey answers and the risk score. Soil metal test is always marked not measured.',
    use: 'Decide which plots need a residue or soil test before buying.',
  },
  {
    role: 'Research NGO', id: 'ngo',
    gets: 'Shares of survey answers with their denominators, parcels by zone and crop, and the published soil reference.',
    use: 'Plan field studies and compare farmer reports with published measurements.',
  },
]

const NEVER = ['Farmer names or phone numbers', 'Plot coordinates or boundaries', 'Leaf photos', 'Any farmer who has not switched on data sharing']

function fmt(n: number): string {
  return n >= 100 ? Math.round(n).toLocaleString('en-US') : String(Number(n.toPrecision(3)))
}

function Section({ id, eyebrow, title, lead, children }: { id: string; eyebrow: string; title: string; lead?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 py-10 sm:py-14">
      <div className="container-x grid grid-cols-[minmax(0,1fr)] gap-6">
        <header className="grid max-w-3xl gap-2">
          <p className="eyebrow">{eyebrow}</p>
          <h2 className="font-[family-name:var(--font-display)] text-[clamp(1.5rem,3vw,2.1rem)] leading-tight">{title}</h2>
          {lead && <p className="text-[15.5px] leading-relaxed text-[var(--ink-2)]">{lead}</p>}
        </header>
        {children}
      </div>
    </section>
  )
}

const th = 'px-3 py-2 text-left font-semibold whitespace-nowrap'
const td = 'px-3 py-2 align-top'

export default async function DataPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  const rows = DATASET.rows
  const csv = toCsv(literatureFlatRows())
  const csvHref = `data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`
  const jsonHref = `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(DATASET, null, 2))}`
  const site = mappedSites()[0]

  // Example 1: exceedance ratio for chromium at every non control row
  const ex1 = rows.filter((r) => !r.control && r.values.Cr).map((r) => ({ r, ratio: exceedance(r, 'Cr')! }))

  // Example 2: the guideline you choose changes the count of exceedances
  const pairs = rows.filter((r) => !r.control).flatMap((r) => METALS.filter((m) => r.values[m]).map((m) => ({ r, m })))
  const ex2 = LIMIT_SETS.map((set) => {
    const judged = pairs.filter(({ m }) => set.values[m] != null)
    const over = judged.filter(({ r, m }) => r.values[m]!.mean > set.values[m]!)
    return { set, judged: judged.length, over: over.length }
  })

  // Example 3: contamination factor, site mean divided by the same paper's control mean
  const ex3: Array<{ r: MetalRow; ctrl: MetalRow; m: Metal; cf: number }> = []
  for (const ctrl of rows.filter((r) => r.control)) {
    for (const r of rows.filter((x) => x.source === ctrl.source && !x.control)) {
      for (const m of ['Cr', 'Cd'] as Metal[]) {
        const a = r.values[m]?.mean, b = ctrl.values[m]?.mean
        if (a != null && b) ex3.push({ r, ctrl, m, cf: a / b })
      }
    }
  }

  return (
    <>
      <section className="border-b border-[var(--line)] bg-white py-12 sm:py-16">
        <div className="container-x grid max-w-3xl gap-4">
          <p className="eyebrow">Data sharing</p>
          <h1 className="font-[family-name:var(--font-display)] text-[clamp(1.9rem,4.4vw,2.9rem)] leading-tight">
            Who can use the data, what they get, and the raw numbers behind the map
          </h1>
          <p className="text-[16.5px] leading-relaxed text-[var(--ink-2)]">
            Farmers decide. Only farmers who switch on data sharing appear in any feed, and nobody receives names, phone numbers or plot locations.
            The published soil measurements on this page are open, and every value points to the table it came from.
          </p>
          <nav aria-label="On this page" className="flex flex-wrap gap-2 text-sm">
            <a href="#roles" className="btn-ghost no-underline">Who gets what</a>
            <a href="#api" className="btn-ghost no-underline">Live API</a>
            <a href="#raw" className="btn-ghost no-underline">Raw soil data</a>
            <a href="#examples" className="btn-ghost no-underline">Worked examples</a>
          </nav>
        </div>
      </section>

      <Section id="roles" eyebrow="Part 1" title="Who gets what" lead="Four kinds of partner. Each gets a different slice of the same consented data, cut to what that partner needs.">
        <div className="grid gap-3 md:grid-cols-2">
          {ROLES.map((r) => (
            <div key={r.id} className="card grid content-start gap-2">
              <h3 className="m-0 text-[16px] font-semibold">{r.role}</h3>
              <p className="m-0 text-sm leading-relaxed text-[var(--ink-2)]"><strong>Gets:</strong> {r.gets}</p>
              <p className="m-0 text-sm leading-relaxed text-[var(--ink-2)]"><strong>Typical use:</strong> {r.use}</p>
            </div>
          ))}
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-4">
            <p className="m-0 text-sm font-semibold">Nobody receives</p>
            <ul className="m-0 mt-2 grid gap-1 pl-5 text-sm text-[var(--ink-2)]">{NEVER.map((n) => <li key={n}>{n}</li>)}</ul>
          </div>
          <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-4">
            <p className="m-0 text-sm font-semibold">Rules every feed follows</p>
            <ul className="m-0 mt-2 grid gap-1 pl-5 text-sm text-[var(--ink-2)]">
              <li>Consent is checked on every request, so switching it off removes the farmer at once.</li>
              <li>A missing value is sent as null. The feed never fills a gap with a typical number.</li>
              <li>Model scores are labelled as estimates. Only lab or agronomist checked reports are called verified.</li>
              <li>CSV cells that start with = + or @ are escaped so a spreadsheet cannot run them.</li>
            </ul>
          </div>
        </div>
      </Section>

      <Section id="api" eyebrow="Part 2" title="Live partner API" lead="Run the real feed for each role and see the exact response. It is built on the server from the live database.">
        <FeedExplorer signedIn={!!user} />
      </Section>

      <Section
        id="raw"
        eyebrow="Part 3"
        title="Raw soil data"
        lead={<>Soil metal means from {DATASET.sources.length} peer reviewed studies around Dhaka, in {DATASET.units}, copied from the tables named in each row. Control rows are the comparison soils chosen by each paper.</>}
      >
        <div className="flex flex-wrap gap-2">
          <a href={csvHref} download="agrosentinel-soil-metals-literature.csv" className="btn-primary no-underline">Download CSV</a>
          <a href={jsonHref} download="agrosentinel-soil-metals-literature.json" className="btn-ghost no-underline">Download JSON</a>
        </div>

        <div className="card overflow-x-auto p-0">
          <table className="w-full min-w-[860px] border-collapse text-[13px]">
            <caption className="px-3 py-2 text-left text-xs text-[var(--ink-3)]">Mean values. Cells left blank were not reported for that site.</caption>
            <thead>
              <tr className="bg-[var(--surface-2)]">
                <th scope="col" className={th}>Site</th>
                <th scope="col" className={th}>n</th>
                {METALS.map((m) => <th key={m} scope="col" className={`${th} text-right`}>{m}</th>)}
                <th scope="col" className={th}>Source</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-t border-[var(--line)]" style={r.control ? { background: 'var(--surface-2)' } : undefined}>
                  <th scope="row" className={`${td} text-left font-medium`}>{r.site}{r.control && <span className="ml-1 text-xs font-normal text-[var(--ink-3)]">(control)</span>}</th>
                  <td className={td}>{r.n ?? ''}</td>
                  {METALS.map((m) => {
                    const v = r.values[m]?.mean
                    const over = v != null && PRIMARY_LIMITS.values[m] != null && v > PRIMARY_LIMITS.values[m]!
                    return <td key={m} className={`${td} mono text-right`} style={over ? { color: 'var(--danger)', fontWeight: 600 } : undefined}>{v == null ? '' : fmt(v)}</td>
                  })}
                  <td className={`${td} whitespace-nowrap text-[var(--ink-3)]`}>{shortCite(sourceOf(r))}, {r.ref}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-[var(--line-strong)]">
                <th scope="row" className={`${td} text-left font-semibold`}>{PRIMARY_LIMITS.name}</th>
                <td className={td} />
                {METALS.map((m) => <td key={m} className={`${td} mono text-right font-semibold`}>{PRIMARY_LIMITS.values[m] ?? ''}</td>)}
                <td className={`${td} text-[var(--ink-3)]`}>as printed in {shortCite(DATASET.sources.find((s) => s.id === PRIMARY_LIMITS.cited_in)!)}, {PRIMARY_LIMITS.ref}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="m-0 text-xs text-[var(--ink-3)]">Red values are above the {PRIMARY_LIMITS.name}. Guideline values are secondary citations as printed in the papers. Check the primary standard before quoting one as a legal limit.</p>

        {site && <HeavyMetalMap plots={[]} centerLat={site.lat} centerLng={site.lng} />}

        <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-4">
          <p className="m-0 text-sm font-semibold">How to cite</p>
          <p className="m-0 mt-1 text-sm text-[var(--ink-2)]">Cite the original papers, not this app. Locations marked approximate are the study area centre, not a sampling point.</p>
          <ol className="m-0 mt-2 grid gap-2 pl-5 text-[13px] leading-relaxed text-[var(--ink-2)]">
            {DATASET.sources.map((s) => (
              <li key={s.id}>
                {s.authors} ({s.year}). {s.title}. <em>{s.journal}</em>.{' '}
                <a href={`https://doi.org/${s.doi}`} target="_blank" rel="noopener noreferrer">doi:{s.doi}</a>
              </li>
            ))}
          </ol>
        </div>
      </Section>

      <Section id="examples" eyebrow="Part 4" title="Worked examples" lead="Three ways to use the raw numbers. Each result below is computed from the table above when the page loads.">
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="card grid content-start gap-3">
            <h3 className="m-0 text-[15px] font-semibold">1. How far above the guideline</h3>
            <p className="m-0 mono rounded bg-[var(--surface-2)] px-2 py-1.5 text-[12.5px]">ratio = site mean ÷ guideline value</p>
            <table className="w-full border-collapse text-[12.5px]">
              <thead><tr className="text-left text-[var(--ink-3)]"><th className="py-1 font-semibold">Chromium site</th><th className="py-1 text-right font-semibold">mg/kg</th><th className="py-1 text-right font-semibold">ratio</th></tr></thead>
              <tbody>
                {ex1.map(({ r, ratio }, i) => (
                  <tr key={i} className="border-t border-[var(--line)]">
                    <td className="py-1 pr-2">{r.site.replace(/\s*\(.*\)$/, '')}</td>
                    <td className="mono py-1 text-right">{fmt(r.values.Cr!.mean)}</td>
                    <td className="mono py-1 text-right" style={{ color: ratio > 1 ? 'var(--danger)' : 'var(--safe)' }}>{ratio.toFixed(ratio >= 10 ? 0 : 2)}×</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="m-0 text-xs text-[var(--ink-3)]">Guideline: {PRIMARY_LIMITS.values.Cr} mg/kg ({PRIMARY_LIMITS.name}).</p>
          </div>

          <div className="card grid content-start gap-3">
            <h3 className="m-0 text-[15px] font-semibold">2. The guideline you pick changes the answer</h3>
            <p className="m-0 mono rounded bg-[var(--surface-2)] px-2 py-1.5 text-[12.5px]">count of site and metal pairs with mean &gt; limit</p>
            <table className="w-full border-collapse text-[12.5px]">
              <thead><tr className="text-left text-[var(--ink-3)]"><th className="py-1 font-semibold">Limit set</th><th className="py-1 text-right font-semibold">above</th></tr></thead>
              <tbody>
                {ex2.map(({ set, judged, over }) => (
                  <tr key={set.id} className="border-t border-[var(--line)]">
                    <td className="py-1 pr-2">{set.name}</td>
                    <td className="mono py-1 text-right">{over} of {judged}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="m-0 text-xs text-[var(--ink-3)]">Cadmium shows the gap most: the China limit is 0.6 mg/kg while the WHO/FAO value printed in the same paper is 3 mg/kg.</p>
          </div>

          <div className="card grid content-start gap-3">
            <h3 className="m-0 text-[15px] font-semibold">3. Compared with clean soil from the same study</h3>
            <p className="m-0 mono rounded bg-[var(--surface-2)] px-2 py-1.5 text-[12.5px]">factor = site mean ÷ control mean</p>
            <table className="w-full border-collapse text-[12.5px]">
              <thead><tr className="text-left text-[var(--ink-3)]"><th className="py-1 font-semibold">Site</th><th className="py-1 font-semibold">Metal</th><th className="py-1 text-right font-semibold">factor</th></tr></thead>
              <tbody>
                {ex3.map(({ r, m, cf }, i) => (
                  <tr key={i} className="border-t border-[var(--line)]">
                    <td className="py-1 pr-2">{r.site.replace(/\s*\(.*\)$/, '')}</td>
                    <td className="py-1">{m}</td>
                    <td className="mono py-1 text-right">{cf.toFixed(cf >= 10 ? 0 : 1)}×</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="m-0 text-xs text-[var(--ink-3)]">A local control removes the question of which national limit applies. Each paper chose its own control site.</p>
          </div>
        </div>

        <div className="rounded-[var(--radius)] border border-dashed border-[var(--line-strong)] p-4 text-sm leading-relaxed text-[var(--ink-2)]">
          <strong>Insurance example.</strong> The insurance feed carries <span className="mono">example_trigger_fired</span>, which is true when the latest
          risk level of a plot is HIGH or CRITICAL. It shows how a parametric rule could read the feed. It is not an insurance product.
          Run the Insurance role above to see it on live plots.
        </div>
        <p className="m-0 text-sm"><Link href="/research" className="font-semibold">How the heavy metal risk score is built</Link></p>
      </Section>
    </>
  )
}
