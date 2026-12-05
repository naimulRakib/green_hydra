// ══════════════════════════════════════════════════════════════════════════════
// Cumulative plume exposure: Gaussian plume with Pasquill–Gifford stability
//
// Pure functions only (no I/O) so they can be unit-tested and ablated.
//
// Model (steady-state Gaussian plume, ground-level receptor, full ground
// reflection), evaluated hour by hour and summed over the look-back window:
//
//   C(x,y,0) = Q / (π σy σz u) · exp(−y² / 2σy²) · exp(−H² / 2σz²)
//
//   x = downwind distance, y = crosswind distance (metres) from the source
//   u = wind speed at 10 m (m/s, floored at U_MIN)
//   H = effective release height (m); 0 when unknown (conservative)
//   σy, σz = dispersion coefficients for Pasquill–Gifford stability class,
//            Briggs (1973) rural fits, as used in US EPA ISC models.
//
// Stability class from the Pasquill/Turner scheme: daytime by wind speed and
// incoming solar radiation, night-time by wind speed and cloud cover
// (Turner, Workbook of Atmospheric Dispersion Estimates, PHS 999-AP-26, 1970).
//
// Q (emission rate) is unknown for almost every factory in the registry, so
// the output is a RELATIVE exposure index, not a concentration. It is scaled
// against a documented reference dose (see REFERENCE_DOSE) and mapped to
// [0, 1) with 1 − exp(−dose / ref). Do not present it as µg/m³.
// ══════════════════════════════════════════════════════════════════════════════

export type StabilityClass = "A" | "B" | "C" | "D" | "E" | "F";

export interface PlumeSource {
  id: string;
  name: string;
  lat: number;
  lng: number;
  maxPlumeKm: number;
  pollutantId: string | null;
  isActive: boolean;
  activeMonths?: number[] | null;
  /** Relative emission strength (1 = typical). Unknown → 1. */
  relativeEmission?: number | null;
  /** Effective release height in metres. Unknown → 0 (ground-level, conservative). */
  stackHeightM?: number | null;
}

export interface HourlyMet {
  /** ISO local timestamps (Open-Meteo `hourly.time`). Required to exclude forecast hours. */
  time: string[];
  /** Direction the wind blows FROM, degrees. */
  windDirDeg: (number | null)[];
  /** Wind speed at 10 m in km/h (Open-Meteo default unit). */
  windSpeedKmh: (number | null)[];
  /** Cloud cover in %, optional. */
  cloudCoverPct?: (number | null)[];
  /** Shortwave (global) radiation in W/m², optional. */
  shortwaveWm2?: (number | null)[];
}

export interface PlumeOptions {
  /** Only hours strictly before this instant are used (no forecast leakage). */
  scanTime: Date;
  /** Look-back window in hours. */
  windowHours?: number;
  /** Month (1–12) used for seasonal activity; defaults to scanTime's month. */
  month?: number;
  /** UTC offset of the `time` strings in minutes (Asia/Dhaka = +360). */
  utcOffsetMinutes?: number;
}

export interface PlumeExposure {
  /** Hours (in window) where the farm received a non-negligible contribution. */
  exposureHours: number;
  /** Relative exposure index in [0, 1). */
  exposureIndex: number;
  /** Back-compatible score on the old 0–0.50 scale (= 0.5 · exposureIndex). */
  plumeScore: number;
  /** Summed relative dose across all sources (s/m², Q = 1). */
  totalDose: number;
  dominantSource: string;
  dominantPollutantId: string | null;
  perSourceHours: Record<string, number>;
  perSourceDose: Record<string, number>;
  hoursUsed: number;
  /** True when stability could not be derived and neutral class D was assumed for some hours. */
  assumedNeutralStability: boolean;
  model: "gaussian_pg" | "legacy_cone";
}

export const PLUME_CONSTANTS = {
  WINDOW_HOURS: 168,
  U_MIN_MS: 1.0,
  X_MIN_M: 100,
  /** Plume must reach the receptor within this many seconds of the hour starting. */
  MAX_TRAVEL_S: 3600,
  /** Contribution below this fraction of the reference hourly dose is ignored as "not exposed". */
  NEGLIGIBLE_FRACTION: 0.01,
} as const;

// ── Geometry ────────────────────────────────────────────────────────────────

