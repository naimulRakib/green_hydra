// Server only (service role). Loads the rows the partner feed needs, consenting farmers only.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { FeedInput } from './feed'

export async function loadFeedInput(db: SupabaseClient): Promise<FeedInput> {
  const { data: farmers } = await db.from('farmers').select('id').eq('data_sharing_consent', true)
  const ids = (farmers ?? []).map((f) => String(f.id))
  const empty = { data: [] as Record<string, unknown>[] }
  const byFarmer = (table: string, cols: string, order?: string) => {
    if (!ids.length) return Promise.resolve(empty)
    let q = db.from(table).select(cols).in('farmer_id', ids)
    if (order) q = q.order(order, { ascending: false })
    return q.limit(500)
  }
  const [hotspots, metalReports, lands, profiles, riskScores, satellite] = await Promise.all([
    db.from('industrial_hotspots').select('id, factory_name, industry_type, pollutants_list, max_plume_km, plume_cone_deg, data_source').eq('is_currently_active', true).limit(100),
    byFarmer('heavy_metal_reports', 'id, farmer_id, land_id, metal_type, severity, confidence_score, verified, district, upazila, reported_at', 'reported_at'),
    byFarmer('farmer_lands', 'land_id, farmer_id, area_bigha, crop_id, zone_id, is_active'),
    byFarmer('farm_profiles', 'farmer_id, land_id, soil_ph, smoke_exposure, canal_contamination, fish_kill, arsenic_risk, updated_at', 'updated_at'),
    byFarmer('farm_risk_scores', 'farmer_id, land_id, risk_score, risk_level, dominant_threat, calculated_at', 'calculated_at'),
    db.from('satellite_water_data').select('id, recorded_at, water_quality_index, turbidity, suspected_pollution').order('recorded_at', { ascending: false }).limit(20),
  ])
  const rows = (r: { data: unknown }) => ((r.data as Record<string, unknown>[] | null) ?? [])
  return {
    consentingFarmerIds: ids,
    hotspots: rows(hotspots),
    metalReports: rows(metalReports),
    lands: rows(lands).filter((l) => l.is_active !== false),
    profiles: rows(profiles),
    riskScores: rows(riskScores),
    satellite: rows(satellite),
  }
}
