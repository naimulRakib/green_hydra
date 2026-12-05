import { describe, it, expect } from 'vitest'
import { distanceKm, bearingDeg, signedAngleDiff } from '@/lib/scoring/plume'

// Tests the REAL geometry used by the plume model (previously this file
// re-defined its own copies, so it tested nothing in the app).
const calculateDistance = distanceKm
const calculateBearing = bearingDeg
const angleDiff = (a: number, b: number) => Math.abs(signedAngleDiff(a, b))

describe('Geometry Utilities', () => {
  describe('calculateDistance', () => {
    it('should calculate Haversine distance correctly', () => {
      // Hazaribagh to Keraniganj (real locations in Dhaka)
      const distance = calculateDistance(23.7940, 90.4152, 23.8050, 90.4262)
      expect(distance).toBeCloseTo(1.63, 1) // ~1.6 km
    })

    it('should return 0 for same coordinates', () => {
      const distance = calculateDistance(23.8, 90.4, 23.8, 90.4)
      expect(distance).toBe(0)
    })

    it('should calculate longer distances accurately', () => {
      // Dhaka to Chittagong (approx 200km)
      const distance = calculateDistance(23.8103, 90.4125, 22.3569, 91.7832)
      expect(distance).toBeGreaterThan(190)
      expect(distance).toBeLessThan(220)
    })
  })

  describe('calculateBearing', () => {
    it('should calculate bearing to northeast (NE)', () => {
      const bearing = calculateBearing(23.7940, 90.4152, 23.8050, 90.4262)
      expect(bearing).toBeGreaterThan(30)
      expect(bearing).toBeLessThan(60)
    })

    it('should calculate bearing directly north', () => {
      const bearing = calculateBearing(23.0, 90.0, 24.0, 90.0)
      expect(bearing).toBeCloseTo(0, 1)
    })

    it('should calculate bearing approximately east', () => {
      const bearing = calculateBearing(23.0, 90.0, 23.0, 91.0)
      expect(bearing).toBeGreaterThan(89)
      expect(bearing).toBeLessThan(91)
    })

    it('should calculate bearing directly south', () => {
      const bearing = calculateBearing(24.0, 90.0, 23.0, 90.0)
      expect(bearing).toBeCloseTo(180, 1)
    })
  })

  describe('angleDiff', () => {
    it('should calculate small angle difference', () => {
      expect(angleDiff(45, 50)).toBe(5)
      expect(angleDiff(50, 45)).toBe(5)
    })

    it('should calculate angle difference across 0 degrees', () => {
      expect(angleDiff(350, 10)).toBe(20)
      expect(angleDiff(10, 350)).toBe(20)
    })

    it('should calculate 180 degree difference', () => {
      expect(angleDiff(0, 180)).toBe(180)
      expect(angleDiff(90, 270)).toBe(180)
    })

    it('should return same angle difference regardless of order', () => {
      const diff1 = angleDiff(30, 120)
      const diff2 = angleDiff(120, 30)
      expect(diff1).toBe(diff2)
    })
  })
})
