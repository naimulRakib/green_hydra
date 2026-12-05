/**
 * Reproducible evaluation runner.
 *
 *   node scripts/eval/run.mts --manifest eval/data/pilot.jsonl --mode predictions
 *   node scripts/eval/run.mts --manifest eval/data/pilot.jsonl --mode fusion
 *
 * Writes eval/results/<date>-<mode>-<manifestHash>.json. Every number in the
 * paper must be traceable to one of these files.
 *
 * Manifest: one JSON object per line. Required on every row:
 *   id            string
 *   label         "biotic" | "chemical" | "metal"
 *   label_source  e.g. "agronomist_panel", "lab_icpms", "lab_culture"
 * Mode "predictions": also `pred` ("biotic"|"chemical"|"metal"|"uncertain") and optional `probs`.
 * Mode "fusion":      also `evidence` (FusionEvidence, see lib/scoring/fusion.ts).
 * Optional: `synthetic: true` — such rows are REFUSED unless --allow-synthetic,
 * and the output is then stamped synthetic=true (never report it as results).
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { execSync } from 'node:child_process'
import { summarize, LABELS, type EvalCase, type Label, type Pred } from '../../lib/eval/metrics.ts'
import { fuseEvidence, type FusionEvidence } from '../../lib/scoring/fusion.ts'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const flag = (name: string) => process.argv.includes(`--${name}`)

const manifestPath = arg('manifest')
const mode = arg('mode') ?? 'predictions'
const allowSynthetic = flag('allow-synthetic')
if (!manifestPath) {
  console.error('usage: node scripts/eval/run.mts --manifest <file.jsonl> --mode predictions|fusion [--allow-synthetic]')
  process.exit(2)
}

const raw = readFileSync(manifestPath, 'utf8')
const manifestHash = createHash('sha256').update(raw).digest('hex').slice(0, 12)
const rows = raw.split('\n').filter((l) => l.trim()).map((l, i) => {
  try { return JSON.parse(l) } catch { throw new Error(`line ${i + 1}: invalid JSON`) }
})

const errors: string[] = []
let synthetic = 0
rows.forEach((r, i) => {
  if (typeof r.id !== 'string') errors.push(`line ${i + 1}: id missing`)
  if (!LABELS.includes(r.label)) errors.push(`line ${i + 1}: label must be one of ${LABELS.join(', ')}`)
  if (typeof r.label_source !== 'string' || !r.label_source) errors.push(`line ${i + 1}: label_source missing (ground-truth provenance is required)`)
  if (r.synthetic === true) synthetic++
  if (mode === 'predictions' && !['biotic', 'chemical', 'metal', 'uncertain'].includes(r.pred)) errors.push(`line ${i + 1}: pred invalid`)
  if (mode === 'fusion' && (typeof r.evidence !== 'object' || r.evidence === null)) errors.push(`line ${i + 1}: evidence missing`)
})
if (synthetic && !allowSynthetic) errors.push(`${synthetic} synthetic rows present; refusing (use --allow-synthetic for pipeline testing only)`)
if (errors.length) {
  console.error(errors.slice(0, 20).join('\n'))
  process.exit(1)
}

let gitCommit = 'unknown'
try { gitCommit = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { /* not a repo */ }

type Row = { id: string; label: Label; label_source: string; pred?: Pred; probs?: EvalCase['probs']; evidence?: FusionEvidence }
const data = rows as Row[]

const results: Record<string, unknown> = {}

if (mode === 'predictions') {
  results.system = summarize(data.map((r) => ({ id: r.id, label: r.label, pred: r.pred as Pred, probs: r.probs })))
} else if (mode === 'fusion') {
  // Ablation: which evidence channels earn their place?
  const ablations: Record<string, (e: FusionEvidence) => FusionEvidence> = {
    vision_features_only: (e) => ({ features: e.features }),
    plus_plume: (e) => ({ features: e.features, plumeExposureIndex: e.plumeExposureIndex }),
    plus_weather: (e) => ({ features: e.features, plumeExposureIndex: e.plumeExposureIndex, humidityPct: e.humidityPct, consecutiveWetDays: e.consecutiveWetDays }),
    full: (e) => e,
    full_minus_plume: (e) => ({ ...e, plumeExposureIndex: null }),
    full_minus_metal_evidence: (e) => ({ ...e, verifiedMetalSeverity: null, zoneMetalRisk: null, effluentIrrigation: null }),
  }
  for (const [name, f] of Object.entries(ablations)) {
    const cases: EvalCase[] = data.map((r) => {
      const out = fuseEvidence(f(r.evidence ?? {}))
      return { id: r.id, label: r.label, pred: out.decision, probs: out.posterior }
    })
    results[name] = summarize(cases)
  }
} else {
  console.error(`unknown mode ${mode}`)
  process.exit(2)
}

const labelSources = [...new Set(data.map((r) => r.label_source))]
const out = {
  generated_at: new Date().toISOString(),
  git_commit: gitCommit,
  mode,
  manifest: manifestPath,
  manifest_sha256_12: manifestHash,
  synthetic: synthetic > 0,
  n: data.length,
  label_sources: labelSources,
  note: 'Fusion likelihood ratios are expert priors (uncalibrated) unless stated otherwise.',
  results,
}
mkdirSync('eval/results', { recursive: true })
const file = `eval/results/${out.generated_at.slice(0, 10)}-${mode}-${manifestHash}${out.synthetic ? '-SYNTHETIC' : ''}.json`
writeFileSync(file, JSON.stringify(out, null, 2))
console.log(`wrote ${file}`)
for (const [k, v] of Object.entries(results)) {
  const s = v as ReturnType<typeof summarize>
  const pct = (x: number | null) => (x == null ? '—' : `${(100 * x).toFixed(1)}%`)
  console.log(`${k.padEnd(28)} n=${s.n}  acc=${pct(s.accuracy)}  macroF1=${s.macro_f1?.toFixed(3) ?? '—'}  FP_biotic=${pct(s.fp_biotic)}  abstain=${pct(s.abstain_rate)}`)
}
