import { describe, it, expect } from 'vitest'
import { popupHtml, glyphBadge } from '@/lib/map/popup'

describe('popupHtml', () => {
  it('escapes every user value', () => {
    const h = popupHtml({ kind: 'factory', title: '<b>x</b>', rows: [{ label: 'Name', value: '"><img src=x>' }] })
    expect(h).not.toContain('<img')
    expect(h).not.toContain('<b>x</b>')
  })
  it('shows n/a for null values and skips undefined rows', () => {
    const h = popupHtml({ kind: 'farm', title: 'Farm', rows: [{ label: 'A', value: null }, { label: 'B', value: undefined }] })
    expect(h).toContain('n/a')
    expect(h).not.toContain('>B<')
  })
  it('uses an SVG glyph, not an emoji', () => {
    expect(glyphBadge('water')).toContain('<svg')
    expect(popupHtml({ kind: 'water', title: 'Well' })).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u)
  })
})
