// Bilingual labels shared by the field pages. Pure data, safe in server and
// client components. Format follows the app convention: English · বাংলা.
import type { Category } from './validate'

export const CATEGORY_LABELS: Record<Category, { en: string; bn: string }> = {
  crop_health:   { en: 'Crop health',    bn: 'ফসলের অবস্থা' },
  pest_disease:  { en: 'Pest / disease', bn: 'পোকা / রোগ' },
  water:         { en: 'Water',          bn: 'পানি' },
  soil:          { en: 'Soil',           bn: 'মাটি' },
  smoke_air:     { en: 'Smoke / air',    bn: 'ধোঁয়া / বাতাস' },
  flood_drought: { en: 'Flood / drought', bn: 'বন্যা / খরা' },
  other:         { en: 'Other',          bn: 'অন্যান্য' },
}

export const SEVERITY_LABELS: Record<1 | 2 | 3, { en: string; bn: string }> = {
  1: { en: 'Low',    bn: 'কম' },
  2: { en: 'Medium', bn: 'মাঝারি' },
  3: { en: 'High',   bn: 'বেশি' },
}

export const ROLE_LABELS: Record<'field_worker' | 'supervisor' | 'admin', { en: string; bn: string }> = {
  field_worker: { en: 'Field worker', bn: 'মাঠকর্মী' },
  supervisor:   { en: 'Supervisor',   bn: 'সুপারভাইজার' },
  admin:        { en: 'Admin',        bn: 'অ্যাডমিন' },
}

export const CAUSE_LABELS: Record<'biotic' | 'abiotic' | 'heavy_metal' | 'healthy' | 'unclear', { en: string; bn: string }> = {
  biotic:      { en: 'Crop disease',     bn: 'ফসলের রোগ' },
  abiotic:     { en: 'Chemical injury',  bn: 'রাসায়নিক ক্ষতি' },
  heavy_metal: { en: 'Heavy metal',      bn: 'ভারী ধাতু' },
  healthy:     { en: 'Looks healthy',    bn: 'সুস্থ দেখাচ্ছে' },
  unclear:     { en: "Can't tell",       bn: 'বোঝা যাচ্ছে না' },
}

export const METHOD_LABELS: Record<'field_visual' | 'extension_officer' | 'lab_test', { en: string; bn: string }> = {
  field_visual:      { en: 'Seen in the field',       bn: 'মাঠে দেখে' },
  extension_officer: { en: 'Extension officer opinion', bn: 'কৃষি কর্মকর্তার মত' },
  lab_test:          { en: 'Lab test',                bn: 'ল্যাব পরীক্ষা' },
}

export const bi = (l: { en: string; bn: string }) => `${l.en} · ${l.bn}`
