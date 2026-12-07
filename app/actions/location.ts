'use server'

import { createClient } from '../utils/supabase/server'
import { revalidatePath } from 'next/cache'

// Bangladesh bounding box validation
function isValidBDCoord(lat: number, lng: number): boolean {
  return lat >= 20.5 && lat <= 26.7 && lng >= 87.9 && lng <= 92.7
}

export async function updateLocationManual(lat: number, lng: number, zoneId: string) {
  if (!isFinite(lat) || !isFinite(lng) || !isValidBDCoord(lat, lng)) {
    throw new Error('Enter a valid position in Bangladesh: latitude 20 to 27, longitude 88 to 93')
  }

  const supabase = await createClient()

  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) throw new Error('Your session has expired. Please sign in again.')

  // EWKT: lng comes FIRST in POINT, then lat
  const { error: dbError } = await supabase
    .from('farmers')
    .update({
      zone_id:       zoneId,
      farm_location: `SRID=4326;POINT(${lng} ${lat})`,
    })
    .eq('id', user.id)

  if (dbError) {
    console.error('[Location] Manual update error:', dbError.message)
    throw new Error('Could not update the location')
  }

  const { error: profileError } = await supabase
    .from('profiles')
    .upsert(
      {
        id: user.id,
        zone_id: zoneId,
        latitude: lat,
        longitude: lng,
        location_source: 'manual_dashboard',
      },
      { onConflict: 'id' },
    )

  if (profileError) {
    console.error('[Location] Profile update error:', profileError.message, '| user:', user.id)
  }

  revalidatePath('/dashboard')
  return { success: true, zoneId }
}
