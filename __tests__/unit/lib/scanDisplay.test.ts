import { describe, it, expect } from 'vitest'
import { toBullets, classifyScanError, failure, parseReplay, SCAN_TIMEOUT_MS, SCAN_SLOW_NOTICE_MS } from '@/lib/scanDisplay'

describe('toBullets', () => {
  it('splits Bengali sentences on the danda', () => {
    const r = toBullets('পাতায় দাগ আছে। বাতাস দক্ষিণ থেকে আসছে। কারখানা কাছে।')
    expect(r.shown).toEqual(['পাতায় দাগ আছে।', 'বাতাস দক্ষিণ থেকে আসছে।', 'কারখানা কাছে।'])
    expect(r.more).toEqual([])
  })

  it('splits English sentences but does not break decimals', () => {
    const r = toBullets('Soil pH is 6.5 here. Wind was from the south. Factory is 2.1 km away.')
    expect(r.shown).toEqual(['Soil pH is 6.5 here.', 'Wind was from the south.', 'Factory is 2.1 km away.'])
  })

  it('collapses lines past the visible limit', () => {
    const r = toBullets('A. B. C. D. E. F.', 4)
    expect(r.shown).toHaveLength(4)
    expect(r.more).toEqual(['E.', 'F.'])
  })

  it('returns nothing for empty, null and whitespace', () => {
    for (const v of ['', '   ', null, undefined]) expect(toBullets(v)).toEqual({ shown: [], more: [] })
  })

  it('keeps unpunctuated text as one line', () => {
    expect(toBullets('no punctuation here').shown).toEqual(['no punctuation here'])
  })
})

describe('classifyScanError', () => {
  it('our own timer wins over everything', () => {
    expect(classifyScanError(new DOMException('x', 'AbortError'), { timedOut: true, online: true }).kind).toBe('timeout')
    expect(classifyScanError(new TypeError('x'), { timedOut: true, online: false }).kind).toBe('timeout')
  })
  it('offline browser is offline', () => {
    expect(classifyScanError(new Error('x'), { timedOut: false, online: false }).kind).toBe('offline')
  })
  it('a fetch TypeError while "online" is still treated as a network problem', () => {
    expect(classifyScanError(new TypeError('Failed to fetch'), { timedOut: false, online: true }).kind).toBe('offline')
  })
  it('anything else is a server problem', () => {
    expect(classifyScanError(new SyntaxError('bad json'), { timedOut: false, online: true }).kind).toBe('server')
  })
  it('every failure has English and Bengali text and says the photo is kept', () => {
    for (const k of ['offline', 'timeout', 'server'] as const) {
      const f = failure(k)
      expect(f.en.length).toBeGreaterThan(10)
      expect(f.bn.length).toBeGreaterThan(10)
      expect(f.en).toContain('photo is still here')
    }
  })
})

describe('timing constants', () => {
  it('slow notice comes well before the timeout', () => {
    expect(SCAN_TIMEOUT_MS).toBe(65_000)
    expect(SCAN_SLOW_NOTICE_MS).toBeLessThan(SCAN_TIMEOUT_MS)
  })
})

describe('parseReplay', () => {
  const good = { meta: { schema: 1, captured_at: '2026-12-08T10:00:00Z', image: 'demo_biotic_leaf.jpg', commit: 'abc123' }, response: { success: true, primary_cause: 'biotic' } }
  it('accepts exactly what the capture button writes', () => {
    expect(parseReplay(good)).not.toBeNull()
  })
  it('refuses anything hand-made or malformed', () => {
    expect(parseReplay(null)).toBeNull()
    expect(parseReplay({})).toBeNull()
    expect(parseReplay({ ...good, meta: { ...good.meta, schema: 2 } })).toBeNull()
    expect(parseReplay({ ...good, meta: { ...good.meta, captured_at: 'yesterday' } })).toBeNull()
    expect(parseReplay({ ...good, meta: { ...good.meta, commit: undefined } })).toBeNull()
    expect(parseReplay({ ...good, response: { success: false } })).toBeNull()
    expect(parseReplay({ meta: good.meta })).toBeNull()
  })
})
