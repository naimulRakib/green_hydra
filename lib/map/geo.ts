// Pure map geometry. No Leaflet, no I/O: unit-tested.
const toRad = (d: number) => (d * Math.PI) / 180
const toDeg = (r: number) => (r * 180) / Math.PI

/** Pie-slice polygon [lat, lng][] for a plume cone: apex at the factory, opening downwind. */
export function wedgePoints(
  lat: number, lng: number, windToDeg: number, radiusKm: number, halfAngleDeg: number, steps = 32,
): [number, number][] {
  const R = 6371
  const pts: [number, number][] = [[lat, lng]]
  for (let i = 0; i <= steps; i++) {
    const b = toRad(windToDeg - halfAngleDeg + (i / steps) * halfAngleDeg * 2)
    const lat1 = toRad(lat), lng1 = toRad(lng), d = radiusKm / R
    const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b))
    const lng2 = lng1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2))
    pts.push([toDeg(lat2), toDeg(lng2)])
  }
  pts.push([lat, lng])
  return pts
}
