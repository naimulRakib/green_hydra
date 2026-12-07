# ICECE 2026 build plan: field team, map style, scan results

Status: plan only, written 2026-12-07. Implementation to be done step by step,
one commit per step, on branch `icece-2026`.

## 0. Facts this plan is built on

**Event.** ICECE 2026 (14th Int. Conf. on Electrical and Computer Engineering),
BUET, Dhaka, **10–12 December 2026**. All paper deadlines have passed. The
relevant entry is the **Student Project Showcasing and Competition**. Its date,
slot length and setup (table, screen, power, Wi‑Fi) are **not confirmed**.
Email iceceorg@eee.buet.ac.bd today and read the showcase flyer
(icece.org.bd/2026/pdf/ICECE_2026_Student_Project_Showcasing_Flyer_Slogan.pdf).

**Time available.** About 2.5 working days. Code freeze: **Dec 9, 12:00**.
Everything after that is rehearsal and backup.

**Codebase baseline (checked 2026-12-07).**
- `tsc --noEmit` clean; `vitest` 66/66 pass; eslint 0 errors, 18 warnings.
- No role system: every signed-in user is a farmer. No `proxy.ts` / middleware.
- `kb_zones` has `center_lat/center_lng` but **no polygon**: zones are drawn
  as bubbles around the centre, not as boundaries.
- `scan_logs.verification_status` is set by the farmer (`confirmScan.ts`).
- `eval/results/` is empty: there are no measured accuracy numbers yet.
- Maps: `OverviewMap.tsx` (1303 lines, imperative Leaflet, ArcGIS satellite),
  `LeafletMapInner.tsx` (OSM tiles), `HeavyMetalMap.tsx`,
  `ecogrid/widgets/EcoGridMapClient.tsx`.
- Scan demo: `DiseaseScanner.tsx` demo buttons load `/demo_*_leaf.jpg` and call
  the live `/api/diagnose` (Gemini). If venue internet fails, the demo fails.

## 1. Rules for whoever writes the code

1. **Do not change diagnosis logic** in `app/api/diagnose/route.ts` or
   `lib/scoring/*`. This plan is UI, data collection and access control only.
2. **No invented numbers anywhere.** No accuracy, user counts, "farmers helped",
   or progress percentages unless they come from the database or `npm run eval`.
3. **Demo data is always labelled.** Any seeded row has `is_demo = true` and
   shows a "Demo data · ডেমো ডেটা" badge. Demo rows are excluded from eval.
4. **Recorded results are never shown as live.** See C3.
5. After every step run, and do not commit unless all pass:
   `npx tsc --noEmit && npm test && npm run lint && npm run build`
6. Bilingual labels follow the existing pattern: `English · বাংলা`.
7. Small commits, one per step below, message `feat(field): …` etc.

## 2. Priority

| Tier | Must be done by | Contents |
|---|---|---|
| P0 | Dec 9 12:00 | A1–A5, B1–B3, C1–C3, D1–D3, E |
| P1 | only if P0 is done and rehearsed | A6, A7, B4, D4, D5 |
| P2 | after the conference | offline queue, eval from ground truth, zone polygons |

If time runs short, cut from the bottom of P0's list *within each workstream*,
never cut E (rehearsal and backup).

---

## A. Field team system (P0)

Three roles. Farmers stay as they are (no row in `staff_members`).

| Role | Can do |
|---|---|
| `field_worker` | Submit ground observations in assigned zones; label farmer scans in assigned zones (blind) |
| `supervisor` | Everything above in any zone; review (verify/reject) other people's observations; see the team |
| `admin` | Everything above; add staff and assign zones |

### A1. Database migration

File: `supabase/migrations/20261207000000_field_team.sql`.

**First**, in the Supabase SQL editor, confirm the keys the foreign keys point at:

```sql
select tc.table_name, kcu.column_name, tc.constraint_type
from information_schema.table_constraints tc
join information_schema.key_column_usage kcu using (constraint_name, table_schema)
where tc.table_schema = 'public'
  and tc.table_name in ('scan_logs','farmer_lands','kb_zones','farmers')
  and tc.constraint_type in ('PRIMARY KEY','UNIQUE');
```

