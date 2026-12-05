-- Spatial lookup for scan_logs within a radius.
-- PostgREST has no st_dwithin filter operator, so `.filter("scan_location",
-- "st_dwithin", ...)` in app/api/diagnose/route.ts always failed silently and
-- the community signal was always empty. This function replaces it.
--
-- Apply with: supabase db push   (or paste into the Supabase SQL editor)

create or replace function public.nearby_scans(
  p_lat        double precision,
  p_lng        double precision,
  p_radius_m   double precision,
  p_since      timestamptz
)
returns table (
  id                     uuid,
  farmer_id              uuid,
  land_id                uuid,
  stress_type            text,
  ai_confidence          double precision,
  biotic_score           double precision,
  abiotic_score          double precision,
  heavy_metal_score      double precision,
  verification_status    text,
  confirmed_disease_id   varchar,
  confirmed_pollutant_id varchar,
  created_at             timestamptz
)
language sql
stable
security invoker
as $$
  select
    s.id, s.farmer_id, s.land_id, s.stress_type::text, s.ai_confidence,
    s.biotic_score, s.abiotic_score, s.heavy_metal_score,
    s.verification_status::text, s.confirmed_disease_id, s.confirmed_pollutant_id,
    s.created_at
  from public.scan_logs s
  where s.created_at >= p_since
    and s.scan_location is not null
    and st_dwithin(
      s.scan_location::geography,
      st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography,
      p_radius_m
    )
  order by s.created_at desc
  limit 200;
$$;

comment on function public.nearby_scans is
  'scan_logs within p_radius_m metres of (p_lat, p_lng) since p_since. Used by /api/diagnose community signal and outbreak alerts.';
