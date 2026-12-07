// Scan history for the Scan tab: the farmer's real scans, then a bundled,
// clearly labelled illustrative season. Pure: no I/O beyond the bundled JSON.
// Illustrative rows never leave the browser view: they are not saved, exported
// or used for nearby evidence or evaluation.
import raw from '@/data/demo/scan_history.json'

export type Cause = 'disease' | 'chemical' | 'metal' | 'other'
export interface HistoryRow {
  id: string
  date: string
  plot: string
  cause: Cause
  finding: string | null
  spray: string | null
  source: 'scan' | 'illustrative'
}

export function causeOf(stressType: string | null | undefined): Cause {
  const t = String(stressType ?? '')
  if (t.startsWith('Biotic')) return 'disease'
  if (t === 'Abiotic_Pollution') return 'chemical'
  if (t === 'Heavy_Metal' || t.toLowerCase().includes('metal')) return 'metal'
  return 'other'
}

export const CAUSE_LABEL: Record<Cause, string> = {
  disease: 'Disease or pest', chemical: 'Chemical or smoke', metal: 'Heavy metal risk', other: 'Weather or nutrient',
}

interface RawIllustrative { id: string; date: string; plot: string; stress_type: string; finding: string; spray: string; source: string }

export function illustrativeRows(): HistoryRow[] {
  const d = raw as { rows: RawIllustrative[] }
  return d.rows.map((r) => {
    if (r.source !== 'illustrative') throw new Error(`demo row ${r.id} must be marked illustrative`)
    return { id: r.id, date: r.date, plot: r.plot, cause: causeOf(r.stress_type), finding: r.finding, spray: r.spray, source: 'illustrative' as const }
  })
}

export const ILLUSTRATIVE_NOTE: string = (raw as { note: string }).note

export function countByCause(rows: HistoryRow[]): Record<Cause, number> {
  const c: Record<Cause, number> = { disease: 0, chemical: 0, metal: 0, other: 0 }
  for (const r of rows) c[r.cause]++
  return c
}
