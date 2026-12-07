// What the /research page draws. Every weight and every code link here is checked
// against the real source by __tests__/unit/lib/research/pipeline.test.ts, so the
// diagram cannot drift away from what the app does.
import { METAL_SEVERITY, metalSeverity, type MetalSeverity } from '@/lib/scoring/thresholds'

export const REPO_URL = 'https://github.com/naimulRakib/green_hydra/blob/main'

/** A pointer into the repo. `match` must appear on that exact line. */
export interface CodeRef { file: string; line: number; match: string }
export const codeUrl = (r: CodeRef) => `${REPO_URL}/${r.file}#L${r.line}`

const ROUTE = 'app/api/diagnose/route.ts'

export interface WeightItem { id: string; label: string; weight: number; ref: CodeRef }
export interface WeightGroup {
  id: string
  title: string
  /** Where the input comes from, in plain words. */
  source: string
  /** Only one item in the group can apply. */
  exclusive: boolean
  items: WeightItem[]
}

export const HEAVY_METAL_GROUPS: WeightGroup[] = [
  {
    id: 'report', title: 'Verified report for this plot', exclusive: true,
    source: 'Latest heavy metal report marked verified by a laboratory or agronomist. Reports the app writes itself are never read back.',
    items: [
      { id: 'critical', label: 'Severity critical', weight: 0.70, ref: { file: ROUTE, line: 450, match: 'score += 0.70' } },
      { id: 'high',     label: 'Severity high',     weight: 0.55, ref: { file: ROUTE, line: 451, match: 'score += 0.55' } },
      { id: 'moderate', label: 'Severity moderate', weight: 0.35, ref: { file: ROUTE, line: 452, match: 'score += 0.35' } },
      { id: 'low',      label: 'Severity low',      weight: 0.18, ref: { file: ROUTE, line: 453, match: 'score += 0.18' } },
    ],
  },
  {
    id: 'zone', title: 'Zone arsenic record', exclusive: true,
    source: 'Arsenic risk class stored for the farmer’s zone (kb_zones).',
    items: [
      { id: 'as_high',   label: 'Zone arsenic High',   weight: 0.20, ref: { file: ROUTE, line: 455, match: 'score += 0.20' } },
      { id: 'as_medium', label: 'Zone arsenic Medium', weight: 0.10, ref: { file: ROUTE, line: 456, match: 'score += 0.10' } },
    ],
  },
  {
    id: 'known', title: 'Known metals in the zone', exclusive: false,
    source: 'The zone record lists at least one metal already found there.',
    items: [
      { id: 'known_metals', label: 'Zone lists known metals', weight: 0.05, ref: { file: ROUTE, line: 459, match: 'score += 0.05' } },
    ],
  },
  {
    id: 'survey', title: 'Farmer survey answers', exclusive: false,
    source: 'Answers from the weekly survey about this farm.',
    items: [
      { id: 'arsenic', label: 'Arsenic in tube well water', weight: 0.10, ref: { file: ROUTE, line: 462, match: 'arsenic_risk === true) score += 0.10' } },
      { id: 'iron',    label: 'Iron in water',              weight: 0.08, ref: { file: ROUTE, line: 463, match: 'iron_risk === true) score += 0.08' } },
      { id: 'fish',    label: 'Fish died in nearby water',  weight: 0.07, ref: { file: ROUTE, line: 464, match: 'fish_kill === true) score += 0.07' } },
      { id: 'canal',   label: 'Irrigates from a polluted canal', weight: 0.05, ref: { file: ROUTE, line: 465, match: 'canal_contamination === true) score += 0.05' } },
    ],
  },
]

export const SCORE_CAP_REF: CodeRef = { file: ROUTE, line: 469, match: 'Math.min(1.0, score)' }
export const SEVERITY_REF: CodeRef = { file: 'lib/scoring/thresholds.ts', line: 30, match: 'export function metalSeverity' }
export const WRITE_BACK_REF: CodeRef = { file: ROUTE, line: 2925, match: 'heavyMetalScoreForLog >= 0.30' }
export const VERIFIED_ONLY_REF: CodeRef = { file: ROUTE, line: 1872, match: '.eq("verified", true)' }
export const WRITE_BACK_MIN = 0.30

/** Same arithmetic as scoreHeavyMetal in the diagnose route, for the page's calculator. */
export function scoreFromSelection(selected: ReadonlySet<string>): { score: number; severity: MetalSeverity; raw: number } {
  let raw = 0
  for (const g of HEAVY_METAL_GROUPS) {
    const hits = g.items.filter((i) => selected.has(i.id))
    if (g.exclusive) raw += hits.length ? Math.max(...hits.map((h) => h.weight)) : 0
    else raw += hits.reduce((s, h) => s + h.weight, 0)
  }
  raw = Math.round(raw * 100) / 100
  const score = Math.min(1, raw)
  return { score, severity: metalSeverity(score), raw }
}

