// One popup layout for every Leaflet map: a small glyph badge, a title, optional subtitle,
// label/value rows and an optional note. Every value is escaped. Styled by .mp-* in globals.css.
import { KIND_META, escapeHtml, type PinKind } from './pinSvg'

export type PopupTone = 'neutral' | 'good' | 'warn' | 'bad'
export interface PopupRow { label: string; value: string | number | null | undefined; tone?: PopupTone }
export interface PopupInput {
  kind: PinKind
  title: string
  subtitle?: string
  rows?: PopupRow[]
  note?: string
  /** Pre-built, trusted HTML appended at the end (e.g. a link). Never pass user text here. */
  footerHtml?: string
}

export function glyphBadge(kind: PinKind, size = 22): string {
  const m = KIND_META[kind]
  return `<span class="mp-badge" style="background:${m.color};width:${size}px;height:${size}px" aria-hidden="true">` +
    `<svg width="${Math.round(size * 0.68)}" height="${Math.round(size * 0.68)}" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${m.glyph}"/></svg></span>`
}

export function popupHtml({ kind, title, subtitle, rows = [], note, footerHtml }: PopupInput): string {
  const body = rows
    .filter((r) => r.value !== undefined)
    .map((r) => `<div class="mp-row"><span>${escapeHtml(r.label)}</span><strong class="mp-${r.tone ?? 'neutral'}">${r.value == null || r.value === '' ? 'n/a' : escapeHtml(String(r.value))}</strong></div>`)
    .join('')
  return `<div class="mp">` +
    `<div class="mp-head">${glyphBadge(kind)}<div><div class="mp-title">${escapeHtml(title)}</div>` +
    (subtitle ? `<div class="mp-sub">${escapeHtml(subtitle)}</div>` : '') + `</div></div>` +
    (body ? `<div class="mp-rows">${body}</div>` : '') +
    (note ? `<p class="mp-note">${escapeHtml(note)}</p>` : '') +
    (footerHtml ?? '') +
    `</div>`
}