export function bearingDeg(fromLat: number, fromLng: number, toLat: number, toLng: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLng = toRad(toLng - fromLng);
  const fLat = toRad(fromLat);
  const tLat = toRad(toLat);
  const y = Math.sin(dLng) * Math.cos(tLat);
  const x = Math.cos(fLat) * Math.sin(tLat) - Math.sin(fLat) * Math.cos(tLat) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Signed smallest difference a − b in (−180, 180]. */
export function signedAngleDiff(a: number, b: number): number {
  let d = ((a - b) % 360 + 360) % 360;
  if (d > 180) d -= 360;
  return d;
}

// ── Stability ───────────────────────────────────────────────────────────────

/**
 * Pasquill–Gifford class from 10 m wind (m/s), solar radiation and cloud cover.
 * Returns two classes when the table gives an intermediate (e.g. "A–B"); the
 * caller averages their σ values. Daytime = shortwave > 10 W/m².
 * Insolation: strong > 600 W/m², moderate 300–600, slight < 300.
 * Night: cloud ≥ 50 % ("≥ 4/8 low cloud") vs < 50 %. Fully overcast (≥ 90 %) → D.
 */
export function stabilityClass(
  windMs: number,
  shortwaveWm2: number | null | undefined,
  cloudPct: number | null | undefined,
): { classes: StabilityClass[]; assumed: boolean } {
  if (shortwaveWm2 == null && cloudPct == null) return { classes: ["D"], assumed: true };
  if (cloudPct != null && cloudPct >= 90) return { classes: ["D"], assumed: false };

  const isDay = shortwaveWm2 != null ? shortwaveWm2 > 10 : false;

  if (isDay) {
    const sw = shortwaveWm2 as number;
    const ins = sw > 600 ? 0 : sw >= 300 ? 1 : 2; // strong, moderate, slight
    const table: StabilityClass[][][] = [
      // strong      moderate       slight
      [["A"], ["A", "B"], ["B"]], // u < 2
      [["A", "B"], ["B"], ["C"]], // 2–3
      [["B"], ["B", "C"], ["C"]], // 3–5
      [["C"], ["C", "D"], ["D"]], // 5–6
      [["C"], ["D"], ["D"]], // > 6
    ];
    return { classes: table[windRow(windMs)][ins], assumed: false };
  }

  if (cloudPct == null) return { classes: ["D"], assumed: true };
  const cloudy = cloudPct >= 50;
  const night: StabilityClass[][] = [
    // cloudy  clear
    ["E", "F"], // u < 2 (table has no entry; stable classes used by convention)
    ["E", "F"], // 2–3
    ["D", "E"], // 3–5
    ["D", "D"], // 5–6
    ["D", "D"], // > 6
  ];
  return { classes: [night[windRow(windMs)][cloudy ? 0 : 1]], assumed: false };
}

function windRow(u: number): number {
  if (u < 2) return 0;
  if (u < 3) return 1;
  if (u < 5) return 2;
  if (u < 6) return 3;
  return 4;
}

/** Briggs (1973) rural σy, σz in metres for downwind distance x (m). */
export function briggsSigmas(cls: StabilityClass, x: number): { sy: number; sz: number } {
  switch (cls) {
    case "A": return { sy: 0.22 * x / Math.sqrt(1 + 0.0001 * x), sz: 0.20 * x };
    case "B": return { sy: 0.16 * x / Math.sqrt(1 + 0.0001 * x), sz: 0.12 * x };
    case "C": return { sy: 0.11 * x / Math.sqrt(1 + 0.0001 * x), sz: 0.08 * x / Math.sqrt(1 + 0.0002 * x) };
    case "D": return { sy: 0.08 * x / Math.sqrt(1 + 0.0001 * x), sz: 0.06 * x / Math.sqrt(1 + 0.0015 * x) };
    case "E": return { sy: 0.06 * x / Math.sqrt(1 + 0.0001 * x), sz: 0.03 * x / (1 + 0.0003 * x) };
    case "F": return { sy: 0.04 * x / Math.sqrt(1 + 0.0001 * x), sz: 0.016 * x / (1 + 0.0003 * x) };
  }
}

/** Ground-level relative concentration (s/m² per unit Q) at downwind x, crosswind y. */
export function gaussianGroundConc(
  x: number, y: number, u: number, H: number, classes: StabilityClass[],
): number {
  if (x <= 0) return 0;
  const xm = Math.max(x, PLUME_CONSTANTS.X_MIN_M);
  const s = classes.map((c) => briggsSigmas(c, xm));
  const sy = s.reduce((a, b) => a + b.sy, 0) / s.length;
  const sz = s.reduce((a, b) => a + b.sz, 0) / s.length;
  return (1 / (Math.PI * sy * sz * u)) * Math.exp(-(y * y) / (2 * sy * sy)) * Math.exp(-(H * H) / (2 * sz * sz));
}

/**
 * Reference dose: 24 hours of neutral (D) conditions, 2 m/s wind, receptor on
 * the plume centreline 1 km downwind of a ground-level unit source. An index
 * of 1 − e⁻¹ ≈ 0.63 therefore means "equivalent to a full day directly
 * downwind at 1 km in ordinary conditions".
 */
export const REFERENCE_HOURLY = gaussianGroundConc(1000, 0, 2, 0, ["D"]);
export const REFERENCE_DOSE = 24 * REFERENCE_HOURLY;

// ── Time handling ───────────────────────────────────────────────────────────

function parseLocal(t: string, offsetMin: number): number {
  // Open-Meteo returns "YYYY-MM-DDTHH:mm" in the requested timezone, no offset.
  if (/[zZ]|[+-]\d\d:?\d\d$/.test(t)) return Date.parse(t);
  return Date.parse(`${t}:00Z`) - offsetMin * 60_000;
}

/** Indices of hours in [scanTime − window, scanTime). */
export function pastHourIndices(met: HourlyMet, opts: PlumeOptions): number[] {
  const window = opts.windowHours ?? PLUME_CONSTANTS.WINDOW_HOURS;
  const offset = opts.utcOffsetMinutes ?? 360;
  const end = opts.scanTime.getTime();
  const start = end - window * 3_600_000;
  const idx: number[] = [];
  for (let i = 0; i < met.time.length; i++) {
    const ts = parseLocal(met.time[i], offset);
    if (Number.isFinite(ts) && ts >= start && ts < end) idx.push(i);
  }
  return idx;
}

// ── Main ────────────────────────────────────────────────────────────────────

/**
 * Relative ground-level concentration at the farm from one source for ONE
 * hour of met data. Returns 0 when the farm is upwind, data is missing, or the
 * plume cannot arrive within the hour.
 */
export function hourlyConcentration(
  src: { lat: number; lng: number; stackHeightM?: number | null; relativeEmission?: number | null },
  farmLat: number,
  farmLng: number,
  windFromDeg: number | null | undefined,
  windKmh: number | null | undefined,
  shortwaveWm2?: number | null,
  cloudPct?: number | null,
  precomputed?: { distanceM: number; bearingToFarm: number },
): { conc: number; assumedNeutral: boolean } {
  if (windFromDeg == null || windKmh == null || !Number.isFinite(windFromDeg) || !Number.isFinite(windKmh)) {
    return { conc: 0, assumedNeutral: false };
  }
  const dM = precomputed?.distanceM ?? distanceKm(src.lat, src.lng, farmLat, farmLng) * 1000;
  const toFarm = precomputed?.bearingToFarm ?? bearingDeg(src.lat, src.lng, farmLat, farmLng);
  const u = Math.max(PLUME_CONSTANTS.U_MIN_MS, windKmh / 3.6);
  const theta = (signedAngleDiff(toFarm, (windFromDeg + 180) % 360) * Math.PI) / 180;
  const x = dM * Math.cos(theta);
  const y = dM * Math.sin(theta);
  if (x <= 0) return { conc: 0, assumedNeutral: false }; // farm upwind
  if (x / u > PLUME_CONSTANTS.MAX_TRAVEL_S) return { conc: 0, assumedNeutral: false };
  const st = stabilityClass(u, shortwaveWm2, cloudPct);
  const conc = (src.relativeEmission ?? 1) * gaussianGroundConc(x, y, u, src.stackHeightM ?? 0, st.classes);
  return { conc, assumedNeutral: st.assumed };
}

function sourceActive(s: PlumeSource, month: number): boolean {
  if (!s.isActive) return false;
  if (s.activeMonths && s.activeMonths.length > 0 && !s.activeMonths.includes(month)) return false;
  return true;
}

export function emptyExposure(model: PlumeExposure["model"] = "gaussian_pg"): PlumeExposure {
  return {
    exposureHours: 0, exposureIndex: 0, plumeScore: 0, totalDose: 0,
    dominantSource: "none", dominantPollutantId: null,
    perSourceHours: {}, perSourceDose: {}, hoursUsed: 0,
    assumedNeutralStability: false, model,
  };
}

export function computePlumeExposure(
  farmLat: number,
  farmLng: number,
  sources: PlumeSource[],
  met: HourlyMet,
  opts: PlumeOptions,
): PlumeExposure {
  const out = emptyExposure("gaussian_pg");
  if (!sources?.length || !met?.time?.length) return out;

  const hours = pastHourIndices(met, opts);
  out.hoursUsed = hours.length;
  if (hours.length === 0) return out;

  const month = opts.month ?? opts.scanTime.getMonth() + 1;
  const negligible = REFERENCE_HOURLY * PLUME_CONSTANTS.NEGLIGIBLE_FRACTION;
  const exposedAny = new Set<number>();
  let bestDose = 0;

  for (const s of sources) {
    if (!sourceActive(s, month)) continue;
    const dKm = distanceKm(s.lat, s.lng, farmLat, farmLng);
    if (dKm > s.maxPlumeKm) continue;

    const dM = dKm * 1000;
    const toFarm = bearingDeg(s.lat, s.lng, farmLat, farmLng);
    let dose = 0;
    let exposed = 0;

    for (const i of hours) {
      const h = hourlyConcentration(
        { lat: s.lat, lng: s.lng, stackHeightM: s.stackHeightM, relativeEmission: s.relativeEmission },
        farmLat, farmLng,
        met.windDirDeg[i], met.windSpeedKmh[i], met.shortwaveWm2?.[i], met.cloudCoverPct?.[i],
        { distanceM: dM, bearingToFarm: toFarm },
      );
      if (h.assumedNeutral) out.assumedNeutralStability = true;
      dose += h.conc;
      if (h.conc >= negligible) {
        exposed++;
        exposedAny.add(i);
      }
    }

    out.perSourceDose[s.name] = dose;
    out.perSourceHours[s.name] = exposed;
    out.totalDose += dose;
    if (dose > bestDose) {
      bestDose = dose;
      out.dominantSource = s.name;
      out.dominantPollutantId = s.pollutantId;
    }
  }

  out.exposureHours = exposedAny.size;
  out.exposureIndex = 1 - Math.exp(-out.totalDose / REFERENCE_DOSE);
  out.plumeScore = 0.5 * out.exposureIndex;
  return out;
}

/**
 * Previous heuristic, kept only for ablation ("legacy_cone"). Fixed to use
 * past hours only, m/s-consistent reach check, and dose (not hours) for the
 * multi-factory combination. Not a physical model.
 */
export function computeLegacyConeExposure(
  farmLat: number,
  farmLng: number,
  sources: (PlumeSource & { coneDeg: number })[],
  met: HourlyMet,
  opts: PlumeOptions,
): PlumeExposure {
  const out = emptyExposure("legacy_cone");
  const hours = pastHourIndices(met, opts);
  out.hoursUsed = hours.length;
  const month = opts.month ?? opts.scanTime.getMonth() + 1;
  const D_MAX = 30;
  const exposedAny = new Set<number>();
  let best = 0;

  for (const s of sources) {
    if (!sourceActive(s, month)) continue;
    const dKm = distanceKm(s.lat, s.lng, farmLat, farmLng);
    if (dKm > s.maxPlumeKm) continue;
    const toFarm = bearingDeg(s.lat, s.lng, farmLat, farmLng);
    let dose = 0;
    let exposed = 0;
    for (const i of hours) {
      const from = met.windDirDeg[i];
      const kmh = met.windSpeedKmh[i];
      if (from == null || kmh == null || kmh < 1) continue;
      if ((dKm * 1000) / (kmh / 3.6) > PLUME_CONSTANTS.MAX_TRAVEL_S) continue;
      const diff = Math.abs(signedAngleDiff(toFarm, (from + 180) % 360));
      if (diff > s.coneDeg / 2) continue;
      exposed++;
      exposedAny.add(i);
      dose += (1 / (dKm + 1)) * Math.min(2, 10 / Math.max(1, kmh)) * (1 - (diff / (s.coneDeg / 2)) * 0.5);
    }
    out.perSourceDose[s.name] = dose;
    out.perSourceHours[s.name] = exposed;
    out.totalDose += dose;
    if (dose > best) { best = dose; out.dominantSource = s.name; out.dominantPollutantId = s.pollutantId; }
  }
  out.exposureHours = exposedAny.size;
  out.exposureIndex = Math.min(1, out.totalDose / D_MAX);
  out.plumeScore = 0.5 * out.exposureIndex;
  return out;
}
