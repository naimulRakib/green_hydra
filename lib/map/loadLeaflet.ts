// Browser-only. Loads the bundled Leaflet (no CDN, so maps work on a flaky network and
// offline-after-first-load) and exposes it as window.L for the imperative map code.
// Leaflet's CSS is imported once in app/globals.css.
let pending: Promise<unknown> | null = null

export function loadLeaflet(): Promise<unknown> {
  if (typeof window === 'undefined') return Promise.reject(new Error('loadLeaflet is browser-only'))
  const w = window as unknown as { L?: unknown }
  if (w.L) return Promise.resolve(w.L)
  pending ??= import('leaflet').then((mod) => {
    const L = (mod as { default?: unknown }).default ?? mod
    w.L = L
    return L
  }).catch((e) => { pending = null; throw e })
  return pending
}
