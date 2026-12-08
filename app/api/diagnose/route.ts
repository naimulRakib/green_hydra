import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createHash } from "crypto";
import { fetchISRICSoilData } from "@/lib/heavyMetalEngine";
import { gridCellId } from "@/lib/scoring/grid";
import { THRESHOLDS, METAL_SEVERITY, metalSeverity } from "@/lib/scoring/thresholds";
import { validateVisionBiotic, unavailableVisionResult } from "@/lib/scoring/visionSchema";
import { fuseEvidence } from "@/lib/scoring/fusion";
import {
  distanceKm,
  computePlumeExposure,
  computeLegacyConeExposure,
  emptyExposure,
  type HourlyMet,
  type PlumeExposure,
} from "@/lib/scoring/plume";

// ── Supabase service role client ──────────────────────────────────────────────
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

// ══════════════════════════════════════════════════════════════════════════════
// CONSTANTS
// ══════════════════════════════════════════════════════════════════════════════

const GEMINI_MODEL = "gemini-3.8-flash";
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const FALLBACK_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.1-flash-lite-preview",
  "gemini-2.5-flash",
];
const ENABLE_RAG = process.env.ENABLE_RAG === "true";

type StressType =
  | "Biotic_Fungal" | "Biotic_Pest" | "Biotic_Viral" | "Biotic_Bacterial"
  | "Abiotic_Pollution" | "Abiotic_Nutrient" | "Abiotic_Water" | "Abiotic_Weather";

type VerificationStatus = "unverified" | "verified" | "rejected";

type AnyRecord = Record<string, unknown>;

function isRecord(v: unknown): v is AnyRecord {
  return typeof v === "object" && v !== null;
}

function getErrMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (isRecord(err) && typeof err.message === "string") return err.message;
  return String(err);
}

function getErrStatus(err: unknown): number | undefined {
  if (isRecord(err) && typeof err.status === "number") return err.status;
  return undefined;
}

interface VisionResult {
  is_valid?: boolean;
  gatekeeper_reason?: string | null;
  detected_crop?: string;
  visual_symptoms?: string;
  _tokens_used?: number;
  [k: string]: unknown;
}

interface VisionBioticResult extends VisionResult {
  biotic_score?: number;
  disease_type?: "Biotic" | "None";
  stress_subtype?: StressType | "None";
  confidence?: number;
  disease_name_en?: string | null;
  disease_name_bn?: string | null;
  weather_supports_disease?: boolean;
  rag_match_count?: number;
  remedy_bn?: string | null;
  suggested_disease_id?: string | null;
  suggested_pollutant_id?: string | null;
  evidence_chain?: unknown[];
  counter_evidence?: string[];
  features?: import("@/lib/scoring/visionSchema").DiagnosticFeatures;
  _model_used?: string;
  _vision_unavailable?: boolean;
}

interface ArbiterResult {
  primary_diagnosis: "biotic" | "abiotic" | "heavy_metal" | "unknown";
  secondary_diagnosis: "biotic" | "abiotic" | "heavy_metal" | null;
  compound_stress: boolean;
  spray_suppressed: boolean;
  final_confidence: number;
  reasoning_chain: string[];
  contradictions_resolved: Array<{ contradiction: string; resolution: string; action: string }>;
  evidence_summary: {
    supporting_biotic: string[];
    supporting_abiotic: string[];
    supporting_metal: string[];
  };
}

type DiagnosisCause = "biotic" | "abiotic" | "heavy_metal" | "unknown";

interface ExpertTrace {
  score: number;
  evidence: unknown[];
}

interface ReasoningPayload {
  expert_a: ExpertTrace;
  expert_b: ExpertTrace;
  expert_c: ExpertTrace;
  arbiter: ArbiterResult;
}

interface VerdictGates {
  crop_valid: boolean | undefined;
  crop_detected: string;
  growth_stage: string;
  land_suitable: boolean;
  land_suitability_score: number;
  land_warnings: string[];
}

interface VerdictDetectionScores {
  biotic: {
    percentage: number;
    disease_name_bn: string | null;
    subtype: string | null;
    disease_id: string | null;
  };
  abiotic: {
    percentage: number;
    subtype: unknown;
    spray_suppressed: boolean;
    active_signals: unknown;
  };
  heavy_metal: {
    percentage: number;
    metals: unknown;
    severity: unknown;
    zone_risk: unknown;
  };
}

interface VerdictCommunity {
  nearby_verified_scans: number;
  area_trend_bn: string | null;
  epidemic_alert_active: boolean;
  epidemic_alert_message_bn: string | null;
}

interface VerdictLandSuitability {
  suitable: boolean;
  score: number;
  reason_bn: string | null;
  adaptive_advice: unknown;
}

interface HeavyMetalRiskStrategy {
  risk_level: "low" | "moderate" | "high" | "critical";
  metals: string[];
  affected_crop: string | null;
  bioaccumulation_risk: "low" | "moderate" | "high";
  immediate_actions_bn: string;
  remediation_bn: string;
  timeline_bn: string;
  authority_contact: {
    report_to_dae: boolean;
    report_to_doe: boolean;
    nearest_lab: string;
    urgency_level: "routine" | "priority" | "emergency";
  };
  confidence: number;
}

interface NeighborSprayLine {
  chemical?: string;
  chemical_name?: string;
  distance_m?: number;
  hours_remaining?: number;
  nearest_own_land?: string;
  [k: string]: unknown;
}

interface RagCase {
  disease_id?: string | null;
  trust_weight?: number;
  diagnosis_summary?: string;
  [k: string]: unknown;
}

interface FinalVerdict {
  final_diagnosis?: string;
  disease_type?: "Biotic" | "Abiotic" | string;
  stress_subtype?: StressType | string;
  confidence?: number;
  reasoning_bn?: string;
  remedy_bn?: string;
  spray_suppressed?: boolean;
  suggested_disease_id?: string | null;
  suggested_pollutant_id?: string | null;
  overrides_applied?: string[];
  gates?: VerdictGates;
  detection_scores?: VerdictDetectionScores;
  primary_cause?: DiagnosisCause;
  secondary_cause?: DiagnosisCause | null;
  compound_stress?: AnyRecord | null;
  community?: VerdictCommunity;
  land_suitability?: VerdictLandSuitability;
  secondary_advice_bn?: string | null;
  source?: string;
  model_used?: string;
  reasoning?: ReasoningPayload;
}

interface WeatherCache {
  hourly?: {
    time?: string[];
    wind_direction_10m?: number[];
    wind_speed_10m?: number[];
    cloud_cover?: (number | null)[];
    shortwave_radiation?: (number | null)[];
  };
  computed?: {
    computed_at?: string;
    consecutive_wet_days?: number;
  };
  current?: AnyRecord;
}

// ══════════════════════════════════════════════════════════════════════════════
// LOGGING
// ══════════════════════════════════════════════════════════════════════════════
function log(scanId: string, emoji: string, msg: string, data?: unknown) {
  const ts = new Date().toISOString().split("T")[1].slice(0, 12);
  console.log(`[${ts}] ${emoji}  [${scanId}] ${msg}`);
  if (data !== undefined) console.log(`           ↳`, data);
}

function logError(scanId: string, step: string, err: unknown) {
  const ts = new Date().toISOString().split("T")[1].slice(0, 12);
  console.error(`[${ts}] ERROR [${scanId}] FAILED at ${step}:`);
  console.error(`           ↳`, getErrMessage(err));
}

function md5(s: string): string {
  return createHash("md5").update(s).digest("hex");
}

function classifyWeatherBucket(temp: number, humidity: number, wetDays: number): string {
  if (temp >= 28 && humidity >= 80) return "hot_humid";
  if (temp < 25 && humidity >= 75) return "cool_wet";
  if (humidity < 55) return "dry";
  void wetDays; // kept for signature parity with spec (used by callers if needed)
  return "moderate";
}

function detectMimeType(base64: string): string {
  const header = base64.slice(0, 12);
  if (header.startsWith("/9j/")) return "image/jpeg";
  if (header.startsWith("iVBOR")) return "image/png";
  if (header.startsWith("AAAA") || header.startsWith("AAAM")) return "image/heic";
  if (header.startsWith("R0lGO")) return "image/gif";
  return "image/jpeg";
}

// ══════════════════════════════════════════════════════════════════════════════
// ABIOTIC SCORE BUCKET
// ══════════════════════════════════════════════════════════════════════════════
function abioticBucket(score: number): string {
  if (score < 0.20) return "low";
  if (score < 0.40) return "moderate";
  if (score < 0.60) return "high";
  return "critical";
}

// ══════════════════════════════════════════════════════════════════════════════
// DYNAMIC CONFIDENCE CALIBRATION - detect overlapping scores
// When biotic and abiotic scores are dangerously close, reduce confidence
// and warn farmer to seek expert verification
// ══════════════════════════════════════════════════════════════════════════════
function applyOverlapCalibration(
  verdict: FinalVerdict,
  bioticScore: number,
  abioticScore: number,
  heavyMetalScore: number,
  scanId: string
): FinalVerdict {
  const OVERLAP_THRESHOLD = 0.15; // If scores are within 0.15 of each other

  // Case 1: Biotic vs Abiotic overlap
  if (Math.abs(bioticScore - abioticScore) < OVERLAP_THRESHOLD &&
      bioticScore >= 0.30 && abioticScore >= 0.30) {
    const oldConf = verdict.confidence ?? 0.70;
    verdict.confidence = Math.min(oldConf, 0.48);
    verdict.reasoning_bn = `${verdict.reasoning_bn ?? ""}\n\nCaution: the disease and pollution signs look alike here. Ask an expert before acting.`;

    log(scanId, "-", `OVERLAP DETECTED: biotic=${bioticScore.toFixed(2)} vs abiotic=${abioticScore.toFixed(2)} → confidence capped at 0.48`);
  }

  // Case 2: Biotic disease with high heavy metal (compound stress ambiguity)
  if (verdict.disease_type === "Biotic" &&
      heavyMetalScore >= 0.40 &&
      bioticScore < 0.70) {
    const oldConf = verdict.confidence ?? 0.70;
    verdict.confidence = Math.min(oldConf, 0.55);
    verdict.reasoning_bn = `${verdict.reasoning_bn ?? ""}\n\nNote: heavy metal risk signs were found for this soil. Metals can weaken the plant, so a fungicide may not work fully.`;

    log(scanId, "-", `METAL INTERFERENCE: biotic=${bioticScore.toFixed(2)}, metal=${heavyMetalScore.toFixed(2)} → confidence capped at 0.55`);
  }

  return verdict;
}

