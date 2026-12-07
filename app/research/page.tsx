import Link from 'next/link'
import type { Metadata } from 'next'
import { ArrowRight, ArrowDown } from 'lucide-react'
import HeavyMetalMap from '../components/HeavyMetalMap'
import PipelineDiagram from './PipelineDiagram'
import ScoreCalculator from './ScoreCalculator'
import {
  RESEARCH_FLOW, MEASURED, HEAVY_METAL_GROUPS, SCORE_CAP_REF, SEVERITY_REF, WRITE_BACK_REF, VERIFIED_ONLY_REF,
  codeUrl, type CodeRef, type FlowNode,
} from '@/lib/research/pipeline'
import { DATASET, mappedSites, shortCite } from '@/lib/literature/metals'

export const metadata: Metadata = {
  title: 'Research method',
  description: 'How AgroSentinel turns a leaf photo, a survey and public data into a verdict, and how the heavy metal risk score is built.',
}

const STATUS: Record<NonNullable<FlowNode['status']>, { text: string; bg: string; fg: string }> = {
  live:    { text: 'Decides the verdict', bg: 'var(--safe-soft)', fg: 'var(--safe)' },
  shadow:  { text: 'Shadow mode',         bg: 'var(--info-soft)', fg: 'var(--info)' },
  pending: { text: 'Waiting for field labels', bg: 'var(--warn-soft)', fg: 'var(--warn)' },
}
const MEASURE_STYLE = {
  measured:  { text: 'Measured',  fg: 'var(--safe)' },
  estimated: { text: 'Estimated', fg: 'var(--warn)' },
  not_yet:   { text: 'Not yet',   fg: 'var(--danger)' },
} as const

function CodeLink({ r, children }: { r: CodeRef; children?: React.ReactNode }) {
  return (
    <a href={codeUrl(r)} target="_blank" rel="noopener noreferrer" className="mono inline-flex min-h-6 items-center text-[11.5px] text-[var(--ink-3)] underline decoration-[var(--line-strong)] underline-offset-2 hover:text-[var(--ink)]">
      {children ?? `${r.file.split('/').pop()}:${r.line}`}
    </a>
  )
}

