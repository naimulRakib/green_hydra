'use client'

import { useState } from 'react'
import { HEAVY_METAL_GROUPS, SEVERITY_BANDS, WRITE_BACK_MIN, scoreFromSelection } from '@/lib/research/pipeline'

// Text colours for the severity bands, darkened from the map palette to pass 4.5:1 contrast on the card.
const BAND_COLOR: Record<string, string> = { low: '#3b6648', moderate: '#94560f', high: '#b4472f', critical: '#7d1d17' }

/** Tick the evidence a plot has and see the score the diagnose route would give. */
export default function ScoreCalculator() {
  const [sel, setSel] = useState<Set<string>>(new Set(['as_medium', 'fish']))
  const { score, raw, severity } = scoreFromSelection(sel)

  function toggle(groupId: string, itemId: string, exclusive: boolean) {
    setSel((prev) => {
      const next = new Set(prev)
      if (next.has(itemId)) { next.delete(itemId); return next }
      if (exclusive) for (const i of HEAVY_METAL_GROUPS.find((g) => g.id === groupId)!.items) next.delete(i.id)
      next.add(itemId)
      return next
    })
  }

  const pct = Math.round(score * 100)
  const band = SEVERITY_BANDS.find((b) => b.id === severity)!

  return (
    <div className="card grid gap-5 md:grid-cols-[1.4fr_1fr]">
      <div className="grid gap-4">
        {HEAVY_METAL_GROUPS.map((g) => (
          <fieldset key={g.id} className="m-0 grid gap-1.5 border-0 p-0">
            <legend className="mb-1 text-sm font-semibold">
              {g.title}{g.exclusive && <span className="font-normal text-[var(--ink-3)]"> (pick one)</span>}
            </legend>
            {g.items.map((i) => (
              <label key={i.id} className="flex min-h-[36px] cursor-pointer items-center gap-2.5 rounded-md border border-[var(--line)] px-3 text-sm">
                <input
                  type={g.exclusive ? 'radio' : 'checkbox'}
                  name={g.exclusive ? `calc-${g.id}` : undefined}
                  checked={sel.has(i.id)}
                  onChange={() => toggle(g.id, i.id, g.exclusive)}
                  onClick={(e) => { if (g.exclusive && sel.has(i.id)) { e.preventDefault(); toggle(g.id, i.id, true) } }}
                />
                <span className="flex-1">{i.label}</span>
                <span className="mono text-xs text-[var(--ink-3)]">+{i.weight.toFixed(2)}</span>
              </label>
            ))}
          </fieldset>
        ))}
      </div>

      <div className="grid content-start gap-4 rounded-[var(--radius)] bg-[var(--surface-2)] p-5" aria-live="polite">
        <div>
          <p className="m-0 text-xs font-semibold uppercase tracking-wide text-[var(--ink-3)]">Heavy metal risk score</p>
          <p className="m-0 mt-1 text-4xl font-semibold" style={{ color: BAND_COLOR[severity] }}>{pct}<span className="text-lg text-[var(--ink-3)]"> / 100</span></p>
          <p className="m-0 mt-1 text-sm font-semibold" style={{ color: BAND_COLOR[severity] }}>{band.label}</p>
        </div>

        <div aria-hidden>
          <div className="relative h-3 overflow-hidden rounded-full" style={{ background: `linear-gradient(to right, ${SEVERITY_BANDS.map((b, i) => `${BAND_COLOR[b.id]} ${b.from * 100}% ${(SEVERITY_BANDS[i + 1]?.from ?? 1) * 100}%`).join(', ')})` }}>
            <span className="absolute top-[-3px] h-[18px] w-[3px] rounded bg-[var(--ink)]" style={{ left: `calc(${pct}% - 1.5px)` }} />
          </div>
          <div className="mt-1 flex justify-between text-[11px] text-[var(--ink-3)]">
            {SEVERITY_BANDS.map((b) => <span key={b.id}>{Math.round(b.from * 100)}</span>)}<span>100</span>
          </div>
        </div>

        <dl className="m-0 grid gap-1.5 text-sm">
          <div className="flex justify-between"><dt className="text-[var(--ink-3)]">Sum of weights</dt><dd className="mono m-0">{raw.toFixed(2)}</dd></div>
          <div className="flex justify-between"><dt className="text-[var(--ink-3)]">After cap at 1.00</dt><dd className="mono m-0">{score.toFixed(2)}</dd></div>
          <div className="flex justify-between"><dt className="text-[var(--ink-3)]">Saved as a model report</dt><dd className="m-0">{score >= WRITE_BACK_MIN || sel.has('as_high') ? 'Yes, unverified' : 'No'}</dd></div>
        </dl>
        <p className="m-0 text-xs leading-relaxed text-[var(--ink-3)]">
          This uses the same weights as the diagnose route. A score is a reason to test the soil, not a test result.
        </p>
      </div>
    </div>
  )
}
