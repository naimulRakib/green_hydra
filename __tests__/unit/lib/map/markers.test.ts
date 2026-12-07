import { describe, it, expect } from 'vitest'
import { PIN_KINDS, KIND_META, pinHtml, pinBox, bubbleStyle, escapeHtml } from '@/lib/map/pinSvg'
import { BASEMAPS, DEFAULT_BASEMAP, tileOptions } from '@/lib/map/basemaps'
import { pinIcon, zoneBubble } from '@/lib/map/markers'

describe('pin kinds', () => {
  it('every kind has a colour, a glyph and a bilingual label', () => {
    for (const k of PIN_KINDS) {
      const m = KIND_META[k]
      expect(m.color).toMatch(/^#[0-9a-f]{6}$/i)
      expect(m.glyph.length).toBeGreaterThan(5)
      expect(m.label.en).toBeTruthy()
    }
  })

  it('uses the design-token cause colours for the three causes', () => {
    expect(KIND_META.scan_biotic.color).toBe('#2f7d3f')
    expect(KIND_META.scan_chem.color).toBe('#b25d0c')
    expect(KIND_META.scan_metal.color).toBe('#5a4f8f')
  })

  it('never uses emoji in a pin', () => {
    for (const k of PIN_KINDS) {
      expect(pinHtml({ kind: k, severity: 3, label: 'x' })).not.toMatch(/\p{Extended_Pictographic}/u)
    }
  })
})

describe('pinHtml', () => {
  it('draws the severity badge for 2 and 3 only, always with a "!"', () => {
    expect(pinHtml({ kind: 'water', severity: 1 })).not.toContain('<text')
    expect(pinHtml({ kind: 'water' })).not.toContain('<text')
    expect(pinHtml({ kind: 'water', severity: 2 })).toContain('#d9892b')
    const high = pinHtml({ kind: 'water', severity: 3 })
    expect(high).toContain('#a62a22')
    expect(high).toContain('>!</text>')
  })

  it('escapes labels so user text cannot inject markup', () => {
    const html = pinHtml({ kind: 'observation', label: '<img src=x onerror=alert(1)>' })
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;img')
    expect(escapeHtml(`"a" & 'b'`)).toBe('&quot;a&quot; &amp; &#39;b&#39;')
  })

  it('scales with size and has a sane minimum', () => {
    expect(pinBox(36)).toEqual({ w: 36, h: 46 })
    expect(pinBox(72).h).toBe(92)
    expect(pinBox(2).w).toBe(20)
  })
})

describe('bubbleStyle', () => {
  it('grows with count but is clamped', () => {
    expect(bubbleStyle(4, 0).radiusM).toBeGreaterThan(bubbleStyle(1, 0).radiusM)
    expect(bubbleStyle(1_000_000, 0).radiusM).toBe(6000)
  })

  it('colours by high-severity share, and no data is neutral, not green', () => {
    expect(bubbleStyle(5, 0.1).color).toBe('#2f7d3f')
    expect(bubbleStyle(5, 0.3).color).toBe('#b8731a')
    expect(bubbleStyle(5, 0.9).color).toBe('#a62a22')
    expect(bubbleStyle(0, 0).color).toBe('#5d6c61')
  })

  it('survives NaN and out-of-range input', () => {
    const s = bubbleStyle(NaN, NaN)
    expect(Number.isFinite(s.radiusM)).toBe(true)
    expect(bubbleStyle(5, 7).color).toBe('#a62a22')
    expect(bubbleStyle(5, -3).color).toBe('#2f7d3f')
  })
})

describe('basemaps', () => {
  it('defaults to the illustrated basemap and exposes tile options', () => {
    expect(DEFAULT_BASEMAP).toBe('illustrated')
    for (const b of Object.values(BASEMAPS)) for (const t of ['{z}', '{x}', '{y}']) expect(b.url).toContain(t)
    expect(tileOptions().maxNativeZoom).toBeLessThanOrEqual(tileOptions().maxZoom)
    expect(tileOptions('satellite').maxNativeZoom).toBeLessThanOrEqual(tileOptions('satellite').maxZoom)
  })

  it('uses no provider that needs an API key (CARTO stamps a watermark without one)', () => {
    for (const b of Object.values(BASEMAPS)) expect(b.url).not.toMatch(/cartocdn|carto\.com/)
  })
})

describe('pinIcon (Leaflet)', () => {
  it('returns the same DivIcon instance for the same kind, severity and size', () => {
    const a = pinIcon({ kind: 'farm', severity: 2 })
    const b = pinIcon({ kind: 'farm', severity: 2 })
    expect(a).toBe(b)
    expect(pinIcon({ kind: 'farm', severity: 3 })).not.toBe(a)
    expect(pinIcon({ kind: 'farm', severity: 2, size: 48 })).not.toBe(a)
  })

  it('does not cache labelled icons (labels are unbounded)', () => {
    expect(pinIcon({ kind: 'zone', label: 'A' })).not.toBe(pinIcon({ kind: 'zone', label: 'A' }))
  })

  it('anchors the tip of the pin on the point', () => {
    const icon = pinIcon({ kind: 'water' })
    expect(icon.options.iconAnchor).toEqual([18, 44])
    expect(icon.options.iconSize).toEqual([36, 46])
  })
})

describe('zoneBubble (Leaflet)', () => {
  it('returns a circle and a name chip at the zone centre', () => {
    const [circle, chip] = zoneBubble({ lat: 23.8, lng: 90.4, nameEn: 'Savar', nameBn: 'সাভার', count: 4, highShare: 0.5 })
    expect(circle.getLatLng().lat).toBeCloseTo(23.8)
    expect(circle.getRadius()).toBe(bubbleStyle(4, 0.5).radiusM)
    expect(chip.getLatLng().lng).toBeCloseTo(90.4)
    const html = String((chip.options.icon as { options: { html?: string } }).options.html)
    expect(html).toContain('Savar')
    expect(html).not.toContain('সাভার')
  })
})