Expected: `scan_logs.id`, `farmer_lands.land_id`, `farmers.id` are primary keys.
If any is not, drop that `references` clause and validate in the server action.
`zone_id` deliberately has **no** foreign key; it is validated in code.

```sql
-- ── Staff ──────────────────────────────────────────────────────────────
create table if not exists public.staff_members (
  user_id           uuid primary key references auth.users(id) on delete cascade,
  role              text not null check (role in ('field_worker','supervisor','admin')),
  full_name         text not null,
  phone             text,
  organisation      text,
  assigned_zone_ids text[] not null default '{}',
  is_active         boolean not null default true,
  created_at        timestamptz not null default now()
);
alter table public.staff_members enable row level security;

-- Helpers read only the caller's own row. security definer avoids RLS recursion.
create or replace function public.staff_role()
returns text language sql stable security definer
set search_path = public, extensions as $$
  select role from public.staff_members where user_id = auth.uid() and is_active
$$;

create or replace function public.staff_zones()
returns text[] language sql stable security definer
set search_path = public, extensions as $$
  select coalesce(
    (select assigned_zone_ids from public.staff_members
      where user_id = auth.uid() and is_active), '{}'::text[])
$$;

revoke all on function public.staff_role()  from public, anon;
revoke all on function public.staff_zones() from public, anon;
grant execute on function public.staff_role()  to authenticated;
grant execute on function public.staff_zones() to authenticated;

create policy staff_select on public.staff_members for select to authenticated
  using (user_id = auth.uid() or public.staff_role() in ('supervisor','admin'));
-- No insert/update/delete policies: staff changes go through the service role only.

-- ── Ground observations ────────────────────────────────────────────────
create table if not exists public.field_observations (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid not null unique,              -- generated on the device; makes retries safe
  worker_id     uuid not null references public.staff_members(user_id),
  zone_id       varchar,
  land_id       uuid references public.farmer_lands(land_id) on delete set null,
  location      geography(Point, 4326) not null,
  gps_accuracy_m real,
  observed_at   timestamptz not null default now(),
  category      text not null check (category in
                  ('crop_health','pest_disease','water','soil','smoke_air','flood_drought','other')),
  severity      smallint not null check (severity between 1 and 3),
  crop_id       varchar,
  measurements  jsonb not null default '{}'::jsonb,
  notes         text check (char_length(notes) <= 1000),
  photo_path    text,
  status        text not null default 'submitted' check (status in ('submitted','verified','rejected')),
  reviewed_by   uuid references public.staff_members(user_id),
  reviewed_at   timestamptz,
  review_note   text check (char_length(review_note) <= 500),
  is_demo       boolean not null default false,
  created_at    timestamptz not null default now()
);
create index if not exists field_obs_zone_time on public.field_observations (zone_id, observed_at desc);
create index if not exists field_obs_status    on public.field_observations (status);
create index if not exists field_obs_location  on public.field_observations using gist (location);
alter table public.field_observations enable row level security;

create policy obs_select on public.field_observations for select to authenticated
  using (worker_id = auth.uid() or public.staff_role() in ('supervisor','admin'));

create policy obs_insert on public.field_observations for insert to authenticated
  with check (
    worker_id = auth.uid()
    and public.staff_role() is not null
    and status = 'submitted' and reviewed_by is null and reviewed_at is null
    and is_demo = false
    and (public.staff_role() in ('supervisor','admin') or zone_id = any(public.staff_zones()))
  );

-- Reviewers may change only the review columns, and never on their own rows.
revoke update on public.field_observations from authenticated;
grant  update (status, reviewed_by, reviewed_at, review_note) on public.field_observations to authenticated;
create policy obs_review on public.field_observations for update to authenticated
  using (public.staff_role() in ('supervisor','admin') and worker_id <> auth.uid())
  with check (reviewed_by = auth.uid() and status in ('verified','rejected'));

-- ── Blind ground-truth labels for farmer scans ─────────────────────────
create table if not exists public.scan_ground_truth (
  id             uuid primary key default gen_random_uuid(),
  scan_id        uuid not null references public.scan_logs(id) on delete cascade,
  worker_id      uuid not null references public.staff_members(user_id),
  observed_cause text not null check (observed_cause in
                   ('biotic','abiotic','heavy_metal','healthy','unclear')),
  method         text not null check (method in ('field_visual','extension_officer','lab_test')),
  lab_reference  text,
  notes          text check (char_length(notes) <= 1000),
  is_demo        boolean not null default false,
  created_at     timestamptz not null default now(),
  unique (scan_id, worker_id)
);
alter table public.scan_ground_truth enable row level security;

-- Which scans a staff member may label: consented farmers, in their zones.
create or replace function public.can_review_scan(p_scan uuid)
returns boolean language sql stable security definer
set search_path = public, extensions as $$
  select exists (
    select 1
    from public.scan_logs s
    join public.farmers f on f.id = s.farmer_id
    left join public.farmer_lands l on l.land_id = s.land_id
    where s.id = p_scan
      and public.staff_role() is not null
      and f.data_sharing_consent = true
      and (public.staff_role() in ('supervisor','admin')
           or coalesce(l.zone_id, f.zone_id) = any(public.staff_zones()))
  )
$$;

-- The review list returns NO model output, so labels are blind by construction.
create or replace function public.scans_for_review(p_days int default 30)
returns table (scan_id uuid, created_at timestamptz, crop_id varchar,
               image_url text, lat double precision, lng double precision, zone_id varchar)
language sql stable security definer
set search_path = public, extensions as $$
  select s.id, s.created_at, s.crop_id, s.image_url,
         st_y(s.scan_location::geometry), st_x(s.scan_location::geometry),
         coalesce(l.zone_id, f.zone_id)
  from public.scan_logs s
  join public.farmers f on f.id = s.farmer_id
  left join public.farmer_lands l on l.land_id = s.land_id
  where public.staff_role() is not null
    and f.data_sharing_consent = true
    and s.scan_location is not null
    and s.created_at >= now() - make_interval(days => greatest(1, least(p_days, 365)))
    and (public.staff_role() in ('supervisor','admin')
         or coalesce(l.zone_id, f.zone_id) = any(public.staff_zones()))
    and not exists (select 1 from public.scan_ground_truth g
                    where g.scan_id = s.id and g.worker_id = auth.uid())
  order by s.created_at desc
  limit 100
$$;

revoke all on function public.can_review_scan(uuid)  from public, anon;
revoke all on function public.scans_for_review(int)  from public, anon;
grant execute on function public.can_review_scan(uuid) to authenticated;
grant execute on function public.scans_for_review(int) to authenticated;

create policy gt_select on public.scan_ground_truth for select to authenticated
  using (worker_id = auth.uid() or public.staff_role() in ('supervisor','admin'));
create policy gt_insert on public.scan_ground_truth for insert to authenticated
  with check (worker_id = auth.uid() and is_demo = false and public.can_review_scan(scan_id));
```