// ══════════════════════════════════════════════════════════════════════════════
// HARD OVERRIDES - enforced in TypeScript, NOT in LLM prompt
// ══════════════════════════════════════════════════════════════════════════════
function enforceHardOverrides(
  verdict: FinalVerdict,
  abioticScore: number,
  liveHeavyMetalScore: number,        // ← LIVE score, not stale DB
  liveHeavyMetalSeverity: string,     // ← LIVE severity
  plumeScore: number
): FinalVerdict {
  const overrides: string[] = [];

  // ══════════════════════════════════════════════════════════════════════════
  // RULE 1: Critical abiotic pollution (>= 0.60) ALWAYS overrides biotic
  // ══════════════════════════════════════════════════════════════════════════
  if (abioticScore >= THRESHOLDS.ABIOTIC_OVERRIDE) {
    if (verdict.disease_type !== "Abiotic") {
      verdict.disease_type = "Abiotic";
      verdict.stress_subtype = "Abiotic_Pollution";
      overrides.push(`ABIOTIC_OVERRIDE_score:${abioticScore.toFixed(2)}`);
    }
    verdict.spray_suppressed = true;
    overrides.push("SPRAY_SUPPRESSED_abiotic>=0.60");
    // verdict.spray_suppressed = true;
    // overrides.push("SPRAY_SUPPRESSED_abiotic>=0.60");
  }

  // ══════════════════════════════════════════════════════════════════════════
  // RULE 2: LIVE Heavy Metal Threat (THE CRITICAL FIX)
  // Use LIVE computed score, not stale DB report from start of execution
  // ══════════════════════════════════════════════════════════════════════════
  if (liveHeavyMetalSeverity === "critical" || liveHeavyMetalSeverity === "high") {
    verdict.spray_suppressed = true;
    overrides.push(`SPRAY_SUPPRESSED_LIVE_METAL:${liveHeavyMetalSeverity}(${liveHeavyMetalScore.toFixed(2)})`);

    // Metal evidence suppresses spraying but does NOT relabel a visible biotic
    // disease as pollution: a fungal lesion on metal-stressed land is compound
    // stress, not "pollution". (Previously relabelled → contradictory output.)
    if (verdict.disease_type === "Biotic") {
      overrides.push(`COMPOUND_BIOTIC_WITH_METAL:${liveHeavyMetalSeverity}`);
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // RULE 3: Biotic + spray suppressed is a valid state (compound stress).
  // Advise non-chemical management; never flip the cause label silently.
  // ══════════════════════════════════════════════════════════════════════════
  if (verdict.spray_suppressed === true && verdict.disease_type === "Biotic") {
    overrides.push("BIOTIC_SPRAY_SUPPRESSED_non_chemical_management");
  }

  // ══════════════════════════════════════════════════════════════════════════
  // RULE 4: Significant plume exposure always suppresses spray
  // ══════════════════════════════════════════════════════════════════════════
  if (plumeScore >= THRESHOLDS.PLUME_SPRAY_SUPPRESS) {
    verdict.spray_suppressed = true;
    overrides.push(`SPRAY_SUPPRESSED_plume>=0.35:${plumeScore.toFixed(2)}`);
  }

  verdict.overrides_applied = overrides;
  return verdict;
}

function adjustBioticScore(
  llmResult: AnyRecord,
  humidity: number,
  consecutiveWetDays: number,
  ragCases: RagCase[]
): AnyRecord {
  const raw = typeof llmResult.biotic_score === "number"
    ? llmResult.biotic_score
    : (typeof llmResult.confidence === "number" ? llmResult.confidence : 0);
  let score = raw * 0.70;

  if (humidity > 85 && consecutiveWetDays >= 5) score += 0.15;
  else if (humidity > 75 && consecutiveWetDays >= 3) score += 0.08;

  score += Math.min(0.15, ragCases.length * 0.05);
  llmResult.biotic_score = Math.min(1.0, Math.max(0.0, score));
  return llmResult;
}

function buildAbioticResult(
  abioticScore: number,
  plumeExposure: PlumeExposureResult,
  profile: AnyRecord | null,
  waterPollutionEvent: AnyRecord | null,
  satelliteWater: AnyRecord | null
): AnyRecord {
  let subtype = "Abiotic_Pollution";
  const waterRisk = typeof profile?.water_risk === "string" ? profile.water_risk : null;
  const soilPh = typeof profile?.soil_ph === "string" ? profile.soil_ph : null;
  const eventActive = waterPollutionEvent?.is_active === true;
  if (plumeExposure.plumeScore >= 0.15 || eventActive) subtype = "Abiotic_Pollution";
  else if (waterRisk === "Flood") subtype = "Abiotic_Water";
  else if (soilPh === "Acidic" || soilPh === "Alkaline") subtype = "Abiotic_Nutrient";
  else if (abioticScore >= 0.15) subtype = "Abiotic_Weather";

  const signalList: string[] = [];
  if (plumeExposure.plumeScore > 0.10) signalList.push(`factory smoke (${(plumeExposure.plumeScore * 100).toFixed(0)}%)`);
  if (profile?.canal_contamination === true) signalList.push("canal pollution");
  if (profile?.smoke_exposure === true) signalList.push("smoke exposure");
  if (eventActive) signalList.push("active water pollution");
  if (satelliteWater?.suspected_pollution === true) signalList.push("satellite water flag");

  return {
    abiotic_score: abioticScore,
    stress_subtype: subtype,
    spray_suppressed: abioticScore >= 0.60,
    dominant_factory: plumeExposure.dominantFactory,
    plume_score: plumeExposure.plumeScore,
    exposure_hours: plumeExposure.exposureHours,
    active_signals: signalList,
    reasoning_bn: signalList.length > 0
      ? `Pollution signs found: ${signalList.join(", ")}.`
      : "No clear pollution signs.",
    suggested_pollutant_id: plumeExposure.plumeScore > 0.10
      ? plumeExposure.dominantPollutantId
      : null,
  };
}

function scoreHeavyMetal(
  zone: AnyRecord | null,
  profile: AnyRecord | null,
  heavyMetalReport: AnyRecord | null,
  plumeExposure: PlumeExposureResult
): AnyRecord {
  let score = 0;
  const metals: string[] = [];
  const severity = typeof heavyMetalReport?.severity === "string" ? heavyMetalReport.severity : null;
  const metalType = typeof heavyMetalReport?.metal_type === "string" ? heavyMetalReport.metal_type : null;

  if (severity === "critical") { score += 0.70; if (metalType) metals.push(metalType); }
  else if (severity === "high") { score += 0.55; if (metalType) metals.push(metalType); }
  else if (severity === "moderate") { score += 0.35; if (metalType) metals.push(metalType); }
  else if (severity === "low") { score += 0.18; metals.push(metalType ?? "mixed"); }

  if (zone?.arsenic_zone_risk === "High") { score += 0.20; metals.push("arsenic"); }
  else if (zone?.arsenic_zone_risk === "Medium") { score += 0.10; metals.push("arsenic"); }
  if (Array.isArray(zone?.known_metal_types) && zone.known_metal_types.length > 0) {
    metals.push(...zone.known_metal_types.map((m: unknown) => String(m)));
    score += 0.05;
  }

  if (profile?.arsenic_risk === true) score += 0.10;
  if (profile?.iron_risk === true) score += 0.08;
  if (profile?.fish_kill === true) score += 0.07;
  if (profile?.canal_contamination === true) score += 0.05;
  // Plume is scored only in the abiotic module (was double-counted here).
  void plumeExposure;

  const finalScore = Math.min(1.0, score);
  const uniqueMetals = [...new Set(metals)].filter(Boolean);
  return {
    heavy_metal_score: finalScore,
    percentage: Math.round(finalScore * 100),
    detected: finalScore >= METAL_SEVERITY.detected,
    metal_types: uniqueMetals,
    severity: metalSeverity(finalScore),
    zone_baseline_risk: zone?.arsenic_zone_risk ?? "Low",
    known_metals_in_zone: zone?.known_metal_types ?? [],
    source_factory_id: heavyMetalReport?.source_factory_id ?? null,
  };
}

function runReasoningArbiter(input: {
  bioticScore: number;
  abioticScore: number;
  heavyMetalScore: number;
  bioticConfidence: number;
  community: AnyRecord;
  overlapThreshold?: number;
  ragMatchCount?: number;
  evidenceCount?: number;
  heavyMetalSeverity: string;
}): ArbiterResult {
  const steps: string[] = [];
  const contradictions: Array<{ contradiction: string; resolution: string; action: string }> = [];
  const overlapThreshold = input.overlapThreshold ?? 0.15;
  let spraySuppressed = false;
  let primary: ArbiterResult["primary_diagnosis"] = "unknown";
  let secondary: ArbiterResult["secondary_diagnosis"] = null;

  if (input.abioticScore >= 0.60) {
    primary = "abiotic";
    steps.push("Rule: abiotic>=0.60 override");
  }
  if (input.heavyMetalSeverity === "critical") {
    spraySuppressed = true;
    if (primary === "unknown") primary = "heavy_metal";
    steps.push("Rule: critical metal => spray suppressed");
  }

  const ranked = [
    { k: "biotic" as const, v: input.bioticScore },
    { k: "abiotic" as const, v: input.abioticScore },
    { k: "heavy_metal" as const, v: input.heavyMetalScore },
  ].sort((a, b) => b.v - a.v);
  if (primary === "unknown") primary = ranked[0].v >= THRESHOLDS.PRIMARY ? ranked[0].k : "unknown";
  secondary = ranked[1].v >= THRESHOLDS.SECONDARY ? ranked[1].k : null;
  steps.push(`Ranked: ${ranked.map((r) => `${r.k}:${r.v.toFixed(2)}`).join(", ")}`);

  let compound = false;
  if (primary === "biotic" && input.heavyMetalScore >= 0.40) {
    compound = true;
    spraySuppressed = true;
    contradictions.push({
      contradiction: "Biotic primary with elevated heavy metal",
      resolution: "Mark as compound stress",
      action: "Suppress spray and include metal strategy",
    });
    steps.push("Compound stress detected (biotic + heavy metal)");
  }

  const closeBioticAbiotic =
    Math.abs(input.bioticScore - input.abioticScore) < overlapThreshold &&
    input.bioticScore >= 0.30 &&
    input.abioticScore >= 0.30;

  // ── IMPROVED CONFIDENCE CALCULATION ──────────────────────────────────────
  // Confidence based on score separation (how dominant is primary over secondary)
  const primaryScore = primary === "biotic" ? input.bioticScore
    : primary === "abiotic" ? input.abioticScore
    : primary === "heavy_metal" ? input.heavyMetalScore
    : 0;
  const secondaryScore = ranked[1].v;
  const scoreSeparation = primaryScore - secondaryScore;

  // Base confidence from primary score or input confidence
  let conf = primary === "biotic"
    ? Math.max(input.bioticConfidence, input.bioticScore) // Use higher of confidence or score
    : Math.max(input.abioticScore, input.heavyMetalScore);

  // Score separation affects confidence
  if (scoreSeparation > 0.30) {
    conf = Math.min(0.95, conf + 0.08);
    steps.push(`High separation (+${scoreSeparation.toFixed(2)}) → confidence boost`);
  } else if (scoreSeparation < 0.10 && primary !== "unknown") {
    conf = Math.min(conf, 0.55);
    steps.push(`Low separation (${scoreSeparation.toFixed(2)}) → confidence capped at 0.55`);
  }

  // Signal count bonus for abiotic - more signals = more confident
  if (primary === "abiotic") {
    const signalCount = input.abioticScore > 0
      ? Math.floor(input.abioticScore / 0.08)
      : 0;
    if (signalCount >= 4) {
      conf = Math.min(0.90, conf + 0.12);
      steps.push(`Strong abiotic signals (${signalCount}) → confidence boost`);
    } else if (signalCount === 1) {
      conf = Math.min(conf, 0.55);
      steps.push(`Weak abiotic signal → confidence capped`);
    }
  }

  // Overlap penalty
  if (closeBioticAbiotic) {
    conf = Math.min(conf, 0.48);
    steps.push("Overlap cap applied (biotic vs abiotic close)");
  }
  if ((input.ragMatchCount ?? 0) >= 2) conf = Math.min(0.95, conf + 0.08);
  if ((input.evidenceCount ?? 0) >= 3) conf = Math.min(0.95, conf + 0.05);

  const bioticRatio =
    typeof input.community.biotic_ratio === "number" ? input.community.biotic_ratio :
    (typeof input.community.biotic_community_ratio === "number" ? input.community.biotic_community_ratio : 0);
  const abioticRatio =
    typeof input.community.abiotic_ratio === "number" ? input.community.abiotic_ratio :
    (typeof input.community.abiotic_community_ratio === "number" ? input.community.abiotic_community_ratio : 0);
  if (primary === "biotic" && abioticRatio > 0.60) {
    conf *= 0.85;
    steps.push("Community misalignment penalty");
  }
  if (primary === "biotic" && bioticRatio > 0.60) {
    conf = Math.min(0.95, conf + 0.10);
    steps.push("Community alignment bonus");
  }

  return {
    primary_diagnosis: primary,
    secondary_diagnosis: secondary,
    compound_stress: compound,
    spray_suppressed: spraySuppressed,
    final_confidence: Math.max(0, Math.min(0.95, conf)),
    reasoning_chain: steps,
    contradictions_resolved: contradictions,
    evidence_summary: {
      supporting_biotic: input.bioticScore > 0.2 ? ["Visual/biotic evidence present"] : [],
      supporting_abiotic: input.abioticScore > 0.2 ? ["Pollution/environmental signals present"] : [],
      supporting_metal: input.heavyMetalScore > 0.2 ? ["Heavy metal exposure signals present"] : [],
    },
  };
}

async function fetchISRICSnapshot(lat: number, lng: number): Promise<{ ph_h2o: number | null; source: string }> {
  try {
    const timeout = new Promise<{ ph_h2o: number | null; source: string }>((resolve) => {
      setTimeout(() => resolve({ ph_h2o: null, source: "fallback_timeout" }), 800);
    });
    const result = fetchISRICSoilData(lat, lng).then((d) => ({
      ph_h2o: d.ph_h2o,
      source: d.data_source,
    }));
    return await Promise.race([result, timeout]);
  } catch {
    return { ph_h2o: null, source: "fallback_error" };
  }
}

function buildHeavyMetalRiskStrategy(
  heavyMetalResult: AnyRecord,
  cropId: string | null,
  isricPh: number | null
): HeavyMetalRiskStrategy {
  const score = Number(heavyMetalResult.heavy_metal_score ?? 0);
  // Same cut-offs as scoreHeavyMetal (was 0.60/0.40/0.20 here vs 0.70/0.50/0.30 there).
  const risk_level: HeavyMetalRiskStrategy["risk_level"] = metalSeverity(score);
  const metals = (Array.isArray(heavyMetalResult.metal_types) ? heavyMetalResult.metal_types : []).map((m) => String(m));
  const phAdvice = isricPh !== null && isricPh < 5.5 ? "The soil is acidic, so liming can help." : "Check the soil pH and correct it if needed.";
  const immediate = risk_level === "critical"
    ? "Stop irrigating from the polluted source and hold back food crops from sale until the soil is tested."
    : "Irrigate less from the polluted source and watch the crop for signs of toxicity.";
  return {
    risk_level,
    metals,
    affected_crop: cropId,
    bioaccumulation_risk: risk_level === "critical" || risk_level === "high" ? "high" : risk_level === "moderate" ? "moderate" : "low",
    immediate_actions_bn: immediate,
    remediation_bn: `${phAdvice} Add compost, and rotate to crops that take up less metal.`,
    timeline_bn: "Today: stop using the polluted source. This season: get a soil test. Next 2 to 3 seasons: plan safer crops based on the test.",
    authority_contact: {
      report_to_dae: risk_level === "critical" || risk_level === "high",
      report_to_doe: risk_level === "critical",
      nearest_lab: "BARI Soil Testing Lab",
      urgency_level: risk_level === "critical" ? "emergency" : risk_level === "high" ? "priority" : "routine",
    },
    confidence: Math.max(0, Math.min(1, score)),
  };
}

/**
 * scan_logs within radius via the nearby_scans RPC
 * (supabase/migrations/20261129000000_nearby_scans.sql). Returns [] and logs
 * loudly if the RPC is missing, instead of failing silently.
 */
async function fetchNearbyScans(
  lat: number, lng: number, radiusM: number, sinceIso: string
): Promise<AnyRecord[]> {
  const { data, error } = await supabase.rpc("nearby_scans", {
    p_lat: lat, p_lng: lng, p_radius_m: radiusM, p_since: sinceIso,
  });
  if (error) {
    console.error("[nearby_scans] RPC failed - apply supabase/migrations/20261129000000_nearby_scans.sql:", error.message);
    return [];
  }
  return (data ?? []) as AnyRecord[];
}

async function getCommunitySignal(
  lat: number,
  lng: number,
  zoneId: string,
  scanId: string
): Promise<AnyRecord> {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000).toISOString();
  const [recentScansRes, activeAlertsRes] = await Promise.all([
    // Only human-verified scans count as community evidence.
    fetchNearbyScans(lat, lng, 5000, thirtyDaysAgo).then((rows) => ({
      data: rows.filter((r) => r.verification_status === "verified").slice(0, 50),
    })),
    supabase
      .from("community_alerts")
      .select("alert_type, alert_message_bn, case_count")
      .eq("zone_id", zoneId)
      .eq("is_active", true)
      .limit(3),
  ]);

  const scans = (recentScansRes.data ?? []) as AnyRecord[];
  const total = scans.length;
  if (total === 0) {
    return {
      biotic_community_ratio: 0,
      abiotic_community_ratio: 0,
      heavy_metal_community_ratio: 0,
      biotic_ratio: 0,
      abiotic_ratio: 0,
      metal_ratio: 0,
      total_nearby_scans: 0,
      epidemic_alert_active: !!(activeAlertsRes.data?.length),
      epidemic_alert_message_bn: activeAlertsRes.data?.[0]?.alert_message_bn ?? null,
      community_weight: 0,
      area_trend_bn: null,
    };
  }

  const bioticCount = scans.filter(s => String(s.stress_type ?? "").startsWith("Biotic")).length;
  const abioticCount = scans.filter(s => String(s.stress_type ?? "").startsWith("Abiotic")).length;
  const metalCount = scans.filter(s => (typeof s.heavy_metal_score === "number" ? s.heavy_metal_score : 0) >= 0.20).length;
  const communityWeight = Math.min(0.20, total * 0.004);
  const dominantType = bioticCount >= abioticCount && bioticCount >= metalCount
    ? "disease" : abioticCount >= metalCount ? "industrial pollution" : "heavy metal";
  const dominantPct = Math.round(Math.max(bioticCount, abioticCount, metalCount) / total * 100);
  const areaTrendBn = `In the last 30 days, ${dominantPct}% of ${total} verified scans nearby showed ${dominantType}.`;
  log(scanId, "-", `Community: ${total} verified scans, weight: ${communityWeight.toFixed(2)}`);

  return {
    biotic_community_ratio: bioticCount / total,
    abiotic_community_ratio: abioticCount / total,
    heavy_metal_community_ratio: metalCount / total,
    biotic_ratio: bioticCount / total,
    abiotic_ratio: abioticCount / total,
    metal_ratio: metalCount / total,
    total_nearby_scans: total,
    epidemic_alert_active: !!(activeAlertsRes.data?.length),
    epidemic_alert_message_bn: activeAlertsRes.data?.[0]?.alert_message_bn ?? null,
    community_weight: communityWeight,
    area_trend_bn: areaTrendBn,
  };
}

function applyCommuntiyWeighting(
  rawScores: { biotic: number; abiotic: number; heavy_metal: number },
  community: AnyRecord
): { biotic: number; abiotic: number; heavy_metal: number } {
  const w = typeof community.community_weight === "number" ? community.community_weight : 0;
  if (w === 0) return rawScores;
  const b = typeof community.biotic_community_ratio === "number"
    ? community.biotic_community_ratio
    : (typeof community.biotic_ratio === "number" ? community.biotic_ratio : 0);
  const a = typeof community.abiotic_community_ratio === "number"
    ? community.abiotic_community_ratio
    : (typeof community.abiotic_ratio === "number" ? community.abiotic_ratio : 0);
  const h = typeof community.heavy_metal_community_ratio === "number"
    ? community.heavy_metal_community_ratio
    : (typeof community.metal_ratio === "number" ? community.metal_ratio : 0);
  return {
    biotic: Math.min(1.0, rawScores.biotic * (1 - w) + b * w),
    abiotic: Math.min(1.0, rawScores.abiotic * (1 - w) + a * w),
    heavy_metal: Math.min(1.0, rawScores.heavy_metal * (1 - w) + h * w),
  };
}

function classifyResults(
  scores: { biotic: number; abiotic: number; heavy_metal: number }
): { primary: string; secondary: string | null; primary_pct: number; secondary_pct: number } {
  const entries = Object.entries(scores).sort(([, a], [, b]) => b - a);
  const [primaryKey, primaryScore] = entries[0];
  const [secondaryKey, secondaryScore] = entries[1];
  return {
    primary: primaryScore >= THRESHOLDS.PRIMARY ? primaryKey : "unknown",
    secondary: secondaryScore >= THRESHOLDS.SECONDARY ? secondaryKey : null,
    primary_pct: Math.round(primaryScore * 100),
    secondary_pct: Math.round(secondaryScore * 100),
  };
}

function detectCompoundStress(
  primary: string,
  secondary: string | null,
  weightedScores: { biotic: number; abiotic: number; heavy_metal: number },
  bioticResult: AnyRecord,
  heavyMetalResult: AnyRecord
): AnyRecord | null {
  const SECONDARY_THRESHOLD = 0.20;
  // Heavy metal requires stronger evidence (0.30) to avoid false compound warnings
  // from zone-level priors alone (which can reach 0.20 without actual contamination)
  const METAL_COMPOUND_THRESHOLD = 0.30;

  if (!secondary) return null;

  // Use higher threshold for heavy_metal as secondary
  const effectiveThreshold = secondary === "heavy_metal"
    ? METAL_COMPOUND_THRESHOLD
    : SECONDARY_THRESHOLD;

  if (weightedScores[secondary as keyof typeof weightedScores] < effectiveThreshold) return null;
  if (primary === "biotic" && secondary === "biotic") return null;

  const pair = [primary, secondary].sort().join("+");
  const metalList = Array.isArray(heavyMetalResult.metal_types) ? heavyMetalResult.metal_types.join(", ") : "unknown metal";
  const diseaseName = typeof bioticResult.disease_name_bn === "string" ? bioticResult.disease_name_bn : "a disease";
  const metalPct = typeof heavyMetalResult.percentage === "number" ? heavyMetalResult.percentage : 0;
  const abioticPct = Math.round(weightedScores.abiotic * 100);
  const compoundMessages: Record<string, string> = {
    "biotic+heavy_metal":
      `Two causes at once: ${diseaseName} together with heavy metal risk (${metalList}, ${metalPct}%). Metals can weaken the plant, so a fungicide may not work fully. Ask the Upazila agriculture office about a soil test.`,
    "abiotic+biotic":
      `Two causes at once: pollution damage (${abioticPct}%) and disease. Keep pesticide use low until both are confirmed.`,
    "abiotic+heavy_metal":
      `Serious pollution signs: air pollution (${abioticPct}%) and heavy metal risk (${metalPct}%) together. This may be a long term effect of a nearby factory. Tell the Upazila agriculture office.`,
  };
  const message = compoundMessages[pair];
  if (!message) return null;
  return {
    detected: true,
    pair,
    affects_primary_remedy: pair.includes("biotic+heavy_metal"),
    efficacy_reduction_expected: pair === "biotic+heavy_metal",
    compound_warning_bn: message,
  };
}

function checkLandSuitability(
  crop: AnyRecord | null,
  zone: AnyRecord | null,
  profile: AnyRecord | null,
  currentMonth: number
): AnyRecord {
  if (!crop) {
    return {
      is_suitable: true,
      suitability_score: 1.0,
      warnings: {},
      unsuitable_reason_bn: null,
      adaptive_strategy_bn: zone?.adaptive_strategy_bn ?? null,
    };
  }
  const soilTexture = typeof profile?.soil_texture === "string" ? profile.soil_texture.toLowerCase() : "";
  const warnings: Record<string, boolean> = {
    wrong_season: Array.isArray(crop.planting_months) && crop.planting_months.length > 0 && !crop.planting_months.includes(currentMonth),
    wrong_zone: Array.isArray(crop.suitable_zones) && crop.suitable_zones.length > 0 && !crop.suitable_zones.includes(zone?.zone_id),
    soil_mismatch: Array.isArray(crop.soil_pref) && crop.soil_pref.length > 0 && !crop.soil_pref.some((p: unknown) => soilTexture.includes(String(p).toLowerCase())),
    flood_risk_active: Array.isArray(zone?.flood_risk_months) && zone.flood_risk_months.includes(currentMonth) && !crop.flood_tolerant,
    arsenic_zone_high: zone?.arsenic_zone_risk === "High",
    listed_unsuitable: Array.isArray(zone?.unsuitable_crops) && zone.unsuitable_crops.includes(crop.crop_id),
  };
  const failCount = Object.values(warnings).filter(Boolean).length;
  const score = 1.0 - (failCount / Object.keys(warnings).length);
  const reasonParts: string[] = [];
  if (warnings.wrong_season) reasonParts.push("this crop does not suit this season");
  if (warnings.wrong_zone) reasonParts.push("the local climate does not suit this crop");
  if (warnings.arsenic_zone_high) reasonParts.push("this area has a high arsenic risk");
  if (warnings.flood_risk_active) reasonParts.push("there is a flood risk this month");
  if (warnings.listed_unsuitable) reasonParts.push("this crop is listed as unsuitable here");
  return {
    is_suitable: score >= 0.60 && !warnings.listed_unsuitable,
    suitability_score: score,
    warnings,
    unsuitable_reason_bn: reasonParts.length > 0 ? `${reasonParts.join("; ")}.` : null,
    adaptive_strategy_bn: zone?.adaptive_strategy_bn ?? null,
  };
}

async function checkAndTriggerCommunityAlerts(
  scanLogId: string,
  stressType: string,
  lat: number,
  lng: number,
  zoneId: string,
  farmerId: string
): Promise<void> {
  try {
    const { data: farmer } = await supabase
      .from("farmers")
      .select("data_sharing_consent")
      .eq("id", farmerId)
      .maybeSingle();
    if (!farmer?.data_sharing_consent) return;
    const sevenDaysAgo = new Date(Date.now() - 7 * 86400000).toISOString();
    const similarScans = (await fetchNearbyScans(lat, lng, 5000, sevenDaysAgo))
      .filter((r) => r.stress_type === stressType)
      .slice(0, 10);
    if ((similarScans?.length ?? 0) < 5) return;
    const alertType = stressType.startsWith("Biotic") ? "disease_outbreak" : "pollution_spike";
    const { data: existing } = await supabase
      .from("community_alerts")
      .select("id")
      .eq("zone_id", zoneId)
      .eq("alert_type", alertType)
      .eq("is_active", true)
      .limit(1);
    if (existing?.length) return;
    await supabase.from("community_alerts").insert({
      zone_id: zoneId,
      alert_type: alertType,
      epicenter: `SRID=4326;POINT(${lng} ${lat})`,
      radius_meter: 5000,
      trigger_reason: `${(similarScans?.length ?? 0) + 1} scans with the same problem in 7 days`,
      trigger_scan_ids: [...(similarScans?.map(s => s.id) ?? []), scanLogId],
      case_count: (similarScans?.length ?? 0) + 1,
      alert_message_bn: stressType.startsWith("Biotic")
        ? `Warning: the same disease was found in ${(similarScans?.length ?? 0) + 1} fields nearby.`
        : "Warning: signs of industrial pollution in this area.",
      is_active: true,
    });
  } catch (err) {
    console.error("[CommunityAlert] Non-fatal error:", err);
  }
}

async function tryAutoVerification(
  scanLogId: string,
  farmerId: string,
  landId: string,
  lat: number,
  lng: number,
  diseaseId: string | null,
  pollutantId: string | null,
  stressType: string
): Promise<void> {
  try {
    // Disabled by default: it marked a scan "verified" because OTHER MODEL
    // OUTPUTS agreed with it, and verified scans then fed the community signal
    // (model confirming model). Verification must come from a person.
    if (process.env.ENABLE_AUTO_VERIFY !== "true") return;
    if (!landId) return;
    void stressType;
    if (!diseaseId && !pollutantId) return;
    const matchField = diseaseId ? "confirmed_disease_id" : "confirmed_pollutant_id";
    const matchValue = diseaseId ?? pollutantId;
    const confirmingScans = (await fetchNearbyScans(
      lat, lng, 5000, new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString()
    )).filter((r) =>
      r[matchField] === matchValue && r.land_id === landId && r.id !== scanLogId &&
      r.farmer_id !== farmerId && Number(r.ai_confidence ?? 0) >= 0.70
    ) as Array<{ ai_confidence?: number }>;

    if (!confirmingScans || confirmingScans.length < 2) return;
    const avgConfidence = confirmingScans.reduce((s, c) => s + (c.ai_confidence ?? 0), 0) / confirmingScans.length;
    if (avgConfidence >= 0.72) {
      await supabase
        .from("scan_logs")
        .update({
          verification_status: "verified",
          verified_at: new Date().toISOString(),
          verified_by_farmer_id: null,
          rag_trust_weight: Math.min(0.95, avgConfidence + 0.05),
        })
        .eq("id", scanLogId);
    }
  } catch (err) {
    console.error("[AutoVerify] Non-fatal:", err);
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// RETRY WITH EXPONENTIAL BACKOFF
// ══════════════════════════════════════════════════════════════════════════════
async function withRetry<T>(
  fn: () => Promise<T>,
  label: string,
  maxAttempts = 3,
  baseDelayMs = 1500
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastErr = err;
      const msg = getErrMessage(err).toLowerCase();
      const status = getErrStatus(err);
      const isRetryable =
        status === 429 || status === 503 || status === 504 ||
        msg.includes("overloaded") || msg.includes("high demand") ||
        msg.includes("temporarily") || msg.includes("rate") ||
        msg.includes("quota") || msg.includes("unavailable") ||
        msg.includes("timeout");
      if (!isRetryable || attempt === maxAttempts) throw err;
      const delay = baseDelayMs * Math.pow(2, attempt - 1);
      console.log(`           ↳ [${label}] retry ${attempt}/${maxAttempts - 1} in ${delay}ms`);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastErr;
}

// ══════════════════════════════════════════════════════════════════════════════
// ROBUST JSON EXTRACTOR
// ══════════════════════════════════════════════════════════════════════════════
function extractJSON(raw: string): unknown {
  let s = raw.replace(/```json\n?|```/g, "").trim();
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");

  if (start === -1) throw new Error("No JSON object found in model response");

  s = s.slice(start, end === -1 ? s.length : end + 1);

  try {
    return JSON.parse(s);
  } catch (err: unknown) {
    console.error("Failed to parse Gemini JSON output directly:", getErrMessage(err));
    console.log("Raw output was:", s.substring(0, 100) + "...");
    throw new Error("Invalid JSON from AI. The response might have been truncated.");
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// GEMINI SHARED CALLER
// ══════════════════════════════════════════════════════════════════════════════
async function callGemini(parts: object[], temperature = 0.1): Promise<{ text: string; tokensUsed: number; modelUsed: string }> {
  let lastError: unknown;

  for (const model of FALLBACK_MODELS) {
    try {
      const url = `${GEMINI_BASE}/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`;

      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(30_000), // Prevent hanging serverless functions
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: {
            temperature,
            maxOutputTokens: 4096,
            responseMimeType: "application/json",
          },
        }),
      });

      const data: unknown = await res.json().catch(() => ({}));
      const d = isRecord(data) ? data : {};
      const apiError = d.error;

      if (!res.ok || apiError) {
        console.warn(`Gemini API error with ${model} (HTTP ${res.status}):`, JSON.stringify(apiError ?? d));
        const message =
          isRecord(apiError) && typeof apiError.message === "string"
            ? apiError.message
            : `Gemini HTTP ${res.status}`;
        lastError = new Error(message);
        continue;
      }

      const candidates = d.candidates;
      const first = Array.isArray(candidates) ? candidates[0] : undefined;
      const content = isRecord(first) ? first.content : undefined;
      const partsArr = isRecord(content) ? content.parts : undefined;
      const firstPart = Array.isArray(partsArr) ? partsArr[0] : undefined;
      const text = isRecord(firstPart) && typeof firstPart.text === "string" ? firstPart.text : "";

      if (!text) {
        lastError = new Error(`Gemini empty content on ${model}`);
        continue;
      }
      // A truncated answer is unusable JSON - try the next model instead.
      if (isRecord(first) && first.finishReason === "MAX_TOKENS") {
        lastError = new Error(`Gemini output truncated (MAX_TOKENS) on ${model}`);
        continue;
      }

      const usage = d.usageMetadata;
      const promptTokens = isRecord(usage) && typeof usage.promptTokenCount === "number" ? usage.promptTokenCount : 0;
      const candidateTokens = isRecord(usage) && typeof usage.candidatesTokenCount === "number" ? usage.candidatesTokenCount : 0;
      return { text, tokensUsed: promptTokens + candidateTokens, modelUsed: model };
    } catch (err: unknown) {
      console.warn(`callGemini error with ${model}:`, getErrMessage(err));
      lastError = err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

// ══════════════════════════════════════════════════════════════════════════════
// STAGE A - VISION + GATEKEEPER
// ══════════════════════════════════════════════════════════════════════════════
async function runVision(imageBase64: string, scanContext: string): Promise<VisionResult> {
  const prompt = `You are AgroSentinel's agricultural vision AI for Bangladesh rice farmers.

FARM CONTEXT (from farmer's weekly survey - use as ground truth):
${scanContext || "No survey data available yet."}

TASK 1 - GATEKEEPER:
Is this a valid, close-up, in-focus photo of a crop plant (leaf, stem, or panicle)?
Reject (is_valid: false) if: blurry, too dark, not a plant, soil only, or non-agricultural.

TASK 2 - VISUAL OBSERVATION (only if valid):
Describe every visible symptom in precise agronomic detail. Cover:
- Lesion shape, size, color (center + margin separately)
- Distribution: which leaves affected (old/new/all), pattern (random/edge/tip/interveinal)
- Presence of: fungal bodies, water-soaking, chlorosis, necrosis, pest frass, tunneling, eggs
- Proportion of leaf area affected
- Environmental damage patterns (uniform bleaching, tip burn, edge scorch)
Do NOT diagnose - only describe what you see.

LANGUAGE: Write every text value in plain English. Keys ending in _bn are old field names; their values must still be English. If any context above is in Bengali, translate it. Never use Bengali script.
Return ONLY valid JSON (no markdown):
{
  "is_valid": true or false,
  "gatekeeper_reason": "short reason in plain English if rejected, null if valid",
  "detected_crop": "crop name in English",
  "visual_symptoms": "full symptom description in English"
}`;

  const { text, tokensUsed } = await callGemini([
    { text: prompt },
    { inlineData: { mimeType: detectMimeType(imageBase64), data: imageBase64 } },
  ]);
  return { ...(extractJSON(text) as VisionResult), _tokens_used: tokensUsed };
}
// Kept for backward compatibility in case other modules still import this symbol.
void runVision;

async function runVisionAndBiotic(
  imageBase64: string,
  context: {
    scanContext: string;
    weather: string;
    humidity: number;
    consecutiveWetDays: number;
    expectedCrop: string | null;
    zoneId: string;
    zoneClimate: string;
    abioticScore: number;
    neighborSprays: NeighborSprayLine[];
    ragCases: RagCase[];
  }
): Promise<VisionBioticResult> {
  const ragSection =
    context.ragCases.length > 0
      ? context.ragCases
          .map((r) => `- ${r.disease_id ?? "Unknown"} | trust:${r.trust_weight ?? 0} | ${r.diagnosis_summary ?? ""}`)
          .join("\n")
      : "- no verified nearby cases";
  const spraySection =
    context.neighborSprays.length > 0
      ? context.neighborSprays
          .map((s) => `- ${s.chemical ?? "Unknown"} (${s.chemical_name ?? ""}) @ ${s.distance_m ?? 0}m`)
          .join("\n")
      : "- none";
  const prompt = `You are AgroSentinel's agricultural vision + biotic AI for Bangladesh.
Return ONLY valid JSON.

FARM CONTEXT:
survey_context: ${context.scanContext || "No survey context"}
weather: ${context.weather}
humidity: ${context.humidity}
consecutive_wet_days: ${context.consecutiveWetDays}
expected_crop: ${context.expectedCrop ?? "unknown"}
zone_id: ${context.zoneId}
zone_climate: ${context.zoneClimate}
abiotic_score: ${context.abioticScore.toFixed(2)}
neighbor_sprays:
${spraySection}
rag_cases:
${ragSection}

━━ DIFFERENTIAL DIAGNOSIS GUIDE (CRITICAL) ━━━━━━━━━━━━━━━━━━━━
Use this to avoid common misidentification in Bangladesh rice:

SHEATH BLIGHT (Rhizoctonia solani):
  → Oval/irregular gray-white lesions on leaf SHEATH (not blade)
  → Lesions start near waterline, spread upward
  → Brown/dark margin around lesion center
  → Common in high humidity + waterlogged fields

STEM ROT (Sclerotium oryzae):
  → Dark brown/black lesion at stem BASE
  → Plant tillers may lodge/fall over
  → Black sclerotia (small round bodies) visible inside stem
  → Occurs in waterlogged/flooded fields

STEM BORER (Scirpophaga incertulas):
  → DEAD HEART: central tiller completely dead and dry
  → Visible borer hole/entry point on stem
  → Excrement/frass powder visible in stem
  → Can pull out infested tiller easily
  → Do NOT diagnose unless dead heart + entry hole visible

UFRA NEMATODE (Ditylenchus angustus):
  → Twisted, distorted leaf sheaths
  → Sterile panicles (chaffy/empty grains)
  → Yellowing and stunting of whole plant
  → NO discrete base lesions - systemic damage
  → Do NOT diagnose for localized stem/sheath lesions

BLAST (Magnaporthe oryzae):
  → Diamond/spindle shaped spots on LEAF BLADE
  → Gray center with brown margin
  → NOT on stem base or sheath

BACTERIAL LEAF BLIGHT (Xanthomonas):
  → Water-soaked margins on leaf edges
  → Yellow-white stripe along leaf margin
  → Kresek: sudden wilting of seedlings

BROWN SPOT (Bipolaris):
  → Circular brown spots with yellow halo
  → On leaf blade, not sheath/stem

POLLUTION BURN (Abiotic - NOT disease):
  → Uniform tip burn - ALL leaves affected, starting from tip
  → Edge scorch spreading from margin inward
  → No distinct lesion pattern
  → ALL plants in row affected uniformly

IMPORTANT RULES:
- Lesions at stem BASE near waterline = Sheath Blight or Stem Rot (NOT Stem Borer)
- Stem Borer requires dead heart symptom - do NOT diagnose without it
- Ufra requires systemic damage pattern - do NOT diagnose for localized lesions
- Describe EXACT location: stem base / leaf sheath / leaf blade / tip
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

TASK:
1) Gatekeeper: Accept any plant, crop, leaf, stem, panicle, seedling, foliage, or field canopy image. Reject ONLY if completely non-agricultural (e.g. human face, animal, vehicle, indoor room, pure black/empty screen).
2) If valid, extract visual symptoms with EXACT LOCATION (base/sheath/blade/tip).
3) Apply differential diagnosis guide above before concluding.
4) Output biotic diagnosis estimate (or None if pollution-like / weak evidence).

LANGUAGE: Write every text value in plain English. Keys ending in _bn are old field names; their values must still be English. If any context above is in Bengali, translate it. Never use Bengali script.
Output schema:
{
  "is_valid": true|false,
  "gatekeeper_reason": "plain English rejection reason or null",
  "detected_crop": "English crop name",
  "visual_symptoms": "Detailed symptom description in English",
  "biotic_score": 0.0-1.0,
  "disease_type": "Biotic"|"None",
  "stress_subtype": "Biotic_Fungal"|"Biotic_Pest"|"Biotic_Viral"|"Biotic_Bacterial"|"None",
  "confidence": 0.0-1.0,
  "disease_name_en": "or null",
  "disease_name_bn": "or null",
  "weather_supports_disease": true|false,
  "rag_match_count": number,
  "reasoning_bn": "2-3 plain English sentences",
  "remedy_bn": "remedy in plain English, or null",
  "suggested_disease_id": "kb_diseases.disease_id or null",
  "suggested_pollutant_id": null,
  "evidence_chain": [{"type":"visual|weather|rag","observation":"...","supports":"...","weight":0.0}],
  "counter_evidence": ["..."],
  "features": {
    "signs_present": true|false|null,
    "lesion_margin": "defined_with_halo"|"defined_no_halo"|"sharp_bleached"|"diffuse"|"none"|null,
    "tip_or_margin_burn": true|false|null,
    "interveinal_chlorosis": true|false|null,
    "multi_species_damage_visible": true|false|null,
    "image_quality": "good"|"poor"|null
  }
}
"features" records what is VISIBLE, independent of your diagnosis: signs = spores/mycelium/ooze/insects;
use null when you cannot tell from the image.`;
  const imagePart = { inlineData: { mimeType: detectMimeType(imageBase64), data: imageBase64 } };
  let tokens = 0;
  let lastErrors: string[] = [];

  // Attempt 1: normal. Attempt 2: repair prompt quoting the validation errors.
  for (let attempt = 1; attempt <= 2; attempt++) {
    const repair = attempt === 1 ? "" :
      `\n\nYour previous answer was rejected: ${lastErrors.join("; ")}. ` +
      `Return ONLY one JSON object exactly matching the schema. No prose, no markdown.`;
    const { text, tokensUsed, modelUsed } = await callGemini([{ text: prompt + repair }, imagePart]);
    tokens += tokensUsed;
    let parsed: unknown;
    try {
      parsed = extractJSON(text);
    } catch (err: unknown) {
      lastErrors = [getErrMessage(err)];
      continue;
    }
    const v = validateVisionBiotic(parsed);
    if (v.ok) {
      if (v.warnings.length) console.warn("[vision] validation warnings:", v.warnings);
      return { ...(v.value as unknown as VisionBioticResult), _tokens_used: tokens, _model_used: modelUsed };
    }
    lastErrors = v.errors;
  }
  throw new VisionOutputError(lastErrors, tokens);
}

class VisionOutputError extends Error {
  constructor(public errors: string[], public tokensUsed: number) {
    super(`Model output failed validation: ${errors.join("; ")}`);
    this.name = "VisionOutputError";
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// STAGE B - EMBEDDING (optional; keep behind ENABLE_RAG)
// ══════════════════════════════════════════════════════════════════════════════
async function getEmbedding(text: string): Promise<number[]> {
  // Use gemini-embedding-001 with 1024-dim output for pgvector compatibility
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${process.env.GEMINI_API_KEY}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "models/gemini-embedding-001",
      content: { parts: [{ text: text.slice(0, 2000) }] },
      outputDimensionality: 1024,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    console.error("Embedding error with gemini-embedding-001:", JSON.stringify(data, null, 2));
    throw new Error(data.error?.message ?? JSON.stringify(data));
  }
  return data.embedding.values as number[];
}

// ══════════════════════════════════════════════════════════════════════════════
// 7-DAY CUMULATIVE PLUME EXPOSURE
//
// Gaussian plume (Pasquill-Gifford stability, Briggs 1973 rural σ) summed over
// the 168 hours BEFORE the scan. Forecast hours are excluded. Output is a
// relative exposure index (emission rates are unknown), not a concentration.
// Model + tests: lib/scoring/plume.ts, __tests__/unit/lib/scoring/plume.test.ts
// Ablation: PLUME_MODEL=legacy uses the old cone heuristic (fixed to dose).
// ══════════════════════════════════════════════════════════════════════════════

interface HotspotRow {
  id: string;
  factory_name_bn: string;
  factory_name?: string | null; // English display name (not unique, so not used as a model key)
  location: unknown;    // PostGIS geography - we get lat/lng from DB separately
  factory_lat: number; // fetched via ST_Y(location)
  factory_lng: number; // fetched via ST_X(location)
  max_plume_km: number;
  plume_cone_deg: number;
  primary_pollutant_id: string;
  active_months: number[];
  is_currently_active: boolean;
}

interface PlumeExposureResult {
  exposureHours: number;   // past hours (≤168) with non-negligible contribution
  plumeScore: number;      // 0.0-0.50 (= 0.5 × exposureIndex), kept for downstream thresholds
  exposureIndex: number;   // relative exposure index in [0, 1)
  dominantFactory: string; // English name of the factory with the highest dose (display only)
  dominantPollutantId: string | null;
  perFactoryHours: Record<string, number>; // for audit log
  perFactoryDose: Record<string, number>;
  hoursUsed: number;       // past hours of met data actually available
  assumedNeutralStability: boolean;
  model: "gaussian_pg" | "legacy_cone";
}

// kb_zones has only a Bengali adaptive strategy; the app's output is English, so it is left out.
function englishOrNull(text: unknown): string | null {
  return typeof text === "string" && text && !/[\u0980-\u09FF]/.test(text) ? text : null;
}

async function computeCumulativePlumeExposure(
  farmLat: number,
  farmLng: number,
  hotspots: HotspotRow[],
  scanId: string,
  cachedWeatherData?: WeatherCache | null,   // weather_details.weather_data - avoids redundant HTTP call
  scanTime: Date = new Date()
): Promise<PlumeExposureResult> {
  // Physics lives in lib/scoring/plume.ts (pure + unit-tested). This adapter only
  // gathers hourly met data and maps DB rows to model inputs.
  const toResult = (e: PlumeExposure): PlumeExposureResult => ({
    exposureHours: e.exposureHours,
    plumeScore: e.plumeScore,
    exposureIndex: e.exposureIndex,
    // The model keys sources by factory_name_bn (unique); show the English name.
    dominantFactory: hotspots?.find((h) => h.factory_name_bn === e.dominantSource)?.factory_name || e.dominantSource,
    dominantPollutantId: e.dominantPollutantId,
    perFactoryHours: e.perSourceHours,
    perFactoryDose: e.perSourceDose,
    hoursUsed: e.hoursUsed,
    assumedNeutralStability: e.assumedNeutralStability,
    model: e.model,
  });

  if (!hotspots || hotspots.length === 0) return toResult(emptyExposure());

  // ── Hourly met: reuse weather_details cache if fresh AND it carries timestamps
  // (timestamps are required to exclude forecast hours).
  let met: HourlyMet | null = null;
  const cachedHourly = cachedWeatherData?.hourly;
  const cachedComputedAt = cachedWeatherData?.computed?.computed_at;
  const cacheAgeHours = cachedComputedAt
    ? (Date.now() - new Date(cachedComputedAt).getTime()) / 3_600_000
    : Infinity;

  if ((cachedHourly?.time?.length ?? 0) >= 100 && cachedHourly?.wind_direction_10m && cacheAgeHours < 2) {
    met = {
      time: cachedHourly.time ?? [],
      windDirDeg: cachedHourly.wind_direction_10m ?? [],
      windSpeedKmh: cachedHourly.wind_speed_10m ?? [],
      cloudCoverPct: cachedHourly.cloud_cover,
      shortwaveWm2: cachedHourly.shortwave_radiation,
    };
    log(scanId, "-", `Hourly met: ${met.time.length}h from DB cache (age: ${cacheAgeHours.toFixed(1)}h)`);
  } else {
    const url =
      `https://api.open-meteo.com/v1/forecast` +
      `?latitude=${farmLat.toFixed(4)}&longitude=${farmLng.toFixed(4)}` +
      `&hourly=wind_direction_10m,wind_speed_10m,cloud_cover,shortwave_radiation` +
      `&past_days=8&forecast_days=1&timezone=Asia%2FDhaka`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
      const data = await res.json();
      met = {
        time: data?.hourly?.time ?? [],
        windDirDeg: data?.hourly?.wind_direction_10m ?? [],
        windSpeedKmh: data?.hourly?.wind_speed_10m ?? [],
        cloudCoverPct: data?.hourly?.cloud_cover,
        shortwaveWm2: data?.hourly?.shortwave_radiation,
      };
      log(scanId, "-", `Open-Meteo: ${met.time.length}h fetched`);
    } catch (err: unknown) {
      logError(scanId, "Open-Meteo fetch (non-fatal - plume unavailable)", err);
      return toResult(emptyExposure());
    }
  }

  const sources = hotspots.map((h) => ({
    id: h.id,
    name: h.factory_name_bn,
    lat: h.factory_lat,
    lng: h.factory_lng,
    maxPlumeKm: h.max_plume_km,
    pollutantId: h.primary_pollutant_id ?? null,
    isActive: h.is_currently_active,
    activeMonths: h.active_months,
    coneDeg: h.plume_cone_deg,
  }));

  const opts = { scanTime, utcOffsetMinutes: 360 };
  const exposure = process.env.PLUME_MODEL === "legacy"
    ? computeLegacyConeExposure(farmLat, farmLng, sources, met, opts)
    : computePlumeExposure(farmLat, farmLng, sources, met, opts);

  log(scanId, "-", `Plume [${exposure.model}]: index=${exposure.exposureIndex.toFixed(3)}, score=${exposure.plumeScore.toFixed(3)}, hours=${exposure.exposureHours}/${exposure.hoursUsed}`, {
    dominant: exposure.dominantSource,
    perSourceHours: exposure.perSourceHours,
    assumedNeutralStability: exposure.assumedNeutralStability,
  });

  return toResult(exposure);
}

// ══════════════════════════════════════════════════════════════════════════════
// STAGE C - BIOTIC MODULE
// ══════════════════════════════════════════════════════════════════════════════
async function runBioticModule(
  visionData: VisionResult,
  dbContext: {
    abioticScore: string;
    weather: string;
    humidity: number;
    consecutiveWetDays: number;
    expectedCrop: string | null;
    zoneId: string;
    zoneClimate: string;
    heavyMetal: AnyRecord | null;
    survey: AnyRecord | null;
    neighborSprays: NeighborSprayLine[];
  },
  ragCases: RagCase[]
): Promise<AnyRecord> {
  const ragSection =
    ragCases.length > 0
      ? ragCases.map((r) =>
        `  • ${r.disease_id ?? "Unknown"} | trust:${r.trust_weight} | ${r.diagnosis_summary}`
      ).join("\n")
      : "  (no verified local cases within 5km)";

  const neighborSprayLines =
    dbContext.neighborSprays.length > 0
      ? dbContext.neighborSprays.map((s) =>
        `  • ${s.chemical} (${s.chemical_name}) @ ${s.distance_m}m - expires in ${s.hours_remaining}h`
      ).join("\n")
      : "  None active";

  const prompt = `You are AgroSentinel's Biotic Disease AI for Bangladesh rice farmers.
PRIMARY MISSION: identify BIOTIC disease if present, otherwise return None.

━━ VISUAL EVIDENCE ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Detected crop : ${visionData.detected_crop}
Symptoms      : ${visionData.visual_symptoms}

━━ REGION & CURRENT WEATHER ━━━━━━━━━━━━━━━━━━━━━━━━
Zone ID              : ${dbContext.zoneId}
Zone Climate Profile : ${dbContext.zoneClimate}
Weather now          : ${dbContext.weather}
Humidity             : ${dbContext.humidity}%
Consecutive wet days : ${dbContext.consecutiveWetDays}
Expected crop (DB)   : ${dbContext.expectedCrop}
━━ WEEKLY SURVEY (farmer ground truth) ━━━━━━━━━━━━━━
Soil pH status   : ${dbContext.survey?.ph ?? "unknown"}
Water colour     : ${dbContext.survey?.water ?? "clear"}
Smoke exposure   : ${dbContext.survey?.smoke ? "YES - farmer reported factory smoke this week" : "No"}
Canal pollution  : ${dbContext.survey?.canal ? "YES - contaminated canal water this week" : "No"}
Pest pressure    : ${dbContext.survey?.pest ?? "low"}
Neighbor problem : ${dbContext.survey?.neighbor ? "YES - neighbors report same issue (epidemic or pollution)" : "No"}

━━ NEIGHBOUR SPRAY EVENTS (within 1km) ━━━━━━━━━━━━━
${neighborSprayLines}

━━ POLLUTION CONTEXT (for reference only) ━━━━━━━━━━
Abiotic score     : ${dbContext.abioticScore} / 1.00
NOTE: The abiotic classification is handled separately by code.
      Your job is to identify the BIOTIC disease if present.
      Focus on visual symptoms, weather, and RAG cases.
      If symptoms look like pollution burn (uniform bleaching,
      tip scorch, edge necrosis) rather than biological disease,
      return score: 0.0 to indicate no biotic disease detected.

━━ RAG: VERIFIED LOCAL CASES (5km radius) ━━━━━━━━━━
${ragSection}

━━ DECISION RULES (apply in order) ━━━━━━━━━━━━━━━━━
1. Use visual symptoms first.
2. Humidity + wet days supports fungal disease probability.
3. Use RAG match evidence to improve certainty.
4. If evidence is weak or pollution-like, return disease_type "None" and low score.

LANGUAGE: Write every text value in plain English. Keys ending in _bn are old field names; their values must still be English. If any context above is in Bengali, translate it. Never use Bengali script.
Return ONLY valid JSON (no markdown):
{
  "biotic_score": 0.0 to 1.0,
  "disease_type": "Biotic" or "None",
  "stress_subtype": "Biotic_Fungal"|"Biotic_Pest"|"Biotic_Viral"|"Biotic_Bacterial"|"None",
  "confidence": 0.0 to 1.0,
  "disease_name_en": "disease name or null",
  "disease_name_bn": "disease name in English, or null",
  "weather_supports_disease": true or false,
  "rag_match_count": number,
  "reasoning_bn": "2-3 plain English sentences about the biotic finding",
  "remedy_bn": "specific remedy if biotic found, else null",
  "suggested_disease_id": "kb_diseases.disease_id or null",
  "suggested_pollutant_id": null
}`;

  const { text, tokensUsed } = await callGemini([{ text: prompt }], 0.1);
  const parsed = extractJSON(text) as AnyRecord;
  parsed._tokens_used = tokensUsed;
  return parsed;
}
// Kept for backward compatibility in case other modules still import this symbol.
void runBioticModule;

// ══════════════════════════════════════════════════════════════════════════════
// STRESS TYPE RESOLVER
// ══════════════════════════════════════════════════════════════════════════════
function resolveStressType(
  finalVerdict: FinalVerdict,
  plumeScore: number,
  waterColor: string | null | undefined
): StressType | null {
  // Undetermined results are stored as NULL, not as a disease. Saving them as
  // Biotic_Fungal inflated community outbreak counts and RAG evidence.
  if (finalVerdict.disease_type === "Unknown" || finalVerdict.primary_cause === "unknown") return null;

  const VALID: StressType[] = [
    "Biotic_Fungal", "Biotic_Pest", "Biotic_Viral", "Biotic_Bacterial",
    "Abiotic_Pollution", "Abiotic_Nutrient", "Abiotic_Water", "Abiotic_Weather",
  ];

  const modelSubtype = finalVerdict.stress_subtype as StressType;
  if (VALID.includes(modelSubtype)) return modelSubtype;

  if (finalVerdict.disease_type === "Abiotic") {
    if (plumeScore > 0 || finalVerdict.suggested_pollutant_id) return "Abiotic_Pollution";
    if (waterColor && waterColor !== "clear") return "Abiotic_Water";
    return "Abiotic_Nutrient";
  }

  const dx = (finalVerdict.final_diagnosis ?? "").toLowerCase();
  if (dx.includes("blast") || dx.includes("blight") || dx.includes("fungal") ||
    dx.includes("sheath") || dx.includes("rot") || dx.includes("mold") ||
    dx.includes("rust") || dx.includes("smut") || dx.includes("brown spot"))
    return "Biotic_Fungal";
  if (dx.includes("hopper") || dx.includes("borer") || dx.includes("pest") ||
    dx.includes("insect") || dx.includes("mite") || dx.includes("aphid") ||
    dx.includes("midge") || dx.includes("rat") || dx.includes("thrip"))
    return "Biotic_Pest";
  if (dx.includes("tungro") || dx.includes("virus") || dx.includes("viral") ||
    dx.includes("grassy") || dx.includes("dwarf") || dx.includes("ragged"))
    return "Biotic_Viral";
  if (dx.includes("bacterial") || dx.includes("bacteria") ||
    dx.includes("leaf scald") || dx.includes("foot rot") || dx.includes("sheath brown"))
    return "Biotic_Bacterial";

  // Biotic but subtype unknown → leave unclassified rather than guess "fungal".
  return null;
}

// ══════════════════════════════════════════════════════════════════════════════
// DIRECT scan_logs INSERT
// Maps every column from the schema - no RPC, no enum coercion bugs
// ══════════════════════════════════════════════════════════════════════════════
async function saveScanLog(params: {
  farmerId: string;
  landId: string;
  cropId: string | null;
  lat: number;
  lng: number;
  imageUrl: string;
  visionOutput: object;
  questionnaireAnswers: object;
  environmentalContext: object;
  stressType: StressType | null;
  diseaseId: string | null;
  pollutantId: string | null;
  aiConfidence: number;
  aiModel: string;
  ragCasesUsed: number;
  tokensUsed?: number;
  symptomVector: number[] | null;
  finalVerdict: FinalVerdict;
  bioticScore: number;
  abioticScore: number;
  heavyMetalScore: number;
  secondaryCause: string | null;
  compoundStress: boolean;
  overridesApplied: string[];
  reasoningChain: string[];
  evidenceSummary: ArbiterResult["evidence_summary"] | null;
  contradictionsResolved: ArbiterResult["contradictions_resolved"] | null;
}): Promise<{ error: unknown; scanLogId: string | null }> {
  const {
    farmerId, landId, cropId, lat, lng, imageUrl,
    visionOutput, questionnaireAnswers, environmentalContext,
    stressType, diseaseId, pollutantId, aiConfidence, aiModel,
    tokensUsed, symptomVector, bioticScore, abioticScore, heavyMetalScore,
    secondaryCause, compoundStress, overridesApplied,
    reasoningChain, evidenceSummary, contradictionsResolved,
  } = params;

  void params.ragCasesUsed;
  void params.finalVerdict;

  const verificationStatus: VerificationStatus = "unverified";
  // NOTE: rag_trust_weight is OMITTED - the column has a DB DEFAULT constraint.
  // Inserting a value causes "cannot insert a non-DEFAULT value" error.
  // The DB computes it automatically. Do not add it back here.
  //
  // NOTE: use_for_epidemic_alert is also omitted. Some schemas make it GENERATED ALWAYS
  // (or enforced by triggers). Inserting a value can fail with:
  // "cannot insert a non-DEFAULT value into column use_for_epidemic_alert".
  const validDiseases = [
    "biotic_blast",
    "biotic_bacterial_blight",
    "biotic_sheath_blight",
    "biotic_tungro_virus",
    "abiotic_so2_injury",
    "abiotic_zinc_deficiency",
    "abiotic_ozone_damage",
    "abiotic_iron_toxicity",
    "abiotic_salinity_stress",
  ];
  let normalizedDiseaseId: string | null = null;
  if (diseaseId) {
    if (validDiseases.includes(diseaseId)) {
      normalizedDiseaseId = diseaseId;
    } else {
      const lower = diseaseId.toLowerCase();
      if (lower.includes("bacterial") || lower.includes("blight")) normalizedDiseaseId = "biotic_bacterial_blight";
      else if (lower.includes("blast")) normalizedDiseaseId = "biotic_blast";
      else if (lower.includes("sheath")) normalizedDiseaseId = "biotic_sheath_blight";
      else if (lower.includes("tungro")) normalizedDiseaseId = "biotic_tungro_virus";
    }
  }

  const { data, error } = await supabase
    .from("scan_logs")
    .insert({
      farmer_id: farmerId,
      land_id: landId,
      crop_id: cropId,
      growth_stage_days: null,
      scan_location: `SRID=4326;POINT(${lng} ${lat})`,
      grid_cell_id: null,
      image_url: imageUrl,
      vision_output: visionOutput,
      questionnaire_answers: questionnaireAnswers,
      environmental_context: {
        ...environmentalContext,
        detection_scores: {
          biotic: { pct: Math.round(bioticScore * 100) },
          abiotic: { pct: Math.round(abioticScore * 100) },
          heavy_metal: { pct: Math.round(heavyMetalScore * 100) },
        },
      },
      stress_type: stressType,
      confirmed_disease_id: normalizedDiseaseId,
      confirmed_pollutant_id: pollutantId,
      remedy_id: null,
      ai_confidence: aiConfidence,
      ai_model_used: aiModel,
      tokens_used: tokensUsed ?? 0,
      verification_status: verificationStatus,
      verified_by_farmer_id: null,
      verified_at: null,
      embedding: symptomVector ?? null,
      biotic_score: bioticScore,
      abiotic_score: abioticScore,
      heavy_metal_score: heavyMetalScore,
      secondary_cause: secondaryCause,
      compound_stress: compoundStress,
      overrides_applied: overridesApplied,
      reasoning_chain: reasoningChain,
      evidence_summary: evidenceSummary,
      contradictions_resolved: contradictionsResolved,
    })
    .select("id")
    .single();

  return { error, scanLogId: data?.id ?? null };
}

// ══════════════════════════════════════════════════════════════════════════════
// MAIN HANDLER
// ══════════════════════════════════════════════════════════════════════════════
// Hosting limit for this route (seconds). A slow model fallback can take 30 s per attempt; the
// default host limit would cut the scan mid-way. Needs a plan that allows 60 s (Vercel Pro, or Hobby with fluid compute).
export const maxDuration = 60;

export async function POST(req: Request) {
  const scanId = `SCN-${Date.now().toString(36).toUpperCase()}`;
  const T: Record<string, number> = {};

  try {
    const { imageBase64, farmerId, landId, lat, lng } = await req.json();
    const authHeader = req.headers.get("authorization");
    const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
    if (!bearerToken) {
      return NextResponse.json(
        { success: false, message: "Not signed in. Please log in again." },
        { status: 401 }
      );
    }
    const authClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { global: { headers: { Authorization: `Bearer ${bearerToken}` } } }
    );
    const { data: authData, error: authError } = await authClient.auth.getUser();
    if (authError || !authData?.user) {
      return NextResponse.json(
        { success: false, message: "Not signed in. Please log in again." },
        { status: 401 }
      );
    }
    if (authData.user.id !== farmerId) {
      return NextResponse.json(
        { success: false, message: "You cannot scan for this farmer." },
        { status: 403 }
      );
    }

    console.log(`\n${"═".repeat(60)}`);
    log(scanId, "-", "NEW SCAN REQUEST");
    log(scanId, "-", `farmer: ${farmerId}`);
    log(scanId, "-", `land: ${landId}  |  GPS: ${lat}, ${lng}`);
    log(scanId, "-", `image: ~${Math.round((imageBase64?.length ?? 0) * 0.75 / 1024)} KB`);
    log(scanId, "-", `model: ${GEMINI_MODEL}`);

    if (!imageBase64 || !farmerId || !landId || lat == null || lng == null) {
      return NextResponse.json(
        { success: false, message: "imageBase64, farmerId, landId, lat and lng are all required." },
        { status: 400 }
      );
    }

    // ── STEP 0: Payload Size Validation (Serverless safety) ───────────────
    // Vercel has a strict 4.5MB limit for serverless function payloads.
    // If the base64 string is too large, reject it before processing.
    const imageSizeKB = Math.round((imageBase64.length * 0.75) / 1024);
    if (imageSizeKB > 4500) {
      log(scanId, "-", `Image too large: ${imageSizeKB} KB`);
      return NextResponse.json(
        { success: false, message: `The photo is too large (${(imageSizeKB / 1024).toFixed(1)} MB). Please use a photo under 4 MB.` },
        { status: 413 } // Payload Too Large
      );
    }

    // ── STEP 1: Upload image ───────────────────────────────────────────────
    log(scanId, "-", "Uploading image...");
    T.upload = Date.now();

    const mimeType = detectMimeType(imageBase64);
    const ext = mimeType === "image/png"
      ? "png"
      : mimeType === "image/heic"
        ? "heic"
        : mimeType === "image/gif"
          ? "gif"
          : "jpg";

    const imagePath = `scans/${farmerId}/${scanId}.${ext}`;
    const { error: uploadError } = await supabase.storage
      .from("scan-images")
      .upload(imagePath, Buffer.from(imageBase64, "base64"), {
        contentType: mimeType, cacheControl: "3600", upsert: false,
      });

    if (uploadError) {
      logError(scanId, "Storage Upload", uploadError);
      return NextResponse.json(
        { success: false, message: "The photo could not be uploaded." },
        { status: 500 }
      );
    }

    const { data: urlData } = supabase.storage.from("scan-images").getPublicUrl(imagePath);
    const imageUrl = urlData.publicUrl;
    log(scanId, "-", `Image uploaded (${Date.now() - T.upload}ms)`);

    // ── STEP 2: Parallel DB + Open-Meteo fetch ─────────────────────────────
    // DB fetch and 7-day wind data fetch run simultaneously
    log(scanId, "-", "Fetching DB context + hotspots (parallel)...");
    T.db = Date.now();

    const [
      weatherRes,
      profileRes,
      landRes,
      farmerRes,
      communitySprayRes,
      sprayEventsRes,
      hotspotsRes,
      heavyMetalRes,
      waterPollutionRes,
      satelliteWaterRes,
      kbCropsRes,
    ] = await Promise.all([
      supabase.from("weather_details")
        .select("weather_data")
        .eq("farmer_id", farmerId)
        .maybeSingle(),
      supabase.from("farm_profiles")
        .select(`
            soil_ph, soil_texture, water_color, water_risk, water_source,
            smoke_exposure, canal_contamination, neighbor_problem,
            arsenic_risk, iron_risk, fish_kill,
            pest_level, scan_context
          `)
        .eq("farmer_id", farmerId).eq("land_id", landId)
        .maybeSingle(),
      supabase.from("farmer_lands")
        .select("crop_id, zone_id, land_name")
        .eq("land_id", landId)
        .maybeSingle(),
      supabase.from("farmers")
        .select("zone_id, kb_zones(climate_profile)")
        .eq("id", farmerId)
        .maybeSingle(),
      supabase.rpc("get_community_spray_risk_for_lands", {
        p_farmer_id: farmerId, p_radius_km: 1.0,
      }),
      // Optional additional evidence; does not block scan if table/RLS is missing.
      supabase
        .from("spray_events")
        .select("chemical_type, chemical_name, expires_at, harm_radius_m, land_id")
        .eq("is_active", true)
        .limit(50),
      // Fetch all active hotspots with extracted lat/lng coordinates
      // ST_Y = latitude, ST_X = longitude from PostGIS geography point
      supabase.from("industrial_hotspots")
        .select(`
            id, factory_name_bn, factory_name, max_plume_km, plume_cone_deg,
            primary_pollutant_id, active_months, is_currently_active
          `)
        .eq("is_currently_active", true),
      // Latest INDEPENDENT heavy metal evidence for this land.
      // Only verified (lab / agronomist-confirmed) reports count. Rows this
      // pipeline writes itself (reported_via "satellite", sync_strategy_engine,
      // heavyMetalActions Layer 7 blends) are model output, not evidence;
      // reading them back created a self-reinforcing loop that locked land
      // into "pollution" after ~3 scans.
      supabase.from("heavy_metal_reports")
        .select("metal_type, confidence_score, severity, source_factory_id")
        .eq("land_id", landId)
        .eq("verified", true)
        .order("reported_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("water_pollution_events")
        .select("event_id, pollution_type, severity, is_active, hotspot_id, water_source_id")
        .eq("is_active", true),
      supabase
        .from("satellite_water_data")
        .select("suspected_pollution, water_quality_index, turbidity")
        .eq("grid_cell_id", gridCellId(lat, lng))
        .gte("recorded_at", new Date(Date.now() - 30 * 86400000).toISOString())
        .order("recorded_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      // For deterministic land suitability checks
      supabase
        .from("kb_crops")
        .select("crop_id, planting_months, suitable_zones, soil_pref, flood_tolerant, salinity_tolerant"),
    ]);

    log(scanId, "-", `DB fetch done (${Date.now() - T.db}ms)`, {
      weather: !!weatherRes.data,
      profile: !!profileRes.data,
      land: !!landRes.data,
      sprays: communitySprayRes.data?.length ?? 0,
      spray_events: sprayEventsRes.data?.length ?? 0,
      hotspots: hotspotsRes.data?.length ?? 0,
      metals: !!heavyMetalRes?.data,
      waterEvents: waterPollutionRes.data?.length ?? 0,
      satellite: !!satelliteWaterRes.data,
      kb_crops: kbCropsRes.data?.length ?? 0,
    });

    // ── STEP 3: Fetch hotspot coordinates ─────────────────────────────────
    // We MUST use the get_hotspot_coordinates RPC to get exact ST_X/ST_Y from PostGIS.
    // Mathematical reconstruction from distance/bearing causes floating point drift.
    T.plume = Date.now();
    let enrichedHotspots: HotspotRow[] = [];

    try {
      const hotspotCoordsResult = await supabase.rpc("get_hotspot_coordinates").throwOnError();
      if (hotspotCoordsResult.data) {
        // Attach the English display name (the RPC returns only factory_name_bn).
        const englishName = new Map(
          ((hotspotsRes.data ?? []) as { id: string; factory_name?: string | null }[]).map((h) => [h.id, h.factory_name ?? null]),
        );
        enrichedHotspots = (hotspotCoordsResult.data as HotspotRow[]).map((h) => ({ ...h, factory_name: englishName.get(h.id) ?? null }));
        log(scanId, "-", `Exact factory coordinates fetched via PostGIS: ${enrichedHotspots.length} hotspots`);
      }
    } catch (err: unknown) {
      logError(scanId, "get_hotspot_coordinates RPC missing or failed (Run SQL to create it)", err);
      // We do NOT fall back to mathematical reconstruction (Option C) as it introduces circular error propagation.
    }

    const weatherData = weatherRes.data?.weather_data ?? null;
    const weather = weatherData?.current ?? null;
    const windFromDeg = weather?.wind_direction_10m ?? 180;
    const windSpeedKmh = weather?.wind_speed_10m ?? 0;
    const humidity = weather?.relative_humidity_2m ?? 0;
    // consecutive_wet_days is computed server-side in weather.ts and stored under .computed
    const consecutiveWetDays = weatherData?.computed?.consecutive_wet_days ?? 0;
    const weatherStr = weather
      ? `T:${weather.temperature_2m}°C H:${humidity}% Wind:${windFromDeg}°@${windSpeedKmh}km/h Rain:${weather.precipitation}mm`
      : "no weather data";

    // ── STEP 4: Compute 7-day cumulative plume exposure ───────────────────
    log(scanId, "-", `Computing 7-day cumulative plume (${enrichedHotspots.length} factories)...`);

    const plumeExposure = await computeCumulativePlumeExposure(
      lat, lng, enrichedHotspots, scanId,
      weatherRes.data?.weather_data  // reuse cache - avoids redundant Open-Meteo HTTP call
    );

    // ==========================================
    // 🚀 DEMO HACK: Force Plume Score for Presentation
    // ==========================================
    const profile = profileRes.data;
    // if (profile?.smoke_exposure === true) {
    //   plumeExposure.plumeScore = 0.45; // Force high plume score for demo
    //   log(scanId, "-", `DEMO OVERRIDE: Forced plume score to 0.45 (smoke_exposure=true)`);
    // }

    log(scanId, "-", `Plume exposure done (${Date.now() - T.plume}ms)`, {
      exposureHours: plumeExposure.exposureHours,
      plumeScore: plumeExposure.plumeScore,
      dominant: plumeExposure.dominantFactory,
      pollutant: plumeExposure.dominantPollutantId ?? null,
    });

    // ── STEP 5: Build abiotic score with new weights ───────────────────────
    const cropId = landRes.data?.crop_id ?? null;
    const zoneId = landRes.data?.zone_id ?? farmerRes.data?.zone_id ?? "unknown";

    const [zoneRes] = await Promise.all([
      supabase.from("kb_zones").select("*").eq("zone_id", zoneId).maybeSingle(),
    ]);
    const zoneData = (zoneRes.data ?? null) as AnyRecord | null;
    const currentMonth = new Date().getMonth() + 1;

    const kbCrops = (kbCropsRes.data ?? []) as AnyRecord[];
    const cropRow = cropId ? (kbCrops.find((c) => c.crop_id === cropId) ?? null) : null;

    const landSuitability = checkLandSuitability(
      cropRow,
      zoneData,
      profile as AnyRecord | null,
      currentMonth
    );

    // Extract climate profile from the joined kb_zones table (Supabase returns joined tables as objects/arrays)
    let zoneClimate = "Unknown climate";
    if (farmerRes.data?.kb_zones && !Array.isArray(farmerRes.data.kb_zones)) {
      const kbZones = farmerRes.data.kb_zones as unknown;
      if (isRecord(kbZones) && typeof kbZones.climate_profile === "string") {
        zoneClimate = kbZones.climate_profile;
      }
    }

    const neighborSprays = ((communitySprayRes.data ?? []) as AnyRecord[]).map((s) => ({
      chemical: typeof s.chemical_type === "string" ? s.chemical_type : "Unknown",
      chemical_name: typeof s.chemical_name === "string" ? s.chemical_name : "",
      distance_m: Math.round(typeof s.distance_m === "number" ? s.distance_m : 0),
      hours_remaining: Math.round(typeof s.hours_remaining === "number" ? s.hours_remaining : 0),
      nearest_own_land: typeof s.nearest_own_land === "string" ? s.nearest_own_land : "",
    }));

    // ── NEW WEIGHT TABLE ────────────────────────────────────────────────────
    // Heavy Metal Toxicity    | 0.40    | Strong empirical correlate for chlorosis/stunting
    // Cumulative plume (7d)   | 0-0.50  | Gaussian plume dose model (objective)
    // Canal contamination     | 0.15    | Direct waterborne toxicity vector
    // Neighbor sprays active  | 0.10    | Drift distance < 1km (high probability)
    // Survey: canal           | 0.08    | Farmer observation (moderate reliability)
    // Survey: smoke           | 0.08    | Farmer observation (moderate reliability)
    // Survey: water risk      | 0.07    | Farmer observation 
    // Survey: neighbor problem| 0.05    | Epidemic vs Abiotic cluster indicator
    // Total max               | ~1.0+   | Capped at 1.0

    // Metal evidence is scored ONLY in the heavy-metal module (scoreHeavyMetal);
    // adding it here too counted the same report twice.
    const canalSignal = profile?.canal_contamination ? 0.15 : 0.00;
    const spraySignal = neighborSprays.length > 0 ? 0.10 : 0.00;
    const smokeSignal = profile?.smoke_exposure ? 0.08 : 0.00;
    const waterSignal = profile?.water_risk === "Chemical" || 
                      profile?.water_risk === "Contaminated" ? 0.07 : 0.00;
    const neighborSignal = profile?.neighbor_problem ? 0.05 : 0.00;
    const satelliteSignal = satelliteWaterRes?.data?.suspected_pollution === true ? 0.06 : 0.00;
    // Water events count only when linked to a factory whose plume reach
    // covers this farm (events have no coordinates of their own).
    const nearbyHotspotIds = new Set(
      enrichedHotspots
        .filter((h) => distanceKm(lat, lng, h.factory_lat, h.factory_lng) <= (h.max_plume_km ?? 5))
        .map((h) => h.id)
    );
    const localWaterEvents = ((waterPollutionRes?.data ?? []) as AnyRecord[])
      .filter((e) => typeof e.hotspot_id === "string" && nearbyHotspotIds.has(e.hotspot_id));
    const waterEventSignal = localWaterEvents.length > 0 ? 0.15 : 0.00;
    // NOTE: the former 30-day "pattern bonus" counted this pipeline's own past
    // Abiotic verdicts as new evidence (self-reinforcing) and was removed.

    const abioticScore = Math.min(1.0,
      plumeExposure.plumeScore + // 0-0.50 dynamic, science-based
      canalSignal +           // 0.15
      spraySignal +           // 0.10
      smokeSignal +           // 0.08
      waterSignal +           // 0.07
      neighborSignal +        // 0.05
      satelliteSignal +
      waterEventSignal
    );

    log(scanId, "-", `Abiotic score: ${abioticScore.toFixed(2)}`, {
      plumeScore: plumeExposure.plumeScore,
      canalSignal, spraySignal, smokeSignal, waterSignal, neighborSignal,
      satelliteSignal, waterEventSignal,
    });

    // ── STEP 6: Weekly survey gate ─────────────────────────────────────────
    const skipSurveyGate = process.env.SKIP_SURVEY_GATE === "true";
    log(scanId, "-", `Survey gate skip:${skipSurveyGate} contextReady:${!!profile?.scan_context}`);

    if (!skipSurveyGate && !profile?.scan_context) {
      const now = new Date();
      const dow = now.getUTCDay() || 7;
      const thu = new Date(now);
      thu.setUTCDate(now.getUTCDate() + 4 - dow);
      const yearStart = new Date(Date.UTC(thu.getUTCFullYear(), 0, 1));
      const thisWeek = Math.ceil((((thu.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
      const thisYear = thu.getUTCFullYear();

      const { data: surveyDone } = await supabase
        .from("surveys").select("id")
        .eq("farmer_id", farmerId).eq("land_id", landId)
        .eq("week_number", thisWeek).eq("year", thisYear)
        .maybeSingle();

      if (!surveyDone) {
        log(scanId, "-", `Survey gate BLOCKED - week ${thisWeek}/${thisYear}`);
        return NextResponse.json({
          success: false, blocked: true,
          message: "Please answer this week's survey for the plot first. The scan needs it to understand the conditions.",
        }, { status: 403 });
      }
      log(scanId, "-", "Survey gate passed");
    }

    // ── STEP 7: Deterministic experts first (for early-exit) ───────────────
    let finalVerdict: FinalVerdict;
    let isCached = false;
    let bioticScoreForLog = 0;
    let bioticTokensUsed = 0;
    const abioticResult = buildAbioticResult(
      abioticScore,
      plumeExposure,
      (profile ?? null) as AnyRecord | null,
      (localWaterEvents[0] ?? null) as AnyRecord | null,
      (satelliteWaterRes?.data ?? null) as AnyRecord | null
    );
    const heavyMetalResult = scoreHeavyMetal(
      zoneData,
      (profile ?? null) as AnyRecord | null,
      (heavyMetalRes?.data ?? null) as AnyRecord | null,
      plumeExposure
    );
    const heavyMetalScoreForLog = Number(heavyMetalResult.heavy_metal_score ?? 0);
    const shouldSkipBioticLLM = abioticScore >= 0.60 || heavyMetalResult.severity === "critical";
    const temp = typeof weather?.temperature_2m === "number" ? weather.temperature_2m : 0;
    const weatherBucket = classifyWeatherBucket(temp, humidity, consecutiveWetDays);
    const weatherHash = md5(weatherBucket);
    let symptomHash = md5(`${scanId}:${cropId ?? "unknown"}:${weatherBucket}`);
    // Model that actually answered (fallbacks may differ from GEMINI_MODEL).
    let modelUsedForLog: string = GEMINI_MODEL;
    let visionResult: VisionBioticResult = {
      is_valid: true,
      detected_crop: (cropId as string | null) ?? "unknown crop",
      visual_symptoms: "LLM skipped due to deterministic early-exit.",
    };
    let symptomVector: number[] | null = null;
    let ragCases: RagCase[] = [];
    let ragCasesUsed = 0;

    // fetch community in deterministic stage so arbiter can always use it
    const communitySignal: AnyRecord = await getCommunitySignal(lat, lng, zoneId, scanId);

    // ── STEP 8: LLM path (single merged call) unless early-exit ─────────────
    if (!shouldSkipBioticLLM) {
      log(scanId, "-", `Vision+Biotic merged call: ${GEMINI_MODEL}...`);
      T.vision = Date.now();
      try {
      visionResult = await withRetry(
        () =>
          runVisionAndBiotic(imageBase64, {
            scanContext: profile?.scan_context ?? "",
            weather: weatherStr,
            humidity,
            consecutiveWetDays,
            expectedCrop: cropId ?? null,
            zoneId,
            zoneClimate,
            abioticScore,
            neighborSprays,
            ragCases: [],
          }),
        `${scanId}-vision-biotic`,
        3,
        1500
      );
      } catch (err: unknown) {
        // No usable model output after retries + model fallback. Continue with
        // NO biotic evidence (never a 500, never a guessed disease).
        logError(scanId, "Vision+Biotic (continuing with no biotic evidence)", err);
        visionResult = unavailableVisionResult(getErrMessage(err)) as unknown as VisionBioticResult;
        if (err instanceof VisionOutputError) visionResult._tokens_used = err.tokensUsed;
      }
      bioticTokensUsed = Number(visionResult._tokens_used ?? 0);
      if (typeof visionResult._model_used === "string") modelUsedForLog = visionResult._model_used;
      log(scanId, "-", `Vision+Biotic done (${Date.now() - T.vision}ms)`, {
        is_valid: visionResult.is_valid,
        detected_crop: visionResult.detected_crop,
        symptoms_len: visionResult.visual_symptoms?.length ?? 0,
      });
      if (!visionResult.is_valid) {
        log(scanId, "-", `Gatekeeper rejected: ${visionResult.gatekeeper_reason}`);
        return NextResponse.json({
          success: false,
          message: visionResult.gatekeeper_reason ?? "The photo is not clear. Take a close, sharp photo of the leaf.",
        });
      }
      if (!visionResult.visual_symptoms?.trim()) {
        visionResult.visual_symptoms = `Unspecified symptoms on ${visionResult.detected_crop ?? "unknown crop"}.`;
      }
      symptomHash = md5(visionResult.visual_symptoms ?? "");

      if (ENABLE_RAG) {
        log(scanId, "-", "Embedding (text-embedding-004)...");
        T.embed = Date.now();
        try {
          symptomVector = await withRetry(
            () => getEmbedding(visionResult.visual_symptoms ?? ""),
            `${scanId}-embed`,
            3,
            1000
          );
          log(scanId, "-", `Embedding done (${Date.now() - T.embed}ms) - ${symptomVector.length} dims`);
        } catch (err) {
          logError(scanId, "Embedding (non-fatal - RAG skipped)", err);
        }
      } else {
        log(scanId, "-", "Embedding skipped (ENABLE_RAG=false)");
      }

      log(scanId, "-", `Cache + RAG${symptomVector ? "" : " (RAG skipped)"}...`);
      T.cache = Date.now();
      const [cacheRes, ragRes] = await Promise.all([
        supabase.rpc("lookup_diagnosis_cache", {
          p_lat: lat,
          p_lng: lng,
          p_weather_hash: weatherHash,
          p_symptom_hash: symptomHash,
          p_abiotic_bucket: abioticBucket(abioticScore),
        }),
        symptomVector
          ? supabase.rpc("search_verified_rag_cases", {
              p_query_embedding: symptomVector,
              p_farmer_lat: lat,
              p_farmer_lng: lng,
              p_radius_km: 5.0,
              p_match_threshold: 0.72,
              p_match_count: 3,
              p_min_trust_weight: 0.60,
            })
          : Promise.resolve({ data: [] }),
      ]);
      // The cache lookup runs AFTER the model call and the cache table stores no
      // scores, so a "hit" used to overwrite the fresh analysis with an invented
      // 0.92 confidence. Off unless explicitly enabled (and only useful once the
      // lookup is moved before the model call).
      const cacheHit = process.env.ENABLE_DIAGNOSIS_CACHE_READ === "true" ? cacheRes.data : null;
      ragCases = (ragRes.data ?? []) as RagCase[];
      ragCasesUsed = ragCases.length;
      log(scanId, "-", `Cache+RAG done (${Date.now() - T.cache}ms)`, {
        cacheHit: !!(cacheHit?.length > 0),
        ragCases: ragCases.length,
      });

      if (cacheHit && cacheHit.length > 0) {
        log(scanId, "-", "CACHE HIT - skipping model diagnosis logic");
        const hit = cacheHit[0];
        const isAbiotic = hit.pollutant_id != null;
        const cachedBiotic = {
          biotic_score: isAbiotic ? 0 : 0.92,
          confidence: 0.92,
          disease_name_en: isAbiotic ? null : hit.cached_diagnosis_bn,
          disease_name_bn: isAbiotic ? null : hit.cached_diagnosis_bn,
          stress_subtype: isAbiotic ? "None" : "Biotic_Fungal",
          suggested_disease_id: hit.disease_id ?? null,
        } as AnyRecord;
        const rawScores = {
          biotic: Number(cachedBiotic.biotic_score ?? 0),
          abiotic: abioticScore,
          heavy_metal: heavyMetalScoreForLog,
        };
        bioticScoreForLog = rawScores.biotic;
        const weightedScores = applyCommuntiyWeighting(rawScores, communitySignal);
        const classification = classifyResults(weightedScores);
        const arbiter = runReasoningArbiter({
          bioticScore: weightedScores.biotic,
          abioticScore: weightedScores.abiotic,
          heavyMetalScore: weightedScores.heavy_metal,
          bioticConfidence: Number(cachedBiotic.biotic_score ?? cachedBiotic.confidence ?? 0.92),
          community: communitySignal,
          ragMatchCount: 0,
          evidenceCount: 2,
          heavyMetalSeverity: String(heavyMetalResult.severity),
        });
        const compoundStress = detectCompoundStress(
          classification.primary,
          classification.secondary,
          weightedScores,
          cachedBiotic,
          heavyMetalResult
        );

        // Special handling for "unknown" primary diagnosis
        if (classification.primary === "unknown") {
          finalVerdict = {
            final_diagnosis: "No specific problem found",
            disease_type: "Unknown",
            stress_subtype: "None", // saved as NULL stress_type - never as a disease
            confidence: 0.25,
            reasoning_bn:
              "The photo shows no clear sign of disease or pollution. " +
              "The plant may be healthy, or the signs are not clear yet. " +
              "Scan again in 7 days.",
            remedy_bn:
              "No treatment is needed now. " +
              "Keep caring for the crop as usual. " +
              "Scan again if the signs grow.",
            spray_suppressed: false,
            suggested_disease_id: null,
            suggested_pollutant_id: null,
            primary_cause: "unknown",
            secondary_cause: null,
            compound_stress: null,
            source: "cache",
            model_used: "cache + code-abiotic + code-metal",
            detection_scores: {
              biotic: { percentage: Math.round(weightedScores.biotic * 100), disease_name_bn: null, subtype: null, disease_id: null },
              abiotic: {
                percentage: Math.round(abioticScore * 100),
                subtype: abioticResult.stress_subtype,
                spray_suppressed: abioticScore >= 0.60,
                active_signals: abioticResult.active_signals,
              },
              heavy_metal: {
                percentage: Number(heavyMetalResult.percentage ?? 0),
                metals: Array.isArray(heavyMetalResult.metal_types) ? heavyMetalResult.metal_types : [],
                severity: String(heavyMetalResult.severity ?? "low"),
                zone_risk: String(heavyMetalResult.zone_baseline_risk ?? "Low"),
              },
            },
            reasoning: {
              expert_a: { score: weightedScores.biotic, evidence: [] },
              expert_b: {
                score: weightedScores.abiotic,
                evidence: Array.isArray(abioticResult.active_signals) ? abioticResult.active_signals : [],
              },
              expert_c: {
                score: weightedScores.heavy_metal,
                evidence: Array.isArray(heavyMetalResult.metal_types) ? heavyMetalResult.metal_types : [],
              },
              arbiter,
            },
          };
        } else {
          finalVerdict = {
            final_diagnosis: hit.cached_diagnosis_bn,
            disease_type: arbiter.primary_diagnosis === "biotic" ? "Biotic" : "Abiotic",
          stress_subtype:
            arbiter.primary_diagnosis === "biotic" ? "Biotic_Fungal" : String(abioticResult.stress_subtype ?? "Abiotic_Pollution"),
          confidence: arbiter.final_confidence,
          reasoning_bn: hit.cached_diagnosis_bn,
          remedy_bn:
            arbiter.primary_diagnosis === "biotic"
              ? String(hit.remedy_id ?? "No remedy in the cache.")
              : String(abioticResult.reasoning_bn ?? "Keep watching for pollution signs."),
          spray_suppressed: arbiter.spray_suppressed || abioticScore >= 0.60,
          suggested_disease_id: arbiter.primary_diagnosis === "biotic" ? (hit.disease_id ?? null) : null,
          suggested_pollutant_id: (abioticResult.suggested_pollutant_id as string | null | undefined) ?? hit.pollutant_id ?? null,
          primary_cause: arbiter.primary_diagnosis,
          secondary_cause: arbiter.secondary_diagnosis,
          compound_stress: compoundStress,
          source: "cache",
          model_used: "cache + code-abiotic + code-metal",
          detection_scores: {
            biotic: {
              percentage: Math.round(weightedScores.biotic * 100),
              disease_name_bn: hit.cached_diagnosis_bn ?? null,
              subtype: arbiter.primary_diagnosis === "biotic" ? "Biotic_Fungal" : null,
              disease_id: hit.disease_id ?? null,
            },
            abiotic: {
              percentage: Math.round(abioticScore * 100),
              subtype: abioticResult.stress_subtype,
              spray_suppressed: arbiter.spray_suppressed || abioticScore >= 0.60,
              active_signals: abioticResult.active_signals,
            },
            heavy_metal: {
              percentage: Number(heavyMetalResult.percentage ?? 0),
              metals: Array.isArray(heavyMetalResult.metal_types) ? heavyMetalResult.metal_types : [],
              severity: String(heavyMetalResult.severity ?? "low"),
              zone_risk: String(heavyMetalResult.zone_baseline_risk ?? "Low"),
            },
          },
          reasoning: {
            expert_a: { score: weightedScores.biotic, evidence: [] },
            expert_b: {
              score: weightedScores.abiotic,
              evidence: Array.isArray(abioticResult.active_signals) ? abioticResult.active_signals : [],
            },
            expert_c: {
              score: weightedScores.heavy_metal,
              evidence: Array.isArray(heavyMetalResult.metal_types) ? heavyMetalResult.metal_types : [],
            },
            arbiter,
          },
        };
        }
        isCached = true;
      } else {
        const bioticAdjusted = adjustBioticScore(
          {
            biotic_score: Number(visionResult.biotic_score ?? 0),
            confidence: Number(visionResult.confidence ?? 0),
            stress_subtype: visionResult.stress_subtype ?? "None",
            disease_name_en: visionResult.disease_name_en ?? null,
            disease_name_bn: visionResult.disease_name_bn ?? null,
            suggested_disease_id: visionResult.suggested_disease_id ?? null,
            remedy_bn: visionResult.remedy_bn ?? null,
            reasoning_bn: visionResult.reasoning_bn ?? "",
          } as AnyRecord,
          humidity,
          consecutiveWetDays,
          ragCases
        );
        const rawScores = {
          biotic: Number(bioticAdjusted.biotic_score ?? 0),
          abiotic: abioticScore,
          heavy_metal: heavyMetalScoreForLog,
        };
        bioticScoreForLog = rawScores.biotic;
        const weightedScores = applyCommuntiyWeighting(rawScores, communitySignal);
        const classification = classifyResults(weightedScores);
        const arbiter = runReasoningArbiter({
          bioticScore: weightedScores.biotic,
          abioticScore: weightedScores.abiotic,
          heavyMetalScore: weightedScores.heavy_metal,
          bioticConfidence: Number(bioticAdjusted.biotic_score ?? bioticAdjusted.confidence ?? 0),
          community: communitySignal,
          ragMatchCount: ragCases.length,
          evidenceCount: Array.isArray(visionResult.evidence_chain) ? visionResult.evidence_chain.length : 0,
          heavyMetalSeverity: String(heavyMetalResult.severity),
        });
        const compoundStress = detectCompoundStress(
          classification.primary,
          classification.secondary,
          weightedScores,
          bioticAdjusted,
          heavyMetalResult
        );

        // Special handling for "unknown" primary diagnosis
        if (classification.primary === "unknown") {
          finalVerdict = {
            final_diagnosis: "No specific problem found",
            disease_type: "Unknown",
            stress_subtype: "None", // saved as NULL stress_type - never as a disease
            confidence: 0.25,
            reasoning_bn:
              "The photo shows no clear sign of disease or pollution. " +
              "The plant may be healthy, or the signs are not clear yet. " +
              "Scan again in 7 days.",
            remedy_bn:
              "No treatment is needed now. " +
              "Keep caring for the crop as usual. " +
              "Scan again if the signs grow.",
            spray_suppressed: false,
            suggested_disease_id: null,
            suggested_pollutant_id: null,
            primary_cause: "unknown",
            secondary_cause: null,
            compound_stress: null,
            source: "merged-vision-biotic",
            model_used: "gemini-vision+biotic + code-abiotic + code-metal",
            detection_scores: {
              biotic: { percentage: Math.round(weightedScores.biotic * 100), disease_name_bn: null, subtype: null, disease_id: null },
              abiotic: {
                percentage: Math.round(abioticScore * 100),
                subtype: abioticResult.stress_subtype,
                spray_suppressed: abioticScore >= 0.60,
                active_signals: abioticResult.active_signals,
              },
              heavy_metal: {
                percentage: Number(heavyMetalResult.percentage ?? 0),
                metals: Array.isArray(heavyMetalResult.metal_types) ? heavyMetalResult.metal_types : [],
                severity: String(heavyMetalResult.severity ?? "low"),
                zone_risk: String(heavyMetalResult.zone_baseline_risk ?? "Low"),
              },
            },
            reasoning: {
              expert_a: { score: weightedScores.biotic, evidence: visionResult.evidence_chain ?? [] },
              expert_b: {
                score: weightedScores.abiotic,
                evidence: Array.isArray(abioticResult.active_signals) ? abioticResult.active_signals : [],
              },
              expert_c: {
                score: weightedScores.heavy_metal,
                evidence: Array.isArray(heavyMetalResult.metal_types) ? heavyMetalResult.metal_types : [],
              },
              arbiter,
            },
          };
        } else {
          finalVerdict = {
            final_diagnosis: String(bioticAdjusted.disease_name_en ?? "Environmental Stress"),
            disease_type: arbiter.primary_diagnosis === "biotic" ? "Biotic" : "Abiotic",
          stress_subtype:
            arbiter.primary_diagnosis === "biotic"
              ? String(bioticAdjusted.stress_subtype ?? "Biotic_Fungal")
              : String(abioticResult.stress_subtype ?? "Abiotic_Pollution"),
          confidence: arbiter.final_confidence,
          reasoning_bn:
            arbiter.primary_diagnosis === "biotic"
              ? String(bioticAdjusted.reasoning_bn ?? "")
              : String(abioticResult.reasoning_bn),
          remedy_bn:
            arbiter.primary_diagnosis === "biotic"
              ? String(bioticAdjusted.remedy_bn ?? "")
              : String(abioticResult.reasoning_bn),
          spray_suppressed: arbiter.spray_suppressed || abioticScore >= 0.60,
          suggested_disease_id: (bioticAdjusted.suggested_disease_id as string | null | undefined) ?? null,
          suggested_pollutant_id: (abioticResult.suggested_pollutant_id as string | null | undefined) ?? null,
          primary_cause: arbiter.primary_diagnosis,
          secondary_cause: arbiter.secondary_diagnosis,
          compound_stress: compoundStress,
          source: "merged-vision-biotic",
          model_used: "gemini-vision+biotic + code-abiotic + code-metal",
          detection_scores: {
            biotic: {
              percentage: Math.round(weightedScores.biotic * 100),
              disease_name_bn: String(bioticAdjusted.disease_name_bn ?? null),
              subtype: arbiter.primary_diagnosis === "biotic" ? String(bioticAdjusted.stress_subtype ?? "Biotic_Fungal") : null,
              disease_id: (bioticAdjusted.suggested_disease_id as string | null | undefined) ?? null,
            },
            abiotic: {
              percentage: Math.round(abioticScore * 100),
              subtype: abioticResult.stress_subtype,
              spray_suppressed: arbiter.spray_suppressed || abioticScore >= 0.60,
              active_signals: abioticResult.active_signals,
            },
            heavy_metal: {
              percentage: Number(heavyMetalResult.percentage ?? 0),
              metals: Array.isArray(heavyMetalResult.metal_types) ? heavyMetalResult.metal_types : [],
              severity: String(heavyMetalResult.severity ?? "low"),
              zone_risk: String(heavyMetalResult.zone_baseline_risk ?? "Low"),
            },
          },
          reasoning: {
            expert_a: { score: weightedScores.biotic, evidence: visionResult.evidence_chain ?? [] },
            expert_b: {
              score: weightedScores.abiotic,
              evidence: Array.isArray(abioticResult.active_signals) ? abioticResult.active_signals : [],
            },
            expert_c: {
              score: weightedScores.heavy_metal,
              evidence: Array.isArray(heavyMetalResult.metal_types) ? heavyMetalResult.metal_types : [],
            },
            arbiter,
          },
        };
        }
      }
    } else {
      log(scanId, "-", `EARLY EXIT: abiotic=${abioticScore.toFixed(2)}, metal=${heavyMetalResult.severity} → Skip Biotic LLM`);
      const arbiter = runReasoningArbiter({
        bioticScore: 0,
        abioticScore,
        heavyMetalScore: heavyMetalScoreForLog,
        bioticConfidence: 0,
        community: communitySignal,
        ragMatchCount: 0,
        evidenceCount: 2,
        heavyMetalSeverity: String(heavyMetalResult.severity),
      });
      finalVerdict = {
        final_diagnosis: "Environmental pollution",
        disease_type: "Abiotic",
        stress_subtype: "Abiotic_Pollution",
        confidence: arbiter.final_confidence,
        reasoning_bn: abioticResult.reasoning_bn as string,
        remedy_bn: `Do not spray pesticide. This looks like pollution damage, not disease. ${
          heavyMetalResult.severity === "critical"
            ? "Heavy metal risk signs were found. Tell the Upazila agriculture office."
            : "Exposure to factory smoke was high."
        }`,
        spray_suppressed: arbiter.spray_suppressed || true,
        suggested_disease_id: null,
        suggested_pollutant_id: (abioticResult.suggested_pollutant_id as string | null | undefined) ?? null,
        gates: {
          crop_valid: visionResult.is_valid,
          crop_detected: `${visionResult.detected_crop ?? "Unknown"}`,
          growth_stage: "unknown",
          land_suitable: Boolean(landSuitability.is_suitable),
          land_suitability_score: Number(landSuitability.suitability_score ?? 0),
          land_warnings: Object.entries((landSuitability.warnings ?? {}) as Record<string, boolean>)
            .filter(([, v]) => v)
            .map(([k]) => k),
        },
        detection_scores: {
          biotic: { percentage: 0, disease_name_bn: null, subtype: null, disease_id: null },
          abiotic: {
            percentage: Math.round(abioticScore * 100),
            subtype: abioticResult.stress_subtype,
            spray_suppressed: true,
            active_signals: abioticResult.active_signals,
          },
          heavy_metal: {
            percentage: Number(heavyMetalResult.percentage ?? 0),
            metals: Array.isArray(heavyMetalResult.metal_types) ? heavyMetalResult.metal_types : [],
            severity: String(heavyMetalResult.severity ?? "low"),
            zone_risk: String(heavyMetalResult.zone_baseline_risk ?? "Low"),
          },
        },
        primary_cause: "abiotic",
        secondary_cause: Number(heavyMetalResult.heavy_metal_score ?? 0) >= 0.20 ? "heavy_metal" : null,
        compound_stress: null,
        community: {
          nearby_verified_scans: 0,
          area_trend_bn: null,
          epidemic_alert_active: false,
          epidemic_alert_message_bn: null,
        },
        land_suitability: {
          suitable: Boolean(landSuitability.is_suitable),
          score: Number(landSuitability.suitability_score ?? 0),
          reason_bn: typeof landSuitability.unsuitable_reason_bn === "string" ? landSuitability.unsuitable_reason_bn : null,
          adaptive_advice: englishOrNull(landSuitability.adaptive_strategy_bn),
        },
        secondary_advice_bn: null,
        source: "early_exit_abiotic",
        model_used: "code-only (LLM skipped)",
        overrides_applied: ["EARLY_EXIT_ABIOTIC_DOMINANT"],
        reasoning: {
          expert_a: { score: 0, evidence: [] },
          expert_b: {
            score: abioticScore,
            evidence: Array.isArray(abioticResult.active_signals) ? abioticResult.active_signals : [],
          },
          expert_c: {
            score: heavyMetalScoreForLog,
            evidence: Array.isArray(heavyMetalResult.metal_types) ? heavyMetalResult.metal_types : [],
          },
          arbiter,
        },
      };
      bioticScoreForLog = 0;
      isCached = false;
    }

    // ── DYNAMIC CONFIDENCE CALIBRATION (before hard overrides) ─────────────
    finalVerdict = applyOverlapCalibration(
      finalVerdict,
      bioticScoreForLog,
      abioticScore,
      heavyMetalScoreForLog,
      scanId
    );

    // ── HARD OVERRIDES (TypeScript enforcement using LIVE scores) ──────────
    finalVerdict = enforceHardOverrides(
      finalVerdict,
      abioticScore,
      heavyMetalScoreForLog,              // ← LIVE calculated score
      String(heavyMetalResult.severity),  // ← LIVE severity
      plumeExposure.plumeScore
    );
    const finalVerdictWithOverrides = finalVerdict;
    const arbiterSnapshot =
      isRecord(finalVerdictWithOverrides.reasoning) &&
      isRecord(finalVerdictWithOverrides.reasoning.arbiter)
        ? (finalVerdictWithOverrides.reasoning.arbiter as ArbiterResult)
        : null;
    const reasoningChain = arbiterSnapshot?.reasoning_chain ?? [];
    const evidenceSummary = arbiterSnapshot?.evidence_summary ?? null;
    const contradictionsResolved = arbiterSnapshot?.contradictions_resolved ?? null;
    if (finalVerdict.overrides_applied?.length) {
      log(scanId, "-", `Hard overrides applied: ${finalVerdict.overrides_applied.join(", ")}`);
    }

    // ── CONFIDENCE CALIBRATION - can_mimic_pollution check ────────────────
    if (finalVerdict.suggested_disease_id && finalVerdict.disease_type === "Biotic") {
      const { data: diseaseData } = await supabase
        .from("kb_diseases")
        .select("can_mimic_pollution, ai_confidence_hint, differentiator_bn")
        .eq("disease_id", finalVerdict.suggested_disease_id)
        .maybeSingle();

      if (diseaseData) {
        if (diseaseData.can_mimic_pollution && abioticScore > 0.30) {
          const oldConf = finalVerdict.confidence ?? 1.0;
          finalVerdict.confidence = Math.min(oldConf, 0.65);
          finalVerdict.reasoning_bn = `${finalVerdict.reasoning_bn ?? ""} However, this disease can look like pollution damage. ${diseaseData.differentiator_bn ?? "Ask an expert."}`;
          log(scanId, "-", `Mimicry cap: confidence ${oldConf.toFixed(2)} → ${finalVerdict.confidence.toFixed(2)}`);
        }

        if (diseaseData.ai_confidence_hint && finalVerdict.confidence) {
          finalVerdict.confidence = Math.min(finalVerdict.confidence, diseaseData.ai_confidence_hint);
        }
      }
    }

    const noRagSupport = ragCases.length === 0;
    const noWeatherSupport = !((humidity ?? 0) > 75 && (consecutiveWetDays ?? 0) >= 3);
    if (finalVerdict.disease_type === "Biotic" && noRagSupport && noWeatherSupport) {
      finalVerdict.confidence = Math.min(finalVerdict.confidence ?? 1.0, 0.60);
      log(scanId, "-", "Unsupported biotic cap: no RAG + no weather → confidence capped at 0.60");
    }

    if (!isCached) {
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const { error: cacheSaveError } = await supabase
        .from("diagnosis_cache")
        .upsert({
          grid_cell_id: `${lat.toFixed(2)}_${lng.toFixed(2)}`,
          weather_hash: weatherHash,
          symptom_hash: symptomHash,
          confirmed_disease_id: null,
          pollutant_id: finalVerdict.suggested_pollutant_id ?? null,
          remedy_id: null,
          cached_diagnosis_bn: finalVerdict.reasoning_bn ?? finalVerdict.final_diagnosis ?? "N/A",
          abiotic_bucket: abioticBucket(abioticScore),
          expires_at: expiresAt,
        }, {
          onConflict: "grid_cell_id,weather_hash,symptom_hash,abiotic_bucket",
          ignoreDuplicates: false,
        });
      if (cacheSaveError) {
        log(scanId, "-", `Cache save failed: ${getErrMessage(cacheSaveError)}`);
      } else {
        log(scanId, "-", `Cache saved (bucket=${abioticBucket(abioticScore)})`);
      }
    }

    // ── STEP 10b: Evidence-fusion differential (SHADOW MODE) ──────────────
    // Reported alongside the verdict; does not change it until calibrated on
    // labelled pilot data (scripts/eval). See lib/scoring/fusion.ts.
    const sev = heavyMetalRes?.data?.severity;
    const zoneRisk = zoneData?.arsenic_zone_risk;
    const differential = fuseEvidence({
      features: visionResult.features ?? null,
      plumeExposureIndex: plumeExposure.exposureIndex,
      humidityPct: weather ? humidity : null,
      consecutiveWetDays: weatherData?.computed ? consecutiveWetDays : null,
      verifiedMetalSeverity:
        sev === "critical" || sev === "high" || sev === "moderate" || sev === "low" ? sev : null,
      zoneMetalRisk: zoneRisk === "High" || zoneRisk === "Medium" || zoneRisk === "Low" ? zoneRisk : null,
      effluentIrrigation: typeof profile?.canal_contamination === "boolean" ? profile.canal_contamination : null,
      suddenOnset: null,     // not yet collected (planned survey question)
      lesionsGrowing: null,  // requires re-scan protocol (planned)
    });
    log(scanId, "-", `Differential (shadow): ${differential.decision}`, differential.posterior);

    // ── STEP 11: Resolve stress_type_enum ─────────────────────────────────
    const stressType = resolveStressType(
      finalVerdict, plumeExposure.plumeScore, profile?.water_color
    );
    log(scanId, "-", `stress_type → ${stressType}`);

    const fingerprintedPollutantId =
      stressType === 'Abiotic_Pollution' && !finalVerdict.suggested_pollutant_id
        ? plumeExposure.dominantPollutantId ?? null
        : null;
    if (fingerprintedPollutantId) {
      log(scanId, "-", `Pollutant fingerprinted → ${fingerprintedPollutantId}`);
    }

    // ── STEP 12: Save to scan_logs ─────────────────────────────────────────
    log(scanId, "-", "Saving to scan_logs...");
    T.save = Date.now();

    const { error: saveError, scanLogId } = await saveScanLog({
      farmerId,
      landId,
      cropId: cropId ?? (visionResult.detected_crop as string) ?? null,
      lat, lng,
      imageUrl,
      visionOutput: {
        detected_crop: visionResult.detected_crop,
        visual_symptoms: visionResult.visual_symptoms,
      },
      questionnaireAnswers: {
        neighbor_sprays: neighborSprays.length,
        abiotic_score: parseFloat(abioticScore.toFixed(2)),
      },
      environmentalContext: {
        // Cumulative plume (new - primary signal)
        plume_exposure_hours_7d: plumeExposure.exposureHours,
        plume_score: plumeExposure.plumeScore,
        dominant_factory: plumeExposure.dominantFactory,
        per_factory_hours: plumeExposure.perFactoryHours,
        // Abiotic score breakdown
        abiotic_score: parseFloat(abioticScore.toFixed(2)),
        abiotic_signals: {
          plume_score: plumeExposure.plumeScore,
          canal: canalSignal,
          spray: spraySignal,
          smoke: smokeSignal,
          water_risk: waterSignal,
          neighbor_problem: neighborSignal,
        },
        // Weather
        weather: weatherStr,
        consecutive_wet_days: consecutiveWetDays,
        humidity_pct: humidity,
        // Meta
        spray_suppressed: finalVerdict.spray_suppressed ?? false,
        is_cached: isCached,
        rag_cases_used: ragCases.length,
        reasoning_chain: isRecord(finalVerdict.reasoning) && Array.isArray((finalVerdict.reasoning as AnyRecord).arbiter)
          ? (finalVerdict.reasoning as AnyRecord).arbiter
          : (isRecord(finalVerdict.reasoning) && isRecord((finalVerdict.reasoning as AnyRecord).arbiter)
              ? ((finalVerdict.reasoning as AnyRecord).arbiter as AnyRecord).reasoning_chain
              : []),
      },
      stressType,
      diseaseId: finalVerdict.suggested_disease_id ?? null,
      pollutantId: finalVerdict.suggested_pollutant_id ?? fingerprintedPollutantId ?? null,
      aiConfidence: finalVerdict.confidence ?? 0,
      aiModel: isCached ? "cache" : modelUsedForLog,
      ragCasesUsed,
      tokensUsed: bioticTokensUsed + Number(visionResult._tokens_used ?? 0),
      symptomVector,
      finalVerdict: finalVerdictWithOverrides,
      bioticScore: bioticScoreForLog,
      abioticScore,
      heavyMetalScore: heavyMetalScoreForLog,
      secondaryCause: typeof finalVerdictWithOverrides.secondary_cause === "string" ? finalVerdictWithOverrides.secondary_cause : null,
      compoundStress: Boolean(
        isRecord(finalVerdictWithOverrides.compound_stress) && finalVerdictWithOverrides.compound_stress.detected === true
      ),
      overridesApplied: finalVerdictWithOverrides.overrides_applied ?? [],
      reasoningChain,
      evidenceSummary,
      contradictionsResolved,
    });

    if (saveError) {
      logError(scanId, "scan_logs insert", saveError);
      log(scanId, "-", "DB save failed - diagnosis still returned to farmer");

      // Always return a response even if persistence fails (prevents Next.js 500 "No response returned").
      return NextResponse.json({
        success: true,
        scan_id: scanId,
        diagnosis: finalVerdictWithOverrides.final_diagnosis ?? finalVerdictWithOverrides,
        final_diagnosis: finalVerdictWithOverrides.final_diagnosis,
        primary_cause: finalVerdictWithOverrides.primary_cause ?? (finalVerdictWithOverrides.disease_type === "Biotic" ? "biotic" : "abiotic"),
        secondary_cause: finalVerdictWithOverrides.secondary_cause ?? null,
        compound_stress: finalVerdictWithOverrides.compound_stress,
        detection_scores: finalVerdictWithOverrides.detection_scores ?? {
          biotic: { percentage: Math.round(bioticScoreForLog * 100), disease_name_bn: null, subtype: null, disease_id: null },
          abiotic: { percentage: Math.round(abioticScore * 100), subtype: abioticResult.stress_subtype, spray_suppressed: !!finalVerdictWithOverrides.spray_suppressed, active_signals: abioticResult.active_signals },
          heavy_metal: {
            percentage: Number(heavyMetalResult.percentage ?? 0),
            metals: Array.isArray(heavyMetalResult.metal_types) ? heavyMetalResult.metal_types : [],
            severity: String(heavyMetalResult.severity ?? "low"),
            zone_risk: String(heavyMetalResult.zone_baseline_risk ?? "Low"),
          },
        },
        confidence: finalVerdictWithOverrides.confidence ?? null,
        disease_type: finalVerdictWithOverrides.disease_type,
        spray_suppressed: finalVerdictWithOverrides.spray_suppressed,
        remedy_bn: finalVerdictWithOverrides.remedy_bn,
        reasoning_bn: finalVerdictWithOverrides.reasoning_bn,
        secondary_advice_bn: finalVerdictWithOverrides.secondary_advice_bn,
        overrides_applied: finalVerdictWithOverrides.overrides_applied ?? [],
        image_url: imageUrl,
        source: isCached ? "Cache" : `${modelUsedForLog} model (+${ragCases.length} RAG)`,
        heavy_metal_status: "skipped",
        db_saved: false,
        db_error: (isRecord(saveError) && typeof saveError.message === "string")
          ? saveError.message
          : "scan_logs insert failed",
        context: {
          abiotic_score: abioticScore.toFixed(2),
          plume_exposure_hours: plumeExposure.exposureHours,
          plume_score: plumeExposure.plumeScore.toFixed(2),
          dominant_factory: plumeExposure.dominantFactory,
          neighbor_sprays: neighborSprays.length,
          rag_cases_used: ragCasesUsed,
          weather: weatherStr,
        },
        vision_analysis: {
          detected_crop: visionResult.detected_crop ?? (cropId ? String(cropId) : null),
          is_valid: visionResult.is_valid ?? true,
          gatekeeper_reason: visionResult.gatekeeper_reason ?? null,
          visual_symptoms: visionResult.visual_symptoms ?? null,
          lesion_morphology: {
            symptom_category: (visionResult as VisionBioticResult)?.stress_subtype ?? (finalVerdictWithOverrides.disease_type === "Abiotic" ? "Abiotic Stress" : "Pathogen Lesion"),
            affected_pattern: (visionResult.features?.tip_or_margin_burn === true ? "tip_or_margin_burn" : visionResult.features?.lesion_margin ?? "not_assessed"),
            anatomical_zone: (visionResult.visual_symptoms ?? "").toLowerCase().includes("sheath") ? "Leaf Sheath / Stem" : "Leaf Blade / Panicle",
          },
          ai_confidence: finalVerdictWithOverrides.confidence ?? null,
        },
        workplace_analysis: {
          farm_site: {
            land_name: landRes.data?.land_name ?? "Registered Land Parcel",
            land_id: landId,
            crop_id: cropId ?? null,
            zone_id: zoneId,
            soil_ph: profile?.soil_ph ?? "not_measured",
            soil_texture: (profile as AnyRecord | null)?.soil_texture ?? "not_measured",
            smoke_exposure: profile?.smoke_exposure ?? "none",
            canal_contamination: profile?.canal_contamination ?? "none",
            water_color: profile?.water_color ?? "clear",
          },
          plume_exposure: {
            score: parseFloat(plumeExposure.plumeScore.toFixed(3)),
            hours_exposed_168h: plumeExposure.exposureHours,
            dominant_factory: plumeExposure.dominantFactory,
            total_active_sources_within_radius: enrichedHotspots.length,
            plume_active_in_wind: plumeExposure.exposureHours > 0 || plumeExposure.plumeScore > 0,
            wind_vector: weatherStr,
            hourly_dispersion_breakdown: plumeExposure.perFactoryHours,
          },
          heavy_metal_risk: {
            score: parseFloat(heavyMetalScoreForLog.toFixed(3)),
            severity: heavyMetalResult.severity ?? "low",
            metals_detected: Array.isArray(heavyMetalResult.metal_types) ? heavyMetalResult.metal_types : [],
            zone_baseline_risk: heavyMetalResult.zone_baseline_risk ?? "Low",
            bioaccumulation_threat: "not_assessed",
            remediation_protocol: null,
          },
          aquatic_irrigation_risk: {
            canal_status: canalSignal ? "Contaminated" : "Normal",
            water_color: profile?.water_color ?? "clear",
            satellite_turbidity: (satelliteWaterRes.data as AnyRecord | null)?.turbidity ?? null,
            satellite_suspected_pollution: Boolean((satelliteWaterRes.data as AnyRecord | null)?.suspected_pollution),
            water_quality_index: (satelliteWaterRes.data as AnyRecord | null)?.water_quality_index ?? null,
          },
          agrochemical_safety: {
            spray_suppressed: Boolean(finalVerdictWithOverrides.spray_suppressed),
            suppression_rationale_bn: finalVerdictWithOverrides.spray_suppressed
              ? "The crop shows stress from smoke, heavy metals or industrial chemicals. Spraying pesticide now can burn the leaf tissue further."
              : "No sign of chemical injury. Approved treatments at the label dose can be used.",
            neighbor_spray_count: neighborSprays.length,
            active_neighbor_sprays: neighborSprays.map(s => `${s.chemical} (${s.distance_m}m)`),
          },
          research_telemetry: {
            scan_id: scanId,
            timestamp: new Date().toISOString(),
            ai_model: finalVerdictWithOverrides.model_used || modelUsedForLog,
            total_latency_ms: Date.now() - parseInt(scanId.split("-")[1], 36),
            tokens_consumed: bioticTokensUsed + Number(visionResult._tokens_used ?? 0),
            rag_retrievals_active: ragCasesUsed,
            overrides_triggered: finalVerdictWithOverrides.overrides_applied ?? [],
            protocol: "AgroSentinel v2: Gaussian plume (Pasquill-Gifford) + vision LLM + rule-based fusion",
          }
        },
      });
    } else {
      log(scanId, "-", `scan_logs saved (${Date.now() - T.save}ms) → id: ${scanLogId}`);
      // Undetermined scans (stressType null) must not trigger outbreak alerts
      // or auto-verification.
      if (scanLogId && stressType) {
        checkAndTriggerCommunityAlerts(
          scanLogId,
          stressType,
          lat,
          lng,
          zoneId,
          farmerId
        ).catch((err) => console.error("[CommunityAlert] Failed:", err));
        tryAutoVerification(
          scanLogId,
          farmerId,
          landId,
          lat,
          lng,
          finalVerdictWithOverrides.suggested_disease_id ?? null,
          finalVerdictWithOverrides.suggested_pollutant_id ?? null,
          stressType
        ).catch((err) => console.error("[AutoVerify] Failed:", err));
      }
      let heavyMetalStatus = "skipped";
      let heavyMetalStrategy: HeavyMetalRiskStrategy | null = null;
      if ((heavyMetalScoreForLog >= 0.30 || stressType === "Abiotic_Pollution" || String(zoneData?.arsenic_zone_risk) === "High") && scanLogId) {
        log(scanId, "-", `Running synchronous heavy metal strategy (score=${heavyMetalScoreForLog.toFixed(2)})...`);
        try {
          const isric = await fetchISRICSnapshot(lat, lng);
          heavyMetalStrategy = buildHeavyMetalRiskStrategy(heavyMetalResult, cropId, isric.ph_h2o);
          const evidenceChain = reasoningChain;
          const { error: hmInsertError } = await supabase.from("heavy_metal_reports").insert({
            land_id: landId,
            farmer_id: farmerId,
            scan_log_id: scanLogId,
            reported_via: "satellite",
            metal_type: (() => {
              const allowed = new Set(["lead", "cadmium", "chromium", "arsenic", "mercury"]);
              if (Array.isArray(heavyMetalStrategy.metals) && heavyMetalStrategy.metals.length === 1) {
                const m = heavyMetalStrategy.metals[0].toLowerCase();
                return allowed.has(m) ? m : "mixed";
              }
              return "mixed";
            })(),
            confidence_score: Math.min(1, Math.max(0, heavyMetalScoreForLog)),
            severity: heavyMetalStrategy.risk_level === "critical" ? "critical" : heavyMetalStrategy.risk_level === "high" ? "high" : heavyMetalStrategy.risk_level === "moderate" ? "moderate" : "low",
            geom: `POINT(${lng} ${lat})`,
            heavy_metal_strategy: heavyMetalStrategy,
            evidence_chain: evidenceChain,
            verified: false, // model inference - never read back as evidence
            notes: `model_inference | sync_strategy_engine | isric_ph=${isric.ph_h2o ?? "null"} | source=${isric.source}`,
          });
          if (hmInsertError) {
            heavyMetalStatus = "failed";
            logError(scanId, "heavy_metal_reports insert", hmInsertError);
          } else {
            heavyMetalStatus = "saved";
          }

          const recommended = heavyMetalStrategy.risk_level === "critical" || heavyMetalStrategy.risk_level === "high"
            ? ["jute", "fiber_crop"]
            : ["rice", "jute"];
          const avoid = heavyMetalStrategy.risk_level === "critical" || heavyMetalStrategy.risk_level === "high"
            ? ["leafy_vegetables", "tuber"]
            : [];
          const { error: riskUpdateError } = await supabase
            .from("farm_risk_scores")
            .update({
              dominant_threat: "Heavy Metal",
              advice_bn: heavyMetalStrategy.remediation_bn,
              breakdown: {
                heavy_metal_risk_level: heavyMetalStrategy.risk_level,
                recommended_crops: recommended,
                avoid_crops: avoid,
                remediation_status: "pending",
                last_scan_id: scanLogId,
              },
              calculated_at: new Date().toISOString(),
            })
            .eq("land_id", landId)
            .eq("is_current", true);
          if (riskUpdateError) {
            log(scanId, "-", `farm_risk_scores update failed: ${getErrMessage(riskUpdateError)}`);
          }

          // De-duplicate: at most one active metal alert per zone per 7 days.
          const { data: recentMetalAlert } = heavyMetalStrategy.risk_level === "critical"
            ? await supabase.from("community_alerts")
                .select("id")
                .eq("zone_id", zoneId)
                .eq("alert_type", "metal_contamination")
                .eq("is_active", true)
                .gte("created_at", new Date(Date.now() - 7 * 86_400_000).toISOString())
                .limit(1)
                .maybeSingle()
            : { data: null };
          if (heavyMetalStrategy.risk_level === "critical" && !recentMetalAlert) {
            await supabase.from("community_alerts").insert({
              zone_id: zoneId,
              alert_type: "metal_contamination",
              alert_message_bn: "Urgent: heavy metal risk signs found.",
              case_count: 1,
              is_active: true,
              trigger_reason: "critical heavy metal strategy alert",
              trigger_scan_ids: [scanLogId],
            });
          }
        } catch (err: unknown) {
          heavyMetalStatus = "failed";
          logError(scanId, "Heavy Metal Strategy Sync", err);
        }
      }

      // ── DONE ───────────────────────────────────────────────────────────────
      const totalMs = Date.now() - parseInt(scanId.split("-")[1], 36);
      log(scanId, "-", `SCAN COMPLETE ${totalMs}ms - ${isCached ? "cached" : "inferred"}`, {
        diagnosis: finalVerdict.final_diagnosis,
        stress_type: stressType,
        confidence: finalVerdict.confidence,
        suppressed: finalVerdict.spray_suppressed,
        exposure_hours: plumeExposure.exposureHours,
        plume_score: plumeExposure.plumeScore,
        scan_log_id: scanLogId,
        hm_status: heavyMetalStatus
      });
      console.log(`${"═".repeat(60)}\n`);

      const visionAnalysisPayload = {
        detected_crop: visionResult.detected_crop ?? (cropId ? String(cropId) : null),
        is_valid: visionResult.is_valid ?? true,
        gatekeeper_reason: visionResult.gatekeeper_reason ?? null,
        visual_symptoms: visionResult.visual_symptoms ?? null,
        lesion_morphology: {
          symptom_category: (visionResult as VisionBioticResult)?.stress_subtype ?? (finalVerdictWithOverrides.disease_type === "Abiotic" ? "Abiotic Stress" : "Pathogen Lesion"),
          affected_pattern: (visionResult.features?.tip_or_margin_burn === true ? "tip_or_margin_burn" : visionResult.features?.lesion_margin ?? "not_assessed"),
          anatomical_zone: (visionResult.visual_symptoms ?? "").toLowerCase().includes("sheath") ? "Leaf Sheath / Stem" : "Leaf Blade / Panicle",
        },
        ai_confidence: finalVerdictWithOverrides.confidence ?? null,
      };

      const workplaceAnalysisPayload = {
        farm_site: {
          land_name: landRes.data?.land_name ?? "Registered Land Parcel",
          land_id: landId,
          crop_id: cropId ?? null,
          zone_id: zoneId,
          soil_ph: profile?.soil_ph ?? "not_measured",
          soil_texture: (profile as AnyRecord | null)?.soil_texture ?? "not_measured",
          smoke_exposure: profile?.smoke_exposure ?? "none",
          canal_contamination: profile?.canal_contamination ?? "none",
          water_color: profile?.water_color ?? "clear",
        },
        plume_exposure: {
          score: parseFloat(plumeExposure.plumeScore.toFixed(3)),
          hours_exposed_168h: plumeExposure.exposureHours,
          dominant_factory: plumeExposure.dominantFactory,
          total_active_sources_within_radius: enrichedHotspots.length,
          plume_active_in_wind: plumeExposure.exposureHours > 0 || plumeExposure.plumeScore > 0,
          wind_vector: weatherStr,
          hourly_dispersion_breakdown: plumeExposure.perFactoryHours,
        },
        heavy_metal_risk: {
          score: parseFloat(heavyMetalScoreForLog.toFixed(3)),
          severity: heavyMetalResult.severity ?? "low",
          metals_detected: Array.isArray(heavyMetalResult.metal_types) ? heavyMetalResult.metal_types : [],
          zone_baseline_risk: heavyMetalResult.zone_baseline_risk ?? "Low",
          bioaccumulation_threat: heavyMetalStrategy?.bioaccumulation_risk ?? "not_assessed",
          remediation_protocol: heavyMetalStrategy?.remediation_bn ?? null,
        },
        aquatic_irrigation_risk: {
          canal_status: canalSignal ? "Contaminated" : "Normal",
          water_color: profile?.water_color ?? "clear",
          satellite_turbidity: (satelliteWaterRes.data as AnyRecord | null)?.turbidity ?? null,
          satellite_suspected_pollution: Boolean((satelliteWaterRes.data as AnyRecord | null)?.suspected_pollution),
          water_quality_index: (satelliteWaterRes.data as AnyRecord | null)?.water_quality_index ?? null,
        },
        agrochemical_safety: {
          spray_suppressed: Boolean(finalVerdictWithOverrides.spray_suppressed),
          suppression_rationale_bn: finalVerdictWithOverrides.spray_suppressed
            ? "The crop shows stress from smoke, heavy metals or industrial chemicals. Spraying pesticide now can burn the leaf tissue further."
            : "No sign of chemical injury. Approved treatments at the label dose can be used.",
          neighbor_spray_count: neighborSprays.length,
          active_neighbor_sprays: neighborSprays.map(s => `${s.chemical} (${s.distance_m}m)`),
        },
        research_telemetry: {
          scan_id: scanId,
          timestamp: new Date().toISOString(),
          ai_model: finalVerdictWithOverrides.model_used || modelUsedForLog,
          total_latency_ms: totalMs,
          tokens_consumed: bioticTokensUsed + Number(visionResult._tokens_used ?? 0),
          rag_retrievals_active: ragCasesUsed,
          overrides_triggered: finalVerdictWithOverrides.overrides_applied ?? [],
          protocol: "AgroSentinel v2: Gaussian plume (Pasquill-Gifford) + vision LLM + rule-based fusion",
        }
      };

      return NextResponse.json({
        success: true,
        scan_id: scanId,
        gates: finalVerdictWithOverrides.gates ?? {
          crop_valid: visionResult.is_valid ?? true,
          crop_detected: `${visionResult.detected_crop ?? "Unknown"}`,
          growth_stage: "unknown",
          land_suitable: Boolean(landSuitability.is_suitable),
          land_suitability_score: Number(landSuitability.suitability_score ?? 0),
          land_warnings: Object.entries((landSuitability.warnings ?? {}) as Record<string, boolean>).filter(([, v]) => v).map(([k]) => k),
        },
        detection_scores: finalVerdictWithOverrides.detection_scores ?? {
          biotic: { percentage: Math.round(bioticScoreForLog * 100), disease_name_bn: null, subtype: null, disease_id: null },
          abiotic: { percentage: Math.round(abioticScore * 100), subtype: abioticResult.stress_subtype, spray_suppressed: !!finalVerdictWithOverrides.spray_suppressed, active_signals: abioticResult.active_signals },
          heavy_metal: {
            percentage: Number(heavyMetalResult.percentage ?? 0),
            metals: Array.isArray(heavyMetalResult.metal_types) ? heavyMetalResult.metal_types : [],
            severity: String(heavyMetalResult.severity ?? "low"),
            zone_risk: String(heavyMetalResult.zone_baseline_risk ?? "Low"),
          },
        },
        primary_cause: finalVerdictWithOverrides.primary_cause ?? (finalVerdictWithOverrides.disease_type === "Biotic" ? "biotic" : "abiotic"),
        secondary_cause: finalVerdictWithOverrides.secondary_cause ?? null,
        compound_stress: finalVerdictWithOverrides.compound_stress,
        community: finalVerdictWithOverrides.community ?? {
          nearby_verified_scans: communitySignal.total_nearby_scans ?? 0,
          area_trend_bn: communitySignal.area_trend_bn ?? null,
          epidemic_alert_active: communitySignal.epidemic_alert_active ?? false,
          epidemic_alert_message_bn: communitySignal.epidemic_alert_message_bn ?? null,
        },
        land_suitability: finalVerdictWithOverrides.land_suitability ?? {
          suitable: Boolean(landSuitability.is_suitable),
          score: Number(landSuitability.suitability_score ?? 0),
          reason_bn: typeof landSuitability.unsuitable_reason_bn === "string" ? landSuitability.unsuitable_reason_bn : null,
          adaptive_advice: englishOrNull(landSuitability.adaptive_strategy_bn),
        },
        spray_suppressed: finalVerdictWithOverrides.spray_suppressed,
        remedy_bn: finalVerdictWithOverrides.remedy_bn,
        secondary_advice_bn: finalVerdictWithOverrides.secondary_advice_bn,
        reasoning_bn: finalVerdictWithOverrides.reasoning_bn,
        confidence: finalVerdictWithOverrides.confidence,
        overrides_applied: finalVerdictWithOverrides.overrides_applied,
        source: finalVerdictWithOverrides.source ?? "diagnostic_engine",
        model_used: finalVerdictWithOverrides.model_used,
        diagnosis: finalVerdictWithOverrides.final_diagnosis,
        disease_type: finalVerdictWithOverrides.disease_type,
        reasoning: isRecord(finalVerdictWithOverrides.reasoning) ? finalVerdictWithOverrides.reasoning : null,
        heavy_metal_strategy: heavyMetalStrategy,
        context: {
          plume_score: plumeExposure.plumeScore.toFixed(3),
          exposure_hours_7d: plumeExposure.exposureHours,
          dominant_factory: plumeExposure.dominantFactory,
          abiotic_score: abioticScore.toFixed(3),
          weather: weatherStr,
          rag_cases_used: ragCasesUsed,
        },
        vision_analysis: visionAnalysisPayload,
        workplace_analysis: workplaceAnalysisPayload,
        research_telemetry: workplaceAnalysisPayload.research_telemetry,
        differential_shadow: differential,
        db_saved: !!scanLogId,
        heavy_metal_status: heavyMetalStatus,
        image_url: imageUrl,
      });
    }

  } catch (err: unknown) {
    logError(scanId, "AI Pipeline", err);
    console.log(`${"═".repeat(60)}\n`);
    return NextResponse.json(
      { success: false, message: "Server error. Please try again." },
      { status: 500 }
    );
  }
}
