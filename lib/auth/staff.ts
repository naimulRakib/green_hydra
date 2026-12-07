// Server-only. Import only from server components and server actions —
// never from a 'use client' file. (The codebase doesn't use the `server-only`
// package elsewhere — e.g. app/utils/supabase/server.ts doesn't either — so
// this file follows that convention instead of adding a new dependency. It
// uses next/headers via createClient(), which already throws if evaluated
// in a client bundle.)
//
// Resolves the signed-in user's own staff_members row. Every server action
// that touches field_observations / scan_ground_truth must call
// requireStaff() itself: layouts protect pages, not server actions, and a
// server action can be invoked directly.
import { redirect } from 'next/navigation'
import { createClient } from '@/app/utils/supabase/server'

export type Role = 'field_worker' | 'supervisor' | 'admin'

export interface Staff {
  userId: string
  role: Role
  fullName: string
  zones: string[]
}

/** The caller's own staff row, or null if not signed in or not active staff. */
export async function getStaff(): Promise<Staff | null> {
  const supabase = await createClient()
  const { data: userData } = await supabase.auth.getUser()
  const user = userData?.user
  if (!user) return null

  const { data, error } = await supabase
    .from('staff_members')
    .select('user_id, role, full_name, assigned_zone_ids, is_active')
    .eq('user_id', user.id)
    .eq('is_active', true)
    .maybeSingle()

  if (error) {
    console.error('[staff] getStaff read error:', error.message, '| user:', user.id)
    return null
  }
  if (!data) return null

  return {
    userId: data.user_id as string,
    role: data.role as Role,
    fullName: data.full_name as string,
    zones: (data.assigned_zone_ids as string[] | null) ?? [],
  }
}

/**
 * Guards a page or server action. Redirects (never throws past this call)
 * when the caller is not signed in, or is signed in but not one of the
 * allowed roles.
 */
export async function requireStaff(allowed: Role[]): Promise<Staff> {
  const staff = await getStaff()
  if (!staff) redirect('/login')
  if (!allowed.includes(staff.role)) redirect('/dashboard')
  return staff
}
