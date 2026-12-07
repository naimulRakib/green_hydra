import { NextResponse } from 'next/server'
import { createClient } from '@/app/utils/supabase/server'

// The header's "Sign out" buttons POST here. POST only, so a stray link or
// image tag can't log someone out. 303 turns the POST into a GET on /login.
export async function POST(request: Request) {
  const supabase = await createClient()
  await supabase.auth.signOut()
  return NextResponse.redirect(new URL('/login', request.url), { status: 303 })
}