**Storage.** In the Supabase dashboard create a **private** bucket
`field-photos` (5 MB limit, `image/jpeg,image/webp`). Then:

```sql
create policy "field photos: upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'field-photos'
              and (storage.foldername(name))[1] = auth.uid()::text
              and public.staff_role() is not null);
create policy "field photos: read" on storage.objects for select to authenticated
  using (bucket_id = 'field-photos'
         and ((storage.foldername(name))[1] = auth.uid()::text
              or public.staff_role() in ('supervisor','admin')));
```

Photo path: `{user_id}/{client_id}.jpg`. Display with `createSignedUrl(path, 3600)`.

**Check `scan_logs.image_url`.** If it is a storage path, not a public URL, the
review page must sign it with the service role in a server action. Find out
before building A4.

**Acceptance:** run the migration on a branch/staging project first. As a
farmer account, `select * from field_observations` returns 0 rows and
`select public.scans_for_review()` returns 0 rows. As a field worker, inserting
into a zone you are not assigned to fails.

Also regenerate `app/types/database.types.ts` (or add the three table types by
hand if the generator is not set up).

### A2. Role helpers

`lib/auth/staff.ts` (server only; import only from server components and actions):

- `getStaff(): Promise<{ userId: string; role: Role; fullName: string; zones: string[] } | null>`,
  using the existing `app/utils/supabase/server.ts` client. It reads the
  caller's own `staff_members` row.
- `requireStaff(allowed: Role[])`: no user → `redirect('/login')`. User but
  not staff, or wrong role → `redirect('/dashboard')`.
