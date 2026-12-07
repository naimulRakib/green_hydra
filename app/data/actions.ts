'use server'

// Runs the same partner feed as /api/export-partners, inside the server, for any
// signed in user. No API key is involved and none is sent to the browser. The
// feed itself only contains consenting farmers and no names or coordinates.
import { createClient as createAdmin } from '@supabase/supabase-js'
import { createClient } from '@/app/utils/supabase/server'
import { buildFeed, feedRows, normaliseRole, toCsv } from '@/lib/partners/feed'
import { loadFeedInput } from '@/lib/partners/load'

export type PreviewResult =
  | { ok: true; role: string; json: string; csv: string; rows: number; bytes: number }
  | { ok: false; error: string }

const ENTITY: Record<string, string> = {
  government: 'Demo partner: government',
  insurance: 'Demo partner: insurance',
  export: 'Demo partner: exporter',
  ngo: 'Demo partner: research NGO',
}

export async function previewFeed(roleInput: string): Promise<PreviewResult> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: 'Log in to run the live feed. The sample on this page shows its shape.' }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return { ok: false, error: 'The server is not configured for the feed.' }

  try {
    const role = normaliseRole(roleInput)
    const input = await loadFeedInput(createAdmin(url, key))
    const feed = buildFeed(role, ENTITY[role], input) as Record<string, unknown>
    const json = JSON.stringify(feed, null, 2)
    const rows = feedRows(feed)
    return { ok: true, role, json, csv: toCsv(rows), rows: rows.length, bytes: new TextEncoder().encode(json).length }
  } catch (e) {
    console.error('[data/previewFeed]', e instanceof Error ? e.message : e)
    return { ok: false, error: 'The feed could not be built. Try again.' }
  }
}
