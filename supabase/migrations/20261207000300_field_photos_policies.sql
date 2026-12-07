-- Access rules for the private `field-photos` bucket (photos attached to field observations).
-- Apply after 20261207000000_field_team.sql (uses staff_role()).
-- Path convention (app/field/new/ObservationForm.tsx): <worker user id>/<client id>.jpg
begin;

-- Active staff may upload into their own folder only. UPDATE is needed because a retry upserts.
create policy field_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'field-photos' and public.staff_role() is not null
              and (storage.foldername(name))[1] = auth.uid()::text);

create policy field_photos_update on storage.objects for update to authenticated
  using (bucket_id = 'field-photos' and public.staff_role() is not null
         and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'field-photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- Workers see their own photos; supervisors and admins see all (review queue). Farmers see none.
create policy field_photos_select on storage.objects for select to authenticated
  using (bucket_id = 'field-photos'
         and (((storage.foldername(name))[1] = auth.uid()::text and public.staff_role() is not null)
              or public.staff_role() in ('supervisor','admin')));

commit;
