import { ShieldAlert, ShieldCheck, CircleHelp, TriangleAlert } from 'lucide-react'
import { toBullets } from '@/lib/scanDisplay'

/**
 * The first thing a person sees after a scan: what is most likely, whether to
 * spray, how the three causes compare, why, and how to confirm.
 *
 * Honesty rules baked in:
 *  - Confidence is shown only when the server returned one, and is described
 *    as the model's own confidence, not a measured accuracy.
 *  - The three bars are evidence scores, not probabilities, and are labelled so.
 *  - "Spray blocked" mirrors the server's safety rules; this component never
 *    decides it.
 */

type Cause = 'biotic' | 'abiotic' | 'heavy_metal' | 'unknown'

export interface VerdictInput {
  final_diagnosis?: string
  disease_type?: string
  primary_cause?: Cause
  secondary_cause?: string | null
  confidence?: number
  spray_suppressed?: boolean
  reasoning_bn?: string
  remedy_bn?: string
  detection_scores?: {
    biotic?: { percentage: number; disease_name_bn?: string }
    abiotic?: { percentage: number }
    heavy_metal?: { percentage: number }
  }
  compound_stress?: { detected: boolean; compound_warning_bn?: string } | null
}

const CAUSE = {
  biotic:      { key: 'biotic', name: 'Crop disease',   short: 'Disease',  color: 'var(--biotic)', ink: 'var(--biotic-ink)', soft: 'var(--biotic-soft)', edge: '#b9d9bf' },
  abiotic:     { key: 'chem',   name: 'Chemical injury', short: 'Chemical', color: 'var(--chem)',   ink: 'var(--chem-ink)',   soft: 'var(--chem-soft)',   edge: '#e6c79b' },
  heavy_metal: { key: 'metal',  name: 'Heavy-metal stress', short: 'Metal', color: 'var(--metal)',  ink: 'var(--metal)',      soft: 'var(--metal-soft)',  edge: '#cbc4e6' },
  unknown:     { key: 'none',   name: 'Not sure yet',    short: 'Unclear',  color: 'var(--ink-2)',  ink: 'var(--ink-2)',     soft: 'var(--surface-2)',   edge: 'var(--line-strong)' },
} as const

const CONFIRM: Record<Cause, string> = {
  biotic: 'Look for spores or ooze with a hand lens, and confirm with your Upazila agriculture officer before spraying.',
  abiotic: 'Look for the same burn on weeds and other crops on the factory side, and note the dates of any smoke.',
  heavy_metal: 'Test the soil and irrigation water (XRF or ICP-MS through a lab) before the next planting.',
  unknown: 'Retake a clear photo in daylight, answer this week’s survey, and scan again in 7 days.',
}

function resolveCause(v: VerdictInput): Cause {
  if (v.primary_cause) return v.primary_cause
  if (v.disease_type === 'Abiotic') return 'abiotic'
  if (v.disease_type === 'Biotic') return 'biotic'
  return 'unknown'
}

