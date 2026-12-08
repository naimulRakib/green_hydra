// Scan history on the Scan tab. Real scans come first. The illustrative season
// below them is bundled JSON, shown only here, and labelled on every row.
import { createClient } from '@/app/utils/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  CAUSE_LABEL, ILLUSTRATIVE_NOTE, causeOf, countByCause, illustrativeRows, type Cause, type HistoryRow,
} from '@/lib/history/scanHistory'

const CAUSE_COLOR: Record<Cause, { fg: string; bg: string }> = {
  disease: { fg: 'var(--biotic-ink)', bg: 'var(--biotic-soft)' },
  chemical: { fg: 'var(--chem-ink)', bg: 'var(--chem-soft)' },
  metal: { fg: 'var(--metal)', bg: 'var(--metal-soft)' },
  other: { fg: 'var(--ink-2)', bg: 'var(--surface-2)' },
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

function Row({ r }: { r: HistoryRow }) {
  const c = CAUSE_COLOR[r.cause]
  const ill = r.source === 'illustrative'
  return (
    <li className="grid gap-1 rounded-[var(--radius-sm)] border border-[var(--line)] p-3" style={ill ? { background: 'var(--surface-2)', borderStyle: 'dashed' } : { background: '#fff' }}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="mono text-[var(--ink-3)]">{fmtDate(r.date)}</span>
        <span className="font-semibold text-[var(--ink)]">{r.plot}</span>
        <span className="rounded-full px-2 py-0.5 font-semibold" style={{ color: c.fg, background: c.bg }}>{CAUSE_LABEL[r.cause]}</span>
        <span className="ml-auto rounded-full border px-2 py-0.5 text-[11px] font-semibold"
          style={ill ? { borderColor: 'var(--line-strong)', color: 'var(--ink-3)' } : { borderColor: 'var(--safe)', color: 'var(--safe)' }}>
          {ill ? 'Illustrative' : 'Your scan'}
        </span>
      </div>
      {r.finding && <p className="m-0 text-[13px] leading-relaxed text-[var(--ink-2)]">{r.finding}</p>}
      {r.spray && <p className="m-0 text-[12.5px] text-[var(--ink-3)]"><strong className="font-semibold">Advice:</strong> {r.spray}</p>}
    </li>
  )
}

export default async function ScanHistory({ plotNames }: { farmerId?: string; plotNames: Record<string, string> }) {
  // scan_logs has no RLS read policy for farmers, so a farmer's own read returns nothing.
  // The signed-in user's id is taken from the session here (never from a prop), and only
  // then is the service role used, filtered to that one id and to four non-sensitive columns.
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const { data } = user
    ? await createAdminClient()
        .from('scan_logs')
        .select('id, created_at, stress_type, land_id')
        .eq('farmer_id', user.id)
        .order('created_at', { ascending: false })
        .limit(20)
    : { data: [] }

  const real: HistoryRow[] = (data ?? []).map((s) => ({
    id: String(s.id),
    date: String(s.created_at),
    plot: plotNames[String(s.land_id)] ?? 'Plot',
    cause: causeOf(s.stress_type as string | null),
    finding: s.stress_type ? `Verdict: ${String(s.stress_type).replace(/_/g, ' ')}` : 'No clear cause found',
    spray: null,
    source: 'scan',
  }))
  const ill = illustrativeRows().sort((a, b) => b.date.localeCompare(a.date))
  const realCounts = countByCause(real)
  const illCounts = countByCause(ill)

  return (
    <section className="card grid gap-4" aria-labelledby="scan-history-title">
      <div>
        <h3 id="scan-history-title" className="m-0 text-[15px] font-semibold">Scan history</h3>
        <p className="m-0 mt-1 text-xs text-[var(--ink-3)]">{real.length ? `Your last ${real.length} ${real.length === 1 ? 'scan' : 'scans'}, then` : 'No scans of yours yet. Below is'} an illustrative season for comparison.</p>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {([['Your scans', realCounts, real.length], ['Illustrative season', illCounts, ill.length]] as const).map(([title, counts, n]) => (
          <div key={title} className="rounded-[var(--radius-sm)] border border-[var(--line)] p-3">
            <p className="m-0 text-xs font-semibold text-[var(--ink-2)]">{title} ({n})</p>
            <ul className="m-0 mt-2 grid list-none gap-1 p-0 text-xs">
              {(Object.keys(CAUSE_LABEL) as Cause[]).map((k) => (
                <li key={k} className="flex items-center gap-2">
                  <span aria-hidden className="h-2.5 rounded-full" style={{ width: `${n ? Math.max(4, (counts[k] / n) * 100) : 4}%`, background: CAUSE_COLOR[k].fg, opacity: title === 'Your scans' ? 1 : 0.45 }} />
                  <span className="whitespace-nowrap text-[var(--ink-2)]">{CAUSE_LABEL[k]}: {counts[k]}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {real.length > 0
        ? <ul className="m-0 grid list-none gap-2 p-0">{real.map((r) => <Row key={r.id} r={r} />)}</ul>
        : <p className="m-0 text-sm text-[var(--ink-2)]">You have no scans yet. Run one above.</p>}

      <details className="grid gap-2">
        <summary className="cursor-pointer text-sm font-semibold">Illustrative season ({ill.length} examples)</summary>
        <p className="m-0 mt-2 text-xs leading-relaxed text-[var(--ink-3)]">{ILLUSTRATIVE_NOTE}</p>
        <ul className="m-0 mt-2 grid list-none gap-2 p-0">{ill.map((r) => <Row key={r.id} r={r} />)}</ul>
      </details>
    </section>
  )
}
