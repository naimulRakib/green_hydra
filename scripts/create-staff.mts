/**
 * Make an existing account a field-team member (or change their role/zones).
 *
 *   node --env-file=.env.local scripts/create-staff.mts \
 *        --email worker@example.com --role field_worker --name "Full Name" --zones ZONE1,ZONE2
 *
 * --role   field_worker | supervisor | admin
 * --zones  comma list of kb_zones.zone_id; only used for field_worker
 * --dry    print what would change, write nothing
 *
 * The person must already have signed up at /signup. Uses the service-role
 * key, so run it only on a trusted machine. It never prints the key.
 */
import { createClient } from '@supabase/supabase-js'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const flag = (name: string) => process.argv.includes(`--${name}`)

const ROLES = ['field_worker', 'supervisor', 'admin'] as const
type Role = (typeof ROLES)[number]

function die(msg: string): never {
  console.error(`✗ ${msg}`)
  process.exit(1)
}

const email = arg('email')?.trim().toLowerCase()
const role = arg('role') as Role | undefined
const name = arg('name')?.trim()
const zones = (arg('zones') ?? '').split(',').map((z) => z.trim()).filter(Boolean)

if (!email || !role || !name) die('Usage: --email <email> --role <field_worker|supervisor|admin> --name "<full name>" [--zones Z1,Z2] [--dry]')
if (!ROLES.includes(role)) die(`--role must be one of ${ROLES.join(', ')}`)

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) die('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set (use node --env-file=.env.local).')

const admin = createClient(url, key, { auth: { persistSession: false } })

// Find the auth user by email (paged: the admin API has no email filter).
let userId: string | null = null
for (let page = 1; page <= 50 && !userId; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 })
  if (error) die(`Could not list users: ${error.message}`)
  userId = data.users.find((u) => u.email?.toLowerCase() === email)?.id ?? null
  if (data.users.length < 200) break
}
if (!userId) die(`No account for ${email}. They must sign up at /signup first.`)

// Warn (don't block) about zone ids that don't exist, since zone_id has no FK.
if (role === 'field_worker' && zones.length) {
  const { data: known, error } = await admin.from('kb_zones').select('zone_id').in('zone_id', zones)
  if (error) console.warn(`⚠ Could not verify zones: ${error.message}`)
  else {
    const missing = zones.filter((z) => !known?.some((k) => k.zone_id === z))
    if (missing.length) die(`Unknown zone id(s): ${missing.join(', ')}`)
  }
}
if (role === 'field_worker' && zones.length === 0) console.warn('⚠ field_worker with no zones can log in but cannot submit reports yet.')

const row = {
  user_id: userId,
  role,
  full_name: name,
  assigned_zone_ids: role === 'field_worker' ? zones : [],
  is_active: true,
}
console.log(flag('dry') ? 'DRY RUN, would upsert:' : 'Upserting:', { ...row, user_id: `${userId.slice(0, 8)}…` })
if (flag('dry')) process.exit(0)

const { error } = await admin.from('staff_members').upsert(row, { onConflict: 'user_id' })
if (error) die(`Upsert failed: ${error.message}. Has the field_team migration been applied?`)
console.log(`✓ ${name} is now ${role}.`)
