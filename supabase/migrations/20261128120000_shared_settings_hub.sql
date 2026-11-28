insert into public.system_settings as existing_settings (key, value)
values (
  'company',
  jsonb_build_object(
    'name', 'United 42 Air Cargo and Logistics',
    'address', '7st/ Kha Yae Pin Ave (1), Mingalardon',
    'phone', '',
    'email', '',
    'tax_id', '',
    'logo_url', '/42-united-logo.jpg',
    'base_currency', 'USD'
  )
)
on conflict (key) do update
set value = jsonb_build_object(
  'name', case
    when coalesce(existing_settings.value->>'name', '') in ('', 'Inventory HQ')
      then 'United 42 Air Cargo and Logistics'
    else existing_settings.value->>'name'
  end,
  'address', coalesce(nullif(existing_settings.value->>'address', ''), '7st/ Kha Yae Pin Ave (1), Mingalardon'),
  'phone', coalesce(existing_settings.value->>'phone', ''),
  'email', coalesce(existing_settings.value->>'email', ''),
  'tax_id', coalesce(existing_settings.value->>'tax_id', ''),
  'logo_url', coalesce(nullif(existing_settings.value->>'logo_url', ''), '/42-united-logo.jpg'),
  'base_currency', coalesce(existing_settings.value->>'base_currency', 'USD')
);

insert into public.system_settings (key, value)
values
  ('invoice_defaults', '{
    "defaultCurrency": "THB",
    "invoicePrefix": "INV-",
    "invoiceNumberPadding": 4,
    "nextInvoiceNumber": 1,
    "defaultPaymentStatus": "unpaid",
    "defaultUnit": "pcs",
    "showTotalKg": true,
    "defaultTaxName": "Tax",
    "defaultTaxRate": 0,
    "defaultNotes": "",
    "myanmarFont": "Noto Sans Myanmar",
    "englishFont": "Inter",
    "invoiceFontSize": 16,
    "accentColor": "#2563eb"
  }'::jsonb),
  ('inventory_defaults', '{
    "stock_in_currency": "USD",
    "carry_fee_currency": "USD",
    "order_fee_currency": "USD",
    "stock_out_currency": "USD",
    "stock_out_payment_status": "UNPAID",
    "product_cost_currency": "USD",
    "product_min_stock": 0,
    "product_status": "active"
  }'::jsonb)
on conflict (key) do nothing;

insert into public.system_settings as existing_settings (key, value)
values ('backup', '{
  "auto_enabled": true,
  "retention_count": 30,
  "schedule": "daily 02:00 UTC",
  "schedule_time": "02:00",
  "timezone": "UTC"
}'::jsonb)
on conflict (key) do update
set value = existing_settings.value ||
  jsonb_build_object(
    'schedule_time', coalesce(existing_settings.value->>'schedule_time', '02:00'),
    'timezone', coalesce(existing_settings.value->>'timezone', 'UTC')
  );

insert into public.system_settings (key, value)
values
  ('invoice_payment_method:kbz-special', '{
    "id": "kbz-special",
    "label": "KBZ Special",
    "accountName": "Yamin Shwe Sin Kyaw",
    "accountNumber": "20913720900190501",
    "active": true,
    "isDefault": true,
    "sortOrder": 0
  }'::jsonb),
  ('invoice_payment_method:kbz-pay', '{
    "id": "kbz-pay",
    "label": "KBZ Pay",
    "accountName": "Yamin Shwe Sin Kyaw",
    "accountNumber": "095203082",
    "active": true,
    "isDefault": false,
    "sortOrder": 1
  }'::jsonb),
  ('invoice_payment_method:aya-pay', '{
    "id": "aya-pay",
    "label": "AYA Pay",
    "accountName": "Yamin Shwe Sin Kyaw",
    "accountNumber": "095203082",
    "active": true,
    "isDefault": false,
    "sortOrder": 2
  }'::jsonb),
  ('invoice_payment_method:aya-special', '{
    "id": "aya-special",
    "label": "AYA Special",
    "accountName": "Yamin Shwe Sin Kyaw",
    "accountNumber": "40029192102",
    "active": true,
    "isDefault": false,
    "sortOrder": 3
  }'::jsonb)
on conflict (key) do nothing;

create or replace function public.run_scheduled_backup_if_due()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _settings jsonb;
  _schedule_time text;
  _timezone text;
  _local_now timestamp;
begin
  select value into _settings from public.system_settings where key = 'backup';
  if _settings is null or coalesce((_settings->>'auto_enabled')::boolean, true) = false then
    return;
  end if;

  _schedule_time := coalesce(_settings->>'schedule_time', '02:00');
  _timezone := coalesce(_settings->>'timezone', 'UTC');
  if not exists (select 1 from pg_timezone_names where name = _timezone) then
    raise exception 'Invalid backup timezone: %', _timezone;
  end if;

  _local_now := now() at time zone _timezone;
  if to_char(_local_now, 'HH24:MI') <> _schedule_time then
    return;
  end if;

  perform pg_advisory_xact_lock(hashtext('inventory-automatic-backup'));
  if exists (
    select 1
    from public.backups
    where backup_type = 'automatic'
      and (created_at at time zone _timezone)::date = _local_now::date
  ) then
    return;
  end if;

  perform public.run_automatic_backup();
end;
$$;

revoke all on function public.run_scheduled_backup_if_due() from public, anon, authenticated;

do $migration$
declare
  _job record;
begin
  for _job in select jobid from cron.job where jobname = 'inventory-automatic-backup'
  loop
    perform cron.unschedule(_job.jobid);
  end loop;
  perform cron.schedule(
    'inventory-automatic-backup',
    '* * * * *',
    $cron$select public.run_scheduled_backup_if_due();$cron$
  );
end;
$migration$;
