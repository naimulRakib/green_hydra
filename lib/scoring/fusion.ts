/**
 * Three-way differential: biotic disease vs acute chemical injury vs chronic
 * heavy-metal stress, by naive-Bayes fusion of independent evidence channels.
 *
 *   log P(c | e) ∝ log P(c) + Σ_k log LR_k(c)
 *
 * Each channel contributes a likelihood ratio per class. The channels and their
 * direction follow standard field diagnosis of abiotic vs biotic injury:
 *   - pathogen signs and defined, haloed lesions → biotic (Agrios, Plant Pathology 5e)
 *   - sharp-edged bleaching, tip/margin burn, damage across species, wind
 *     alignment with a source → air-pollutant injury (Flagler 1998; Weinstein &
 *     Davison 2004 for fluoride tip burn)
 *   - diffuse interveinal chlorosis + stunting on contaminated soil / irrigation
 *     → chronic metal toxicity
 *
 * IMPORTANT: the likelihood-ratio VALUES below are expert priors chosen for
 * direction and rough strength. They are NOT fitted. They must be calibrated
 * on labelled pilot data (scripts/eval) before any accuracy is claimed.
 *
 * Missing evidence (null) contributes nothing; it never counts as negative.
 */

import type { DiagnosticFeatures } from './visionSchema'

export type StressClass = 'biotic' | 'chemical' | 'metal'
export const CLASSES: StressClass[] = ['biotic', 'chemical', 'metal']

type LR = Record<StressClass, number>

/** Expert-prior likelihood ratios. Values > 1 favour the class. */
export const LIKELIHOOD_RATIOS = {
  signs_present:        { true: { biotic: 6, chemical: 0.3, metal: 0.3 }, false: { biotic: 0.6, chemical: 1.2, metal: 1.2 } },
  margin_halo:          { biotic: 3, chemical: 0.5, metal: 0.6 },
  margin_defined:       { biotic: 1.8, chemical: 0.8, metal: 0.7 },
  margin_sharp_bleached:{ biotic: 0.5, chemical: 3, metal: 0.8 },
  margin_diffuse:       { biotic: 0.7, chemical: 0.8, metal: 2.5 },
  tip_or_margin_burn:   { true: { biotic: 0.7, chemical: 2.5, metal: 1.1 }, false: { biotic: 1.1, chemical: 0.8, metal: 1 } },
  interveinal_chlorosis:{ true: { biotic: 0.7, chemical: 0.9, metal: 2.5 }, false: { biotic: 1, chemical: 1, metal: 0.8 } },
  multi_species:        { true: { biotic: 0.3, chemical: 3, metal: 1.8 }, false: { biotic: 1.4, chemical: 0.7, metal: 0.9 } },
  /** Per unit exposure index (0–1), applied as LR^index. */
  plume_per_unit:       { biotic: 0.6, chemical: 6, metal: 1.3 },
  humid_wet:            { biotic: 2, chemical: 0.9, metal: 1 },
  verified_metal_report:{ critical: { biotic: 0.7, chemical: 1, metal: 8 }, high: { biotic: 0.8, chemical: 1, metal: 5 }, moderate: { biotic: 0.9, chemical: 1, metal: 2.5 }, low: { biotic: 1, chemical: 1, metal: 1.3 } },
  zone_metal_risk:      { High: { biotic: 1, chemical: 1, metal: 2 }, Medium: { biotic: 1, chemical: 1, metal: 1.4 } },
  effluent_irrigation:  { biotic: 0.9, chemical: 1.3, metal: 2 },
  sudden_onset:         { true: { biotic: 0.6, chemical: 2.5, metal: 0.4 }, false: { biotic: 1.2, chemical: 0.6, metal: 1.4 } },
  lesions_growing:      { true: { biotic: 3, chemical: 0.4, metal: 0.8 }, false: { biotic: 0.5, chemical: 1.6, metal: 1.2 } },
} as const

export interface FusionEvidence {
  features?: Partial<DiagnosticFeatures> | null
  /** Relative plume exposure index in [0, 1) from lib/scoring/plume. */
  plumeExposureIndex?: number | null
  humidityPct?: number | null
  consecutiveWetDays?: number | null
  /** Severity of the latest VERIFIED (lab/agronomist) metal report, if any. */
  verifiedMetalSeverity?: 'critical' | 'high' | 'moderate' | 'low' | null
  zoneMetalRisk?: 'High' | 'Medium' | 'Low' | null
  /** Farmer reports irrigation from an effluent-contaminated canal. */
  effluentIrrigation?: boolean | null
  /** Farmer reports damage appeared suddenly (within ~1–2 days). */
  suddenOnset?: boolean | null
  /** From a re-scan: lesion area grew between visits. */
  lesionsGrowing?: boolean | null
}

export interface FusionOptions {
  priors?: Record<StressClass, number>
  /** Abstain when top-1 minus top-2 posterior is below this. */
  abstainMargin?: number
  /** Abstain when the top posterior is below this. */
  minTop?: number
}

export interface ChannelContribution {
  channel: string
  /** log-LR contribution per class */
  logLR: Record<StressClass, number>
}

export interface FusionResult {
  posterior: Record<StressClass, number>
  top: StressClass
  decision: StressClass | 'uncertain'
  margin: number
  /** Channels sorted by how strongly they pushed toward the top class. */
  drivers: ChannelContribution[]
  channelsUsed: number
  /** Suggested way to confirm the decision in the field/lab. */
  confirmBy: string
}

