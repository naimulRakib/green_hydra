import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  HEAVY_METAL_GROUPS, RESEARCH_FLOW, SCORE_CAP_REF, SEVERITY_REF, WRITE_BACK_REF, VERIFIED_ONLY_REF,
  scoreFromSelection, type CodeRef,
} from '@/lib/research/pipeline'

const root = join(__dirname, '../../../..')
function lineOf(ref: CodeRef): string {
  const p = join(root, ref.file)
  expect(existsSync(p), ref.file).toBe(true)
  return readFileSync(p, 'utf8').split('\n')[ref.line - 1] ?? ''
}

describe('research diagram matches the code', () => {
  const refs: CodeRef[] = [
    ...HEAVY_METAL_GROUPS.flatMap((g) => g.items.map((i) => i.ref)),
    SCORE_CAP_REF, SEVERITY_REF, WRITE_BACK_REF, VERIFIED_ONLY_REF,
    ...RESEARCH_FLOW.flatMap((s) => s.nodes.flatMap((n) => (n.ref ? [n.ref] : []))),
  ]
  it.each(refs.map((r) => [`${r.file}:${r.line}`, r] as const))('%s', (_, ref) => {
    expect(lineOf(ref)).toContain(ref.match)
  })
  it('weights shown equal the literal on the referenced line', () => {
    for (const g of HEAVY_METAL_GROUPS) for (const i of g.items) {
      expect(lineOf(i.ref)).toMatch(new RegExp(`score \\+= ${i.weight.toFixed(2).replace('.', '\\.')}0*\\b`))
    }
  })
})

describe('scoreFromSelection', () => {
  it('takes one item per exclusive group and caps at 1', () => {
    expect(scoreFromSelection(new Set(['critical', 'low'])).score).toBe(0.70)
    expect(scoreFromSelection(new Set(['as_high', 'arsenic', 'fish'])).score).toBe(0.37)
    const all = scoreFromSelection(new Set(['critical', 'as_high', 'known_metals', 'arsenic', 'iron', 'fish', 'canal']))
    expect(all.raw).toBe(1.25)
    expect(all.score).toBe(1)
    expect(all.severity).toBe('critical')
  })
  it('maps to severity bands', () => {
    expect(scoreFromSelection(new Set()).severity).toBe('low')
    expect(scoreFromSelection(new Set(['moderate'])).severity).toBe('moderate')
    expect(scoreFromSelection(new Set(['high'])).severity).toBe('high')
  })
})
