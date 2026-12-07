-- A6: let farmers see VERIFIED field-team reports near them, without learning who made them.
-- NOT APPLIED to any database. Apply after 20261207000000_field_team.sql, on staging first.
--
-- What is returned: category, severity, observed_at and a location rounded to 3 decimals (~110 m).
-- Never returned: worker, notes, photo, measurements, review note, exact position.
-- Demo rows are excluded. Only status = 'verified' rows from the last 60 days are returned.
begin;

create or replace function public.verified_observations_near(p_lat double precision, p_lng double precision, p_radius_m integer default 5000)
returns table (category text, severity smallint, observed_at timestamptz, lat double precision, lng double precision)
language sql stable security definer
set search_path = public, extensions as $$
  select o.category, o.severity, o.observed_at,
         round(st_y(o.location::geometry)::numeric, 3)::double precision,
         round(st_x(o.location::geometry)::numeric, 3)::double precision
  from public.field_observations o
  where auth.uid() is not null
    and o.status = 'verified'
    and o.is_demo = false
    and o.observed_at >= now() - interval '60 days'
    and st_dwithin(o.location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography,
                   greatest(100, least(p_radius_m, 25000)))
  order by o.observed_at desc
  limit 100
$$;

revoke all on function public.verified_observations_near(double precision, double precision, integer) from public, anon;
grant execute on function public.verified_observations_near(double precision, double precision, integer) to authenticated;

commit;
