// Pure helpers for the scan result screen. No React, no I/O: unit-tested.

/**
 * Splits a paragraph of reasoning into short bullet lines (sentence enders:
 * the Bengali danda "।", ".", "!", "?"). Returns the first `visible` lines
 * and the rest separately, so a long explanation can be collapsed.
 */
export function toBullets(text: string | null | undefined, visible = 4): { shown: string[]; more: string[] } {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim()
  if (!clean) return { shown: [], more: [] }
  // Split after an ender that is followed by space; keep the ender with its sentence.
  // Do not split decimals ("6.5") or abbreviations written without a following space.
  const parts = clean.split(/(?<=[।!?]|\.(?=\s))\s+/).map((s) => s.trim()).filter(Boolean)
  const lines = parts.length ? parts : [clean]
  return { shown: lines.slice(0, visible), more: lines.slice(visible) }
}

export type ScanFailureKind = 'offline' | 'timeout' | 'server'

export interface ScanFailure {
  kind: ScanFailureKind
  en: string
  bn: string
}

const FAILURES: Record<ScanFailureKind, Omit<ScanFailure, 'kind'>> = {
  offline: {
    en: 'No internet connection. Check your signal, then try again. Your photo is still here.',
    bn: 'ইন্টারনেট সংযোগ নেই। সিগনাল দেখে আবার চেষ্টা করুন। আপনার ছবি এখানেই আছে।',
  },
  timeout: {
    en: 'The scan took too long and was stopped. Try again. Your photo is still here.',
    bn: 'স্ক্যানে অনেক সময় লাগায় বন্ধ করা হয়েছে। আবার চেষ্টা করুন। আপনার ছবি এখানেই আছে।',
  },
  server: {
    en: 'The server could not finish this scan. Try again in a moment. Your photo is still here.',
    bn: 'সার্ভার স্ক্যানটি শেষ করতে পারেনি। একটু পরে আবার চেষ্টা করুন। আপনার ছবি এখানেই আছে।',
  },
}

export function failure(kind: ScanFailureKind): ScanFailure {
  return { kind, ...FAILURES[kind] }
}

/**
 * Decides which of the three failures an error is.
 *  - AbortError raised by OUR timer  → timeout
 *  - the browser reports offline, or fetch itself rejected (TypeError) → offline
 *  - anything else (bad status, unreadable body) → server
 * `timedOut` is passed in by the caller because an AbortError alone cannot say who aborted.
 */
export function classifyScanError(err: unknown, opts: { timedOut: boolean; online: boolean }): ScanFailure {
  if (opts.timedOut) return failure('timeout')
  if (!opts.online) return failure('offline')
  if (err instanceof TypeError) return failure('offline') // fetch() rejects with TypeError when the network is unreachable
  return failure('server')
}

/** A little over the server's 60 s route limit (maxDuration), so a legitimate slow scan is not abandoned by the browser first. */
export const SCAN_TIMEOUT_MS = 65_000
/** After this long, tell the person it is still working (never before: no fake progress). */
export const SCAN_SLOW_NOTICE_MS = 15_000

export interface ReplayFile {
  meta: { schema: 1; captured_at: string; image: string; commit: string }
  response: Record<string, unknown> & { success: true }
}

/** A replay is only usable if it is exactly what the capture button writes. Anything else is refused. */
export function parseReplay(raw: unknown): ReplayFile | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as { meta?: Record<string, unknown>; response?: Record<string, unknown> }
  if (!r.meta || r.meta.schema !== 1 || typeof r.meta.captured_at !== 'string' || Number.isNaN(Date.parse(r.meta.captured_at))) return null
  if (typeof r.meta.image !== 'string' || typeof r.meta.commit !== 'string') return null
  if (!r.response || r.response.success !== true) return null
  return raw as ReplayFile
}
