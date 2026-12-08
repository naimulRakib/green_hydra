'use client'

import { useState, useTransition } from 'react'
import Image from 'next/image'
import { submitGroundTruth, type ReviewScan, type ScanVerdictSummary } from '@/app/actions/field'
import { CAUSE_LABELS, METHOD_LABELS, bi } from '@/lib/field/labels'

const CAUSES = ['biotic', 'abiotic', 'heavy_metal', 'healthy', 'unclear'] as const
const METHODS = ['field_visual', 'extension_officer', 'lab_test'] as const

const pct = (n: number | null) => (n == null ? 'n/a' : `${Math.round(n <= 1 ? n * 100 : n)}%`)

export default function LabelCard({ scan, zoneName }: { scan: ReviewScan; zoneName?: string }) {
  const [pending, startTransition] = useTransition()
  const [cause, setCause] = useState<(typeof CAUSES)[number] | null>(null)
  const [method, setMethod] = useState<(typeof METHODS)[number]>('field_visual')
  const [labRef, setLabRef] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ verdict: ScanVerdictSummary | null; mine: (typeof CAUSES)[number] } | null>(null)

  function submit() {
    if (!cause || pending) return
    setError(null)
    startTransition(async () => {
      const res = await submitGroundTruth(scan.scanId, cause, method, labRef || undefined, notes || undefined)
      if (!res.success) { setError(res.error); return }
      setDone({ verdict: res.data.verdict, mine: cause })
    })
  }

  const chip = (selected: boolean): React.CSSProperties => ({
    minHeight: 48, padding: '0 12px', borderRadius: 'var(--radius-sm)', fontWeight: 600, fontSize: 15,
    border: `2px solid ${selected ? 'var(--brand)' : 'var(--line-strong)'}`,
    background: selected ? 'var(--brand-pale)' : 'var(--surface)', color: 'var(--ink)', cursor: 'pointer',
  })

  return (
    <article className="card grid gap-3">
      <div className="grid gap-3 sm:grid-cols-[220px_1fr]">
        {scan.imageUrl ? (
          // Resized by next/image (host allowed in next.config.ts); older scans are ~730 KB originals.
          <Image src={scan.imageUrl} alt="Leaf photo from a farmer scan" width={220} height={220} sizes="220px"
               style={{ width: '100%', maxWidth: 220, aspectRatio: '1 / 1', objectFit: 'cover', borderRadius: 'var(--radius-sm)', background: 'var(--surface-2)' }} />
        ) : (
          <div style={{ width: 220, height: 220, display: 'grid', placeItems: 'center', background: 'var(--surface-2)', borderRadius: 'var(--radius-sm)', color: 'var(--ink-3)' }}>
            No photo
          </div>
        )}
        <dl className="grid content-start gap-1 text-[14px]">
          <div><dt className="eyebrow">Crop</dt><dd>{scan.cropId ?? 'Not recorded'}</dd></div>
          <div><dt className="eyebrow">Scanned</dt><dd>{new Date(scan.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</dd></div>
          <div><dt className="eyebrow">Zone</dt><dd>{zoneName ?? scan.zoneId ?? 'Unknown'}</dd></div>
          {scan.lat != null && scan.lng != null && (
            <div><dt className="eyebrow">Position</dt><dd className="mono">{scan.lat.toFixed(4)}, {scan.lng.toFixed(4)}</dd></div>
          )}
        </dl>
      </div>

      {done ? (
        <div className="grid gap-2" role="status">
          <p className="alert alert-success">Label saved: <strong>{bi(CAUSE_LABELS[done.mine])}</strong></p>
          {done.verdict ? (
            <div className="alert alert-info">
              <p className="font-semibold">The model said: {done.verdict.stressType ? done.verdict.stressType.replace(/_/g, ' ') : 'no clear cause found'}</p>
              <p className="mt-1 text-sm">
                Evidence scores (not probabilities): disease {pct(done.verdict.bioticScore)}, chemical {pct(done.verdict.abioticScore)}, metal {pct(done.verdict.heavyMetalScore)}.
                {done.verdict.aiConfidence != null && <> Model&apos;s own confidence: {pct(done.verdict.aiConfidence)}.</>}
              </p>
            </div>
          ) : (
            <p className="text-sm text-[var(--ink-3)]">The model&apos;s answer could not be loaded. Your label is saved.</p>
          )}
        </div>
      ) : (
        <>
          <fieldset className="grid gap-2" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="form-label">What do you think it is?</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {CAUSES.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={cause === c} onClick={() => setCause(c)} style={chip(cause === c)}>
                  {bi(CAUSE_LABELS[c])}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="form-label" htmlFor={`m-${scan.scanId}`}>How do you know?</label>
              <select id={`m-${scan.scanId}`} className="form-select" value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
                {METHODS.map((m) => <option key={m} value={m}>{bi(METHOD_LABELS[m])}</option>)}
              </select>
            </div>
            {method === 'lab_test' && (
              <div>
                <label className="form-label" htmlFor={`l-${scan.scanId}`}>Lab report number</label>
                <input id={`l-${scan.scanId}`} className="form-input" value={labRef} onChange={(e) => setLabRef(e.target.value)} />
              </div>
            )}
          </div>

          <div>
            <label className="form-label" htmlFor={`n-${scan.scanId}`}>Notes (optional)</label>
            <textarea id={`n-${scan.scanId}`} className="form-input" rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>

          {error && <div className="alert alert-danger" role="alert">{error}</div>}
          <button type="button" className="btn-primary" onClick={submit} disabled={!cause || pending} style={{ minHeight: 48 }}>
            {pending ? 'Saving…' : 'Save label, then show model answer'}
          </button>
        </>
      )}
    </article>
  )
}
