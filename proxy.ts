import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

/**
 * Keeps the Supabase session fresh. Access tokens last about an hour; without this a
 * server action (e.g. submitting an observation) after that hour sees a stale token.
 * It only refreshes cookies. It never redirects or blocks: each page and action still
 * does its own auth check (lib/auth/staff.ts, dashboard page).
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
        },
      },
    },
  )

  try {
    // getUser() validates with Supabase and triggers the refresh. Do not remove.
    await supabase.auth.getUser()
  } catch {
    // Supabase unreachable: serve the page anyway; the page's own check decides.
  }
  return response
}

export const config = {
  // Only pages and server actions that can need a session; skip static files and public demo assets.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|sw.js|demo/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|json)$).*)'],
}
