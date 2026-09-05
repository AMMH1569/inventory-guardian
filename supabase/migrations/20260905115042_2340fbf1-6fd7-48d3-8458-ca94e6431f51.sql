create extension if not exists pg_cron with schema pg_catalog;

create or replace function public.run_automatic_backup()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _settings jsonb;
  _retention integer;
  _snapshot jsonb;
  _counts jsonb;
  _total integer;
begin
  select value into _settings from public.system_settings where key = 'backup';
  if _settings is null or coalesce((_settings->>'auto_enabled')::boolean, true) = false then
    return;
  end if;
  _retention := greatest(coalesce((_settings->>'retention_count')::int, 30), 1);

  select jsonb_build_object(
    'profiles', coalesce((select jsonb_agg(to_jsonb(t)) from public.profiles t), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(to_jsonb(t)) from public.categories t), '[]'::jsonb),
    'brands', coalesce((select jsonb_agg(to_jsonb(t)) from public.brands t), '[]'::jsonb),
    'shops', coalesce((select jsonb_agg(to_jsonb(t)) from public.shops t), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(to_jsonb(t)) from public.products t), '[]'::jsonb),
    'stock_movements', coalesce((select jsonb_agg(to_jsonb(t)) from public.stock_movements t), '[]'::jsonb),
    'audit_logs', coalesce((select jsonb_agg(to_jsonb(t)) from public.audit_logs t), '[]'::jsonb),
    'system_settings', coalesce((select jsonb_agg(to_jsonb(t)) from public.system_settings t), '[]'::jsonb)
  ) into _snapshot;

  select jsonb_object_agg(k, jsonb_array_length(v)) into _counts
  from jsonb_each(_snapshot) as e(k, v);

  select coalesce(sum(jsonb_array_length(v)), 0)::int into _total from jsonb_each(_snapshot) as e(k, v);

  insert into public.backups (backup_type, status, version, record_counts, total_records, snapshot, size_bytes, created_by_email)
  values ('automatic', 'success', '1.0.0', _counts, _total,
          jsonb_build_object('version','1.0.0','created_at', now(), 'counts', _counts, 'tables', _snapshot),
          length(_snapshot::text), 'system (scheduled)');

  update public.backups set snapshot = null
  where backup_type = 'automatic' and snapshot is not null
    and id not in (
      select id from public.backups
      where backup_type = 'automatic' and snapshot is not null
      order by created_at desc
      limit _retention
    );
end;
$$;

revoke all on function public.run_automatic_backup() from public, anon, authenticated;

select cron.schedule('inventory-automatic-backup', '0 2 * * *', $$select public.run_automatic_backup();$$);