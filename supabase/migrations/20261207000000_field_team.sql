-- Field team system: staff roles, ground observations, and blind
-- ground-truth labelling of farmer scans.
--
-- Part of docs/plans/icece-2026.md, step A1.
--
-- IMPORTANT — run this against a staging/branch project FIRST, and confirm
-- the key facts this migration assumes with the query below. The whole file
-- is wrapped in one transaction, so if an assumption is wrong (e.g. a
-- referenced column isn't actually a primary/unique key), the CREATE TABLE
-- with the bad `references` clause fails and nothing in this file is left
-- half-applied — but you still want to know before running it against prod.
--
--   select tc.table_name, kcu.column_name, tc.constraint_type
--   from information_schema.table_constraints tc
--   join information_schema.key_column_usage kcu using (constraint_name, table_schema)
--   where tc.table_schema = 'public'
--     and tc.table_name in ('scan_logs','farmer_lands','kb_zones','farmers')
--     and tc.constraint_type in ('PRIMARY KEY','UNIQUE')
--   order by tc.table_name;
--
-- Expected: scan_logs.id, farmer_lands.land_id, farmers.id are primary keys.
-- zone_id deliberately has NO foreign key to kb_zones; it is validated in
-- application code (lib/field/validate.ts), because kb_zones.zone_id's
-- uniqueness was not independently confirmed here.
--
-- Apply with: supabase db push   (or paste into the Supabase SQL editor)

begin;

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

comment on table public.staff_members is
  'Field team accounts (field_worker, supervisor, admin). Farmers have no row here. Written only by the service role (see scripts/create-staff.mts); no insert/update/delete RLS policy exists for normal clients by design.';

alter table public.staff_members enable row level security;

-- Helpers read only the caller's own row. security definer avoids RLS
-- recursion (a policy on staff_members that queries staff_members itself).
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

comment on table public.field_observations is
  'Ground observations submitted by field staff via /field/new. client_id is a client-generated UUID so a retried submit never creates a duplicate row.';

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

comment on table public.scan_ground_truth is
  'Field-staff labels of farmer scans, recorded BEFORE the model verdict is shown to the labeller (see scans_for_review, which returns no model output). Used as honest ground truth for npm run eval; never read back into the diagnosis pipeline.';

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

comment on function public.staff_role() is 'Caller''s own active staff role, or null if not staff. security definer to avoid RLS recursion on staff_members.';
comment on function public.staff_zones() is 'Caller''s own assigned zone_ids, or empty array if not staff.';
comment on function public.can_review_scan(uuid) is 'True if the caller may label scan_id: must be active staff, the farmer must have consented, and (unless supervisor/admin) the scan''s zone must be one of the caller''s assigned zones.';
comment on function public.scans_for_review(int) is 'Scans available for the caller to blind-label: consented farmers, in-scope zones, not already labelled by this caller. Deliberately omits every diagnosis/model column.';

commit;
