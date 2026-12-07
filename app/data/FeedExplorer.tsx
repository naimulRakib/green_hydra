'use client'

import { useState, useTransition } from 'react'
import { previewFeed, type PreviewResult } from './actions'

const ROLES = [
  { id: 'government', label: 'Government' },
  { id: 'insurance', label: 'Insurance' },
  { id: 'export', label: 'Exporter' },
  { id: 'ngo', label: 'Research NGO' },
] as const

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function FeedExplorer({ signedIn }: { signedIn: boolean }) {
  const [role, setRole] = useState<string>('government')
  const [view, setView] = useState<'json' | 'csv'>('json')
  const [res, setRes] = useState<PreviewResult | null>(null)
  const [copied, setCopied] = useState(false)
  const [pending, start] = useTransition()

  function run(r = role) {
    setRole(r); setCopied(false)
    start(async () => setRes(await previewFeed(r)))
  }

  const text = res?.ok ? (view === 'json' ? res.json : res.csv || 'This role has no table rows yet.') : ''

  return (
    <div className="card grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Partner role" className="inline-flex flex-wrap overflow-hidden rounded-md border border-[var(--line)]">
          {ROLES.map((r) => (
            <button
              key={r.id} type="button" aria-pressed={role === r.id}
              onClick={() => (signedIn ? run(r.id) : setRole(r.id))}
              className="min-h-[38px] px-3.5 text-sm font-semibold"
              style={{ background: role === r.id ? 'var(--ink)' : 'transparent', color: role === r.id ? '#fff' : 'var(--ink-2)' }}
            >
              {r.label}
            </button>
          ))}
        </div>
        {signedIn
          ? <button type="button" className="btn-primary" onClick={() => run()} disabled={pending}>{pending ? 'Running' : res ? 'Run again' : 'Run live feed'}</button>
          : <a href="/login" className="btn-primary no-underline">Log in to run it live</a>}
      </div>

      <div className="rounded-[var(--radius-sm)] bg-[var(--surface-2)] p-3">
        <p className="m-0 mb-1 text-xs font-semibold text-[var(--ink-3)]">The same request from a partner&apos;s own server</p>
        <pre className="m-0 overflow-x-auto whitespace-pre text-[12px] leading-relaxed"><code>{`curl -H "x-api-key: $PARTNER_KEY" \\
  "https://<host>/api/export-partners?format=${view}" `}</code></pre>
        <p className="m-0 mt-1 text-[11.5px] text-[var(--ink-3)]">The role comes from the key. Keys are issued per organisation and are never shown on this page.</p>
      </div>

      {res && !res.ok && <div className="alert alert-danger text-sm" role="alert">{res.error}</div>}

      {res?.ok && (
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div role="group" aria-label="Format" className="inline-flex overflow-hidden rounded-md border border-[var(--line)]">
              {(['json', 'csv'] as const).map((f) => (
                <button key={f} type="button" aria-pressed={view === f} onClick={() => setView(f)} className="min-h-[34px] px-3 text-xs font-semibold uppercase"
                  style={{ background: view === f ? 'var(--ink)' : 'transparent', color: view === f ? '#fff' : 'var(--ink-2)' }}>
                  {f}
                </button>
              ))}
            </div>
            <p className="m-0 text-xs text-[var(--ink-3)]">{res.rows} table rows, {(res.bytes / 1024).toFixed(1)} KB of JSON</p>
            <div className="flex gap-2">
              <button type="button" className="btn-ghost" style={{ minHeight: 34, fontSize: 13 }}
                onClick={() => { navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => {}) }}>
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button type="button" className="btn-ghost" style={{ minHeight: 34, fontSize: 13 }}
                onClick={() => download(`agrosentinel-${res.role}.${view}`, text, view === 'json' ? 'application/json' : 'text/csv')}>
                Download
              </button>
            </div>
          </div>
          <pre className="m-0 max-h-[420px] overflow-auto rounded-[var(--radius-sm)] border border-[var(--line)] bg-white p-3 text-[12px] leading-relaxed" tabIndex={0} aria-label="Feed response">
            <code>{text}</code>
          </pre>
        </div>
      )}
    </div>
  )
}
