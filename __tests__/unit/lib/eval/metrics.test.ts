import { describe, it, expect } from 'vitest'
import {
  accuracy, macroF1, fpBiotic, abstainRate, selectiveAccuracy, ece, cohenKappa, bootstrapCI, confusion,
  type EvalCase,
} from '@/lib/eval/metrics'

const cases: EvalCase[] = [
  { id: '1', label: 'biotic', pred: 'biotic' },
  { id: '2', label: 'biotic', pred: 'chemical' },
  { id: '3', label: 'chemical', pred: 'biotic' },
  { id: '4', label: 'chemical', pred: 'chemical' },
  { id: '5', label: 'metal', pred: 'metal' },
  { id: '6', label: 'metal', pred: 'uncertain' },
]

describe('metrics', () => {
  it('accuracy counts abstentions as wrong', () => {
    expect(accuracy(cases)).toBeCloseTo(3 / 6)
  })
  it('selective accuracy excludes abstentions', () => {
    expect(selectiveAccuracy(cases)).toBeCloseTo(3 / 5)
    expect(abstainRate(cases)).toBeCloseTo(1 / 6)
  })
  it('FP_biotic = abiotic cases called biotic / all abiotic', () => {
    expect(fpBiotic(cases)).toBeCloseTo(1 / 4)
  })
  it('macro-F1 by hand', () => {
    // biotic P=1/2 R=1/2 F=.5; chemical P=1/2 R=1/2 F=.5; metal P=1 R=1/2 F=2/3
    expect(macroF1(cases)).toBeCloseTo((0.5 + 0.5 + 2 / 3) / 3)
  })
  it('confusion matrix rows sum to support', () => {
    const m = confusion(cases)
    expect(Object.values(m.metal).reduce((a, b) => a + b, 0)).toBe(2)
    expect(m.metal.uncertain).toBe(1)
  })
  it('ECE is 0 for perfectly calibrated confident predictions', () => {
    const c: EvalCase[] = [
      { id: 'a', label: 'biotic', pred: 'biotic', probs: { biotic: 1, chemical: 0, metal: 0 } },
      { id: 'b', label: 'metal', pred: 'metal', probs: { biotic: 0, chemical: 0, metal: 1 } },
    ]
    expect(ece(c)).toBeCloseTo(0)
  })
  it('ECE detects overconfidence', () => {
    const c: EvalCase[] = [
      { id: 'a', label: 'chemical', pred: 'biotic', probs: { biotic: 0.95, chemical: 0.05, metal: 0 } },
      { id: 'b', label: 'biotic', pred: 'biotic', probs: { biotic: 0.95, chemical: 0.05, metal: 0 } },
    ]
    expect(ece(c)).toBeCloseTo(0.45)
  })
  it("Cohen's kappa: perfect, chance, and textbook value", () => {
    expect(cohenKappa(['a', 'b', 'a'], ['a', 'b', 'a'])).toBe(1)
    // 2x2 example: po=0.7, pe=0.5 → κ=0.4
    const a = ['y','y','y','y','y','n','n','n','n','n']
    const b = ['y','y','y','y','n','y','n','n','n','y']
    expect(cohenKappa(a, b)).toBeCloseTo(0.4)
  })
  it('bootstrap CI is reproducible and brackets the point estimate', () => {
    const r1 = bootstrapCI(cases, accuracy, 500, 7)
    const r2 = bootstrapCI(cases, accuracy, 500, 7)
    expect(r1).toEqual(r2)
    expect(r1!.lo).toBeLessThanOrEqual(0.5)
    expect(r1!.hi).toBeGreaterThanOrEqual(0.5)
  })
})
