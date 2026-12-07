// Pure validation for field-team input. No I/O here — keeps it unit-testable
// without mocking Supabase, and keeps app/actions/field.ts a thin layer that
// just validates then writes.
import { distanceKm } from '@/lib/scoring/plume'

export const CATEGORIES = [
  'crop_health',
  'pest_disease',
  'water',
  'soil',
  'smoke_air',
  'flood_drought',
  'other',
] as const
export type Category = (typeof CATEGORIES)[number]

export const SEVERITIES = [1, 2, 3] as const
export type Severity = (typeof SEVERITIES)[number]

// Bangladesh bounding box (generous — covers the whole country plus margin).
const BD_LAT_MIN = 20.5
const BD_LAT_MAX = 26.7
const BD_LNG_MIN = 88.0
const BD_LNG_MAX = 92.7

export interface ObservationInput {
  clientId: string
  lat: number
  lng: number
  gpsAccuracyM?: number | null
  zoneId?: string | null
  landId?: string | null
  category: string
  severity: number
  cropId?: string | null
  measurements: Record<string, unknown>
  notes?: string | null
  photoPath?: string | null
}

export interface ValidatedObservation {
  clientId: string
  lat: number
  lng: number
  gpsAccuracyM: number | null
  zoneId: string | null
  landId: string | null
  category: Category
  severity: Severity
  cropId: string | null
  measurements: Record<string, unknown>
  notes: string | null
  photoPath: string | null
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: Record<string, string> }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const
const WATER_COLOURS = ['clear', 'green', 'brown', 'black', 'red', 'other'] as const

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/**
 * Whitelists measurement fields by category. Unknown keys are silently
 * dropped (never stored) rather than rejected, so an older client sending
 * an extra field doesn't block a submission.
 */
function sanitizeMeasurements(category: Category, raw: unknown): Record<string, unknown> | string {
  const input = isPlainObject(raw) ? raw : {}
  const out: Record<string, unknown> = {}

  switch (category) {
    case 'water': {
      const colour = input.colour
      if (colour !== undefined) {
        if (typeof colour !== 'string' || !WATER_COLOURS.includes(colour as typeof WATER_COLOURS[number])) {
          return `colour must be one of ${WATER_COLOURS.join(', ')}`
        }
        out.colour = colour
      }
      if (input.odour !== undefined) {
        if (typeof input.odour !== 'boolean') return 'odour must be true or false'
        out.odour = input.odour
      }
      if (input.fish_kill !== undefined) {
        if (typeof input.fish_kill !== 'boolean') return 'fish_kill must be true or false'
        out.fish_kill = input.fish_kill
      }
      return out
    }
    case 'soil': {
      if (input.ph !== undefined) {
        const ph = Number(input.ph)
        if (!Number.isFinite(ph) || ph < 3 || ph > 10) return 'ph must be between 3 and 10'
        out.ph = ph
      }
      if (input.ec_ds_m !== undefined) {
        const ec = Number(input.ec_ds_m)
        if (!Number.isFinite(ec) || ec < 0 || ec > 30) return 'ec_ds_m must be between 0 and 30'
        out.ec_ds_m = ec
      }
      return out
    }
    case 'smoke_air': {
      if (input.smoke_seen !== undefined) {
        if (typeof input.smoke_seen !== 'boolean') return 'smoke_seen must be true or false'
        out.smoke_seen = input.smoke_seen
      }
      if (input.from_direction !== undefined) {
        if (typeof input.from_direction !== 'string' || !DIRECTIONS.includes(input.from_direction as typeof DIRECTIONS[number])) {
          return `from_direction must be one of ${DIRECTIONS.join(', ')}`
        }
        out.from_direction = input.from_direction
      }
      return out
    }
    case 'crop_health':
    case 'pest_disease': {
      if (input.pct_plants_affected !== undefined) {
        const pct = Number(input.pct_plants_affected)
        if (!Number.isInteger(pct) || pct < 0 || pct > 100) return 'pct_plants_affected must be an integer between 0 and 100'
        out.pct_plants_affected = pct
      }
      if (input.growth_stage !== undefined) {
        if (typeof input.growth_stage !== 'string' || input.growth_stage.length > 40) {
          return 'growth_stage must be text up to 40 characters'
        }
        out.growth_stage = input.growth_stage.trim()
      }
      return out
    }
    case 'flood_drought':
    case 'other':
    default:
      // No whitelisted fields yet for these categories — everything is dropped.
      return out
  }
}

export function validateObservation(input: ObservationInput): ValidationResult<ValidatedObservation> {
  const errors: Record<string, string> = {}

  if (!UUID_RE.test(input.clientId ?? '')) errors.clientId = 'Missing or invalid client id'

  const lat = Number(input.lat)
  const lng = Number(input.lng)
  if (!Number.isFinite(lat) || lat < BD_LAT_MIN || lat > BD_LAT_MAX) {
    errors.lat = `Latitude must be between ${BD_LAT_MIN} and ${BD_LAT_MAX}`
  }
  if (!Number.isFinite(lng) || lng < BD_LNG_MIN || lng > BD_LNG_MAX) {
    errors.lng = `Longitude must be between ${BD_LNG_MIN} and ${BD_LNG_MAX}`
  }

  let gpsAccuracyM: number | null = null
  if (input.gpsAccuracyM != null) {
    const acc = Number(input.gpsAccuracyM)
    if (!Number.isFinite(acc) || acc < 0) {
      errors.gpsAccuracyM = 'GPS accuracy must be a non-negative number'
    } else {
      gpsAccuracyM = acc
    }
  }

  if (!CATEGORIES.includes(input.category as Category)) {
    errors.category = `category must be one of ${CATEGORIES.join(', ')}`
  }

  const severity = Number(input.severity)
  if (!SEVERITIES.includes(severity as Severity)) {
    errors.severity = 'severity must be 1, 2 or 3'
  }

  let notes: string | null = null
  if (input.notes != null) {
    const trimmed = String(input.notes).trim()
    if (trimmed.length > 1000) {
      errors.notes = 'Notes must be 1000 characters or fewer'
    } else {
      notes = trimmed.length > 0 ? trimmed : null
    }
  }

  let measurements: Record<string, unknown> = {}
  if (!errors.category) {
    const sanitized = sanitizeMeasurements(input.category as Category, input.measurements)
    if (typeof sanitized === 'string') {
      errors.measurements = sanitized
    } else {
      measurements = sanitized
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors }
  }

  return {
    ok: true,
    value: {
      clientId: input.clientId,
      lat,
      lng,
      gpsAccuracyM,
      zoneId: input.zoneId?.trim() || null,
      landId: input.landId?.trim() || null,
      category: input.category as Category,
      severity: severity as Severity,
      cropId: input.cropId?.trim() || null,
      measurements,
      notes,
      photoPath: input.photoPath?.trim() || null,
    },
  }
}

export interface ZoneCentre {
  zoneId: string
  lat: number
  lng: number
}

/**
 * Nearest zone centre to (lat, lng) among `zones`, or null if `zones` is
 * empty. Pure — callers pass in whichever zone list should be considered
 * (e.g. only a worker's assigned zones).
 */
export function nearestZone(lat: number, lng: number, zones: ZoneCentre[]): ZoneCentre | null {
  if (zones.length === 0) return null
  let best = zones[0]
  let bestDist = distanceKm(lat, lng, best.lat, best.lng)
  for (let i = 1; i < zones.length; i++) {
    const d = distanceKm(lat, lng, zones[i].lat, zones[i].lng)
    if (d < bestDist) {
      bestDist = d
      best = zones[i]
    }
  }
  return best
}
