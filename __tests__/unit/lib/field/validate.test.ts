import { describe, it, expect } from 'vitest'
import { validateObservation, nearestZone, type ObservationInput, type ZoneCentre } from '@/lib/field/validate'

const BASE: ObservationInput = {
  clientId: '123e4567-e89b-12d3-a456-426614174000',
  lat: 23.81,
  lng: 90.41,
  category: 'water',
  severity: 2,
  measurements: { colour: 'green', odour: true },
}

describe('validateObservation', () => {
  it('accepts a well-formed water observation', () => {
    const result = validateObservation(BASE)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.measurements).toEqual({ colour: 'green', odour: true })
      expect(result.value.severity).toBe(2)
    }
  })

  it('rejects a missing/invalid client id', () => {
    const result = validateObservation({ ...BASE, clientId: 'not-a-uuid' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.clientId).toBeDefined()
  })

  it('rejects coordinates outside Bangladesh', () => {
    const result = validateObservation({ ...BASE, lat: 51.5, lng: -0.1 }) // London
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errors.lat).toBeDefined()
      expect(result.errors.lng).toBeDefined()
    }
  })

  it('rejects an unknown category', () => {
    const result = validateObservation({ ...BASE, category: 'volcano' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.category).toBeDefined()
  })

  it('rejects severity outside 1-3', () => {
    const result = validateObservation({ ...BASE, severity: 5 })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.severity).toBeDefined()
  })

  it('rejects notes over 1000 characters', () => {
    const result = validateObservation({ ...BASE, notes: 'x'.repeat(1001) })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.notes).toBeDefined()
  })

  it('drops unknown measurement keys instead of rejecting', () => {
    const result = validateObservation({
      ...BASE,
      measurements: { colour: 'brown', hacked_field: 'DROP TABLE' },
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.measurements).toEqual({ colour: 'brown' })
      expect(result.value.measurements).not.toHaveProperty('hacked_field')
    }
  })

  it('rejects an invalid water colour', () => {
    const result = validateObservation({ ...BASE, measurements: { colour: 'purple' } })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.measurements).toBeDefined()
  })

  it('validates soil pH range', () => {
    const ok = validateObservation({ ...BASE, category: 'soil', measurements: { ph: 6.5 } })
    expect(ok.ok).toBe(true)

    const bad = validateObservation({ ...BASE, category: 'soil', measurements: { ph: 14 } })
    expect(bad.ok).toBe(false)
  })

  it('validates crop_health pct_plants_affected as an integer 0-100', () => {
    const ok = validateObservation({
      ...BASE,
      category: 'crop_health',
      measurements: { pct_plants_affected: 40, growth_stage: 'flowering' },
    })
    expect(ok.ok).toBe(true)

    const bad = validateObservation({
      ...BASE,
      category: 'crop_health',
      measurements: { pct_plants_affected: 140 },
    })
    expect(bad.ok).toBe(false)
  })

  it('treats empty notes as null, not an empty string', () => {
    const result = validateObservation({ ...BASE, notes: '   ' })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.notes).toBeNull()
  })

  it('defaults optional fields to null when absent', () => {
    const result = validateObservation(BASE)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.zoneId).toBeNull()
      expect(result.value.landId).toBeNull()
      expect(result.value.cropId).toBeNull()
      expect(result.value.photoPath).toBeNull()
      expect(result.value.gpsAccuracyM).toBeNull()
    }
  })
})

describe('nearestZone', () => {
  const zones: ZoneCentre[] = [
    { zoneId: 'Z1', lat: 23.81, lng: 90.41 },
    { zoneId: 'Z2', lat: 24.9, lng: 91.87 }, // Sylhet-ish, far away
  ]

  it('returns the closest zone', () => {
    const result = nearestZone(23.82, 90.42, zones)
    expect(result?.zoneId).toBe('Z1')
  })

  it('returns null for an empty zone list', () => {
    expect(nearestZone(23.82, 90.42, [])).toBeNull()
  })
})
