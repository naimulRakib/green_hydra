'use client'

import { useState, useTransition } from 'react'
import { reviewObservation } from '@/app/actions/field'
import { CATEGORY_LABELS, SEVERITY_LABELS, bi } from '@/lib/field/labels'
import type { Category } from '@/lib/field/validate'

export interface QueueItem {
  id: string
  category: string
  severity: number
  zoneId: string | null
  observedAt: string
  notes: string | null
  measurements: Record<string, unknown>
  isDemo: boolean
  workerName: string
  photoUrl: string | null
}

function Row({ item, onDone }: { item: QueueItem; onDone: (id: string) => void }) {
  const [pending, startTransition] = useTransition()
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  function decide(decision: 'verify' | 'reject') {
    if (pending) return
    setError(null)
    startTransition(async () => {
      const res = await reviewObservation(item.id, decision, note || undefined)
      if (!res.success) { setError(res.error); return }
      onDone(item.id)
    })
  }

  const cat = CATEGORY_LABELS[item.category as Category]
  const sev = SEVERITY_LABELS[item.severity as 1 | 2 | 3]
  const details = Object.entries(item.measurements)

  return (
    <li className="card grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{cat ? bi(cat) : item.category}</span>
        <span className="stat-badge stat-badge-neutral">{sev ? bi(sev) : item.severity}</span>
        {item.isDemo && <span className="stat-badge stat-badge-warn">Demo data · ডেমো ডেটা</span>}
      </div>
      <p className="text-[13px] text-[var(--ink-3)]">
        {item.workerName} · {new Date(item.observedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
        {item.zoneId ? ` · ${item.zoneId}` : ''}
      </p>
      {details.length > 0 && (
        <p className="text-[14px]">{details.map(([k, v]) => `${k.replace(/_/g, ' ')}: ${String(v)}`).join(' · ')}</p>
      )}
      {item.notes && <p className="text-[14px]">{item.notes}</p>}
      {item.photoUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL, not optimisable
        <img src={item.photoUrl} alt="Field photo" loading="lazy" style={{ maxHeight: 240, objectFit: 'contain', borderRadius: 'var(--radius-sm)', background: 'var(--surface-2)' }} />
      )}
      <div>
        <label className="form-label" htmlFor={`rn-${item.id}`}>Note (optional) · নোট</label>
        <input id={`rn-${item.id}`} className="form-input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn-primary" disabled={pending} onClick={() => decide('verify')} style={{ minHeight: 48 }}>Verify · যাচাই</button>
        <button type="button" className="btn-ghost" disabled={pending} onClick={() => decide('reject')} style={{ minHeight: 48 }}>Reject · বাতিল</button>
      </div>
    </li>
  )
}

export default function ReviewQueue({ items }: { items: QueueItem[] }) {
  const [gone, setGone] = useState<Set<string>>(new Set())
  const visible = items.filter((i) => !gone.has(i.id))

  if (visible.length === 0) {
    return (
      <div className="card" style={{ textAlign: 'center', borderStyle: 'dashed' }}>
        <p className="font-semibold text-[var(--ink-2)]">Nothing to review · রিভিউ করার কিছু নেই</p>
      </div>
    )
  }
  return (
    <ul className="grid gap-3">
      {visible.map((i) => <Row key={i.id} item={i} onDone={(id) => setGone((s) => new Set(s).add(id))} />)}
    </ul>
  )
}
