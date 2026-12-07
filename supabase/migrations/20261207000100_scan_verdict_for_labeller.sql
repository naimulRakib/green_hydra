-- Part of docs/plans/icece-2026.md, step A3.
--
-- submitGroundTruth() needs to show the labeller the model's verdict AFTER
-- their label is stored. scan_logs' own RLS only lets a farmer read their
-- own scans, so staff need a narrow, security-definer way to read just the
-- verdict summary for a scan they were already allowed to label — reusing
-- can_review_scan() from 20261207000000_field_team.sql, which does not
-- depend on whether the scan has been labelled yet.
--
-- Apply with: supabase db push   (or paste into the Supabase SQL editor)

begin;

create or replace function public.scan_verdict_for_labeller(p_scan uuid)
returns table (
  stress_type       text,
  biotic_score      double precision,
  abiotic_score     double precision,
  heavy_metal_score double precision,
  ai_confidence     double precision
)
language sql stable security definer
set search_path = public, extensions as $$
  select s.stress_type::text, s.biotic_score, s.abiotic_score, s.heavy_metal_score, s.ai_confidence
  from public.scan_logs s
  where s.id = p_scan
    and public.can_review_scan(p_scan)
$$;

revoke all on function public.scan_verdict_for_labeller(uuid) from public, anon;
grant execute on function public.scan_verdict_for_labeller(uuid) to authenticated;

comment on function public.scan_verdict_for_labeller(uuid) is
  'Verdict summary for a scan the caller was authorized to label (per can_review_scan). Called only after the caller''s own label has already been stored, so this never lets a label be influenced by the verdict.';

commit;