- `type Role = 'field_worker' | 'supervisor' | 'admin'`.

**Layouts do not protect server actions.** Every action in A3 calls
`requireStaff` itself.

### A3. Validation and server actions

`lib/field/validate.ts`: pure functions with no I/O, unit-tested in
`__tests__/unit/lib/field/validate.test.ts`:

- `validateObservation(input) → { ok: true, value } | { ok: false, errors: Record<field, string> }`
  - lat in [20.5, 26.7], lng in [88.0, 92.7] (Bangladesh bounding box)
  - category/severity from the enums above
  - measurements whitelist by category:
    - water: `colour` (`clear|green|brown|black|red|other`), `odour` bool, `fish_kill` bool
    - soil: `ph` number in [3, 10], `ec_ds_m` number in [0, 30]
    - smoke_air: `smoke_seen` bool, `from_direction` (`N|NE|E|SE|S|SW|W|NW`)
    - crop_health / pest_disease: `pct_plants_affected` integer in [0, 100], `growth_stage` text ≤ 40
    - Unknown keys are dropped, not stored.
  - notes ≤ 1000 chars, trimmed.
- `nearestZone(lat, lng, zones)`: nearest `kb_zones` centre (haversine).
  Pure, tested.

`app/actions/field.ts` (`'use server'`):

| Action | Role | Notes |
|---|---|---|
| `submitObservation(formData)` | any staff | validate → insert with `client_id` from the form; on unique-violation return the existing row (retry-safe) |
| `reviewObservation(id, decision, note)` | supervisor, admin | sets `status, reviewed_by, reviewed_at, review_note` |
| `submitGroundTruth(scanId, cause, method, labRef?, notes?)` | any staff | after insert, return the model's verdict for that scan so the UI can reveal it **after** the label is stored |
| `listReviewScans()` | any staff | `rpc('scans_for_review')` |
| `addStaff / setStaffZones / setStaffActive` | admin | the only actions using the service-role key; re-check `admin` first |

All actions return `{ ok: true, data } | { ok: false, message }`, with bilingual
messages, and never throw to the client. Call `revalidatePath('/field')` after writes.

Service role: reuse any existing helper that reads `SUPABASE_SERVICE_ROLE_KEY`
(grep first). Otherwise create `lib/supabase/admin.ts` and import it only from
`app/actions/field.ts` admin functions.

### A4. Field pages (mobile-first; they will be shown on a phone)

```
app/field/layout.tsx          requireStaff(['field_worker','supervisor','admin']); header with name, role, zone chips
app/field/page.tsx            Home: two big buttons + "My recent submissions" + small map of my points
app/field/new/page.tsx        New observation form
app/field/verify/page.tsx     Blind scan labelling
app/field/manage/page.tsx     requireStaff(['supervisor','admin']): Review queue | Team | Coverage map
app/field/loading.tsx         skeleton
app/field/error.tsx           "Something went wrong · কিছু ভুল হয়েছে" + Try again
```

**New observation** (one scrolling page, big tap targets ≥ 48 px, high contrast for sunlight):

1. Location: auto GPS on load (reuse `LiveGpsButton` logic) showing accuracy
   ("±12 m"). If accuracy > 100 m or permission is denied, show a mini map and
   let the worker tap a point. The zone is auto-picked with `nearestZone`
   among assigned zones and can be changed.
2. Category: seven icon tiles.
3. Severity: three buttons, Low / Medium / High · কম / মাঝারি / বেশি.
4. Measurements: only the fields for the chosen category (see A3).
5. Photo (optional): `<input type="file" accept="image/*" capture="environment">`.
   Resize on the client to ≤ 1600 px JPEG q 0.8 with a canvas. This also strips
   EXIF location. Upload to `field-photos/{uid}/{client_id}.jpg` **before**
   calling the action, and pass `photo_path`.
6. Notes.
7. Submit: disable the button while pending (`useActionState`). On success,
   show a toast and route to `/field`. On failure, keep every field filled.

`client_id = crypto.randomUUID()` is created once when the form mounts, so a
double tap or retry never creates duplicates.

**Verify (blind labelling).** These cards show the leaf photo, crop, date and a
mini map pin, and **never the model's result**. Choices: Disease / Chemical
injury / Heavy metal / Healthy / Can't tell, plus method and optional lab
reference. After submit, reveal "The model said: …" for learning. Explain the
reason on the page in one line: "You label first so the comparison is fair."

