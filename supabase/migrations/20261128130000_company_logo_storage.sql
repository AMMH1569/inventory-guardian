insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'company-logos',
  'company-logos',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "company logos public read" on storage.objects;
create policy "company logos public read" on storage.objects
  for select to public
  using (bucket_id = 'company-logos');

drop policy if exists "company logos admin upload" on storage.objects;
create policy "company logos admin upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'company-logos'
    and public.has_role(auth.uid(), 'admin'::app_role)
  );
