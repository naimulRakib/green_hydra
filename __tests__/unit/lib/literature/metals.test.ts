import { describe, it, expect } from 'vitest'
import raw from '@/data/literature/heavy_metals_bd.json'
import { DATASET, LIMIT_SETS, PRIMARY_LIMITS, parseMetalDataset, mappedSites, nearestSites, exceedance, shortCite, sourceOf, siteMax } from '@/lib/literature/metals'

describe('literature dataset', () => {
  it('parses, and every row resolves to a source with a DOI', () => {
    expect(DATASET.rows.length).toBeGreaterThan(0)
    for (const r of DATASET.rows) expect(sourceOf(r).doi).toMatch(/^10\./)
  })
  it('spot checks against the papers', () => {
    const z3 = DATASET.rows.find((r) => r.site.includes('Zone 3'))!
    expect(z3.values.Cr).toEqual({ mean: 10200, min: 38.9, max: 53400 })
    const hz = DATASET.rows.find((r) => r.source === 'ahmed2022' && !r.control)!
    expect(hz.values.Cr?.mean).toBe(738.62)
  })
  it('rejects a row without a reference or with an unknown source', () => {
    const bad = structuredClone(raw) as typeof raw
    bad.rows[0].ref = ''
    expect(() => parseMetalDataset(bad)).toThrow(/reference/)
    const bad2 = structuredClone(raw) as typeof raw
    bad2.rows[0].source = 'nobody2099'
    expect(() => parseMetalDataset(bad2)).toThrow(/unknown source/)
  })
  it('limit sets come from cited papers', () => {
    const ids = new Set(DATASET.sources.map((s) => s.id))
    for (const l of LIMIT_SETS) expect(ids.has(l.cited_in)).toBe(true)
    expect(PRIMARY_LIMITS.values.Cr).toBe(100)
  })
})

describe('helpers', () => {
  it('groups zones sharing a published centre and skips controls and unmapped rows', () => {
    const s = mappedSites()
    expect(s).toHaveLength(2)
    expect(s.find((x) => x.source.id === 'mizan2023')!.rows).toHaveLength(4)
  })
  it('nearest site to Hemayetpur is the Savar tannery study', () => {
    expect(nearestSites({ lat: 23.79, lng: 90.25 }, 1)[0].source.id).toBe('mizan2023')
  })
  it('exceedance is mean over the primary limit', () => {
    const hz = DATASET.rows.find((r) => r.source === 'ahmed2022' && !r.control)!
    expect(exceedance(hz, 'Cr')).toBeCloseTo(7.3862, 4)
    expect(exceedance(hz, 'Pb')).toBeNull()
  })
  it('short citation and site max', () => {
    const s = mappedSites().find((x) => x.source.id === 'mizan2023')!
    expect(shortCite(s.source)).toBe('Mizan et al. 2023')
    expect(siteMax(s, 'Cr')!.mean).toBe(10200)
  })
})

import { exceedanceClass, exceedanceRadius } from '@/lib/literature/metals'
describe('exceedance map style', () => {
  it('classifies ratios at the boundaries', () => {
    expect(exceedanceClass(0.99)).toBe('below')
    expect(exceedanceClass(1)).toBe('over')
    expect(exceedanceClass(4.99)).toBe('over')
    expect(exceedanceClass(5)).toBe('far_over')
  })
  it('radius grows with ratio and is capped', () => {
    expect(exceedanceRadius(0)).toBe(9)
    expect(exceedanceRadius(2)).toBeGreaterThan(exceedanceRadius(1))
    expect(exceedanceRadius(1000)).toBe(28)
  })
})
