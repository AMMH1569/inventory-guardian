-- 1. Revoke direct EXECUTE on internal SECURITY DEFINER functions from signed-in/anon users
revoke execute on function public.run_automatic_backup() from anon, authenticated;
revoke execute on function public.recalc_product_stock(uuid) from anon, authenticated;
revoke execute on function public.prevent_product_delete_with_history() from anon, authenticated;
revoke execute on function public.stock_movements_after_change() from anon, authenticated;
revoke execute on function public.handle_new_user() from anon, authenticated;
revoke execute on function public.set_updated_at() from anon, authenticated;

-- 2. Admin-only read policies on sensitive tables
drop policy if exists "audit read" on public.audit_logs;
create policy "audit read" on public.audit_logs for select to authenticated
  using (public.has_role(auth.uid(), 'admin'::app_role));

drop policy if exists "backups read" on public.backups;
create policy "backups read" on public.backups for select to authenticated
  using (public.has_role(auth.uid(), 'admin'::app_role));

drop policy if exists "restore read" on public.restore_events;
create policy "restore read" on public.restore_events for select to authenticated
  using (public.has_role(auth.uid(), 'admin'::app_role));

drop policy if exists "settings read" on public.system_settings;
create policy "settings read" on public.system_settings for select to authenticated
  using (public.has_role(auth.uid(), 'admin'::app_role));

drop policy if exists "profiles readable by authenticated" on public.profiles;
create policy "profiles readable by authenticated" on public.profiles for select to authenticated
  using (auth.uid() = id or public.has_role(auth.uid(), 'admin'::app_role));

drop policy if exists "roles readable by authenticated" on public.user_roles;
create policy "roles readable by authenticated" on public.user_roles for select to authenticated
  using (auth.uid() = user_id or public.has_role(auth.uid(), 'admin'::app_role));

-- 3. Product images: admin-only write/delete, authenticated read
drop policy if exists "product images read" on storage.objects;
drop policy if exists "product images write" on storage.objects;
drop policy if exists "product images update" on storage.objects;
drop policy if exists "product images delete" on storage.objects;

create policy "product images read" on storage.objects for select to authenticated
  using (bucket_id = 'product-images');
create policy "product images write" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and public.has_role(auth.uid(), 'admin'::app_role));
create policy "product images update" on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and public.has_role(auth.uid(), 'admin'::app_role))
  with check (bucket_id = 'product-images' and public.has_role(auth.uid(), 'admin'::app_role));
create policy "product images delete" on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and public.has_role(auth.uid(), 'admin'::app_role));