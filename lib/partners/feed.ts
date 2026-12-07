// Builds the partner data feed from database rows. Pure: unit-tested, no I/O.
// Rules: only consenting farmers; no names, phone numbers or coordinates; a value that was
// not measured is null with a reason, never a placeholder number.
import { DATASET, PRIMARY_LIMITS, METALS, exceedance, shortCite, sourceOf } from '@/lib/literature/metals'

export type PartnerRole = 'government' | 'insurance' | 'export' | 'ngo'

export function normaliseRole(t: string | null | undefined): PartnerRole {
  const s = (t ?? '').toLowerCase()
  if (['government', 'govt', 'doe'].includes(s)) return 'government'
  if (s === 'insurance') return 'insurance'
  if (['export', 'export_cert', 'exporter'].includes(s)) return 'export'
  return 'ngo'
}

type Row = Record<string, unknown>
export interface FeedInput {
  consentingFarmerIds: string[]
  hotspots: Row[]
  metalReports: Row[]
  lands: Row[]
  profiles: Row[]
  riskScores: Row[]
  satellite: Row[]
}

const num = (v: unknown): number | null => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v))
const str = (v: unknown): string | null => (v == null || v === '' ? null : String(v))
const bool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null)
const parcelId = (landId: unknown) => `P-${String(landId ?? '').replace(/-/g, '').slice(0, 8)}`
const pct = (k: number, n: number) => (n === 0 ? null : Math.round((k / n) * 1000) / 10)

/** Keep only rows that belong to a consenting farmer. */
export function onlyConsented(rows: Row[], ids: Set<string>, key = 'farmer_id'): Row[] {
  return rows.filter((r) => ids.has(String(r[key] ?? '')))
}

/** Latest current risk score per land. */
function latestRisk(riskScores: Row[]): Map<string, Row> {
  const m = new Map<string, Row>()
  for (const r of riskScores) {
    const k = String(r.land_id ?? '')
    const prev = m.get(k)
    if (!prev || String(r.calculated_at ?? '') > String(prev.calculated_at ?? '')) m.set(k, r)
  }
  return m
}

export function literatureReference() {
  return {
    note: 'Published soil measurements near Dhaka, copied from the cited tables. They are not samples from the farms in this feed.',
    guideline: { name: PRIMARY_LIMITS.name, as_printed_in: PRIMARY_LIMITS.cited_in, values_mg_kg: PRIMARY_LIMITS.values },
    rows: DATASET.rows.filter((r) => !r.control).map((r) => {
      const s = sourceOf(r)
      return {
        site: r.site,
        citation: `${shortCite(s)}, ${s.journal}, doi:${s.doi}, ${r.ref}`,
        samples: r.n,
        mean_mg_kg: Object.fromEntries(METALS.filter((m) => r.values[m]).map((m) => [m, r.values[m]!.mean])),
        times_guideline: Object.fromEntries(METALS.filter((m) => exceedance(r, m) != null).map((m) => [m, Math.round(exceedance(r, m)! * 10) / 10])),
      }
    }),
  }
}

