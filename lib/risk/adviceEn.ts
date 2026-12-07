// The database function behind farm_risk_scores writes its advice in Bengali
// (advice_bn). The app shows English, so known sentences are translated here.
// If any sentence is unknown, the whole advice falls back to the plain advice for
// the risk level, so the screen never shows half a translation.

const SENTENCES: Record<string, string> = {
  'স্বাভাবিক অবস্থা।': 'Conditions are normal.',
  'নিয়মিত পর্যবেক্ষণ চালিয়ে যান।': 'Keep checking the field regularly.',
  'নিয়মিত পর্যবেক্ষণ করুন এবং সতর্ক থাকুন।': 'Check the field regularly and stay alert.',
  'দ্রুত সতর্কতামূলক ব্যবস্থা নিন।': 'Take precautions soon.',
  'তাৎক্ষণিক ব্যবস্থা নিন!': 'Act now.',
  'বিশেষজ্ঞের পরামর্শ নিন।': 'Ask an agriculture officer for advice.',
  'মাটির pH যাচাই করে সমন্বয় করুন।': 'Test the soil pH and correct it.',
  'জৈব পদার্থ (কম্পোস্ট) দিন এবং নিম্ন-শোষণশীল ফসলে রোটেশন করুন।': 'Add organic matter such as compost, and rotate to crops that take up less metal.',
}

const BY_LEVEL: Record<string, string> = {
  LOW: 'Conditions are normal. Keep checking the field regularly.',
  MEDIUM: 'Check the field regularly and stay alert.',
  HIGH: 'Take precautions soon.',
  CRITICAL: 'Act now. Ask an agriculture officer for advice.',
}

/** English advice for a stored advice_bn value and risk level. */
export function adviceEn(adviceBn: string | null | undefined, level?: string | null): string | null {
  const text = (adviceBn ?? '').trim()
  const fallback = level ? BY_LEVEL[level.toUpperCase()] ?? null : null
  if (!text) return fallback
  if (!/[ঀ-৿]/.test(text)) return text
  const parts = text.match(/[^।!]+[।!]?/g)?.map((s) => s.trim()).filter(Boolean) ?? []
  const out = parts.map((s) => SENTENCES[s])
  return out.every(Boolean) ? out.join(' ') : fallback
}
