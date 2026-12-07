'use server'

import { createClient } from '../utils/supabase/server'
import { redirect } from 'next/navigation'

export async function saveFarmerLocation(lat: number, lng: number, zoneId: string) {
  if (!isFinite(lat) || !isFinite(lng)) {
    throw new Error('Invalid coordinates')
  }

  const supabase = await createClient()

  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) throw new Error('You are not signed in')

  // PostGIS EWKT: POINT(lng lat) — longitude FIRST, latitude SECOND
  const { error: dbError } = await supabase
    .from('farmers')
    .update({
      zone_id:       zoneId,
      farm_location: `SRID=4326;POINT(${lng} ${lat})`,
    })
    .eq('id', user.id)

  if (dbError) {
    console.error('[Onboarding] Location save error:', dbError.message)
    throw new Error('Could not save the location')
  }

  const { error: profileError } = await supabase
    .from('profiles')
    .upsert(
      {
        id: user.id,
        zone_id: zoneId,
        latitude: lat,
        longitude: lng,
        location_source: 'onboarding_gps',
      },
      { onConflict: 'id' },
    )

  if (profileError) {
    console.error('[Onboarding] Profile location save error:', profileError.message, '| user:', user.id)
  }

  redirect('/dashboard')
}
