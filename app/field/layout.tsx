import Link from 'next/link'
import { requireStaff } from '@/lib/auth/staff'
import { ROLE_LABELS, bi } from '@/lib/field/labels'
import { getZoneOptions, zoneLabel } from '@/lib/field/zones'
import FieldNav from './FieldNav'

export const metadata = { title: 'Field team' }

// Pages are protected here, but server actions re-check the role themselves:
// a layout never guards an action that is invoked directly.
export default async function FieldLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireStaff(['field_worker', 'supervisor', 'admin'])
  const canManage = staff.role === 'supervisor' || staff.role === 'admin'
  // Field workers see their zones by name, not by id.
  const zoneNames = staff.role === 'field_worker' && staff.zones.length
    ? (await getZoneOptions(staff)).map(zoneLabel).join(', ')
    : ''

  return (
    <div style={{ minHeight: 'calc(100vh - var(--header-h))', background: 'var(--bg)' }}>
      <div className="border-b border-[var(--line)] bg-white">
        <div className="container-x grid gap-3 py-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-[1.35rem]">
              <Link href="/field" className="no-underline">Field team</Link>
            </h1>
            <span className="stat-badge stat-badge-neutral">{bi(ROLE_LABELS[staff.role])}</span>
          </div>
          <p className="text-[13px] text-[var(--ink-2)]">
            {staff.fullName}
            {staff.role === 'field_worker' && (
              <>, {staff.zones.length ? `${staff.zones.length} zone${staff.zones.length === 1 ? '' : 's'}: ${zoneNames}` : 'No zones assigned yet. Ask an admin.'}</>
            )}
          </p>
        </div>
      </div>

      <div className="sticky z-30 border-b border-[var(--line)] bg-white/95 backdrop-blur"
           style={{ top: 'calc(var(--header-h) + env(safe-area-inset-top, 0px))' }}>
        <div className="container-x">
          <FieldNav canManage={canManage} />
        </div>
      </div>

      <div className="container-x grid gap-5 py-5" style={{ fontSize: 16 }}>
        {children}
      </div>
    </div>
  )
}
