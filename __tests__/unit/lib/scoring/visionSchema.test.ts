import { describe, it, expect } from 'vitest'
import { validateVisionBiotic, unavailableVisionResult } from '@/lib/scoring/visionSchema'
import { metalSeverity, METAL_SEVERITY } from '@/lib/scoring/thresholds'
import { gridCellId } from '@/lib/scoring/grid'

const good = {
  is_valid: true,
  detected_crop: 'Rice',
  visual_symptoms: 'Diamond-shaped lesions with grey centres on leaf blade',
  biotic_score: 0.8,
  disease_type: 'Biotic',
  stress_subtype: 'Biotic_Fungal',
  confidence: 0.75,
  disease_name_en: 'Rice blast',
  reasoning_bn: '...',
  features: {
    signs_present: true,
    lesion_margin: 'defined_with_halo',
    tip_or_margin_burn: false,
    interveinal_chlorosis: false,
    multi_species_damage_visible: false,
    image_quality: 'good',
  },
}

describe('validateVisionBiotic', () => {
  it('accepts a well-formed answer and keeps features', () => {
    const r = validateVisionBiotic(good)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.biotic_score).toBe(0.8)
      expect(r.value.features.lesion_margin).toBe('defined_with_halo')
    }
  })

  it('rejects non-objects and missing required fields', () => {
    expect(validateVisionBiotic('hello').ok).toBe(false)
    expect(validateVisionBiotic(null).ok).toBe(false)
    const r = validateVisionBiotic({ is_valid: true })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.join(' ')).toMatch(/biotic_score/)
  })

  it('rejects invented enum values', () => {
    const r = validateVisionBiotic({ ...good, stress_subtype: 'Biotic_Alien' })
    expect(r.ok).toBe(false)
  })

  it('scales percentages and clamps out-of-range numbers', () => {
    const r = validateVisionBiotic({ ...good, biotic_score: 80, confidence: -0.2 })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.biotic_score).toBeCloseTo(0.8)
      expect(r.value.confidence).toBe(0)
      expect(r.warnings.length).toBeGreaterThan(0)
    }
  })

  it('forces subtype None when disease_type is None', () => {
    const r = validateVisionBiotic({ ...good, disease_type: 'None' })
    expect(r.ok && r.value.stress_subtype).toBe('None')
  })

  it('accepts a gatekeeper rejection without diagnosis fields', () => {
    const r = validateVisionBiotic({ is_valid: false, gatekeeper_reason: 'not a plant' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.is_valid).toBe(false)
  })

  it('treats the string "null" as null', () => {
    const r = validateVisionBiotic({ ...good, disease_name_en: 'null' })
    expect(r.ok && r.value.disease_name_en).toBe(null)
  })
})

describe('unavailableVisionResult', () => {
  it('carries no biotic evidence', () => {
    const r = unavailableVisionResult('timeout')
    expect(r.biotic_score).toBe(0)
    expect(r.disease_type).toBe('None')
    expect(r._vision_unavailable).toBe(true)
  })
})

describe('metalSeverity (single threshold table)', () => {
  it('maps cut-offs consistently', () => {
    expect(metalSeverity(METAL_SEVERITY.critical)).toBe('critical')
    expect(metalSeverity(0.69)).toBe('high')
    expect(metalSeverity(0.5)).toBe('high')
    expect(metalSeverity(0.3)).toBe('moderate')
    expect(metalSeverity(0.29)).toBe('low')
  })
})

describe('gridCellId', () => {
  it('produces the same id the satellite writer uses', () => {
    expect(gridCellId(23.8103, 90.4125)).toBe('grid_2381_9041')
  })
})