export default function ScanVerdict({ result }: { result: VerdictInput }) {
  const cause = resolveCause(result)
  const c = CAUSE[cause]
  const scores = [
    { cause: 'biotic' as const,      pct: result.detection_scores?.biotic?.percentage },
    { cause: 'abiotic' as const,     pct: result.detection_scores?.abiotic?.percentage },
    { cause: 'heavy_metal' as const, pct: result.detection_scores?.heavy_metal?.percentage },
  ]
  const hasConfidence = typeof result.confidence === 'number'
  const suppressed = result.spray_suppressed === true

  // Mirrors the server's decision; only the wording depends on the cause.
  const banner = suppressed
    ? { Icon: ShieldAlert, title: 'Do not spray fungicide or pesticide',
        text: 'Pollution or metal evidence is strong. A chemical spray will not cure it and can add more damage.',
        style: { background: 'var(--danger-soft)', borderColor: '#efb4ae', color: '#6b1a15' } }
    : cause === 'unknown'
      ? { Icon: CircleHelp, title: 'No clear problem found',
          text: 'The evidence is weak or conflicting. Re-scan in 7 days before taking action.',
          style: { background: 'var(--surface-2)', borderColor: 'var(--line)', color: 'var(--ink)' } }
      : cause === 'biotic'
        ? { Icon: ShieldCheck, title: 'Pollution evidence does not block treatment',
            text: 'Still confirm the disease first (see below) before you buy or apply anything.',
            style: { background: 'var(--safe-soft)', borderColor: '#b3d6bd', color: '#124626' } }
        : { Icon: TriangleAlert, title: 'Check before you spray',
            text: 'The main cause looks non-biological, so a fungicide may not help. Follow the advice below and confirm first.',
            style: { background: 'var(--warn-soft)', borderColor: '#ecc98a', color: '#5c3300' } }

  return (
    <section aria-label="Scan result" className="overflow-hidden rounded-[14px] border bg-white" style={{ borderColor: c.edge }}>
      {/* Verdict header */}
      <div className="grid gap-4 p-5 sm:p-6 md:grid-cols-[1fr_auto] md:items-start" style={{ background: c.soft }}>
        <div className="grid gap-2">
          <p className="mono text-[11px] font-medium uppercase tracking-[.08em]" style={{ color: c.ink }}>
            {cause === 'unknown' ? 'Result' : 'Most likely'}
          </p>
          <h3 className="font-[family-name:var(--font-display)] text-[1.7rem] font-bold leading-tight sm:text-[2rem]" style={{ color: 'var(--ink)' }}>
            {c.name}
          </h3>
          {result.final_diagnosis && (
            <p lang="bn" className="text-[16px] font-medium text-[var(--ink-2)]">{result.final_diagnosis}</p>
          )}
          {result.secondary_cause && cause !== 'unknown' && (
            <p className="text-[13px] text-[var(--ink-2)]">Also possible: <b className="font-semibold">{String(result.secondary_cause).replace('_', ' ')}</b></p>
          )}
        </div>
        {hasConfidence && (
          <div className="rounded-lg bg-white/80 px-4 py-3 text-center ring-1 ring-black/5 md:min-w-[9.5rem]">
            <p className="m-0 font-[family-name:var(--font-display)] text-[1.9rem] font-bold leading-none tabular-nums">
              {Math.round((result.confidence as number) * 100)}%
            </p>
            <p className="mt-1 text-[11px] leading-tight text-[var(--ink-3)]">Model confidence.<br />Not a measured accuracy.</p>
          </div>
        )}
      </div>

      {/* Spray decision */}
      <div
        className="flex items-start gap-3 border-y px-5 py-4 sm:px-6"
        style={banner.style}
      >
        <banner.Icon size={26} className="mt-0.5 shrink-0" aria-hidden />
        <div className="grid gap-0.5">
          <p className="m-0 font-[family-name:var(--font-display)] text-[1.1rem] font-bold leading-snug">{banner.title}</p>
          <p className="m-0 text-[14px] leading-snug">{banner.text}</p>
        </div>
      </div>

      {/* Evidence comparison */}
      <div className="grid gap-3 px-5 py-5 sm:px-6">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <h4 className="font-[family-name:var(--font-body)] text-[13px] font-semibold text-[var(--ink-2)]">Evidence for each cause</h4>
          <p className="m-0 text-[12px] text-[var(--ink-3)]">Evidence scores, not probabilities. They do not add up to 100%.</p>
        </div>
        <ul className="grid gap-3">
          {scores.map(({ cause: k, pct }) => {
            const s = CAUSE[k]
            const known = typeof pct === 'number'
            return (
              <li key={k} className="grid grid-cols-[6.5rem_1fr_3rem] items-center gap-3 text-[14px] sm:grid-cols-[8rem_1fr_3rem]">
                <span className={`cause cause-${s.key} justify-self-start`} style={{ padding: '3px 9px', fontSize: 12 }}>{s.short}</span>
                <div className="h-3 overflow-hidden rounded-full bg-[var(--surface-2)]" role="img" aria-label={`${s.name}: ${known ? pct + ' percent' : 'not reported'}`}>
                  <div className="h-full rounded-full" style={{ width: `${known ? Math.max(2, Math.min(100, pct as number)) : 0}%`, background: s.color }} />
                </div>
                <span className="mono text-right text-[13px] tabular-nums text-[var(--ink-2)]">{known ? `${pct}%` : '–'}</span>
              </li>
            )
          })}
        </ul>
      </div>

      {result.compound_stress?.detected && (
        <div className="mx-5 mb-5 flex items-start gap-3 rounded-lg border border-[#ecc98a] bg-[var(--warn-soft)] p-3.5 text-[14px] text-[#5c3300] sm:mx-6">
          <TriangleAlert size={20} className="mt-0.5 shrink-0" aria-hidden />
          <div>
            <p className="m-0 font-semibold">More than one cause may be acting together</p>
            {result.compound_stress.compound_warning_bn && <p lang="bn" className="m-0 mt-0.5">{result.compound_stress.compound_warning_bn}</p>}
          </div>
        </div>
      )}

      {/* Why / what to do / how to confirm */}
      <div className="grid gap-px border-t border-[var(--line)] bg-[var(--line)] md:grid-cols-3">
        <WhyBlock text={result.reasoning_bn} />
        <Block title="What to do" titleBn="করণীয়">{result.remedy_bn || 'No specific treatment advice for this result.'}</Block>
        <Block title="How to confirm" titleBn="নিশ্চিত হবেন যেভাবে" english>{CONFIRM[cause]}</Block>
      </div>
    </section>
  )
}