export const DEFAULT_PRIORS: Record<StressClass, number> = { biotic: 0.5, chemical: 0.3, metal: 0.2 }

const CONFIRM: Record<StressClass | 'uncertain', string> = {
  biotic: 'Check for spores/ooze with a hand lens; confirm with the Upazila agriculture officer before any fungicide.',
  chemical: 'Look for the same burn on weeds/other crops on the factory-facing side; note dates of smoke or effluent; leaf tissue S/F test if available.',
  metal: 'Soil test (portable XRF or ICP-MS via a partner lab) and irrigation water test before the next planting.',
  uncertain: 'Evidence is mixed: do not spray. Re-photograph in 3 days and answer the field questions (other species affected? sudden?).',
}

function add(acc: Record<StressClass, number>, lr: LR, name: string, out: ChannelContribution[], power = 1) {
  const logLR = {} as Record<StressClass, number>
  for (const c of CLASSES) {
    const v = power * Math.log(lr[c])
    logLR[c] = v
    acc[c] += v
  }
  out.push({ channel: name, logLR })
}

export function fuseEvidence(ev: FusionEvidence, opts: FusionOptions = {}): FusionResult {
  const priors = opts.priors ?? DEFAULT_PRIORS
  const L = LIKELIHOOD_RATIOS
  const logp: Record<StressClass, number> = {
    biotic: Math.log(priors.biotic), chemical: Math.log(priors.chemical), metal: Math.log(priors.metal),
  }
  const used: ChannelContribution[] = []
  const f = ev.features ?? {}

  if (f.signs_present != null) add(logp, L.signs_present[String(f.signs_present) as 'true' | 'false'], 'signs_present', used)
  switch (f.lesion_margin) {
    case 'defined_with_halo': add(logp, L.margin_halo, 'lesion_margin:halo', used); break
    case 'defined_no_halo': add(logp, L.margin_defined, 'lesion_margin:defined', used); break
    case 'sharp_bleached': add(logp, L.margin_sharp_bleached, 'lesion_margin:sharp_bleached', used); break
    case 'diffuse': add(logp, L.margin_diffuse, 'lesion_margin:diffuse', used); break
  }
  if (f.tip_or_margin_burn != null) add(logp, L.tip_or_margin_burn[String(f.tip_or_margin_burn) as 'true' | 'false'], 'tip_or_margin_burn', used)
  if (f.interveinal_chlorosis != null) add(logp, L.interveinal_chlorosis[String(f.interveinal_chlorosis) as 'true' | 'false'], 'interveinal_chlorosis', used)
  if (f.multi_species_damage_visible != null) add(logp, L.multi_species[String(f.multi_species_damage_visible) as 'true' | 'false'], 'multi_species', used)

  if (ev.plumeExposureIndex != null && ev.plumeExposureIndex > 0) {
    add(logp, L.plume_per_unit, 'plume_exposure', used, Math.min(1, ev.plumeExposureIndex))
  }
  if (ev.humidityPct != null && ev.consecutiveWetDays != null && ev.humidityPct > 85 && ev.consecutiveWetDays >= 3) {
    add(logp, L.humid_wet, 'humid_wet_weather', used)
  }
  if (ev.verifiedMetalSeverity) add(logp, L.verified_metal_report[ev.verifiedMetalSeverity], `verified_metal_report:${ev.verifiedMetalSeverity}`, used)
  if (ev.zoneMetalRisk === 'High' || ev.zoneMetalRisk === 'Medium') add(logp, L.zone_metal_risk[ev.zoneMetalRisk], `zone_metal_risk:${ev.zoneMetalRisk}`, used)
  if (ev.effluentIrrigation === true) add(logp, L.effluent_irrigation, 'effluent_irrigation', used)
  if (ev.suddenOnset != null) add(logp, L.sudden_onset[String(ev.suddenOnset) as 'true' | 'false'], 'sudden_onset', used)
  if (ev.lesionsGrowing != null) add(logp, L.lesions_growing[String(ev.lesionsGrowing) as 'true' | 'false'], 'lesions_growing', used)

  // softmax
  const m = Math.max(...CLASSES.map((c) => logp[c]))
  const z = CLASSES.reduce((s, c) => s + Math.exp(logp[c] - m), 0)
  const posterior = Object.fromEntries(CLASSES.map((c) => [c, Math.exp(logp[c] - m) / z])) as Record<StressClass, number>

  const ranked = [...CLASSES].sort((a, b) => posterior[b] - posterior[a])
  const top = ranked[0]
  const margin = posterior[ranked[0]] - posterior[ranked[1]]
  const abstainMargin = opts.abstainMargin ?? 0.2
  const minTop = opts.minTop ?? 0.5
  // Never decide from priors alone; require a clear winner above the floor.
  const decision = used.length === 0 || margin < abstainMargin || posterior[top] <= minTop ? 'uncertain' : top

  const drivers = [...used].sort((a, b) => {
    const push = (x: ChannelContribution) => x.logLR[top] - Math.max(...CLASSES.filter((c) => c !== top).map((c) => x.logLR[c]))
    return push(b) - push(a)
  })

  return { posterior, top, decision, margin, drivers, channelsUsed: used.length, confirmBy: CONFIRM[decision] }
}
