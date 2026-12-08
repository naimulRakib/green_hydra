import { requireStaff } from '@/lib/auth/staff'
import { listReviewScans } from '@/app/actions/field'
import { getZoneOptions, zoneLabel } from '@/lib/field/zones'
import LabelCard from './LabelCard'

export const metadata = { title: 'Label scans' }

export default async function VerifyPage() {
  const staff = await requireStaff(['field_worker', 'supervisor', 'admin'])
  const [res, zones] = await Promise.all([listReviewScans(30), getZoneOptions(staff)])
  const zoneName = Object.fromEntries(zones.map((z) => [z.zoneId, zoneLabel(z)]))

  return (
    <>
      <div className="alert alert-info">
        <p className="font-semibold">You label first, then we show the model&apos;s answer.</p>
        <p className="mt-1 text-sm">That keeps the comparison fair. If you cannot tell, choose &ldquo;Can&apos;t tell&rdquo;. A guess is worse than no label.</p>
      </div>

      {!res.success ? (
        <div className="alert alert-danger" role="alert">{res.error}</div>
      ) : res.data.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', borderStyle: 'dashed' }}>
          <p className="font-semibold text-[var(--ink-2)]">No scans to label right now</p>
          <p className="mt-1 text-sm text-[var(--ink-3)]">Only scans from farmers who agreed to share data, in your zones, in the last 30 days appear here.</p>
        </div>
      ) : (
        <ul className="grid gap-4">
          {res.data.map((s) => (
            <li key={s.scanId}><LabelCard scan={s} zoneName={s.zoneId ? zoneName[s.zoneId] : undefined} /></li>
          ))}
        </ul>
      )}
    </>
  )
}
