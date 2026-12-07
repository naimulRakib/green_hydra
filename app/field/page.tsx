import Link from 'next/link'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/app/utils/supabase/server'
import { CATEGORY_LABELS, SEVERITY_LABELS, bi } from '@/lib/field/labels'
import type { Category } from '@/lib/field/validate'
import { parsePoint } from '@/lib/field/geo'
import FieldMapClient, { type MapPoint } from '@/app/components/map/FieldMapClient'

const STATUS_BADGE: Record<string, { cls: string; label: string }> = {
  submitted: { cls: 'stat-badge-neutral', label: 'Waiting for review · রিভিউ বাকি' },
  verified:  { cls: 'stat-badge-safe',    label: 'Verified · যাচাইকৃত' },
  rejected:  { cls: 'stat-badge-danger',  label: 'Rejected · বাতিল' },
}

export default async function FieldHome({ searchParams }: { searchParams: Promise<{ submitted?: string }> }) {
  const staff = await requireStaff(['field_worker', 'supervisor', 'admin'])
  const { submitted } = await searchParams
  const supabase = await createClient()

  const { data: mine, error } = await supabase
    .from('field_observations')
    .select('id, category, severity, zone_id, status, observed_at, review_note, is_demo, location')
    .eq('worker_id', staff.userId)
    .order('observed_at', { ascending: false })
    .limit(50)

  // The list shows the 10 newest; the map plots everything we fetched.
  const mapPoints: MapPoint[] = (mine ?? []).flatMap((o) => {
    const p = parsePoint(o.location)
    if (!p) return []
    const cat = CATEGORY_LABELS[o.category as Category]
    return [{
      id: o.id as string, lat: p.lat, lng: p.lng, kind: 'observation' as const,
      severity: o.severity as 1 | 2 | 3,
      title: cat ? bi(cat) : String(o.category),
      details: [new Date(o.observed_at as string).toLocaleDateString('en-GB', { dateStyle: 'medium' }), (STATUS_BADGE[o.status as string] ?? STATUS_BADGE.submitted).label],
    }]
  })

  return (
    <>
      {submitted && (
        <div className="alert alert-success" role="status">
          Report submitted. Thank you. · রিপোর্ট জমা হয়েছে। ধন্যবাদ।
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Link href="/field/new" className="card no-underline" style={{ borderColor: 'var(--brand)', minHeight: 120 }}>
          <p className="eyebrow">Step 1</p>
          <p className="mt-1 text-xl font-bold text-[var(--ink)]">New report · নতুন রিপোর্ট</p>
          <p className="mt-1 text-sm text-[var(--ink-2)]">Record what you see in the field, with GPS and a photo.</p>
        </Link>
        <Link href="/field/verify" className="card no-underline" style={{ minHeight: 120 }}>
          <p className="eyebrow">Ground truth</p>
          <p className="mt-1 text-xl font-bold text-[var(--ink)]">Label scans · স্ক্যান লেবেল</p>
          <p className="mt-1 text-sm text-[var(--ink-2)]">Tell us what you think a farmer&apos;s leaf photo shows, before seeing the model.</p>
        </Link>
      </div>

      {mapPoints.length > 0 && (
        <section aria-labelledby="mymap">
          <h2 id="mymap" className="section-title">My reports on the map · মানচিত্রে আমার রিপোর্ট</h2>
          <FieldMapClient points={mapPoints} height={320} ariaLabel="Map of my field reports" />
        </section>
      )}

      <section aria-labelledby="mine">
        <h2 id="mine" className="section-title">My recent reports · আমার সাম্প্রতিক রিপোর্ট</h2>

        {error ? (
          <div className="alert alert-danger" role="alert">Could not load your reports. · রিপোর্ট লোড করা যায়নি।</div>
        ) : !mine || mine.length === 0 ? (
          <div className="card" style={{ textAlign: 'center', borderStyle: 'dashed' }}>
            <p className="font-semibold text-[var(--ink-2)]">No reports yet · এখনো কোনো রিপোর্ট নেই</p>
            <Link href="/field/new" className="btn-primary mt-3 no-underline">Make your first report · প্রথম রিপোর্ট করুন</Link>
          </div>
        ) : (
          <ul className="grid gap-2">
            {mine.slice(0, 10).map((o) => {
              const badge = STATUS_BADGE[o.status as string] ?? STATUS_BADGE.submitted
              const cat = CATEGORY_LABELS[o.category as Category]
              const sev = SEVERITY_LABELS[o.severity as 1 | 2 | 3]
              return (
                <li key={o.id as string} className="card card-sm grid gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{cat ? bi(cat) : String(o.category)}</span>
                    <span className="stat-badge stat-badge-neutral">{sev ? bi(sev) : o.severity}</span>
                    <span className={`stat-badge ${badge.cls}`}>{badge.label}</span>
                    {o.is_demo && <span className="stat-badge stat-badge-warn">Demo data · ডেমো ডেটা</span>}
                  </div>
                  <p className="text-[13px] text-[var(--ink-3)]">
                    {new Date(o.observed_at as string).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
                    {o.zone_id ? ` · ${o.zone_id}` : ''}
                  </p>
                  {o.status === 'rejected' && o.review_note && (
                    <p className="text-[13px] text-[var(--danger)]">Reviewer note: {o.review_note as string}</p>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </>
  )
}
