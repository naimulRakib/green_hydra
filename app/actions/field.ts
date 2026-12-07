'use server'

import { createClient } from '@/app/utils/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireStaff, type Role } from '@/lib/auth/staff'
import { validateObservation, type ObservationInput } from '@/lib/field/validate'
import { revalidatePath } from 'next/cache'

// ─────────────────────────────────────────────────────────────────
// Shared result shape, matching the rest of app/actions/*.ts
// (see app/actions/riskActions.ts / confirmScan.ts): { success, data? }
// on success, { success: false, error } on failure. error is bilingual.
// ─────────────────────────────────────────────────────────────────

type ActionResult<T = undefined> =
  | { success: true; data: T }
  | { success: false; error: string }

function fail(error: string): ActionResult<never> {
  return { success: false, error }
}

// ── Submit a ground observation ─────────────────────────────────────────

export async function submitObservation(
  input: ObservationInput
): Promise<ActionResult<{ id: string; clientId: string }>> {
  const staff = await requireStaff(['field_worker', 'supervisor', 'admin'])

  const validated = validateObservation(input)
  if (!validated.ok) {
    const firstError = Object.values(validated.errors)[0]
    return fail(firstError ?? 'তথ্য সঠিক নয়। · Invalid input.')
  }
  const v = validated.value

  const supabase = await createClient()

  // Retry-safe: if this client_id was already inserted (e.g. the first
  // submit succeeded but the response was lost), return the existing row
  // instead of erroring.
  const { data: existing } = await supabase
    .from('field_observations')
    .select('id, client_id')
    .eq('client_id', v.clientId)
    .maybeSingle()

  if (existing) {
    return { success: true, data: { id: existing.id as string, clientId: existing.client_id as string } }
  }

  const { data, error } = await supabase
    .from('field_observations')
    .insert({
      client_id: v.clientId,
      worker_id: staff.userId,
      zone_id: v.zoneId,
      land_id: v.landId,
      location: `SRID=4326;POINT(${v.lng} ${v.lat})`,
      gps_accuracy_m: v.gpsAccuracyM,
      category: v.category,
      severity: v.severity,
      crop_id: v.cropId,
      measurements: v.measurements,
      notes: v.notes,
      photo_path: v.photoPath,
    })
    .select('id, client_id')
    .single()

  if (error) {
    console.error('[field] submitObservation insert failed:', error.message, '| worker:', staff.userId)
    return fail('জমা দিতে সমস্যা হয়েছে। আবার চেষ্টা করুন। · Could not submit. Please try again.')
  }

  revalidatePath('/field')
  revalidatePath('/field/manage')
  return { success: true, data: { id: data.id as string, clientId: data.client_id as string } }
}

// ── Review an observation (supervisor/admin) ─────────────────────────────

export async function reviewObservation(
  id: string,
  decision: 'verify' | 'reject',
  note?: string
): Promise<ActionResult<undefined>> {
  const staff = await requireStaff(['supervisor', 'admin'])

  if (note != null && note.length > 500) {
    return fail('নোট ৫০০ অক্ষরের মধ্যে হতে হবে। · Note must be 500 characters or fewer.')
  }

  const supabase = await createClient()
  const { error, count } = await supabase
    .from('field_observations')
    .update({
      status: decision === 'verify' ? 'verified' : 'rejected',
      reviewed_by: staff.userId,
      reviewed_at: new Date().toISOString(),
      review_note: note?.trim() || null,
    }, { count: 'exact' })
    .eq('id', id)
    .eq('status', 'submitted') // can't re-review something already decided

  if (error) {
    console.error('[field] reviewObservation failed:', error.message, '| id:', id)
    return fail('রিভিউ সম্ভব হয়নি। · Could not record the review.')
  }
  if (count === 0) {
    return fail('এই পর্যবেক্ষণ আগেই রিভিউ করা হয়েছে, বা আপনার নিজের জমা দেওয়া। · Already reviewed, or it is your own submission.')
  }

  revalidatePath('/field/manage')
  return { success: true, data: undefined }
}

// ── List scans available to blind-label ──────────────────────────────────

export interface ReviewScan {
  scanId: string
  createdAt: string
  cropId: string | null
  imageUrl: string | null
  lat: number | null
  lng: number | null
  zoneId: string | null
}

