import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/app/utils/supabase/server'
import { parsePoint } from '@/lib/field/geo'

export const dynamic = 'force-dynamic'

// A cell starting with = + - @ (or tab/CR) is run as a formula by Excel/Sheets.
// Prefix a quote so worker-typed notes cannot become a formula.
function cell(v: unknown): string {
  let s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export async function GET() {
  await requireStaff(['supervisor', 'admin'])
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('field_observations')
    .select('id, observed_at, zone_id, category, severity, location, gps_accuracy_m, measurements, notes, status, reviewed_at, is_demo')
    .eq('status', 'verified')
    .order('observed_at', { ascending: false })
    .limit(5000)

  if (error) {
    console.error('[field] export failed:', error.message)
    return new Response('Export failed', { status: 500 })
  }

  const header = ['id', 'observed_at', 'zone_id', 'category', 'severity', 'lat', 'lng', 'gps_accuracy_m', 'measurements', 'notes', 'reviewed_at', 'is_demo']
  const lines = [header.join(',')]
  for (const r of data ?? []) {
    const p = parsePoint(r.location)
    lines.push([
      r.id, r.observed_at, r.zone_id, r.category, r.severity,
      p?.lat ?? '', p?.lng ?? '', r.gps_accuracy_m, r.measurements, r.notes, r.reviewed_at, r.is_demo,
    ].map(cell).join(','))
  }

  return new Response('\uFEFF' + lines.join('\r\n') + '\r\n', {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="verified-field-reports-${new Date().toISOString().slice(0, 10)}.csv"`,
      'Cache-Control': 'no-store',
    },
  })
}
