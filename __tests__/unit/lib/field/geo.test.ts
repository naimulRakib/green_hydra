import { describe, it, expect } from 'vitest'
import { parsePoint } from '@/lib/field/geo'

// Built with PostGIS: select st_asewkb(st_setsrid(st_makepoint(90.4125, 23.8103), 4326)) in hex
function ewkbHex(lng: number, lat: number, srid = true): string {
  const buf = new DataView(new ArrayBuffer(srid ? 25 : 21))
  buf.setUint8(0, 1)
  buf.setUint32(1, srid ? 0x20000001 : 1, true)
  let o = 5
  if (srid) { buf.setUint32(5, 4326, true); o = 9 }
  buf.setFloat64(o, lng, true)
  buf.setFloat64(o + 8, lat, true)
  return Array.from(new Uint8Array(buf.buffer)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

describe('parsePoint', () => {
  it('reads little-endian EWKB with SRID', () => {
    expect(parsePoint(ewkbHex(90.4125, 23.8103))).toEqual({ lat: 23.8103, lng: 90.4125 })
  })
  it('reads EWKB without SRID', () => {
    expect(parsePoint(ewkbHex(91.8, 24.9, false))).toEqual({ lat: 24.9, lng: 91.8 })
  })
  it('reads GeoJSON', () => {
    expect(parsePoint({ type: 'Point', coordinates: [90.4, 23.8] })).toEqual({ lat: 23.8, lng: 90.4 })
  })
  it('reads WKT with SRID prefix', () => {
    expect(parsePoint('SRID=4326;POINT(90.4125 23.8103)')).toEqual({ lat: 23.8103, lng: 90.4125 })
  })
  it('returns null for junk, null and non-points', () => {
    expect(parsePoint(null)).toBeNull()
    expect(parsePoint('nonsense')).toBeNull()
    expect(parsePoint('0102')).toBeNull()
    expect(parsePoint({ type: 'Polygon', coordinates: [] })).toBeNull()
  })
})