/** "Why" as 3-5 short lines; anything longer folds into a "Show more" so the verdict stays scannable. */
function WhyBlock({ text }: { text?: string }) {
  const { shown, more } = toBullets(text, 4)
  return (
    <div className="grid content-start gap-2 bg-white p-5">
      <h4 className="font-[family-name:var(--font-body)] text-[13px] font-semibold text-[var(--ink-2)]">
        Why <span lang="bn" className="font-normal text-[var(--ink-3)]">· কেন</span>
      </h4>
      {shown.length === 0 ? (
        <p className="m-0 text-[15px] leading-relaxed text-[var(--ink)]">No explanation was returned for this scan.</p>
      ) : (
        <>
          <ul lang="bn" className="m-0 grid list-disc gap-1.5 pl-5 text-[15px] leading-relaxed text-[var(--ink)]">
            {shown.map((line, i) => <li key={i}>{line}</li>)}
          </ul>
          {more.length > 0 && (
            <details>
              <summary className="cursor-pointer text-[13px] font-semibold text-[var(--brand)]" style={{ minHeight: 32, display: 'flex', alignItems: 'center' }}>
                Show {more.length} more · আরও দেখুন
              </summary>
              <ul lang="bn" className="m-0 mt-1.5 grid list-disc gap-1.5 pl-5 text-[15px] leading-relaxed text-[var(--ink)]">
                {more.map((line, i) => <li key={i}>{line}</li>)}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  )
}

function Block({ title, titleBn, english, children }: { title: string; titleBn: string; english?: boolean; children: React.ReactNode }) {
  return (
    <div className="grid content-start gap-2 bg-white p-5">
      <h4 className="font-[family-name:var(--font-body)] text-[13px] font-semibold text-[var(--ink-2)]">
        {title} <span lang="bn" className="font-normal text-[var(--ink-3)]">· {titleBn}</span>
      </h4>
      <p lang={english ? 'en' : 'bn'} className="m-0 text-[15px] leading-relaxed text-[var(--ink)]">{children}</p>
    </div>
  )
}
