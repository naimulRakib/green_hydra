import { describe, it, expect } from 'vitest'
import { buildFeed, feedRows, normaliseRole, toCsv, type FeedInput } from '@/lib/partners/feed'

const input: FeedInput = {
  consentingFarmerIds: ['f1'],
  hotspots: [{ id: 'h1', factory_name: 'Tannery A', industry_type: null }],
  metalReports: [
    { id: 'm1', farmer_id: 'f1', land_id: 'aaaaaaaa-1', metal_type: 'Cr', severity: 'high', confidence_score: 0.55, verified: false },
    { id: 'm2', farmer_id: 'f2', land_id: 'bbbbbbbb-1', metal_type: 'Pb', verified: true },
  ],
  lands: [
    { land_id: 'aaaaaaaa-1', farmer_id: 'f1', area_bigha: 2.5, crop_id: 'rice', zone_id: 'z1', land_name: 'Savar plot' },
    { land_id: 'cccccccc-1', farmer_id: 'f1', area_bigha: null, crop_id: null, zone_id: 'z1' },
    { land_id: 'bbbbbbbb-1', farmer_id: 'f2', area_bigha: 9, crop_id: 'jute', zone_id: 'z2' },
  ],
  profiles: [{ farmer_id: 'f1', land_id: 'aaaaaaaa-1', smoke_exposure: true, canal_contamination: false, fish_kill: false, arsenic_risk: false, soil_ph: 'acidic' }],
  riskScores: [
    { farmer_id: 'f1', land_id: 'aaaaaaaa-1', risk_score: 70, risk_level: 'HIGH', calculated_at: '2026-12-01' },
    { farmer_id: 'f1', land_id: 'aaaaaaaa-1', risk_score: 20, risk_level: 'LOW', calculated_at: '2026-11-01' },
  ],
  satellite: [],
}

describe('partner feed', () => {
  it('maps buyer types to roles', () => {
    expect(normaliseRole('DOE')).toBe('government')
    expect(normaliseRole('export_cert')).toBe('export')
    expect(normaliseRole('anything')).toBe('ngo')
  })
  it('never includes non-consenting farmers', () => {
    for (const r of ['government', 'insurance', 'export', 'ngo'] as const) {
      expect(JSON.stringify(buildFeed(r, 'x', input))).not.toContain('bbbbbbbb')
    }
  })
  it('never invents numbers: unknowns stay null', () => {
    const f = buildFeed('insurance', 'x', input) as unknown as { plots: Array<{ area_bigha: number | null; risk_score: number | null }> }
    expect(f.plots[1].area_bigha).toBeNull()
    expect(f.plots[1].risk_score).toBeNull()
    expect(f.plots[0].risk_score).toBe(70)
  })
  it('ignores plot names: no special cases by place name', () => {
    expect(JSON.stringify(buildFeed('export', 'x', input))).not.toContain('Savar')
  })
  it('marks unverified metal reports as model estimates', () => {
    const f = buildFeed('government', 'x', input) as unknown as { metal_risk_reports: Array<{ method: string }> }
    expect(f.metal_risk_reports).toHaveLength(1)
    expect(f.metal_risk_reports[0].method).toMatch(/not a soil test/)
  })
  it('export screening reports missing data instead of passing it', () => {
    const f = buildFeed('export', 'x', input) as unknown as { plots: Array<{ screening: string; soil_metal_test: string }> }
    expect(f.plots[0].screening).toBe('flags_found')
    expect(f.plots[1].screening).toBe('insufficient_data')
    expect(f.plots[0].soil_metal_test).toBe('not_measured')
  })
  it('CSV escapes and guards formula injection', () => {
    const csv = toCsv([{ a: '=HYPERLINK("x")', b: 'p, q', c: null }])
    expect(csv.split('\n')[1]).toBe(`"'=HYPERLINK(""x"")","p, q",`)
    expect(feedRows(buildFeed('ngo', 'x', input))).toHaveLength(2)
  })
})
