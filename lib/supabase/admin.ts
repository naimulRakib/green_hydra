// Service-role Supabase client: bypasses RLS entirely. Import this ONLY on the server,
// and only after an authorisation check: requireStaff([...]) for staff tools, or, for a
// user's own rows, auth.getUser() from the session cookie with every query filtered to
// that user's id (see app/components/ScanHistory.tsx). Never pass it an id from the client.
import { createClient } from '@supabase/supabase-js'

export function createAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )
}