**Manage.**
- Review queue: `submitted` observations not by me, newest first, each with
  Verify / Reject and an optional note.
- Team (admin only): list, add by email (an existing auth user), edit zones
  with a multi-select of `kb_zones`, deactivate.
- Coverage map: see B3. Zone bubble size = number of observations in the last
  14 days, and colour = share of high severity.
- "Download verified observations (CSV)". Reuse the pattern in `app/actions/exportData.ts`.

### A5. Accounts and demo data

`scripts/create-staff.mts --email --role --name --zones Z1,Z2`: uses the
service role, finds the auth user by email (it must exist; sign up via
`/signup` first), and upserts `staff_members`.

Create: one `field_worker` (two real zones near the demo farmer), one `supervisor`.
Add both to `DemoLogin.tsx` if examiners should try them.

Observations shown at the showcase should be **real**: the team goes to a
real field on Dec 8 and submits 10–20 actual observations from a phone. That is
the strongest thing to show judges. If some must be seeded, insert them with
the service role and `is_demo = true`. The UI then shows the Demo badge.

### A6 (P1). Show verified field reports to farmers

A security-definer function `verified_observations_near(lat, lng, radius_m)`
returns category, severity, observed_at, location and **no worker identity**.
Add a "Field team report · মাঠকর্মীর রিপোর্ট" pin layer to the farmer map.
This closes the loop: worker submits → supervisor verifies → farmer sees.

### A7 (P1). Header link

Show "Field team" in the app header only when `getStaff()` is non-null.

---

## B. Map style: illustrated, clean, consistent (P0)

Goal: a flat, friendly "illustrated" look that still reads as a professional
tool. One marker style everywhere. Each cause keeps its existing colour
(`--biotic`, `--chem`, `--metal`).

### B1. `lib/map/basemaps.ts`

```ts
export const BASEMAPS = {
  illustrated: {
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
    attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
    subdomains: 'abcd', maxZoom: 20,
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri', maxZoom: 19,
  },
} as const
```

The illustrated basemap is the default on every map. Satellite becomes a toggle
(the plume view in `OverviewMap` keeps it available).

### B2. `lib/map/markers.ts`: one icon factory

- `pinIcon({ kind, severity?, label?, size? = 36 }): L.DivIcon`
- kinds: `farm | factory | water | observation | scan_biotic | scan_chem | scan_metal | worker | zone`
- Visual rules (this is the style, apply it everywhere):
  - Teardrop pin, flat fill in the kind's colour, **2.5 px white outline**,
    one soft shadow `drop-shadow(0 2px 3px rgba(23,35,27,.3))`.
  - A white glyph inside: hand-written inline SVG paths, 16 px.
    **No emoji** (they render differently on every OS and projector).
  - Severity is a small ring badge at the top right (1 = none, 2 = amber, 3 = red).
  - No gradients, no glow, no animation except a 120 ms hover scale.
- **Cache** icons in a `Map<string, L.DivIcon>` keyed by
  `kind|severity|size`, so markers are created once.
- `zoneBubble(zone, { count, highShare })`: `L.circle` with fill opacity 0.18,
  a 2.5 px stroke in the same hue, plus a label chip divIcon:
  "Zone name · বাংলা নাম" and the count.
- Unit test: same args return the same icon instance; every kind has a colour and glyph.

CSS in `app/globals.css` (new section "Map kit"): `.as-pin`, `.as-chip`, popup
restyle (`.leaflet-popup-content-wrapper` radius 14 px, `--shadow-2`, body
font), legend card, and `@media (prefers-reduced-motion: reduce)` to disable
the hover scale.

`app/components/map/MapLegend.tsx`: a small React overlay card listing only
the kinds present on the current map.

### B3. Apply the kit

In this order. Stop after each one and check it in the browser:
1. New `app/components/map/FieldMap.tsx` (used by `/field` and `/field/manage`).
   React-leaflet, `preferCanvas`, loaded with `dynamic(..., { ssr: false })`.