export async function listReviewScans(days = 30): Promise<ActionResult<ReviewScan[]>> {
  await requireStaff(['field_worker', 'supervisor', 'admin'])

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('scans_for_review', { p_days: days })

  if (error) {
    console.error('[field] listReviewScans failed:', error.message)
    return fail('স্ক্যান লোড করা যায়নি। · Could not load scans.')
  }

  const rows = (data ?? []) as Array<{
    scan_id: string; created_at: string; crop_id: string | null; image_url: string | null
    lat: number | null; lng: number | null; zone_id: string | null
  }>

  return {
    success: true,
    data: rows.map((r) => ({
      scanId: r.scan_id,
      createdAt: r.created_at,
      cropId: r.crop_id,
      imageUrl: r.image_url,
      lat: r.lat,
      lng: r.lng,
      zoneId: r.zone_id,
    })),
  }
}

// ── Blind ground-truth label for a farmer scan ───────────────────────────

const OBSERVED_CAUSES = ['biotic', 'abiotic', 'heavy_metal', 'healthy', 'unclear'] as const
type ObservedCause = (typeof OBSERVED_CAUSES)[number]
const METHODS = ['field_visual', 'extension_officer', 'lab_test'] as const
type Method = (typeof METHODS)[number]

export interface ScanVerdictSummary {
  stressType: string | null
  bioticScore: number | null
  abioticScore: number | null
  heavyMetalScore: number | null
  aiConfidence: number | null
}

export async function submitGroundTruth(
  scanId: string,
  observedCause: string,
  method: string,
  labReference?: string,
  notes?: string
): Promise<ActionResult<{ verdict: ScanVerdictSummary | null }>> {
  const staff = await requireStaff(['field_worker', 'supervisor', 'admin'])

  if (!OBSERVED_CAUSES.includes(observedCause as ObservedCause)) {
    return fail('কারণ নির্বাচন সঠিক নয়। · Invalid observed cause.')
  }
  if (!METHODS.includes(method as Method)) {
    return fail('পদ্ধতি নির্বাচন সঠিক নয়। · Invalid method.')
  }
  if (notes != null && notes.length > 1000) {
    return fail('নোট ১০০০ অক্ষরের মধ্যে হতে হবে। · Notes must be 1000 characters or fewer.')
  }

  const supabase = await createClient()

  // Label is recorded BEFORE we ever read the model's verdict below — this
  // is what keeps the label blind. The insert itself is RLS-gated by
  // can_review_scan(), so a worker outside the scan's zone (and not a
  // supervisor/admin) cannot label it at all.
  const { error: insertError } = await supabase
    .from('scan_ground_truth')
    .insert({
      scan_id: scanId,
      worker_id: staff.userId,
      observed_cause: observedCause,
      method,
      lab_reference: labReference?.trim() || null,
      notes: notes?.trim() || null,
    })

  if (insertError) {
    if (insertError.code === '23505') {
      return fail('আপনি এই স্ক্যান আগেই লেবেল করেছেন। · You already labelled this scan.')
    }
    console.error('[field] submitGroundTruth insert failed:', insertError.message, '| scan:', scanId)
    return fail('লেবেল সংরক্ষণ করা যায়নি। · Could not save the label.')
  }

  // Now — and only now — reveal the model's verdict for this scan.
  const { data: verdictRows, error: verdictError } = await supabase.rpc('scan_verdict_for_labeller', {
    p_scan: scanId,
  })

  if (verdictError) {
    // The label is already saved; a failed reveal is not a failed submission.
    console.error('[field] scan_verdict_for_labeller failed:', verdictError.message, '| scan:', scanId)
    return { success: true, data: { verdict: null } }
  }

  const row = (verdictRows ?? [])[0] as
    | { stress_type: string | null; biotic_score: number | null; abiotic_score: number | null; heavy_metal_score: number | null; ai_confidence: number | null }
    | undefined

  return {
    success: true,
    data: {
      verdict: row
        ? {
            stressType: row.stress_type,
            bioticScore: row.biotic_score,
            abioticScore: row.abiotic_score,
            heavyMetalScore: row.heavy_metal_score,
            aiConfidence: row.ai_confidence,
          }
        : null,
    },
  }
}

// ── Admin: staff management (service role) ───────────────────────────────

export interface StaffRow {
  userId: string
  role: Role
  fullName: string
  phone: string | null
  organisation: string | null
  assignedZoneIds: string[]
  isActive: boolean
}

