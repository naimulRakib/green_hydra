import { createClient }        from '../utils/supabase/server'
import { createAdminClient }   from '@/lib/supabase/admin'
import { fetchAndSaveWeather, refreshWeatherIfStale } from '../actions/weather'
import { getHotspotsWithPlume, getCommunitySprayForLands, getSatelliteWaterData, fetchSatelliteWaterData } from '../actions/industrial'
import { getWaterAlertsForFarmer, getWaterSourcesNear } from '../actions/waterActions'
import { getFarmRiskSummaries } from '../actions/riskActions'
import { Suspense }            from 'react'
import { redirect }             from 'next/navigation'
import RefreshWeatherButton     from '../components/RefreshWeatherButton'
import LocationUpdater          from '../components/LocationUpdater'
import LandRegistration         from '../components/LandRegistration'
import WeeklySurvey             from '../components/WeeklySurveyV2'
import DashboardTabs            from '../components/DashboardTabs'
import LandDigest               from '../components/LandDigest'
import FarmRiskCard             from '../components/FarmRiskCard'
import HeavyMetalRiskCard       from '../components/HeavyMetalRiskCard'
import DiseaseScanner           from '../components/DiseaseScanner'
import HeavyMetalMap            from '../components/HeavyMetalMap'
import ScanHistory              from '../components/ScanHistory'
import DataExport               from '../components/DataExport'
import WaterAlertBanner         from '../components/WaterAlertBanner'
import ConsentToggle            from '../components/ConsentToggle'
import AirExposureCard          from '../components/AirExposureCard'
import ConditionTiles           from '../components/ConditionTiles'
import { ImpactMapWrapper }     from '../components/MapWrappers'
import type { LandPlotOverview, FieldReport } from '../components/OverviewMap'
import type { Hotspot } from '../components/ImpactMap'

// ── Helpers ────────────────────────────────────────────────────────────────

function parseLocation(raw: unknown): { lat: number; lng: number } | null {
  if (!raw) return null
  if (typeof raw === 'object' && raw !== null) {
    const coords = (raw as Record<string, unknown>).coordinates
    if (Array.isArray(coords)) {
      const [lng, lat] = coords
      if (typeof lat === 'number' && typeof lng === 'number') return { lat, lng }
    }
  }
  if (typeof raw === 'string') {
    const clean = raw.replace(/SRID=\d+;/i, '').replace('POINT(', '').replace(')', '').trim()
    const [lngStr, latStr] = clean.split(/\s+/)
    const lat = parseFloat(latStr), lng = parseFloat(lngStr)
    if (!isNaN(lat) && !isNaN(lng)) return { lat, lng }
  }
  return null
}

// ISO week helper — matches WeeklySurvey component
function getISOWeek(d = new Date()): { week: number; year: number } {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const day  = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1))
  return {
    week: Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7),
    year: date.getUTCFullYear(),
  }
}

// ── Page ───────────────────────────────────────────────────────────────────

