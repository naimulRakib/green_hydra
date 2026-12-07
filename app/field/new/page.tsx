import { requireStaff } from '@/lib/auth/staff'
import { getZoneOptions, zoneLabel } from '@/lib/field/zones'
import ObservationForm from './ObservationForm'

export const metadata = { title: 'New field report' }

export default async function NewObservationPage() {
  const staff = await requireStaff(['field_worker', 'supervisor', 'admin'])
  const zones = await getZoneOptions(staff)

  return (
    <ObservationForm
      userId={staff.userId}
      zones={zones.map((z) => ({ zoneId: z.zoneId, label: zoneLabel(z), lat: z.lat, lng: z.lng }))}
    />
  )
}
