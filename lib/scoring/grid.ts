/**
 * Single source of truth for satellite grid cell ids (~1.1 km cells).
 * Writer (app/actions/industrial.ts) and reader (app/api/diagnose) must agree.
 */
export function gridCellId(lat: number, lng: number): string {
  return `grid_${Math.round(lat * 100)}_${Math.round(lng * 100)}`
}
