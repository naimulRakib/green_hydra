// PostgREST returns PostGIS columns either as hex-encoded EWKB (the default)
// or as GeoJSON. This turns either into { lat, lng } for a POINT, or null.

export interface LatLng { lat: number; lng: number }

function readDouble(bytes: Uint8Array, offset: number, little: boolean): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getFloat64(offset, little)
}

export function parsePoint(value: unknown): LatLng | null {
  if (!value) return null

  if (typeof value === 'object') {
    const g = value as { type?: unknown; coordinates?: unknown }
    if (g.type === 'Point' && Array.isArray(g.coordinates) && g.coordinates.length >= 2) {
      const [lng, lat] = g.coordinates as number[]
      return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null
    }
    return null
  }

  if (typeof value !== 'string') return null

  // "SRID=4326;POINT(90.4 23.8)" (WKT, e.g. echoed back from an insert)
  const wkt = /POINT\s*\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)/i.exec(value)
  if (wkt) return { lng: Number(wkt[1]), lat: Number(wkt[2]) }

  if (!/^[0-9a-fA-F]+$/.test(value) || value.length % 2 !== 0) return null
  const bytes = new Uint8Array(value.length / 2)
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(value.slice(i * 2, i * 2 + 2), 16)
  if (bytes.length < 21) return null

  const little = bytes[0] === 1
  const type = new DataView(bytes.buffer).getUint32(1, little)
  const hasSrid = (type & 0x20000000) !== 0
  if ((type & 0xff) !== 1) return null // not a Point
  const start = hasSrid ? 9 : 5
  if (bytes.length < start + 16) return null

  const lng = readDouble(bytes, start, little)
  const lat = readDouble(bytes, start + 8, little)
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null
}