export const SEVERITY_BANDS: Array<{ id: MetalSeverity; from: number; label: string }> = [
  { id: 'low',      from: 0,                       label: 'Low' },
  { id: 'moderate', from: METAL_SEVERITY.moderate, label: 'Moderate' },
  { id: 'high',     from: METAL_SEVERITY.high,     label: 'High' },
  { id: 'critical', from: METAL_SEVERITY.critical, label: 'Critical' },
]

export interface FlowNode { id: string; title: string; text: string; ref?: CodeRef; status?: 'live' | 'shadow' | 'pending' }
export interface FlowStage { id: string; title: string; nodes: FlowNode[] }

export const RESEARCH_FLOW: FlowStage[] = [
  {
    id: 'inputs', title: '1. What the farmer gives',
    nodes: [
      { id: 'photo',  title: 'Leaf photo', text: 'One photo of the damaged leaf, taken in the app.', ref: { file: 'app/components/DiseaseScanner.tsx', line: 1, match: '' } },
      { id: 'survey', title: 'Weekly survey', text: 'Water, smoke, fish deaths and spraying, in short questions.', ref: { file: 'app/components/WeeklySurveyV2.tsx', line: 1, match: '' } },
      { id: 'plot',   title: 'Plot location', text: 'Drawn once at sign up. Every layer below is looked up from it.' },
    ],
  },
  {
    id: 'evidence', title: '2. Evidence layers',
    nodes: [
      { id: 'vision',    title: 'Vision model', text: 'Reads leaf symptoms and returns a disease or damage pattern with confidence.', ref: { file: ROUTE, line: 1115, match: 'async function runVisionAndBiotic' } },
      { id: 'plume',     title: 'Wind and factory smoke', text: 'Gaussian plume over the last hours of real wind, from each active factory.', ref: { file: 'lib/scoring/plume.ts', line: 2, match: 'Gaussian plume' } },
      { id: 'soil',      title: 'Soil pH', text: 'ISRIC SoilGrids estimate for the plot, used for advice only.', ref: { file: 'lib/heavyMetalEngine.ts', line: 30, match: 'rest.isric.org/soilgrids' } },
      { id: 'community', title: 'Nearby verified scans', text: 'Human verified scans within 5 km in the last 30 days.', ref: { file: ROUTE, line: 686, match: 'fetchNearbyScans(lat, lng, 5000' } },
      { id: 'metal',     title: 'Heavy metal risk score', text: 'Weighted checklist shown below. A risk indicator, not a measurement.', ref: { file: ROUTE, line: 439, match: 'function scoreHeavyMetal' } },
    ],
  },
  {
    id: 'decision', title: '3. Decision',
    nodes: [
      { id: 'arbiter', title: 'Rule based arbiter', text: 'Compares the scores, resolves contradictions and decides whether spraying would help.', ref: { file: ROUTE, line: 483, match: 'function runReasoningArbiter' }, status: 'live' },
      { id: 'fusion',  title: 'Evidence fusion', text: 'Bayesian differential, computed beside the verdict. It does not change the verdict until it is calibrated.', ref: { file: ROUTE, line: 2687, match: 'fuseEvidence({' }, status: 'shadow' },
      { id: 'verdict', title: 'Verdict and spray advice', text: 'Cause, confidence and whether to spray, shown to the farmer in plain words.' },
    ],
  },
  {
    id: 'truth', title: '4. Checking it',
    nodes: [
      { id: 'label', title: 'Blind field label', text: 'A field worker labels the scan first and only then sees the model’s answer.', ref: { file: 'app/field/verify/page.tsx', line: 14, match: 'You label first' } },
      { id: 'eval',  title: 'Evaluation', text: 'npm run eval compares labels with predictions and writes a dated result file.', ref: { file: 'scripts/eval/run.mts', line: 2, match: 'Reproducible evaluation runner' }, status: 'pending' },
    ],
  },
]

export interface MeasuredRow { item: string; status: 'measured' | 'estimated' | 'not_yet'; how: string }
export const MEASURED: MeasuredRow[] = [
  { item: 'Wind speed and direction', status: 'measured', how: 'Hourly weather from Open-Meteo for the plot.' },
  { item: 'Factory locations', status: 'measured', how: 'Mapped factory points stored in the database.' },
  { item: 'Soil metals near Savar and Hazaribagh', status: 'measured', how: 'Published soil surveys, cited with DOI on the Data page.' },
  { item: 'Soil pH of the plot', status: 'estimated', how: 'ISRIC SoilGrids model at 250 m, not a field sample.' },
  { item: 'Smoke reaching the plot', status: 'estimated', how: 'Plume model from wind and factory position. No air sensor.' },
  { item: 'Heavy metal level in the plot', status: 'estimated', how: 'Risk score from records and answers. Only a lab test can confirm.' },
  { item: 'Accuracy of the verdict', status: 'not_yet', how: 'Needs blind field labels. Evaluation runs once enough are collected.' },
]