export default async function DashboardPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: 'overview' | 'land' | 'survey' | 'pollution' | 'risk' | 'scan' }>
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const params    = await searchParams ?? {}
  // BUG FIX: Added 'risk' tab to valid tabs
  const activeTab = params.tab ?? 'overview'

  const showPollutionData = activeTab === 'overview' || activeTab === 'pollution'
  const needPlots    = activeTab === 'overview' || activeTab === 'survey' || activeTab === 'risk' || activeTab === 'scan' || activeTab === 'pollution'
  const needProfiles = activeTab === 'overview' || activeTab === 'scan'
  const { week: thisWeek, year: thisYear } = getISOWeek()
  const ninetyDaysAgo = new Date()
  ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90)
  const bioticWeights: Record<string, number> = {
    Biotic_Fungal: 6,
    Biotic_Pest: 8,
    Biotic_Viral: 10,
    Biotic_Bacterial: 9,
  }
  const none = Promise.resolve({ data: null, error: null })
  // scan_logs has no RLS read policy for farmers, so their own read returned no rows
  // and the Risk and Pollution tabs always counted 0 scans. Same pattern as
  // ScanHistory: user.id comes from the session above, every query is filtered to it,
  // and only non-sensitive columns are read.
  const ownScans = () => createAdminClient().from('scan_logs')

  // ── 1. Everything that needs only the user id, fetched in parallel ──
  // (These used to run one after another; the results and their use are unchanged.)
  const [
    { data: farmer },
    { data: savedWeather },
    plotsRes,
    profilesRes,
    surveysRes,
    waterAlerts,
    communitySprayAll,
    riskSummaries,
    pollutionScansRes,
    healthScansRes,
    pestProfilesRes,
  ] = await Promise.all([
    supabase
      .from('farmers')
      .select('farm_location, zone_id, badge_level, total_scans, data_sharing_consent')
      .eq('id', user.id)
      .single(),
    supabase
      .from('weather_details')
      .select('weather_data, last_fetched_at')
      .eq('farmer_id', user.id)
      .maybeSingle(),
    needPlots ? supabase.rpc('get_farmer_lands', { p_farmer_id: user.id }) : none,
    needProfiles
      ? supabase
          .from('farm_profiles')
          .select('land_id, soil_ph, soil_texture, pest_level, smoke_exposure, water_color, updated_at, scan_context')
          .eq('farmer_id', user.id)
      : none,
    // schema uses 'week_number'/'year', not 'survey_week'/'survey_year'
    needPlots
      ? supabase
          .from('surveys')
          .select('land_id')
          .eq('farmer_id', user.id)
          .eq('week_number', thisWeek)
          .eq('year', thisYear)
      : none,
    showPollutionData ? getWaterAlertsForFarmer(user.id, 5) : Promise.resolve([]),
    activeTab === 'overview' ? getCommunitySprayForLands(user.id, 1.0) : Promise.resolve([]),
    activeTab === 'risk' ? getFarmRiskSummaries(user.id) : Promise.resolve([]),
    activeTab === 'pollution'
      ? ownScans()
          .select('created_at, confirmed_pollutant_id')
          .eq('farmer_id', user.id)
          .eq('stress_type', 'Abiotic_Pollution')
          .gte('created_at', ninetyDaysAgo.toISOString())
      : none,
    activeTab === 'risk'
      ? ownScans()
          .select('stress_type')
          .eq('farmer_id', user.id)
          .gte('created_at', ninetyDaysAgo.toISOString())
          .in('stress_type', Object.keys(bioticWeights))
      : none,
    activeTab === 'risk'
      ? supabase.from('farm_profiles').select('pest_level').eq('farmer_id', user.id)
      : none,
  ])

  const coords     = parseLocation(farmer?.farm_location)
  const currentLat = coords?.lat.toString() ?? ''
  const currentLng = coords?.lng.toString() ?? ''

  // Saved weather older than 3 hours is fetched again so the tiles show today's
  // reading, not whatever was saved the last time someone pressed Refresh.
  let weatherRecord = savedWeather
  if (coords && await refreshWeatherIfStale(user.id, coords.lat, coords.lng, savedWeather?.last_fetched_at)) {
    const { data: fresh } = await supabase
      .from('weather_details')
      .select('weather_data, last_fetched_at')
      .eq('farmer_id', user.id)
      .maybeSingle()
    if (fresh) weatherRecord = fresh
  }

  const weather     = weatherRecord?.weather_data?.current ?? null
  const daily       = weatherRecord?.weather_data?.daily   ?? null
  // Dhaka time (the server runs in UTC); add the date when it is not today.
  const lastUpdated = (() => {
    if (!weatherRecord?.last_fetched_at) return null
    const t = new Date(weatherRecord.last_fetched_at)
    const day = (d: Date) => d.toLocaleDateString('en-GB', { timeZone: 'Asia/Dhaka' })
    const time = t.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', hour: '2-digit', minute: '2-digit' })
    return day(t) === day(new Date())
      ? time
      : `${t.toLocaleDateString('en-GB', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short' })}, ${time}`
  })()

  const windFromDeg  = weather?.wind_direction_10m ?? 0
  const windSpeedKmh = weather?.wind_speed_10m     ?? 0

  // ── 2. Farmer's land plots ─────────────────────────────────────
  const rawPlots: LandPlotOverview[] = (plotsRes.data as LandPlotOverview[] | null) ?? []
  const landIds = rawPlots.map(p => p.land_id)
  const needHeavyMetal = activeTab === 'risk' && rawPlots.length > 0 && !!coords

  // Neighbour spray events (only shown when the farmer has plots)
  const communitySpray = rawPlots.length > 0 ? communitySprayAll : []

  // ── 3. Everything that needs the farm location or plot ids, in parallel ──
  const [hotspots, fieldReports, satelliteData, waterSources, hmScansRes, hmReportsRes] = await Promise.all([
    ((showPollutionData || activeTab === 'scan') && coords)
      ? getHotspotsWithPlume(coords.lat, coords.lng, windFromDeg, windSpeedKmh)
      : Promise.resolve([] as Hotspot[]),
    // Verified field-team reports near the farm (A6). Quietly empty if the function is not installed yet.
    (activeTab === 'overview' && coords)
      ? Promise.resolve(supabase.rpc('verified_observations_near', { p_lat: coords.lat, p_lng: coords.lng, p_radius_m: 8000 }))
          .then(({ data, error }) => (!error && Array.isArray(data) ? (data as FieldReport[]) : []))
          .catch(() => [] as FieldReport[]) // optional layer: never block the dashboard
      : Promise.resolve([] as FieldReport[]),
    (showPollutionData && coords)
      ? getSatelliteWaterData(coords.lat, coords.lng, 15.0)
      : Promise.resolve([]),
    (showPollutionData && coords)
      ? getWaterSourcesNear(coords.lat, coords.lng, 10)
      : Promise.resolve([]),
    // Latest heavy metal score per land from scan_logs
    needHeavyMetal
      ? supabase
          .from('scan_logs')
          .select('land_id, heavy_metal_score')
          .eq('farmer_id', user.id)
          .in('land_id', landIds)
          .order('created_at', { ascending: false })
      : none,
    // Heavy metal reports for severity + metal_type
    needHeavyMetal
      ? supabase
          .from('heavy_metal_reports')
          .select('land_id, severity, metal_type')
          .in('land_id', landIds)
          .order('reported_at', { ascending: false })
      : none,
  ])

  // ── 5. Farmer land profiles ────────────────────────────────────
  type FarmProfileRow = {
    land_id: string
    soil_ph: string | null
    soil_texture: string | null
    pest_level: string | null
    smoke_exposure: string | null
    water_color: string | null
    updated_at: string | null
    scan_context: string | null
  }

  const profileMap: Record<string, FarmProfileRow> = {}
  if (needProfiles && rawPlots.length > 0) {
    const profiles = profilesRes.data as FarmProfileRow[] | null
    if (profiles) {
      profiles.forEach((p: FarmProfileRow) => { profileMap[p.land_id] = p })
    }
  }

  // ── 6. Merge plots + profiles for OverviewMap ──────────────────
  const nowMs = new Date().getTime()

  const plots: LandPlotOverview[] = rawPlots.map((p) => {
    const prof = profileMap[p.land_id]
    const daysSince = prof?.updated_at
      ? Math.floor((nowMs - new Date(prof.updated_at).getTime()) / 86400000)
      : null
    const phApprox: Record<string, number> = { Acidic: 5.5, Normal: 6.5, Alkaline: 7.8 }
    return {
      ...p,
      soil_ph:          prof?.soil_ph ? phApprox[prof.soil_ph] ?? null : null,
      soil_moisture:    prof?.water_color ?? null,
      pest_pressure:    prof?.pest_level ?? null,
      last_survey_days: daysSince,
    }
  })

  // ── 7. Weekly survey completion gate ──────────────────────────
  let weeklyComplete = false
  let completedLandIds: string[] = []
  let respondedIds = new Set<string>()
  if (rawPlots.length > 0) {
    const responses = surveysRes.data as { land_id: string }[] | null
    respondedIds = new Set((responses ?? []).map((r: { land_id: string }) => r.land_id))
    completedLandIds = rawPlots.map((p) => p.land_id).filter((id: string) => respondedIds.has(id))
    weeklyComplete = rawPlots.length > 0 && completedLandIds.length >= rawPlots.length
  }

  // ── 7b. Add last_survey_days to rawPlots for DiseaseScanner ──────
  // If land has survey this week → 0, otherwise use farm_profile.updated_at or null
  const plotsWithSurvey = rawPlots.map((p) => {
    const hasSurveyThisWeek = respondedIds.has(p.land_id)
    const prof = profileMap[p.land_id]
    const daysSince = hasSurveyThisWeek
      ? 0
      : (prof?.updated_at
          ? Math.floor((new Date().getTime() - new Date(prof.updated_at).getTime()) / 86400000)
          : null)
    return { ...p, last_survey_days: daysSince }
  })

  // ── 8. Risk summaries for risk tab ────────────────────────────
  const riskMap = Object.fromEntries(riskSummaries.map(r => [r.land_id, r]))

  // Heavy metal scores for map
  type HeavyMetalMapPlot = {
    land_id: string
    land_name_bn: string
    lat: number
    lng: number
    heavy_metal_score: number | null
    severity: string | null
    metal_type: string | null
  }

  // Helper to extract centroid from GeoJSON
  function getGeoJSONCentroid(geojson: unknown): { lat: number; lng: number } | null {
    try {
      const geo = typeof geojson === 'string' ? JSON.parse(geojson) : geojson
      if (!geo || typeof geo !== 'object') return null

      const base = geo as Record<string, unknown>
      const geom = base.geometry
      const g = geom && typeof geom === 'object' ? (geom as Record<string, unknown>) : base

      const type = g.type
      const coordinates = g.coordinates

      let coords: number[][] = []

      if (type === 'Polygon' && Array.isArray(coordinates) && Array.isArray(coordinates[0])) {
        coords = coordinates[0] as number[][]
      } else if (type === 'MultiPolygon' && Array.isArray(coordinates) && Array.isArray(coordinates[0]) && Array.isArray(coordinates[0][0])) {
        coords = coordinates[0][0] as number[][]
      }

      if (coords.length === 0) return null

      // GeoJSON is [lng, lat]
      const lng = coords.reduce((s, c) => s + c[0], 0) / coords.length
      const lat = coords.reduce((s, c) => s + c[1], 0) / coords.length

      return { lat, lng }
    } catch {
      return null
    }
  }

  let hmMapPlots: HeavyMetalMapPlot[] = []
  if (needHeavyMetal && coords) {
    const hmScans = hmScansRes.data as { land_id: string | null; heavy_metal_score: number | null }[] | null
    const hmReports = hmReportsRes.data as { land_id: string | null; severity: string; metal_type: string }[] | null
    const hmScoreMap: Record<string, number> = {}
    for (const s of hmScans ?? []) {
      if (s.land_id && !(s.land_id in hmScoreMap) && typeof s.heavy_metal_score === 'number') {
        hmScoreMap[s.land_id] = s.heavy_metal_score
      }
    }
    const hmReportMap: Record<string, { severity: string; metal_type: string }> = {}
    for (const r of hmReports ?? []) {
      if (r.land_id && !(r.land_id in hmReportMap)) {
        hmReportMap[r.land_id] = r
      }
    }

    // Use actual land centroids instead of farm coordinates + offset
    hmMapPlots = rawPlots.map((p, i) => {
      const centroid = p.boundary_geojson
        ? getGeoJSONCentroid(p.boundary_geojson)
        : null

      return {
        land_id: p.land_id,
        land_name_bn: p.land_name || p.land_name_bn || `Plot ${i + 1}`,
        lat: centroid?.lat ?? (coords.lat + (i * 0.001)), // fallback to offset if no geojson
        lng: centroid?.lng ?? (coords.lng + (i * 0.001)),
        heavy_metal_score: hmScoreMap[p.land_id] ?? null,
        severity: hmReportMap[p.land_id]?.severity ?? null,
        metal_type: hmReportMap[p.land_id]?.metal_type ?? null,
      }
    })
  }

  let pollutionStats: {
    scanCount: number
    lastScanAt: string | null
    pollutants: string[]
  } = { scanCount: 0, lastScanAt: null, pollutants: [] }

  if (activeTab === 'pollution') {
    const scans = pollutionScansRes.data as { created_at: string | null; confirmed_pollutant_id: string | null }[] | null
    const error = pollutionScansRes.error

    if (error) {
      console.error('[Pollution] scan_logs fetch error:', error.message)
    }

    const lastScanAt = (scans ?? []).reduce<string | null>((latest, s) => {
      if (!s.created_at) return latest
      if (!latest) return s.created_at
      return new Date(s.created_at) > new Date(latest) ? s.created_at : latest
    }, null)

    pollutionStats = {
      scanCount: scans?.length ?? 0,
      lastScanAt,
      pollutants: Array.from(new Set(
        (scans ?? [])
          .map(s => s.confirmed_pollutant_id)
          .filter(Boolean) as string[]
      )),
    }
  }

  let farmHealth: {
    score: number
    level: 'good' | 'watch' | 'stressed' | 'critical'
    totalBiotic: number
    dominantIssue: string
    pestLevel: string | null
  } | null = null

  if (activeTab === 'risk') {
    const scans = healthScansRes.data as { stress_type: string }[] | null
    const scanErr = healthScansRes.error

    if (scanErr) {
      console.error('[Health] scan_logs fetch error:', scanErr.message)
    }

    const counts: Record<string, number> = {}
    for (const s of scans ?? []) {
      const type = s.stress_type as string
      counts[type] = (counts[type] ?? 0) + 1
    }

    const totalBiotic = Object.values(counts).reduce((sum, v) => sum + v, 0)
    const penalty = Math.min(80, Object.entries(counts).reduce(
      (sum, [type, count]) => sum + (bioticWeights[type] ?? 0) * count,
      0
    ))

    const pestProfiles = pestProfilesRes.data as { pest_level: string | null }[] | null

    // farm_profiles stores 'High' / 'Medium' / 'Low'; compare in lower case.
    const pestLevels = (pestProfiles ?? []).map(p => p.pest_level?.toLowerCase()).filter(Boolean) as string[]
    const pestLevel = pestLevels.includes('high') ? 'high' : pestLevels.includes('medium') ? 'medium' : null
    const pestPenalty = pestLevel === 'high' ? 10 : pestLevel === 'medium' ? 5 : 0

    const score = Math.max(0, Math.round(100 - penalty - pestPenalty))
    const level = score >= 80 ? 'good' : score >= 60 ? 'watch' : score >= 40 ? 'stressed' : 'critical'
    const dominantIssue = Object.keys(counts).length > 0
      ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]
      : 'No biotic issues'

    farmHealth = { score, level, totalBiotic, dominantIssue, pestLevel }
  }

  // ── 9. Badge ───────────────────────────────────────────────────
  const badge      = farmer?.badge_level ?? 'New'

  // ── 10. Digest stats ────────────────────────────────────────────
  const totalBigha   = rawPlots.reduce((s: number, p) => s + (p.area_bigha ?? 0), 0)
  const activeSprays = rawPlots.filter((p) => p.spray_active).length
  const riskPlots    = rawPlots.filter((p) => p.risk_level !== 'green' && p.spray_active)

  return (
    <div style={{ minHeight: 'calc(100vh - var(--header-h))', background: 'var(--bg)' }}>

      {/* ── Dashboard header (scrolls away) ───────────────── */}
      <div className="border-b border-[var(--line)] bg-white">
        <div className="container-x grid gap-4 py-5 sm:flex sm:items-start sm:justify-between">
          <div className="grid gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[1.5rem]">Dashboard</h1>
              <span className="stat-badge stat-badge-neutral">{badge}</span>
              {rawPlots.length > 0 && (weeklyComplete
                ? <span className="stat-badge stat-badge-safe">Survey done this week</span>
                : <span className="stat-badge stat-badge-warn">Survey pending</span>)}
            </div>
            <ul className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-[var(--ink-2)]">
              <li>{lastUpdated ? `Weather updated ${lastUpdated}` : 'No weather data yet'}</li>
              {farmer?.total_scans !== undefined && <li>{farmer.total_scans} scans</li>}
              {rawPlots.length > 0 && <li>{rawPlots.length} {rawPlots.length === 1 ? 'plot' : 'plots'}, {totalBigha.toFixed(2)} bigha</li>}
            </ul>
            <ConsentToggle farmerId={user.id} initialConsent={farmer?.data_sharing_consent} />
          </div>
          <div className="flex flex-wrap gap-2">
            {coords ? (
              <RefreshWeatherButton
                action={fetchAndSaveWeather.bind(null, user.id, coords.lat, coords.lng)}
                satelliteAction={fetchSatelliteWaterData.bind(null, coords.lat, coords.lng)}
              />
            ) : (
              <button disabled className="btn-ghost">Set location first</button>
            )}
          </div>
        </div>
      </div>

      {/* ── Section tabs (sticky under the site header) ───── */}
      <div className="sticky z-30 border-b border-[var(--line)] bg-white/95 backdrop-blur"
           style={{ top: 'calc(var(--header-h) + env(safe-area-inset-top, 0px))' }}>
        <div className="container-x">
          <Suspense fallback={<div style={{ height: 58 }} />}>
            <DashboardTabs active={activeTab} />
          </Suspense>
        </div>
      </div>

      {/* ════════════════════════════════
          TAB: OVERVIEW
      ════════════════════════════════ */}
      {activeTab === 'overview' && (
        <div style={{ maxWidth: '1100px', margin: '0 auto', padding: '24px 24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>

          {/* Survey pending notice */}
          {!weeklyComplete && rawPlots.length > 0 && (
            <div className="alert alert-warning">
              <strong>Weekly Field Survey Pending</strong> ({completedLandIds.length}/{rawPlots.length} plots completed).
              {' '}<a href="?tab=survey" style={{ color: 'var(--status-warn)', fontWeight: 600, textDecoration: 'underline' }}>Complete survey to unlock Diagnostic Scan.</a>
            </div>
          )}

          <WaterAlertBanner alerts={waterAlerts} farmerId={user.id} />

          {/* No location set */}
          {!coords && (
            <div className="card" style={{ textAlign: 'center', border: '1px dashed var(--border-strong)', padding: '40px' }}>
              <p style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>Farm location not configured</p>
              <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Enter Latitude and Longitude in the Location section below.</p>
            </div>
          )}

          {/* No weather data */}
          {coords && !weather && (
            <div className="alert alert-warning">
              No weather data available. Press &quot;Refresh Data&quot; to fetch current conditions.
            </div>
          )}

          {/* Current conditions */}
          {weather && (
            <div>
              <div className="section-title">Current conditions</div>
              <ConditionTiles
                temperature={Number(weather.temperature_2m)}
                humidity={Number(weather.relative_humidity_2m)}
                precipitationMm={Number(weather.precipitation)}
                windSpeedKmh={Number(weather.wind_speed_10m)}
                windFromDeg={Number(weather.wind_direction_10m)}
                maxTemperature={daily?.temperature_2m_max?.[0] ?? null}
                plumesActive={hotspots.filter(h => h.is_in_plume).length}
                sourcesMonitored={hotspots.length}
              />
            </div>
          )}

          {/* Blast risk alert */}
          {weather &&
            weather.relative_humidity_2m >= 85 &&
            weather.temperature_2m >= 17 &&
            weather.temperature_2m <= 28 && (
            <div className="alert alert-warning">
              <strong>Rice blast risk:</strong> Current conditions (Temp: {weather.temperature_2m}°C, Humidity: {weather.relative_humidity_2m}%) favour <em>Magnaporthe oryzae</em> infection. Check the leaves before deciding to spray.
            </div>
          )}

          {coords && (
            <LandDigest
              farmerId={user.id}
              farmerLat={coords.lat}
              farmerLng={coords.lng}
              windFromDeg={windFromDeg}
              windSpeedKmh={windSpeedKmh}
              hotspots={hotspots}
              plots={plots}
              profileMap={profileMap}
              completedLandIds={completedLandIds}
              totalBigha={totalBigha}
              activeSprays={activeSprays}
              riskPlots={riskPlots}
              communitySpray={communitySpray}
              waterSources={waterSources}
              satelliteData={satelliteData}
              fieldReports={fieldReports}
            />
          )}

          {coords && (
            <div>
              <div className="section-title">Pollution sources and smoke plumes</div>
              <ImpactMapWrapper
                hotspots={hotspots}
                satelliteData={satelliteData}
                farmerLat={coords.lat}
                farmerLng={coords.lng}
                windFromDeg={windFromDeg}
                windSpeedKmh={windSpeedKmh}
              />
            </div>
          )}

          <div>
            <div className="section-title">Location Settings</div>
            <LocationUpdater
              currentLat={currentLat}
              currentLng={currentLng}
              currentZone={farmer?.zone_id ?? ''}
            />
          </div>
        </div>
      )}

      {/* ════════════════════════════════
          TAB: LAND REGISTRATION
      ════════════════════════════════ */}
      {activeTab === 'land' && (
        <div style={{ maxWidth: '1100px', margin: '0 auto', padding: '24px' }}>
          <div className="section-title">Land Parcel Registry</div>
          <LandRegistration farmerId={user.id} />
        </div>
      )}

      {activeTab === 'survey' && (
        <div style={{ maxWidth: '1100px', margin: '0 auto', padding: '24px' }}>
          <div className="section-title">Weekly field survey, week {thisWeek} / {thisYear}</div>
          {rawPlots.length > 0 && (
            <div className={`alert ${weeklyComplete ? 'alert-success' : 'alert-warning'}`} style={{ marginBottom: '16px' }}>
              {weeklyComplete
                ? `All ${rawPlots.length} plots surveyed this week. Diagnostic scan is now unlocked.`
                : `Survey incomplete: ${rawPlots.length - completedLandIds.length} of ${rawPlots.length} plots pending.`}
            </div>
          )}
          <WeeklySurvey farmerId={user.id} farmerLat={coords?.lat ?? null} farmerLng={coords?.lng ?? null} />
        </div>
      )}

      {activeTab === 'scan' && (
        <div style={{ maxWidth: '1100px', margin: '0 auto', padding: '24px' }}>
          <div className="section-title">Crop Diagnostic Scan</div>
          <DiseaseScanner
            farmerId={user.id}
            plots={plotsWithSurvey}
            evidence={coords ? {
              farm: { lat: coords.lat, lng: coords.lng },
              factories: hotspots.map((h) => ({
                id: h.hotspot_id, name: h.factory_name, lat: h.factory_lat, lng: h.factory_lng,
                distance_km: h.distance_km, wind_to_deg: h.wind_to_deg, max_plume_km: h.max_plume_km,
                plume_cone_deg: h.plume_cone_deg, is_in_plume: h.is_in_plume,
              })),
            } : undefined}
          />
          <div style={{ marginTop: 24 }}>
            <ScanHistory
              farmerId={user.id}
              plotNames={Object.fromEntries(rawPlots.map((p) => [p.land_id, p.land_name || p.land_name_bn || 'Plot']))}
            />
          </div>
        </div>
      )}

      {/* ════════════════════════════════
          TAB: POLLUTION REPORT
      ════════════════════════════════ */}
      {activeTab === 'pollution' && (
        <div style={{ maxWidth: '1100px', margin: '0 auto', padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>

          <div className="section-title">Pollution Monitoring Report</div>

          {/* Metric grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '1px', background: 'var(--border)', border: '1px solid var(--border)' }}>
            <div style={{ background: '#fff', padding: '18px 20px' }}>
              <div className="metric-label">Abiotic Scans (90 days)</div>
              <div className="metric-value">{pollutionStats.scanCount}</div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                Last: {pollutionStats.lastScanAt ? new Date(pollutionStats.lastScanAt).toLocaleDateString('en-GB') : 'N/A'}
              </div>
            </div>
            <div style={{ background: '#fff', padding: '18px 20px' }}>
              <div className="metric-label">Active Water Alerts</div>
              <div className="metric-value" style={{ color: waterAlerts.filter(a => !a.is_read).length > 0 ? 'var(--status-danger)' : 'var(--status-safe)' }}>
                {waterAlerts.filter(a => !a.is_read).length}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>Total: {waterAlerts.length}</div>
            </div>
            <div style={{ background: '#fff', padding: '18px 20px' }}>
              <div className="metric-label">Satellite Alert Points</div>
              <div className="metric-value" style={{ color: satelliteData.filter(s => s.suspected_pollution).length > 0 ? 'var(--status-warn)' : undefined }}>
                {satelliteData.filter(s => s.suspected_pollution).length}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>of {satelliteData.length} total</div>
            </div>
            <div style={{ background: '#fff', padding: '18px 20px' }}>
              <div className="metric-label">Active Plume Sources</div>
              <div className="metric-value" style={{ color: hotspots.filter(h => h.is_in_plume).length > 0 ? 'var(--status-danger)' : 'var(--status-safe)' }}>
                {hotspots.filter(h => h.is_in_plume).length}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>of {hotspots.length} sources</div>
            </div>
          </div>

          {/* Detected pollutants */}
          {pollutionStats.pollutants.length > 0 && (
            <div className="card" style={{ padding: '14px 18px' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: '10px' }}>Detected Pollutants (Confirmed)</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {pollutionStats.pollutants.map(p => (
                  <span key={p} className="stat-badge stat-badge-danger">{p}</span>
                ))}
              </div>
            </div>
          )}

          <WaterAlertBanner alerts={waterAlerts} farmerId={user.id} />

          {rawPlots.length > 0 && (
            <div>
              <div className="section-title">Air Exposure Timeline</div>
              <AirExposureCard landId={rawPlots[0].land_id} />
            </div>
          )}

          {coords && (
            <div>
              <div className="section-title">Industrial zones and smoke plumes</div>
              <ImpactMapWrapper
                hotspots={hotspots}
                satelliteData={satelliteData}
                farmerLat={coords.lat}
                farmerLng={coords.lng}
                windFromDeg={windFromDeg}
                windSpeedKmh={windSpeedKmh}
              />
            </div>
          )}
        </div>
      )}

      {/* ════════════════════════════════
          TAB: RISK & LOSS
      ════════════════════════════════ */}
      {activeTab === 'risk' && (
        <div style={{ maxWidth: '1100px', margin: '0 auto', padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>

          <div className="section-title">Risk Assessment &amp; Crop Loss Analysis</div>

          {farmHealth && (
            <div className="card">
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '16px' }}>
                <div>
                  <h2 style={{ fontWeight: 700, fontSize: '14px', color: 'var(--text-primary)', marginBottom: '4px' }}>Farm Health Index</h2>
                  <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Derived from diagnostic scan logs, field surveys, and environmental sensor data.</p>
                </div>
                <span className={`stat-badge ${
                  farmHealth.level === 'good' ? 'stat-badge-safe'
                  : farmHealth.level === 'watch' ? 'stat-badge-warn'
                  : 'stat-badge-danger'
                }`}>
                  {farmHealth.level === 'good' && 'Good'}
                  {farmHealth.level === 'watch' && 'Caution'}
                  {farmHealth.level === 'stressed' && 'Stressed'}
                  {farmHealth.level === 'critical' && 'Critical'}
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '1px', background: 'var(--border)', border: '1px solid var(--border)' }}>
                <div style={{ background: 'var(--surface-2)', padding: '14px 16px' }}>
                  <div className="metric-label">Health Score</div>
                  <div className="metric-value">{farmHealth.score}<span style={{ fontSize: '0.9rem', fontWeight: 500 }}>/100</span></div>
                </div>
                <div style={{ background: 'var(--surface-2)', padding: '14px 16px' }}>
                  <div className="metric-label">Biotic Scans</div>
                  <div className="metric-value">{farmHealth.totalBiotic}</div>
                </div>
                <div style={{ background: 'var(--surface-2)', padding: '14px 16px' }}>
                  <div className="metric-label">Primary Threat</div>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginTop: '4px' }}>{farmHealth.dominantIssue}</div>
                </div>
                <div style={{ background: 'var(--surface-2)', padding: '14px 16px' }}>
                  <div className="metric-label">Pest Pressure</div>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginTop: '4px' }}>
                    {farmHealth.pestLevel === 'high' ? 'High' : farmHealth.pestLevel === 'medium' ? 'Medium' : 'Normal'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {rawPlots.length === 0 && (
            <div className="card" style={{ textAlign: 'center', border: '1px dashed var(--border-strong)', padding: '40px' }}>
              <p style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>No land parcels registered.</p>
              <a href="?tab=land" style={{ fontSize: '12px', fontWeight: 600, color: 'var(--primary)', textDecoration: 'underline' }}>Register a land parcel to begin monitoring.</a>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '16px' }}>
            {rawPlots.map((plot: LandPlotOverview) => {
              const summary = riskMap[plot.land_id]
              const landCentroid = plot.boundary_geojson
                ? getGeoJSONCentroid(plot.boundary_geojson)
                : null

              return (
                <div key={plot.land_id} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <FarmRiskCard
                    landId={plot.land_id}
                    landNameBn={plot.land_name || plot.land_name_bn || 'Plot'}
                    cropId={plot.crop_id}
                    initialRiskScore={summary?.risk_score ?? null}
                    initialRiskLevel={summary?.risk_level ?? null}
                    initialBreakdown={summary?.breakdown ?? null}
                    initialLoss={summary?.expected_loss_bdt ?? null}
                    initialAdviceBn={summary?.advice_bn ?? null}
                    dominantThreat={summary?.dominant_threat ?? null}
                  />
                  {/* Streams in on its own: the soil lookup behind it can take seconds. */}
                  <Suspense fallback={
                    <div className="card grid gap-2" aria-busy="true" aria-label="Loading heavy metal risk">
                      <div className="h-4 w-1/2 animate-pulse rounded bg-[var(--surface-2)]" />
                      <div className="h-16 animate-pulse rounded bg-[var(--surface-2)]" />
                    </div>
                  }>
                    <HeavyMetalRiskCard
                      landId={plot.land_id}
                      lat={landCentroid?.lat ?? coords?.lat}
                      lng={landCentroid?.lng ?? coords?.lng}
                    />
                  </Suspense>
                </div>
              )
            })}
          </div>

          {coords && (
            <div>
              <div className="section-title">Heavy metal map</div>
              <HeavyMetalMap
                plots={hmMapPlots}
                centerLat={coords.lat}
                centerLng={coords.lng}
              />
            </div>
          )}

          <DataExport hasConsent={farmer?.data_sharing_consent ?? false} />

          <div className="card" style={{ borderLeft: '3px solid var(--accent)', background: 'var(--accent-light)', borderRadius: '4px' }}>
            <h3 style={{ fontWeight: 700, fontSize: '13px', color: 'var(--accent)', marginBottom: '6px' }}>Data sharing</h3>
            <p style={{ fontSize: '12px', color: '#1e3a5f', marginBottom: '12px', lineHeight: '1.6' }}>
              When data sharing is on, anonymised records from this farm can appear in the research data feed for partners such as
              environment and agriculture departments, insurers and exporters. No agency receives it automatically today.
              See exactly what is shared on the <a href="/data" style={{ textDecoration: 'underline' }}>Data sharing page</a>.
            </p>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <span className="stat-badge stat-badge-neutral">Insurance Agencies</span>
              <span className="stat-badge stat-badge-neutral">DOE / DAE</span>
              <span className="stat-badge stat-badge-neutral">Export Compliance</span>
            </div>
          </div>
        </div>
      )}


    </div>
  )
}
