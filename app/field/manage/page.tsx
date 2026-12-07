import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/app/utils/supabase/server'
import { listStaff } from '@/app/actions/field'
import { getZoneOptions, zoneLabel } from '@/lib/field/zones'
import ReviewQueue, { type QueueItem } from './ReviewQueue'
import TeamPanel from './TeamPanel'
import { parsePoint } from '@/lib/field/geo'
import { CATEGORY_LABELS, bi } from '@/lib/field/labels'
import type { Category } from '@/lib/field/validate'
import FieldMapClient, { type MapPoint } from '@/app/components/map/FieldMapClient'

export const metadata = { title: 'Manage field team' }

interface ObsRow {
  id: string; category: string; severity: number; zone_id: string | null; status: string
  observed_at: string; notes: string | null; photo_path: string | null; measurements: Record<string, unknown> | null
  is_demo: boolean; worker: { full_name: string } | null
}

const daysAgoIso = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()

export default async function ManagePage() {
  const staff = await requireStaff(['supervisor', 'admin'])
  const supabase = await createClient()
  const since = daysAgoIso(14)

  const [queueRes, recentRes, zones] = await Promise.all([
    supabase
      .from('field_observations')
      .select('id, category, severity, zone_id, status, observed_at, notes, photo_path, measurements, is_demo, worker:staff_members!field_observations_worker_id_fkey(full_name)')
      .eq('status', 'submitted')
      .neq('worker_id', staff.userId)
      .order('observed_at', { ascending: false })
      .limit(50),
    supabase
      .from('field_observations')
      .select('id, zone_id, severity, status, category, location')
      .gte('observed_at', since)
      .limit(2000),
    getZoneOptions(staff),
  ])

  const rows = (queueRes.data ?? []) as unknown as ObsRow[]

  // Photos live in a private bucket: sign them server-side, one batch call.
  const paths = rows.map((r) => r.photo_path).filter((p): p is string => !!p)
  const signed = new Map<string, string>()
  if (paths.length) {
    const { data } = await supabase.storage.from('field-photos').createSignedUrls(paths, 3600)
    for (const s of data ?? []) if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl)
  }
  const items: QueueItem[] = rows.map((r) => ({
    id: r.id, category: r.category, severity: r.severity, zoneId: r.zone_id, observedAt: r.observed_at,
    notes: r.notes, measurements: r.measurements ?? {}, isDemo: r.is_demo,
    workerName: r.worker?.full_name ?? 'Unknown',
    photoUrl: r.photo_path ? signed.get(r.photo_path) ?? null : null,
  }))

  // Coverage: reports per zone over the last 14 days, and how many were high severity.
  const byZone = new Map<string, { total: number; high: number; verified: number }>()
  for (const r of recentRes.data ?? []) {
    const k = (r.zone_id as string | null) ?? 'Unassigned'
    const cur = byZone.get(k) ?? { total: 0, high: 0, verified: 0 }
    cur.total++
    if (r.severity === 3) cur.high++
    if (r.status === 'verified') cur.verified++
    byZone.set(k, cur)
  }
  const zoneName = new Map(zones.map((z) => [z.zoneId, zoneLabel(z)]))
  const coverage = [...byZone.entries()].sort((a, b) => b[1].total - a[1].total)

  // Map: a bubble per zone (size = reports, colour = share of high severity) plus the reports themselves.
  const bubbles = zones.flatMap((z) => {
    if (z.lat == null || z.lng == null) return []
    const c = byZone.get(z.zoneId) ?? { total: 0, high: 0, verified: 0 }
    return [{ lat: z.lat, lng: z.lng, nameEn: z.nameEn, nameBn: z.nameBn, count: c.total, highShare: c.total ? c.high / c.total : 0 }]
  })
  const mapPoints: MapPoint[] = (recentRes.data ?? []).flatMap((r) => {
    const p = parsePoint(r.location)
    if (!p) return []
    const cat = CATEGORY_LABELS[r.category as Category]
    return [{ id: r.id as string, lat: p.lat, lng: p.lng, kind: 'observation' as const, severity: r.severity as 1 | 2 | 3,
      title: cat ? bi(cat) : String(r.category), details: [`Status: ${r.status}`, r.zone_id ? `Zone: ${r.zone_id}` : ''].filter(Boolean) }]
  })

  const staffRes = staff.role === 'admin' ? await listStaff() : null

  return (
    <>
      <section aria-labelledby="queue">
        <h2 id="queue" className="section-title">Waiting for review · রিভিউয়ের অপেক্ষায় ({items.length})</h2>
        {queueRes.error ? (
          <div className="alert alert-danger" role="alert">Could not load the queue. · কিউ লোড করা যায়নি।</div>
        ) : (
          <ReviewQueue items={items} />
        )}
      </section>

      <section aria-labelledby="cov">
        <h2 id="cov" className="section-title">Coverage, last 14 days · কভারেজ, গত ১৪ দিন</h2>
        {(bubbles.length > 0 || mapPoints.length > 0) && (
          <div className="mb-4">
            <FieldMapClient zones={bubbles} points={mapPoints} height={380} ariaLabel="Field report coverage map" />
          </div>
        )}
        {coverage.length === 0 ? (
          <div className="card" style={{ textAlign: 'center', borderStyle: 'dashed' }}>No reports in the last 14 days · গত ১৪ দিনে কোনো রিপোর্ট নেই</div>
        ) : (
          <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
            <table className="data-table">
              <thead><tr><th>Zone</th><th>Reports</th><th>High severity</th><th>Verified</th></tr></thead>
              <tbody>
                {coverage.map(([z, c]) => (
                  <tr key={z}><td>{zoneName.get(z) ?? z}</td><td>{c.total}</td><td>{c.high}</td><td>{c.verified}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3">
          <a className="btn-ghost no-underline" href="/field/export" download>Download verified reports (CSV) · যাচাইকৃত রিপোর্ট ডাউনলোড</a>
        </p>
      </section>

      {staff.role === 'admin' && (
        <section aria-labelledby="team">
          <h2 id="team" className="section-title">Team · দল</h2>
          {staffRes && !staffRes.success ? (
            <div className="alert alert-danger" role="alert">{staffRes.error}</div>
          ) : (
            <TeamPanel
              me={staff.userId}
              staff={staffRes?.success ? staffRes.data : []}
              zones={zones.map((z) => ({ zoneId: z.zoneId, label: zoneLabel(z) }))}
            />
          )}
        </section>
      )}
    </>
  )
}
