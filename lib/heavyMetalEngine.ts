export interface ISRICSoilData {
  ph_h2o: number | null
  soil_organic_carbon: number | null
  clay_content: number | null
  data_source: 'isric_soilgrids' | 'fallback'
}

/**
 * Fetches real soil data from the official ISRIC SoilGrids REST API.
 * This API is public and does not require an API key for basic bounding box queries,
 * but rate limits apply.
 *
 * @param lat Latitude of the land plot
 * @param lng Longitude of the land plot
 * @returns ISRICSoilData object containing pH, Carbon, and Clay estimates
 */
// SoilGrids is slow (often 8 to 15 s) and soil properties do not change between
// visits, so answers are kept per rounded location while the server runs: a real
// answer for a day, a failed lookup (fallback, no pH) for 10 minutes so a slow
// service does not make every page wait. Same request, same answer.
const ISRIC_CACHE = new Map<string, { at: number; p: Promise<ISRICSoilData> }>()
const ISRIC_CACHE_MAX = 500
const ISRIC_OK_MS = 24 * 60 * 60 * 1000
const ISRIC_FAIL_MS = 10 * 60 * 1000

export function fetchISRICSoilData(lat: number, lng: number): Promise<ISRICSoilData> {
  const key = `${lat.toFixed(4)},${lng.toFixed(4)}`
  const hit = ISRIC_CACHE.get(key)
  if (hit && Date.now() - hit.at < ISRIC_OK_MS) return hit.p
  const entry = { at: Date.now(), p: fetchISRICSoilDataUncached(lat, lng) }
  entry.p.then((d) => {
    // A fallback expires early: back-date it so it lives ISRIC_FAIL_MS only.
    if (d.data_source !== 'isric_soilgrids') entry.at = Date.now() - (ISRIC_OK_MS - ISRIC_FAIL_MS)
  }, () => ISRIC_CACHE.delete(key))
  if (ISRIC_CACHE.size >= ISRIC_CACHE_MAX) ISRIC_CACHE.delete(ISRIC_CACHE.keys().next().value as string)
  ISRIC_CACHE.set(key, entry)
  return entry.p
}

async function fetchISRICSoilDataUncached(
  lat: number,
  lng: number
): Promise<ISRICSoilData> {
  const fallback: ISRICSoilData = {
    ph_h2o: null,
    soil_organic_carbon: null,
    clay_content: null,
    data_source: 'fallback',
  }

  try {
    const url =
      `https://rest.isric.org/soilgrids/v2.0/properties/query` +
      `?lon=${lng.toFixed(4)}&lat=${lat.toFixed(4)}` +
      `&property=phh2o&property=soc&property=clay&depth=0-5cm&value=mean`

    const response = await fetch(url, {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      signal: AbortSignal.timeout(8000),
    })

    if (!response.ok) throw new Error(`ISRIC HTTP ${response.status}: ${response.statusText}`)

    const data: unknown = await response.json()

    function isRecord(v: unknown): v is Record<string, unknown> {
      return typeof v === 'object' && v !== null
    }

    // ISRIC returns all values multiplied by d_factor (always 10 for pH).
    // e.g. raw mean = 65, d_factor = 10 → pH = 6.5
    function getLayerValue(layers: unknown[], name: string): { value: number | null; dFactor: number } {
      const layer = (layers as unknown[]).find(
        (l) => isRecord(l) && l['name'] === name
      )
      if (!layer || !isRecord(layer)) return { value: null, dFactor: 10 }

      const dFactor =
        isRecord(layer['unit_measure']) &&
        typeof (layer['unit_measure'] as Record<string, unknown>)['d_factor'] === 'number'
          ? (layer['unit_measure'] as Record<string, unknown>)['d_factor'] as number
          : 10

      const depths = layer['depths']
      if (!Array.isArray(depths) || depths.length === 0 || !isRecord(depths[0]))
        return { value: null, dFactor }

      const values = (depths[0] as Record<string, unknown>)['values']
      if (!isRecord(values)) return { value: null, dFactor }

      const mean = values['mean']
      return { value: typeof mean === 'number' ? mean : null, dFactor }
    }

    let layers: unknown[] = []
    if (isRecord(data)) {
      const props = data['properties']
      if (isRecord(props) && Array.isArray(props['layers'])) {
        layers = props['layers'] as unknown[]
      }
    }

    const phRaw  = getLayerValue(layers, 'phh2o')
    const socRaw = getLayerValue(layers, 'soc')
    const clayRaw = getLayerValue(layers, 'clay')

    // Divide by d_factor to get real values
    const ph   = phRaw.value  !== null ? phRaw.value  / phRaw.dFactor   : null
    const soc  = socRaw.value !== null ? socRaw.value / socRaw.dFactor  : null
    const clay = clayRaw.value !== null ? clayRaw.value / clayRaw.dFactor : null

    return {
      ph_h2o: ph,
      soil_organic_carbon: soc,
      clay_content: clay,
      data_source: (ph !== null || soc !== null || clay !== null) ? 'isric_soilgrids' : 'fallback',
    }

  } catch (error) {
    console.warn('[ISRIC] fetch failed, using fallback:', error instanceof Error ? error.message : error)
    return fallback
  }
}


/**
 * Computes a risk modifier (0-10) based on soil pH.
 * Lower pH increases heavy metal mobility (higher risk).
 * Higher pH decreases mobility (lower risk).
 *
 * @param ph_h2o pH value from ISRIC SoilGrids
 * @returns Risk modifier points (0-10)
 */
export function computePhRiskModifier(ph_h2o: number | null): number {
  if (ph_h2o === null) return 0

  // pH < 5.0: Very acidic, high metal mobility
  if (ph_h2o < 5.0) return 10
  // pH 5.0-5.5: Acidic
  if (ph_h2o < 5.5) return 7
  // pH 5.5-6.0: Slightly acidic
  if (ph_h2o < 6.0) return 4
  // pH 6.0-7.0: Neutral, low mobility
  if (ph_h2o < 7.0) return 2
  // pH 7.0-7.5: Slightly alkaline
  if (ph_h2o < 7.5) return 1
  // pH >= 7.5: Alkaline, metals less mobile but may precipitate
  return 3
}

/**
 * Returns a Bangla explanation of metal mobility based on pH.
 *
 * @param ph_h2o pH value from ISRIC SoilGrids
 * @returns Human-readable explanation in Bangla
 */
export function getMetalMobilityExplanation(ph_h2o: number | null): string {
  if (ph_h2o === null) {
    return 'No soil pH data.'
  }

  if (ph_h2o < 5.0) {
    return `ISRIC pH ${ph_h2o.toFixed(1)}: strongly acidic soil. Heavy metals dissolve easily and can move into crops.`
  }
  if (ph_h2o < 5.5) {
    return `ISRIC pH ${ph_h2o.toFixed(1)}: acidic soil. Heavy metals are fairly mobile.`
  }
  if (ph_h2o < 6.0) {
    return `ISRIC pH ${ph_h2o.toFixed(1)}: slightly acidic. Metal mobility is moderate.`
  }
  if (ph_h2o < 7.0) {
    return `ISRIC pH ${ph_h2o.toFixed(1)}: neutral soil. Heavy metals are less mobile.`
  }
  if (ph_h2o < 7.5) {
    return `ISRIC pH ${ph_h2o.toFixed(1)}: slightly alkaline. Metals usually stay bound.`
  }
  return `ISRIC pH ${ph_h2o.toFixed(1)}: alkaline soil. Metals may precipitate, but arsenic risk can rise.`
}
