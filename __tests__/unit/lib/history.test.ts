import { describe, it, expect } from 'vitest'
import raw from '@/data/demo/scan_history.json'
import { illustrativeRows, causeOf, countByCause } from '@/lib/history/scanHistory'

describe('illustrative scan history', () => {
  it('every row is labelled illustrative and carries no numeric score', () => {
    for (const r of (raw as { rows: Record<string, unknown>[] }).rows) {
      expect(r.source).toBe('illustrative')
      for (const v of Object.values(r)) expect(typeof v).not.toBe('number')
    }
  })
  it('maps stress types to causes and counts them', () => {
    expect(causeOf('Biotic_Fungal')).toBe('disease')
    expect(causeOf('Abiotic_Pollution')).toBe('chemical')
    expect(causeOf('Heavy_Metal')).toBe('metal')
    expect(causeOf('Abiotic_Weather')).toBe('other')
    const c = countByCause(illustrativeRows())
    expect(c.disease + c.chemical + c.metal + c.other).toBe(illustrativeRows().length)
  })
})
