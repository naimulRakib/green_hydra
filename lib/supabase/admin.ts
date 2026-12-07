// Service-role Supabase client: bypasses RLS entirely. Import this ONLY
// from server actions that have already called requireStaff(['admin']) —
// never expose it to a code path reachable without that check.
import { createClient } from '@supabase/supabase-js'

export function createAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )
}