2. `LeafletMapInner.tsx` (ImpactMap): swap tiles and icons.
3. `HeavyMetalMap.tsx`, `EcoGridMapClient.tsx`: swap tiles and icons.
4. `OverviewMap.tsx`: **swap only** the tile URL, add the satellite toggle,
   and replace `L.divIcon` HTML with `pinIcon(...)`. Do not restructure this
   1300-line file.

Performance rules for every map:
- The map container has a fixed height (no layout shift).
- More than 300 points: use `L.circleMarker` on the canvas renderer, not DOM divIcons.
- Remove layers on unmount and dependency change (existing refs already do this; keep it).

### B4 (P1). Mini "where the evidence came from" map on the scan result

A static, non-interactive Leaflet view: the farm pin, nearby factory pins
and the wind-cone polygon the server already returned. If the response has no
geometry, do not render it.

---

## C. Scan results: clear, fast, honest (P0)

### C1. Result layout (`ScanVerdict.tsx` + where it is used in `DiseaseScanner.tsx`)

Order on screen:
1. **Verdict card**: cause name, colour, "Spray: allowed / blocked" pill,
   confidence only if returned, labelled "model's own confidence".
2. **Three cause bars**: already there. Keep the label "evidence score, not probability".
3. **Why**: the existing reasoning, as 3–5 short bullet lines. Collapse anything longer.
4. **What to do / how to confirm**: the existing `CONFIRM` text.
5. B4 mini map (P1).

Scroll the verdict into view when it arrives (`scrollIntoView({ behavior: 'smooth', block: 'start' })`,
and `'auto'` when the user prefers reduced motion).

### C2. Loading and errors

- `AbortController` with a 65 s timeout (server route limit is 60 s) on the `/api/diagnose` fetch.
- While waiting: a neutral spinner and the honest text "Analysing photo and
  local data… · ছবি ও স্থানীয় তথ্য বিশ্লেষণ হচ্ছে". **No fake progress bar or
  fake stage ticks.**
- Errors have three distinct messages: no internet, timeout, server error.
  Each has Retry. The chosen photo is kept, so the user does not re-pick it.

### C3. Demo images and saved runs

- When a demo image is used, the result shows the chip "Demo image · ডেমো ছবি".
  It is still a live analysis.
- **Saved run** (the backup if venue internet fails):
  - Add a button "Save this result as replay" that appears **only when**
    `NEXT_PUBLIC_ENABLE_REPLAY_CAPTURE=true`. It downloads the exact
    `/api/diagnose` JSON response plus `{ captured_at, image, commit }`.
  - Before the event, run each demo image live once, capture, and commit the files to
    `public/demo/replays/biotic.json` and `abiotic.json`. **Never edit them by hand.**
  - If a live demo request fails, show the extra button "Show saved run from
    <captured_at>". The replayed result renders with a fixed amber banner:
    "Saved run from 8 Dec 2026, not a live analysis · সংরক্ষিত ফলাফল".
  - Never substitute a saved run automatically or silently.

---

## D. Smooth, fast, clear front end

### D1 (P0). Every route has loading and error states
`loading.tsx` + `error.tsx` for `/dashboard` and `/field`. Empty states for
lists ("No observations yet · এখনো কোনো পর্যবেক্ষণ নেই") with the next action
button.

### D2 (P0). Readability
- Body ≥ 15 px (already), field pages 16 px. Tap targets ≥ 44 px.
- Text and background contrast ≥ 4.5:1 (use the `--ink`/`--paper` tokens, not light greys).
- Status is never shown by colour alone; always add a word or icon.

### D3 (P0). Speed
- Heavy client components (`DiseaseScanner`, every map) are loaded with `next/dynamic`.
- Leaf and demo images use `next/image` with explicit width and height.
- Check with Chrome Lighthouse (mobile) on `/`, `/dashboard`, `/field`. Fix
  anything red in LCP/CLS. Record the scores you actually get; do not quote targets as results.

### D4 (P1). Fix the 18 eslint warnings
They are mostly `react-hooks/exhaustive-deps`, which can hide stale-state bugs.