export function buildFeed(role: PartnerRole, entity: string, input: FeedInput, now = new Date()) {
  const ids = new Set(input.consentingFarmerIds)
  const lands = onlyConsented(input.lands, ids)
  const profiles = onlyConsented(input.profiles, ids)
  const risks = latestRisk(onlyConsented(input.riskScores, ids))
  const metals = onlyConsented(input.metalReports, ids)
  const profileByLand = new Map(profiles.map((p) => [String(p.land_id), p]))

  const base = {
    api_version: '2026.3',
    role,
    entity,
    generated_at: now.toISOString(),
    data_policy: 'Only farmers who switched on data sharing are included. No names, phone numbers or coordinates. Missing values are null.',
    coverage: { consenting_farmers: ids.size, plots: lands.length },
  }

  if (role === 'government') {
    return {
      ...base,
      summary: {
        monitored_emitters: input.hotspots.length,
        metal_risk_reports: metals.length,
        metal_reports_verified: metals.filter((m) => m.verified === true).length,
        satellite_water_flags: input.satellite.filter((s) => s.suspected_pollution === true).length,
      },
      emitters: input.hotspots.map((h) => ({
        id: str(h.id),
        name: str(h.factory_name),
        industry_type: str(h.industry_type),
        pollutants: h.pollutants_list ?? null,
        max_plume_km: num(h.max_plume_km),
        plume_cone_deg: num(h.plume_cone_deg),
        data_source: str(h.data_source),
      })),
      metal_risk_reports: metals.map((m) => ({
        id: str(m.id),
        parcel: parcelId(m.land_id),
        metal_type: str(m.metal_type),
        severity: str(m.severity),
        risk_score: num(m.confidence_score),
        verified: bool(m.verified),
        method: m.verified === true ? 'verified report' : 'model risk estimate, not a soil test',
        district: str(m.district),
        upazila: str(m.upazila),
        reported_at: str(m.reported_at),
      })),
      water_observations: input.satellite.map((s) => ({
        id: str(s.id),
        recorded_at: str(s.recorded_at),
        water_quality_index: num(s.water_quality_index),
        turbidity: num(s.turbidity),
        suspected_pollution: bool(s.suspected_pollution),
      })),
      literature_reference: literatureReference(),
    }
  }

  if (role === 'insurance') {
    const plots = lands.map((l) => {
      const r = risks.get(String(l.land_id))
      const level = str(r?.risk_level)
      return {
        parcel: parcelId(l.land_id),
        crop: str(l.crop_id),
        area_bigha: num(l.area_bigha),
        risk_score: num(r?.risk_score),
        risk_level: level,
        dominant_threat: str(r?.dominant_threat),
        scored_at: str(r?.calculated_at),
        example_trigger_fired: level == null ? null : ['HIGH', 'CRITICAL'].includes(level.toUpperCase()),
      }
    })
    const known = plots.filter((p) => p.area_bigha != null)
    return {
      ...base,
      summary: {
        plots_with_risk_score: plots.filter((p) => p.risk_score != null).length,
        plots_high_or_critical: plots.filter((p) => p.example_trigger_fired === true).length,
        total_area_bigha: known.length ? Math.round(known.reduce((s, p) => s + p.area_bigha!, 0) * 100) / 100 : null,
      },
      example_trigger_rule: 'Fires when the latest risk level is HIGH or CRITICAL. An illustration of a parametric rule, not an insurance policy.',
      plots,
    }
  }

  if (role === 'export') {
    return {
      ...base,
      note: 'A screening checklist from survey answers and risk scores. It is not a certificate, and no soil or residue test has been done.',
      plots: lands.map((l) => {
        const p = profileByLand.get(String(l.land_id))
        const r = risks.get(String(l.land_id))
        const score = num(r?.risk_score)
        const checks = {
          risk_score_under_25: score == null ? null : score < 25,
          no_smoke_exposure_reported: p ? bool(p.smoke_exposure) === null ? null : !p.smoke_exposure : null,
          no_canal_contamination_reported: p ? bool(p.canal_contamination) === null ? null : !p.canal_contamination : null,
          no_fish_kill_reported: p ? bool(p.fish_kill) === null ? null : !p.fish_kill : null,
          no_arsenic_risk_reported: p ? bool(p.arsenic_risk) === null ? null : !p.arsenic_risk : null,
        }
        const vals = Object.values(checks)
        const unknown = vals.filter((v) => v === null).length
        return {
          parcel: parcelId(l.land_id),
          crop: str(l.crop_id),
          checks,
          passed: vals.filter((v) => v === true).length,
          unknown,
          screening: unknown > 0 ? 'insufficient_data' : vals.every((v) => v === true) ? 'no_flags' : 'flags_found',
          soil_metal_test: 'not_measured',
        }
      }),
    }
  }

  // NGO / research
  const n = profiles.length
  const share = (k: string) => ({ yes: profiles.filter((p) => p[k] === true).length, of: n, percent: pct(profiles.filter((p) => p[k] === true).length, n) })
  const phCounts: Record<string, number> = {}
  for (const p of profiles) { const k = str(p.soil_ph) ?? 'not answered'; phCounts[k] = (phCounts[k] ?? 0) + 1 }
  return {
    ...base,
    survey_indicators: {
      note: 'Shares of consenting farm surveys answering yes. Self reported, not measured.',
      smoke_exposure: share('smoke_exposure'),
      canal_contamination: share('canal_contamination'),
      fish_kill: share('fish_kill'),
      arsenic_risk: share('arsenic_risk'),
      soil_ph_answers: phCounts,
    },
    parcels: lands.map((l) => ({
      parcel: parcelId(l.land_id),
      zone: str(l.zone_id),
      crop: str(l.crop_id),
      area_bigha: num(l.area_bigha),
      risk_level: str(risks.get(String(l.land_id))?.risk_level),
    })),
    literature_reference: literatureReference(),
  }
}

/** The main table of a feed, for CSV. */
export function feedRows(feed: Record<string, unknown>): Row[] {
  for (const k of ['plots', 'parcels', 'metal_risk_reports', 'emitters']) {
    const v = feed[k]
    if (Array.isArray(v) && v.length) return v as Row[]
  }
  return []
}

export function toCsv(rows: Row[]): string {
  if (!rows.length) return ''
  const headers = Object.keys(rows[0])
  const cell = (v: unknown) => {
    const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
  }
  return [headers.join(','), ...rows.map((r) => headers.map((h) => cell(r[h])).join(','))].join('\n')
}
