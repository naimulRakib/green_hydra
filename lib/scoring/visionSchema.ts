/**
 * Validation + normalisation for the merged vision/biotic model output.
 *
 * The model is asked for JSON, but nothing guarantees it. Every field the
 * pipeline uses is checked here; numbers are clamped to [0, 1]; enums are
 * checked against allowed values. Callers must treat `ok: false` as "no
 * usable model evidence", never as a diagnosis.
 */

export const BIOTIC_SUBTYPES = [
  'Biotic_Fungal', 'Biotic_Pest', 'Biotic_Viral', 'Biotic_Bacterial', 'None',
] as const
export type BioticSubtype = (typeof BIOTIC_SUBTYPES)[number]

/** Diagnostic features from plant-pathology field diagnosis (see research plan, Phase 2). */
export interface DiagnosticFeatures {
  /** Pathogen signs visible: spores, mycelium, ooze, insects/frass. */
  signs_present: boolean | null
  /** Lesion margin character. */
  lesion_margin: 'defined_with_halo' | 'defined_no_halo' | 'sharp_bleached' | 'diffuse' | 'none' | null
  /** Necrosis concentrated at leaf tips / margins. */
  tip_or_margin_burn: boolean | null
  /** Yellowing between veins with green veins. */
  interveinal_chlorosis: boolean | null
  /** Damage visible on more than one plant species in frame (weeds, neighbours). */
  multi_species_damage_visible: boolean | null
  image_quality: 'good' | 'poor' | null
}

export interface VisionBioticValidated {
  is_valid: boolean
  gatekeeper_reason: string | null
  detected_crop: string | null
  visual_symptoms: string
  biotic_score: number
  disease_type: 'Biotic' | 'None'
  stress_subtype: BioticSubtype
  confidence: number
  disease_name_en: string | null
  disease_name_bn: string | null
  weather_supports_disease: boolean
  reasoning_bn: string
  remedy_bn: string | null
  suggested_disease_id: string | null
  evidence_chain: unknown[]
  counter_evidence: string[]
  features: DiagnosticFeatures
}

export type ValidationResult =
  | { ok: true; value: VisionBioticValidated; warnings: string[] }
  | { ok: false; errors: string[] }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' && v !== 'null' ? v : null)
const bool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null)

function unit(v: unknown, name: string, errors: string[], warnings: string[]): number {
  const n = typeof v === 'string' ? Number(v) : v
  if (typeof n !== 'number' || !Number.isFinite(n)) {
    errors.push(`${name} must be a number in [0,1]`)
    return 0
  }
  if (n < 0 || n > 1) {
    // Some models answer in percent.
    if (n > 1 && n <= 100) {
      warnings.push(`${name} looked like a percentage (${n}); scaled to ${n / 100}`)
      return n / 100
    }
    warnings.push(`${name}=${n} clamped to [0,1]`)
    return Math.min(1, Math.max(0, n))
  }
  return n
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[]): T | null {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : null
}

export function validateVisionBiotic(raw: unknown): ValidationResult {
  const errors: string[] = []
  const warnings: string[] = []
  if (!isObj(raw)) return { ok: false, errors: ['response is not a JSON object'] }

  const isValid = bool(raw.is_valid)
  if (isValid === null) errors.push('is_valid must be boolean')

  // A rejected (non-plant) image only needs the gate fields.
  if (isValid === false) {
    return {
      ok: true,
      warnings,
      value: emptyValidated({ is_valid: false, gatekeeper_reason: str(raw.gatekeeper_reason) }),
    }
  }

  const bioticScore = unit(raw.biotic_score, 'biotic_score', errors, warnings)
  const confidence = unit(raw.confidence, 'confidence', errors, warnings)

  const diseaseType = oneOf(raw.disease_type, ['Biotic', 'None'] as const)
  if (!diseaseType) errors.push('disease_type must be "Biotic" or "None"')

  let subtype = oneOf(raw.stress_subtype, BIOTIC_SUBTYPES)
  if (!subtype) {
    if (raw.stress_subtype == null) {
      subtype = 'None'
      warnings.push('stress_subtype missing; set to None')
    } else {
      errors.push(`stress_subtype "${String(raw.stress_subtype)}" not allowed`)
      subtype = 'None'
    }
  }
  if (diseaseType === 'None' && subtype !== 'None') {
    warnings.push('disease_type None with a biotic subtype; subtype set to None')
    subtype = 'None'
  }

  const symptoms = str(raw.visual_symptoms)
  if (!symptoms) errors.push('visual_symptoms must be a non-empty string')

  const f = isObj(raw.features) ? raw.features : {}
  const features: DiagnosticFeatures = {
    signs_present: bool(f.signs_present),
    lesion_margin: oneOf(f.lesion_margin, ['defined_with_halo', 'defined_no_halo', 'sharp_bleached', 'diffuse', 'none'] as const),
    tip_or_margin_burn: bool(f.tip_or_margin_burn),
    interveinal_chlorosis: bool(f.interveinal_chlorosis),
    multi_species_damage_visible: bool(f.multi_species_damage_visible),
    image_quality: oneOf(f.image_quality, ['good', 'poor'] as const),
  }
  if (!isObj(raw.features)) warnings.push('features block missing')

  if (errors.length) return { ok: false, errors }

  return {
    ok: true,
    warnings,
    value: {
      is_valid: true,
      gatekeeper_reason: null,
      detected_crop: str(raw.detected_crop),
      visual_symptoms: symptoms as string,
      biotic_score: bioticScore,
      disease_type: diseaseType as 'Biotic' | 'None',
      stress_subtype: subtype,
      confidence,
      disease_name_en: str(raw.disease_name_en),
      disease_name_bn: str(raw.disease_name_bn),
      weather_supports_disease: raw.weather_supports_disease === true,
      reasoning_bn: str(raw.reasoning_bn) ?? '',
      remedy_bn: str(raw.remedy_bn),
      suggested_disease_id: str(raw.suggested_disease_id),
      evidence_chain: Array.isArray(raw.evidence_chain) ? raw.evidence_chain : [],
      counter_evidence: Array.isArray(raw.counter_evidence) ? raw.counter_evidence.filter((x): x is string => typeof x === 'string') : [],
      features,
    },
  }
}

function emptyValidated(over: Partial<VisionBioticValidated>): VisionBioticValidated {
  return {
    is_valid: true,
    gatekeeper_reason: null,
    detected_crop: null,
    visual_symptoms: '',
    biotic_score: 0,
    disease_type: 'None',
    stress_subtype: 'None',
    confidence: 0,
    disease_name_en: null,
    disease_name_bn: null,
    weather_supports_disease: false,
    reasoning_bn: '',
    remedy_bn: null,
    suggested_disease_id: null,
    evidence_chain: [],
    counter_evidence: [],
    features: {
      signs_present: null, lesion_margin: null, tip_or_margin_burn: null,
      interveinal_chlorosis: null, multi_species_damage_visible: null, image_quality: null,
    },
    ...over,
  }
}

/**
 * Safe result when the model gave no usable output: no biotic evidence, so
 * downstream logic cannot recommend fungicide on the basis of the image.
 */
export function unavailableVisionResult(reason: string): VisionBioticValidated & { _vision_unavailable: true; _reason: string } {
  return {
    ...emptyValidated({
      visual_symptoms: 'Image analysis unavailable',
      reasoning_bn: 'The photo could not be analysed. Do not spray any chemical based on this result. Take another photo or ask an agriculture extension officer.',
    }),
    _vision_unavailable: true,
    _reason: reason,
  }
}