function Section({ id, eyebrow, title, children, lead }: { id: string; eyebrow: string; title: string; lead?: React.ReactNode; children: React.ReactNode }) {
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

export default function ResearchPage() {
  const site = mappedSites().find((s) => s.source.id === 'mizan2023') ?? mappedSites()[0]

  return (
    <>
      <section className="border-b border-[var(--line)] bg-white py-12 sm:py-16">
        <div className="container-x grid max-w-3xl gap-4">
          <p className="eyebrow">Research method</p>
          <h1 className="font-[family-name:var(--font-display)] text-[clamp(1.9rem,4.4vw,2.9rem)] leading-tight">
            How a leaf photo becomes a verdict, and what we have and have not measured
          </h1>
          <p className="text-[16.5px] leading-relaxed text-[var(--ink-2)]">
            Crop damage near factories has three common causes: disease, chemical smoke and heavy metals in soil or water.
            They can look alike on a leaf. AgroSentinel collects other evidence around the photo and lets rules decide between them.
            Every box on this page links to the line of code that does the work.
          </p>
          <nav aria-label="On this page" className="flex flex-wrap gap-2 text-sm">
            <a href="#flow" className="btn-ghost no-underline">Research flow</a>
            <a href="#metal" className="btn-ghost no-underline">Heavy metal pipeline</a>
            <a href="#try" className="btn-ghost no-underline">Try the score</a>
            <a href="#measured" className="btn-ghost no-underline">Measured or not</a>
            <a href="#map" className="btn-ghost no-underline">Published data map</a>
          </nav>
        </div>
      </section>

      <Section id="flow" eyebrow="Part 1" title="Research flow" lead="From what the farmer gives, through the evidence layers, to a decision, and then back to a check by people in the field.">
        <ol className="m-0 grid list-none gap-4 p-0 lg:grid-cols-4">
          {RESEARCH_FLOW.map((stage, si) => (
            <li key={stage.id} className="relative grid content-start gap-3">
              <h3 className="m-0 text-[15px] font-semibold">{stage.title}</h3>
              <ul className="m-0 grid list-none gap-2.5 p-0">
                {stage.nodes.map((n) => (
                  <li key={n.id} className="grid gap-1.5 rounded-[var(--radius)] border border-[var(--line)] bg-white p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="m-0 text-[14px] font-semibold">{n.title}</p>
                      {n.status && (
                        <span className="shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold" style={{ background: STATUS[n.status].bg, color: STATUS[n.status].fg }}>
                          {STATUS[n.status].text}
                        </span>
                      )}
                    </div>
                    <p className="m-0 text-[13px] leading-relaxed text-[var(--ink-2)]">{n.text}</p>
                    {n.ref && <CodeLink r={n.ref} />}
                  </li>
                ))}
              </ul>
              {si < RESEARCH_FLOW.length - 1 && (
                <>
                  <ArrowRight size={18} aria-hidden className="absolute -right-[15px] top-[42%] z-10 hidden rounded-full border border-[var(--line)] bg-white p-0.5 text-[var(--ink-3)] lg:block" />
                  <ArrowDown size={18} aria-hidden className="mx-auto text-[var(--ink-3)] lg:hidden" />
                </>
              )}
            </li>
          ))}
        </ol>
        <div className="rounded-[var(--radius)] border border-dashed border-[var(--line-strong)] p-4 text-sm leading-relaxed text-[var(--ink-2)]">
          <strong>The loop back.</strong> Field labels are the ground truth. When enough exist, <span className="mono">npm run eval</span> writes a dated
          result file, and only then can the fusion model be calibrated and allowed to change verdicts. No accuracy figure is shown anywhere in the
          app because none has been measured yet.
        </div>
      </Section>

      <Section
        id="metal"
        eyebrow="Part 2"
        title="Heavy metal pipeline"
        lead={<>The score is a weighted checklist, not a measurement. It says how many warning signs a plot has. Only the inputs below can raise it, and each weight is exactly the number in the code.</>}
      >
        <div className="card overflow-x-auto p-4">
          <div className="min-w-[680px]"><PipelineDiagram /></div>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {HEAVY_METAL_GROUPS.map((g) => (
            <div key={g.id} className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-4">
              <p className="m-0 text-sm font-semibold">{g.title}</p>
              <p className="m-0 mt-1 text-[13px] leading-relaxed text-[var(--ink-2)]">{g.source}</p>
              <p className="m-0 mt-2 flex flex-wrap gap-x-3 gap-y-1">
                {g.items.map((i) => <CodeLink key={i.id} r={i.ref}>{`+${i.weight.toFixed(2)} at line ${i.ref.line}`}</CodeLink>)}
              </p>
            </div>
          ))}
          <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-4 md:col-span-2">
            <p className="m-0 text-sm font-semibold">Rules after the sum</p>
            <ul className="m-0 mt-1 grid gap-1 pl-5 text-[13px] leading-relaxed text-[var(--ink-2)]">
              <li>The sum is capped at 1.00. <CodeLink r={SCORE_CAP_REF} /></li>
              <li>Bands: below 0.30 Low, from 0.30 Moderate, from 0.50 High, from 0.70 Critical. <CodeLink r={SEVERITY_REF} /></li>
              <li>Only reports marked verified are read as input. <CodeLink r={VERIFIED_ONLY_REF} /></li>
              <li>The app saves its own result as an unverified report when the score is 0.30 or more. <CodeLink r={WRITE_BACK_REF} /></li>
              <li>The wind and smoke model is scored in the chemical module only, so it is not counted twice.</li>
            </ul>
          </div>
        </div>
        <p className="m-0 max-w-3xl text-[13.5px] leading-relaxed text-[var(--ink-3)]">
          Limits of this method: the weights were set by the team and have not been fitted to laboratory data. A plot with no reports and no survey
          answers scores zero even if its soil is polluted. That is why the map below shows published soil measurements beside the score.
        </p>
      </Section>

      <Section id="try" eyebrow="Part 3" title="Try the score" lead="Tick the evidence a plot has. The result uses the same weights and bands as the app.">
        <ScoreCalculator />
      </Section>

      <Section id="measured" eyebrow="Part 4" title="What is measured and what is not">
        <div className="card overflow-x-auto p-0">
          <table className="w-full min-w-[560px] border-collapse text-sm">
            <thead>
              <tr className="bg-[var(--surface-2)] text-left">
                <th scope="col" className="px-4 py-2.5 font-semibold">Quantity</th>
                <th scope="col" className="px-4 py-2.5 font-semibold">Status</th>
                <th scope="col" className="px-4 py-2.5 font-semibold">How we get it</th>
              </tr>
            </thead>
            <tbody>
              {MEASURED.map((m) => (
                <tr key={m.item} className="border-t border-[var(--line)]">
                  <th scope="row" className="px-4 py-2.5 text-left font-medium">{m.item}</th>
                  <td className="px-4 py-2.5 font-semibold" style={{ color: MEASURE_STYLE[m.status].fg }}>{MEASURE_STYLE[m.status].text}</td>
                  <td className="px-4 py-2.5 text-[var(--ink-2)]">{m.how}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section
        id="map"
        eyebrow="Part 5"
        title="Published soil measurements"
        lead={<>Measured soil metal means from {DATASET.sources.length} peer reviewed studies ({DATASET.sources.map(shortCite).join(', ')}). Choose a metal to compare each site with the guideline.</>}
      >
        {site && <HeavyMetalMap plots={[]} centerLat={site.lat} centerLng={site.lng} />}
        <p className="m-0 text-sm">
          <Link href="/data" className="font-semibold">See the raw values and download them on the Data page</Link>
        </p>
      </Section>
    </>
  )
}
