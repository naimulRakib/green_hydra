/**
 * Single threshold table for the diagnosis pipeline.
 * Mirror any change in AgroSentinel_v2_Pipeline_Spec.md (§9, §13).
 */
export const THRESHOLDS = {
  /** Ranked cause must reach this to be called primary; else "unknown". */
  PRIMARY: 0.35,
  /** Second-ranked cause must reach this to be reported as secondary. */
  SECONDARY: 0.20,
  /** Abiotic score at/above which the verdict is forced abiotic and spraying is suppressed. */
  ABIOTIC_OVERRIDE: 0.60,
  /** Plume score (0–0.5 scale) at/above which spraying is suppressed. */
  PLUME_SPRAY_SUPPRESS: 0.35,
  /** Biotic vs abiotic within this margin (both ≥ OVERLAP_MIN) → low-confidence warning. */
  OVERLAP_MARGIN: 0.15,
  OVERLAP_MIN: 0.30,
} as const

/** Heavy-metal score → severity. Used by scoring, strategy and alerts alike. */
export const METAL_SEVERITY = {
  critical: 0.70,
  high: 0.50,
  moderate: 0.30,
  /** "detected" flag */
  detected: 0.20,
} as const

export type MetalSeverity = 'critical' | 'high' | 'moderate' | 'low'

export function metalSeverity(score: number): MetalSeverity {
  if (score >= METAL_SEVERITY.critical) return 'critical'
  if (score >= METAL_SEVERITY.high) return 'high'
  if (score >= METAL_SEVERITY.moderate) return 'moderate'
  return 'low'
}
