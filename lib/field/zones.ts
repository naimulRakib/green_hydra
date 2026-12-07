// Server-only helper (uses the cookie-bound Supabase client).
import { createClient } from '@/app/utils/supabase/server'
import type { Staff } from '@/lib/auth/staff'

export interface ZoneOption {
  zoneId: string
  nameEn: string
  nameBn: string | null
  lat: number | null
  lng: number | null
}

/**
 * Zones this staff member may work in. field_worker → only assigned zones;
 * supervisor/admin → every zone. If kb_zones can't be read (RLS, outage) we
 * fall back to the bare assigned zone ids so the form still works for
 * field workers instead of failing closed with an empty dropdown.
 */
export async function getZoneOptions(staff: Staff): Promise<ZoneOption[]> {
  const supabase = await createClient()
  const all = staff.role === 'field_worker'

  let query = supabase
    .from('kb_zones')
    .select('zone_id, zone_name_en, zone_name_bn, center_lat, center_lng')
    .order('zone_name_en')
  if (all) query = query.in('zone_id', staff.zones.length ? staff.zones : ['__none__'])

  const { data, error } = await query
  if (error) console.error('[field] kb_zones read failed:', error.message)

  const rows = (data ?? []).map((z) => ({
    zoneId: z.zone_id as string,
    nameEn: (z.zone_name_en as string) ?? (z.zone_id as string),
    nameBn: (z.zone_name_bn as string | null) ?? null,
    lat: (z.center_lat as number | null) ?? null,
    lng: (z.center_lng as number | null) ?? null,
  }))

  if (rows.length === 0 && staff.role === 'field_worker') {
    return staff.zones.map((id) => ({ zoneId: id, nameEn: id, nameBn: null, lat: null, lng: null }))
  }
  return rows
}

export function zoneLabel(z: Pick<ZoneOption, 'nameEn' | 'nameBn'>): string {
  // The app is English only; the Bengali name is kept on the row but not shown.
  return z.nameEn || z.nameBn || ''
}