export async function listStaff(): Promise<ActionResult<StaffRow[]>> {
  await requireStaff(['admin'])
  const supabase = await createClient() // RLS already allows admin to see every row

  const { data, error } = await supabase
    .from('staff_members')
    .select('user_id, role, full_name, phone, organisation, assigned_zone_ids, is_active')
    .order('full_name')

  if (error) {
    console.error('[field] listStaff failed:', error.message)
    return fail('টিম লোড করা যায়নি। · Could not load the team.')
  }

  return {
    success: true,
    data: (data ?? []).map((r) => ({
      userId: r.user_id as string,
      role: r.role as Role,
      fullName: r.full_name as string,
      phone: r.phone as string | null,
      organisation: r.organisation as string | null,
      assignedZoneIds: (r.assigned_zone_ids as string[] | null) ?? [],
      isActive: r.is_active as boolean,
    })),
  }
}

/**
 * Adds an existing auth user (they must have already signed up via
 * /signup) as a staff member. Uses the service role because staff_members
 * has no insert RLS policy for ordinary clients by design (see the
 * migration's comment).
 */
export async function addStaff(
  email: string,
  role: Role,
  fullName: string,
  zoneIds: string[]
): Promise<ActionResult<undefined>> {
  await requireStaff(['admin'])

  const trimmedEmail = email.trim().toLowerCase()
  const trimmedName = fullName.trim()
  if (!trimmedEmail || !trimmedName) {
    return fail('ইমেইল ও নাম আবশ্যক। · Email and name are required.')
  }
  if (!(['field_worker', 'supervisor', 'admin'] as Role[]).includes(role)) {
    return fail('ভূমিকা সঠিক নয়। · Invalid role.')
  }

  const admin = createAdminClient()

  // Supabase's admin API has no "get user by email" filter in older
  // versions; list and match defensively instead of assuming one exists.
  let targetUserId: string | null = null
  let page = 1
  while (!targetUserId && page <= 20) {
    const { data: list, error: listError } = await admin.auth.admin.listUsers({ page, perPage: 200 })
    if (listError) {
      console.error('[field] addStaff listUsers failed:', listError.message)
      return fail('ব্যবহারকারী খুঁজতে সমস্যা হয়েছে। · Could not look up the user.')
    }
    const match = list.users.find((u) => u.email?.toLowerCase() === trimmedEmail)
    if (match) targetUserId = match.id
    if (list.users.length < 200) break
    page++
  }

  if (!targetUserId) {
    return fail('এই ইমেইল দিয়ে কোনো একাউন্ট নেই। আগে সাইন আপ করতে হবে। · No account with this email. They must sign up first.')
  }

  const { error } = await admin
    .from('staff_members')
    .upsert({
      user_id: targetUserId,
      role,
      full_name: trimmedName,
      assigned_zone_ids: zoneIds,
      is_active: true,
    }, { onConflict: 'user_id' })

  if (error) {
    console.error('[field] addStaff upsert failed:', error.message)
    return fail('টিম সদস্য যোগ করা যায়নি। · Could not add the team member.')
  }

  revalidatePath('/field/manage')
  return { success: true, data: undefined }
}

export async function setStaffZones(userId: string, zoneIds: string[]): Promise<ActionResult<undefined>> {
  await requireStaff(['admin'])
  const admin = createAdminClient()

  const { error } = await admin
    .from('staff_members')
    .update({ assigned_zone_ids: zoneIds })
    .eq('user_id', userId)

  if (error) {
    console.error('[field] setStaffZones failed:', error.message)
    return fail('জোন পরিবর্তন করা যায়নি। · Could not change zones.')
  }

  revalidatePath('/field/manage')
  return { success: true, data: undefined }
}

export async function setStaffActive(userId: string, isActive: boolean): Promise<ActionResult<undefined>> {
  const staff = await requireStaff(['admin'])
  if (userId === staff.userId && !isActive) {
    return fail('নিজেকে নিষ্ক্রিয় করা যাবে না। · You cannot deactivate yourself.')
  }

  const admin = createAdminClient()
  const { error } = await admin
    .from('staff_members')
    .update({ is_active: isActive })
    .eq('user_id', userId)

  if (error) {
    console.error('[field] setStaffActive failed:', error.message)
    return fail('স্ট্যাটাস পরিবর্তন করা যায়নি। · Could not change status.')
  }

  revalidatePath('/field/manage')
  return { success: true, data: undefined }
}
