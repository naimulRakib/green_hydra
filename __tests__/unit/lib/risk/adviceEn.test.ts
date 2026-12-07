import { describe, expect, it } from 'vitest'
import { adviceEn } from '@/lib/risk/adviceEn'

describe('adviceEn', () => {
  it('translates the stored low risk advice sentence by sentence', () => {
    expect(adviceEn('স্বাভাবিক অবস্থা। নিয়মিত পর্যবেক্ষণ চালিয়ে যান।', 'LOW'))
      .toBe('Conditions are normal. Keep checking the field regularly.')
  })

  it('translates the heavy metal advice', () => {
    expect(adviceEn('মাটির pH যাচাই করে সমন্বয় করুন। জৈব পদার্থ (কম্পোস্ট) দিন এবং নিম্ন-শোষণশীল ফসলে রোটেশন করুন।', 'MEDIUM'))
      .toBe('Test the soil pH and correct it. Add organic matter such as compost, and rotate to crops that take up less metal.')
  })

  it('falls back to the level advice when a sentence is unknown', () => {
    expect(adviceEn('অজানা বাক্য।', 'HIGH')).toBe('Take precautions soon.')
  })

  it('keeps English text and handles empty input', () => {
    expect(adviceEn('Already English.', 'LOW')).toBe('Already English.')
    expect(adviceEn(null, 'CRITICAL')).toBe('Act now. Ask an agriculture officer for advice.')
    expect(adviceEn(null, null)).toBeNull()
  })
})
