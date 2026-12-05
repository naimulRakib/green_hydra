import { describe, it, expect } from 'vitest'
import {
  briggsSigmas,
  computePlumeExposure,
  computeLegacyConeExposure,
  pastHourIndices,
  stabilityClass,
  REFERENCE_DOSE,
  type HourlyMet,
  type PlumeSource,
} from '@/lib/scoring/plume'

// Factory at origin; farm 1 km due north (bearing 0°).
const FACTORY: PlumeSource = {
  id: 'f1', name: 'Kiln A', lat: 23.8, lng: 90.3, maxPlumeKm: 5,
  pollutantId: 'SO2', isActive: true, activeMonths: [],
}
const FARM = { lat: 23.8 + 1 / 111.195, lng: 90.3 }

/** n hourly rows ending just before `end` (Asia/Dhaka local strings). */
function met(n: number, end: Date, fromDeg: number, kmh: number, extra?: Partial<HourlyMet>): HourlyMet {
  const time: string[] = []
  for (let i = n; i >= 1; i--) {
    const t = new Date(end.getTime() - i * 3_600_000 + 6 * 3_600_000) // to Dhaka wall clock
    time.push(t.toISOString().slice(0, 16))
  }
  return {
    time,
    windDirDeg: Array(n).fill(fromDeg),
    windSpeedKmh: Array(n).fill(kmh),
    ...extra,
  }
}

const SCAN = new Date('2026-11-20T06:00:00Z')

describe('pastHourIndices', () => {
  it('excludes forecast hours at or after the scan time', () => {
    const past = met(10, SCAN, 180, 10)
    const future = met(10, new Date(SCAN.getTime() + 10 * 3_600_000), 180, 10)
    const combined: HourlyMet = {
      time: [...past.time, ...future.time],
      windDirDeg: [...past.windDirDeg, ...future.windDirDeg],
      windSpeedKmh: [...past.windSpeedKmh, ...future.windSpeedKmh],
    }
    expect(pastHourIndices(combined, { scanTime: SCAN })).toHaveLength(10)
  })

  it('respects the look-back window', () => {
    const m = met(300, SCAN, 180, 10)
    expect(pastHourIndices(m, { scanTime: SCAN, windowHours: 168 })).toHaveLength(168)
  })
})

describe('stabilityClass (Pasquill/Turner)', () => {
  it('strong sun, light wind → A', () => {
    expect(stabilityClass(1.5, 800, 0).classes).toEqual(['A'])
  })
  it('moderate sun, 2–3 m/s → B', () => {
    expect(stabilityClass(2.5, 400, 0).classes).toEqual(['B'])
  })
  it('clear night, 2–3 m/s → F; cloudy night → E', () => {
    expect(stabilityClass(2.5, 0, 10).classes).toEqual(['F'])
    expect(stabilityClass(2.5, 0, 70).classes).toEqual(['E'])
  })
  it('overcast → D at any time', () => {
    expect(stabilityClass(1, 800, 95).classes).toEqual(['D'])
  })
  it('no radiation or cloud data → D, flagged as assumed', () => {
    expect(stabilityClass(3, null, null)).toEqual({ classes: ['D'], assumed: true })
  })
})

describe('briggsSigmas', () => {
  it('matches Briggs rural formulas at 1 km for class D', () => {
    const { sy, sz } = briggsSigmas('D', 1000)
    expect(sy).toBeCloseTo(0.08 * 1000 / Math.sqrt(1.1), 6)
    expect(sz).toBeCloseTo(0.06 * 1000 / Math.sqrt(2.5), 6)
  })
  it('unstable classes spread more than stable ones', () => {
    expect(briggsSigmas('A', 1000).sz).toBeGreaterThan(briggsSigmas('F', 1000).sz)
  })
})