### D5 (P1). Session refresh
Add `proxy.ts` (Next 16's name for middleware) using the Supabase SSR
session-refresh pattern from their current docs. Test: stay logged in for over
1 h, then submit an observation.

---

## E. Freeze, rehearsal, backup (P0: do not skip)

**Dec 9, 12:00: code freeze.** After it, fix only showstoppers.

1. `npm run build` passes; deploy to the current host; open the deployed URL
   on two phones over **mobile data**, not Wi‑Fi.
2. Showcase script (3–4 min, two devices):
   1. Farmer phone: scan the demo image → verdict, and explain why spraying is blocked.
   2. Field-worker phone: new observation (photo, GPS, severity) → submitted.
   3. Supervisor laptop: review queue → Verify. The pin turns verified on the coverage map.
   4. Field worker: blind-label a farmer scan → then the model's verdict is revealed.
      Say: "This is how we collect ground truth to measure accuracy honestly."
   5. Close: what is measured vs. not yet measured (eval results pending field data).
3. Rehearse three times end to end with a timer.
4. Backups: a screen recording of the full script (on a laptop **and** USB),
   saved runs (C3), a phone hotspot, and the demo accounts written down.
5. Poster/slide one-liners must match the app exactly. No numbers that are
   not in the database or `eval/results/`.

---

## Files touched (summary)

New:
`supabase/migrations/20261207000000_field_team.sql`, `lib/auth/staff.ts`,
`lib/field/validate.ts`, `app/actions/field.ts`, `app/field/**`,
`lib/map/basemaps.ts`, `lib/map/markers.ts`, `app/components/map/MapLegend.tsx`,
`app/components/map/FieldMap.tsx`, `scripts/create-staff.mts`,
`public/demo/replays/*.json`, tests under `__tests__/unit/lib/field/` and `__tests__/unit/lib/map/`.

Edited (minimally):
`app/globals.css`, `LeafletMapInner.tsx`, `HeavyMetalMap.tsx`,
`EcoGridMapClient.tsx`, `OverviewMap.tsx` (tiles + icons only),
`ScanVerdict.tsx`, `DiseaseScanner.tsx` (fetch, error states, replay),
`DemoLogin.tsx`, `app/types/database.types.ts`.

Not touched: `app/api/diagnose/route.ts`, `lib/scoring/*`, `lib/eval/*`.

## P2 (after the conference)
- Offline queue for observations (IndexedDB + `client_id`, sync on reconnect via `public/sw.js`).
- `npm run eval` reads `scan_ground_truth` (non-demo, `lab_test` and
  `extension_officer` methods first) to produce the first real accuracy numbers.
- Real zone polygons (upazila boundaries) instead of centre bubbles.
- Field observations as evidence for diagnosis. Only verified rows, and never
  derived from the pipeline's own outputs.

## D — measured results (Lighthouse 12, mobile, simulated slow 4G, production build, 2026-12-07)

| Page | Perf before → after | A11y before → after | LCP before → after |
|---|---|---|---|
| Home `/` | 87 → 90 | 96 → 100 | 4.0 s → 3.6 s |
| `/login` | 90 → 95 | 100 → 100 | 3.6 s → 3.0 s |
| Dashboard overview | 85 → 87 | 86 → 95 | 4.1 s → 3.9 s |

Other dashboard tabs (scan, survey, land, pollution, risk) were not re-measured after the fixes.

## Plan F, measured results (same setup, one run each, 2026-12-07)

| Page | Perf | A11y | Best practices | LCP | TBT | CLS |
|---|---|---|---|---|---|---|
| `/research` | 91 | 100 | 100 | 3.5 s | 0 ms | 0 |
| `/data` | 92 | 100 | 100 | 3.3 s | 0 ms | 0 |
| Dashboard Risk tab | 82 | 100 | 100 | 4.2 s | 0 ms | 0 |

Before the last fixes the first run gave a11y 93 (`/research`) and 95 (Risk tab). The
fixes: darker severity band text, 24 px tall code links, a darker muted grey token,
and an h2 in place of an h3 that skipped a level. Single runs vary by a few points.

Playwright crawl of 24 routes at 390 px wide on the production build: no page errors,
no console errors, no horizontal scroll (`/data` and `/admin/team` were fixed).

## Poster claims after Plan F
Only the claims listed in `docs/showcase-runbook.md` under "What we may claim". In short:
the heavy metal map shows published measurements from three cited studies (nine site rows);
the heavy metal score is a risk indicator, not a soil test; the partner feed holds only
consenting farmers; the scan history's illustrative season is labelled; no accuracy number.
