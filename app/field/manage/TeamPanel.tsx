'use client'

import { useState, useTransition } from 'react'
import { addStaff, setStaffActive, setStaffZones, type StaffRow } from '@/app/actions/field'
import { ROLE_LABELS, bi } from '@/lib/field/labels'
import type { Role } from '@/lib/auth/staff'

interface Zone { zoneId: string; label: string }

function ZonePicker({ zones, value, onChange, idPrefix }: { zones: Zone[]; value: string[]; onChange: (v: string[]) => void; idPrefix: string }) {
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((z) => z !== id) : [...value, id])
  if (zones.length === 0) return <p className="text-[13px] text-[var(--ink-3)]">No zones available.</p>
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Zones">
      {zones.map((z) => {
        const on = value.includes(z.zoneId)
        return (
          <label key={z.zoneId} htmlFor={`${idPrefix}-${z.zoneId}`}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 40, padding: '0 12px', borderRadius: 999, cursor: 'pointer', fontSize: 14,
              border: `1.5px solid ${on ? 'var(--brand)' : 'var(--line-strong)'}`, background: on ? 'var(--brand-pale)' : 'var(--surface)' }}>
            <input id={`${idPrefix}-${z.zoneId}`} type="checkbox" checked={on} onChange={() => toggle(z.zoneId)} />
            {z.label}
          </label>
        )
      })}
    </div>
  )
}

function MemberRow({ member, me, zones }: { member: StaffRow; me: string; zones: Zone[] }) {
  const [pending, startTransition] = useTransition()
  const [sel, setSel] = useState(member.assignedZoneIds)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const dirty = sel.slice().sort().join() !== member.assignedZoneIds.slice().sort().join()

  const run = (fn: () => Promise<{ success: boolean; error?: string }>, okText: string) =>
    startTransition(async () => {
      const r = await fn()
      setMsg(r.success ? { ok: true, text: okText } : { ok: false, text: r.error ?? 'Failed' })
    })

  return (
    <li className="card grid gap-3" style={{ opacity: member.isActive ? 1 : 0.65 }}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{member.fullName}</span>
        <span className="stat-badge stat-badge-neutral">{bi(ROLE_LABELS[member.role])}</span>
        {!member.isActive && <span className="stat-badge stat-badge-danger">Inactive · নিষ্ক্রিয়</span>}
        {member.userId === me && <span className="stat-badge stat-badge-safe">You</span>}
      </div>
      {member.role === 'field_worker' ? (
        <>
          <ZonePicker zones={zones} value={sel} onChange={setSel} idPrefix={`z-${member.userId}`} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={!dirty || pending}
              onClick={() => run(() => setStaffZones(member.userId, sel), 'Zones saved · জোন সংরক্ষিত')}>Save zones · জোন সংরক্ষণ</button>
          </div>
        </>
      ) : (
        <p className="text-[13px] text-[var(--ink-3)]">Works in every zone. · সব জোনে কাজ করতে পারেন।</p>
      )}
      <div>
        {member.userId !== me && (
          <button type="button" className="btn-ghost" disabled={pending}
            onClick={() => run(() => setStaffActive(member.userId, !member.isActive), member.isActive ? 'Deactivated' : 'Reactivated')}>
            {member.isActive ? 'Deactivate · নিষ্ক্রিয় করুন' : 'Reactivate · সক্রিয় করুন'}
          </button>
        )}
      </div>
      {msg && <div className={`alert ${msg.ok ? 'alert-success' : 'alert-danger'}`} role={msg.ok ? 'status' : 'alert'}>{msg.text}</div>}
    </li>
  )
}

export default function TeamPanel({ me, staff, zones }: { me: string; staff: StaffRow[]; zones: Zone[] }) {
  const [pending, startTransition] = useTransition()
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [role, setRole] = useState<Role>('field_worker')
  const [sel, setSel] = useState<string[]>([])
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  function add(e: React.FormEvent) {
    e.preventDefault()
    if (pending) return
    startTransition(async () => {
      const r = await addStaff(email, role, name, role === 'field_worker' ? sel : [])
      if (r.success) { setMsg({ ok: true, text: 'Added. · যোগ করা হয়েছে।' }); setEmail(''); setName(''); setSel([]) }
      else setMsg({ ok: false, text: r.error })
    })
  }

  return (
    <div className="grid gap-4">
      <form onSubmit={add} className="card grid gap-3">
        <h3>Add a team member · নতুন সদস্য</h3>
        <p className="text-[13px] text-[var(--ink-3)]">They must already have an account (sign up at /signup first). · আগে সাইন আপ করতে হবে।</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className="form-label" htmlFor="sm-email">Email</label>
            <input id="sm-email" type="email" required className="form-input" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div><label className="form-label" htmlFor="sm-name">Full name · পুরো নাম</label>
            <input id="sm-name" required className="form-input" value={name} onChange={(e) => setName(e.target.value)} /></div>
        </div>
        <div>
          <label className="form-label" htmlFor="sm-role">Role · ভূমিকা</label>
          <select id="sm-role" className="form-select" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {(['field_worker', 'supervisor', 'admin'] as Role[]).map((r) => <option key={r} value={r}>{bi(ROLE_LABELS[r])}</option>)}
          </select>
        </div>
        {role === 'field_worker' && <ZonePicker zones={zones} value={sel} onChange={setSel} idPrefix="new" />}
        {msg && <div className={`alert ${msg.ok ? 'alert-success' : 'alert-danger'}`} role={msg.ok ? 'status' : 'alert'}>{msg.text}</div>}
        <button type="submit" className="btn-primary" disabled={pending} style={{ minHeight: 48 }}>{pending ? 'Adding…' : 'Add member · সদস্য যোগ করুন'}</button>
      </form>

      <ul className="grid gap-3">
        {staff.map((m) => <MemberRow key={m.userId} member={m} me={me} zones={zones} />)}
      </ul>
    </div>
  )
}