describe('computePlumeExposure', () => {
  it('is zero when the farm is upwind', () => {
    // Wind FROM north → plume travels south, farm is north.
    const r = computePlumeExposure(FARM.lat, FARM.lng, [FACTORY], met(24, SCAN, 0, 7.2), { scanTime: SCAN })
    expect(r.totalDose).toBe(0)
    expect(r.exposureHours).toBe(0)
  })

  it('reaches ~1 − e⁻¹ for 24 h centreline D-class at 2 m/s, 1 km (reference case)', () => {
    // Wind FROM south (180°) at 7.2 km/h = 2 m/s → plume travels north onto farm.
    const r = computePlumeExposure(FARM.lat, FARM.lng, [FACTORY], met(24, SCAN, 180, 7.2), { scanTime: SCAN })
    expect(r.totalDose / REFERENCE_DOSE).toBeCloseTo(1, 2)
    expect(r.exposureIndex).toBeCloseTo(1 - Math.exp(-1), 2)
    expect(r.plumeScore).toBeCloseTo(0.5 * r.exposureIndex, 10)
    expect(r.exposureHours).toBe(24)
    expect(r.assumedNeutralStability).toBe(true)
  })

  it('ignores forecast hours even if they would be exposing', () => {
    const futureOnly = met(24, new Date(SCAN.getTime() + 48 * 3_600_000), 180, 7.2)
    const r = computePlumeExposure(FARM.lat, FARM.lng, [FACTORY], futureOnly, { scanTime: SCAN })
    expect(r.totalDose).toBe(0)
    expect(r.hoursUsed).toBe(0)
  })

  it('crosswind offset lowers dose', () => {
    const direct = computePlumeExposure(FARM.lat, FARM.lng, [FACTORY], met(24, SCAN, 180, 7.2), { scanTime: SCAN })
    const skew = computePlumeExposure(FARM.lat, FARM.lng, [FACTORY], met(24, SCAN, 200, 7.2), { scanTime: SCAN })
    expect(skew.totalDose).toBeGreaterThan(0)
    expect(skew.totalDose).toBeLessThan(direct.totalDose)
  })

  it('sums dose across sources (superposition), not hours', () => {
    const second = { ...FACTORY, id: 'f2', name: 'Kiln B' }
    const one = computePlumeExposure(FARM.lat, FARM.lng, [FACTORY], met(24, SCAN, 180, 7.2), { scanTime: SCAN })
    const two = computePlumeExposure(FARM.lat, FARM.lng, [FACTORY, second], met(24, SCAN, 180, 7.2), { scanTime: SCAN })
    expect(two.totalDose).toBeCloseTo(2 * one.totalDose, 10)
    expect(two.exposureHours).toBe(24) // distinct hours, not 48
  })

  it('skips sources outside their season or out of reach', () => {
    const offSeason = { ...FACTORY, activeMonths: [1, 2, 3] }
    const farAway = { ...FACTORY, maxPlumeKm: 0.5 }
    const m = met(24, SCAN, 180, 7.2)
    expect(computePlumeExposure(FARM.lat, FARM.lng, [offSeason], m, { scanTime: SCAN }).totalDose).toBe(0)
    expect(computePlumeExposure(FARM.lat, FARM.lng, [farAway], m, { scanTime: SCAN }).totalDose).toBe(0)
  })

  it('a taller stack lowers ground-level dose nearby', () => {
    const tall = { ...FACTORY, stackHeightM: 40 }
    const m = met(24, SCAN, 180, 7.2)
    const ground = computePlumeExposure(FARM.lat, FARM.lng, [FACTORY], m, { scanTime: SCAN })
    const raised = computePlumeExposure(FARM.lat, FARM.lng, [tall], m, { scanTime: SCAN })
    expect(raised.totalDose).toBeLessThan(ground.totalDose)
  })

  it('index stays within [0, 1)', () => {
    const r = computePlumeExposure(FARM.lat, FARM.lng, [FACTORY], met(168, SCAN, 180, 3.6), { scanTime: SCAN })
    expect(r.exposureIndex).toBeGreaterThan(0)
    expect(r.exposureIndex).toBeLessThan(1)
  })
})

describe('computeLegacyConeExposure (ablation baseline)', () => {
  it('uses past hours only and a consistent reach check', () => {
    const src = { ...FACTORY, coneDeg: 60 }
    const r = computeLegacyConeExposure(FARM.lat, FARM.lng, [src], met(24, SCAN, 180, 7.2), { scanTime: SCAN })
    expect(r.exposureHours).toBe(24)
    expect(r.model).toBe('legacy_cone')
  })
})
