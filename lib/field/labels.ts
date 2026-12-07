// Bilingual labels shared by the field pages. Pure data, safe in server and
// client components. Format follows the app convention: English · বাংলা.
import type { Category } from './validate'

export const CATEGORY_LABELS: Record<Category, { en: string }> = {
  crop_health:   { en: 'Crop health' },
  pest_disease:  { en: 'Pest / disease' },
  water:         { en: 'Water' },
  soil:          { en: 'Soil' },
  smoke_air:     { en: 'Smoke / air' },
  flood_drought: { en: 'Flood / drought' },
  other:         { en: 'Other' },
}

export const SEVERITY_LABELS: Record<1 | 2 | 3, { en: string }> = {
  1: { en: 'Low' },
  2: { en: 'Medium' },
  3: { en: 'High' },
}

export const ROLE_LABELS: Record<'field_worker' | 'supervisor' | 'admin', { en: string }> = {
  field_worker: { en: 'Field worker' },
  supervisor:   { en: 'Supervisor' },
  admin:        { en: 'Admin' },
}

export const CAUSE_LABELS: Record<'biotic' | 'abiotic' | 'heavy_metal' | 'healthy' | 'unclear', { en: string }> = {
  biotic:      { en: 'Crop disease' },
  abiotic:     { en: 'Chemical injury' },
  heavy_metal: { en: 'Heavy metal' },
  healthy:     { en: 'Looks healthy' },
  unclear:     { en: "Can't tell" },
}

export const METHOD_LABELS: Record<'field_visual' | 'extension_officer' | 'lab_test', { en: string }> = {
  field_visual:      { en: 'Seen in the field' },
  extension_officer: { en: 'Extension officer opinion' },
  lab_test:          { en: 'Lab test' },
}

export const bi = (l: { en: string }) => l.en
