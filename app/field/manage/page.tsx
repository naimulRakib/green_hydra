import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/app/utils/supabase/server'
import { listStaff } from '@/app/actions/field'
import { getZoneOptions, zoneLabel } from '@/lib/field/zones'
import ReviewQueue, { type QueueItem } from './ReviewQueue'
import TeamPanel from './TeamPanel'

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
      .select('zone_id, severity, status')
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
