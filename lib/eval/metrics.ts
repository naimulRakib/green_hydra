/**
 * Evaluation metrics for the three-way differential. Pure and unit-tested.
 * Every number reported in the paper must be produced by scripts/eval/run.ts
 * using these functions on real labelled data.
 */

export type Label = 'biotic' | 'chemical' | 'metal'
export type Pred = Label | 'uncertain'
export const LABELS: Label[] = ['biotic', 'chemical', 'metal']

export interface EvalCase {
  id: string
  label: Label
  pred: Pred
  /** Optional class probabilities for calibration. */
  probs?: Partial<Record<Label, number>>
}

export type Confusion = Record<Label, Record<Pred, number>>

export function confusion(cases: EvalCase[]): Confusion {
  const m = {} as Confusion
  for (const t of LABELS) m[t] = { biotic: 0, chemical: 0, metal: 0, uncertain: 0 }
  for (const c of cases) m[c.label][c.pred]++
  return m
}

/** Per-class precision/recall/F1 over DECIDED cases (abstentions excluded from precision, counted as misses for recall). */
export function perClass(cases: EvalCase[]) {
  const out = {} as Record<Label, { precision: number | null; recall: number | null; f1: number | null; support: number }>
  for (const k of LABELS) {
    const tp = cases.filter((c) => c.label === k && c.pred === k).length
    const fp = cases.filter((c) => c.label !== k && c.pred === k).length
    const support = cases.filter((c) => c.label === k).length
    const precision = tp + fp > 0 ? tp / (tp + fp) : null
    const recall = support > 0 ? tp / support : null
    const f1 = precision != null && recall != null && precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : precision != null && recall != null ? 0 : null
    out[k] = { precision, recall, f1, support }
  }
  return out
}

export function macroF1(cases: EvalCase[]): number | null {
  const pc = perClass(cases)
  const f = LABELS.map((k) => pc[k].f1).filter((x): x is number => x != null)
  return f.length ? f.reduce((a, b) => a + b, 0) / f.length : null
}

export function accuracy(cases: EvalCase[]): number | null {
  return cases.length ? cases.filter((c) => c.pred === c.label).length / cases.length : null
}

/**
 * False-positive biotic rate: share of truly ABIOTIC cases (chemical or metal)
 * that were called biotic — the error that leads to unnecessary fungicide.
 */
export function fpBiotic(cases: EvalCase[]): number | null {
  const abiotic = cases.filter((c) => c.label !== 'biotic')
  return abiotic.length ? abiotic.filter((c) => c.pred === 'biotic').length / abiotic.length : null
}

export function abstainRate(cases: EvalCase[]): number | null {
  return cases.length ? cases.filter((c) => c.pred === 'uncertain').length / cases.length : null
}

/** Accuracy on cases where the system committed to a class. */
export function selectiveAccuracy(cases: EvalCase[]): number | null {
  const d = cases.filter((c) => c.pred !== 'uncertain')
  return d.length ? d.filter((c) => c.pred === c.label).length / d.length : null
}

/**
 * Expected calibration error (top-label), equal-width bins (Guo et al., ICML 2017).
 * Cases without probs are skipped.
 */
export function ece(cases: EvalCase[], bins = 10): number | null {
  const withP = cases.filter((c) => c.probs && LABELS.some((k) => typeof c.probs![k] === 'number'))
  if (!withP.length) return null
  const acc = Array(bins).fill(0)
  const conf = Array(bins).fill(0)
  const n = Array(bins).fill(0)
  for (const c of withP) {
    let best: Label = 'biotic'
    for (const k of LABELS) if ((c.probs![k] ?? 0) > (c.probs![best] ?? 0)) best = k
    const p = c.probs![best] ?? 0
    const b = Math.min(bins - 1, Math.floor(p * bins))
    n[b]++
    conf[b] += p
    acc[b] += best === c.label ? 1 : 0
  }
  let e = 0
  for (let b = 0; b < bins; b++) if (n[b]) e += (n[b] / withP.length) * Math.abs(acc[b] / n[b] - conf[b] / n[b])
  return e
}

/** Cohen's kappa between two raters over the same items. */
export function cohenKappa<T extends string>(a: T[], b: T[]): number | null {
  if (a.length !== b.length || a.length === 0) return null
  const cats = [...new Set([...a, ...b])]
  const n = a.length
  const po = a.filter((x, i) => x === b[i]).length / n
  let pe = 0
  for (const k of cats) pe += (a.filter((x) => x === k).length / n) * (b.filter((x) => x === k).length / n)
  return pe === 1 ? 1 : (po - pe) / (1 - pe)
}

/** Deterministic PRNG so bootstrap CIs are reproducible. */
export function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Percentile bootstrap 95% CI for a metric. */
export function bootstrapCI(
  cases: EvalCase[], metric: (c: EvalCase[]) => number | null, iters = 2000, seed = 42,
): { lo: number; hi: number } | null {
  if (!cases.length) return null
  const rnd = mulberry32(seed)
  const vals: number[] = []
  for (let i = 0; i < iters; i++) {
    const s = Array.from({ length: cases.length }, () => cases[Math.floor(rnd() * cases.length)])
    const v = metric(s)
    if (v != null) vals.push(v)
  }
  if (!vals.length) return null
  vals.sort((x, y) => x - y)
  return { lo: vals[Math.floor(0.025 * (vals.length - 1))], hi: vals[Math.ceil(0.975 * (vals.length - 1))] }
}

export function summarize(cases: EvalCase[], seed = 42) {
  return {
    n: cases.length,
    support: Object.fromEntries(LABELS.map((k) => [k, cases.filter((c) => c.label === k).length])),
    accuracy: accuracy(cases),
    accuracy_ci95: bootstrapCI(cases, accuracy, 2000, seed),
    macro_f1: macroF1(cases),
    macro_f1_ci95: bootstrapCI(cases, macroF1, 2000, seed),
    fp_biotic: fpBiotic(cases),
    fp_biotic_ci95: bootstrapCI(cases, fpBiotic, 2000, seed),
    abstain_rate: abstainRate(cases),
    selective_accuracy: selectiveAccuracy(cases),
    ece: ece(cases),
    per_class: perClass(cases),
    confusion: confusion(cases),
  }
}
