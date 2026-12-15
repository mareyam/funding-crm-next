-- Automatic daily backups: private Storage bucket, one JSON file per day per workspace. Owners can download them.
insert into storage.buckets (id, name, public) values ('backups', 'backups', false) on conflict (id) do nothing;
drop policy if exists backups_owner_read on storage.objects;
create policy backups_owner_read on storage.objects for select to authenticated
  using (bucket_id = 'backups' and private.is_owner((string_to_array(name, '/'))[1]::uuid));
select 'DONE backups bucket' as done;
