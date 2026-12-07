import { describe, it, expect } from 'vitest'
import { wedgePoints } from '@/lib/map/geo'

describe('wedgePoints', () => {
  const pts = wedgePoints(23.8, 90.4, 90, 5, 30)
  it('starts and ends at the factory', () => {
    expect(pts[0]).toEqual([23.8, 90.4])
    expect(pts[pts.length - 1]).toEqual([23.8, 90.4])
  })
  it('opens downwind: wind blowing east puts the arc east of the factory', () => {
    const arc = pts.slice(1, -1)
    expect(arc.every(([, lng]) => lng > 90.4)).toBe(true)
  })
  it('arc is about the requested radius away', () => {
    const [lat, lng] = pts[17]
    const dKm = Math.hypot((lat - 23.8) * 111.2, (lng - 90.4) * 111.2 * Math.cos((23.8 * Math.PI) / 180))
    expect(dKm).toBeGreaterThan(4.9); expect(dKm).toBeLessThan(5.1)
  })
})
