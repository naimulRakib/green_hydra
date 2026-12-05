import { describe, it, expect } from 'vitest'
import { fuseEvidence, DEFAULT_PRIORS } from '@/lib/scoring/fusion'

describe('fuseEvidence', () => {
  it('returns the priors and abstains when there is no evidence', () => {
    const r = fuseEvidence({})
    expect(r.channelsUsed).toBe(0)
    expect(r.posterior.biotic).toBeCloseTo(DEFAULT_PRIORS.biotic, 10)
    expect(r.decision).toBe('uncertain')
  })

  it('posterior sums to 1', () => {
    const r = fuseEvidence({ features: { signs_present: true }, plumeExposureIndex: 0.4 })
    const s = r.posterior.biotic + r.posterior.chemical + r.posterior.metal
    expect(s).toBeCloseTo(1, 12)
  })

  it('classic fungal picture → biotic', () => {
    const r = fuseEvidence({
      features: { signs_present: true, lesion_margin: 'defined_with_halo', multi_species_damage_visible: false },
      humidityPct: 92, consecutiveWetDays: 5, lesionsGrowing: true,
    })
    expect(r.decision).toBe('biotic')
    expect(r.drivers[0].channel).toBe('signs_present')
  })

  it('wind-aligned burn on several species with no signs → chemical', () => {
    const r = fuseEvidence({
      features: { signs_present: false, lesion_margin: 'sharp_bleached', tip_or_margin_burn: true, multi_species_damage_visible: true },
      plumeExposureIndex: 0.7, suddenOnset: true,
    })
    expect(r.decision).toBe('chemical')
  })

  it('diffuse chlorosis on verified contaminated land → metal', () => {
    const r = fuseEvidence({
      features: { signs_present: false, lesion_margin: 'diffuse', interveinal_chlorosis: true },
      verifiedMetalSeverity: 'high', zoneMetalRisk: 'High', effluentIrrigation: true, suddenOnset: false,
    })
    expect(r.decision).toBe('metal')
  })

  it('conflicting evidence abstains instead of guessing', () => {
    const r = fuseEvidence({
      features: { signs_present: true, multi_species_damage_visible: true },
      plumeExposureIndex: 0.6,
    })
    expect(r.decision).toBe('uncertain')
    expect(r.confirmBy).toMatch(/do not spray/i)
  })

  it('missing values are ignored, not treated as negative', () => {
    const a = fuseEvidence({ features: { signs_present: true } })
    const b = fuseEvidence({ features: { signs_present: true, tip_or_margin_burn: null, interveinal_chlorosis: null } })
    expect(a.posterior).toEqual(b.posterior)
  })

  it('more plume exposure monotonically raises P(chemical)', () => {
    const lo = fuseEvidence({ plumeExposureIndex: 0.1 }).posterior.chemical
    const hi = fuseEvidence({ plumeExposureIndex: 0.8 }).posterior.chemical
    expect(hi).toBeGreaterThan(lo)
  })
})
