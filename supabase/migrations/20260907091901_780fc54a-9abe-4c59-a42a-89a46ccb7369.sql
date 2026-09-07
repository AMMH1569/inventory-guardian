-- 1. columns on stock_movements to mark invoice-sourced movements
ALTER TABLE public.stock_movements
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS source_reference text;

CREATE INDEX IF NOT EXISTS idx_stock_movements_source_reference
  ON public.stock_movements (source, source_reference);

-- 2. idempotency ledger
CREATE TABLE public.invoice_deductions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_reference text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'applied',
  lines jsonb NOT NULL DEFAULT '[]'::jsonb,
  movement_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_quantity integer NOT NULL DEFAULT 0,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  reversed_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

GRANT SELECT ON public.invoice_deductions TO authenticated;
GRANT ALL ON public.invoice_deductions TO service_role;

ALTER TABLE public.invoice_deductions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "invoice deductions read" ON public.invoice_deductions
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

CREATE TRIGGER t_invoice_deductions_upd
  BEFORE UPDATE ON public.invoice_deductions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. apply deduction (atomic, all-or-nothing, idempotent)
CREATE OR REPLACE FUNCTION public.apply_invoice_deduction(
  _reference text,
  _lines jsonb,
  _meta jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
declare
  _existing public.invoice_deductions;
  _line jsonb;
  _pid uuid;
  _qty integer;
  _stock integer;
  _pname text;
  _movement_ids jsonb := '[]'::jsonb;
  _total integer := 0;
  _mid uuid;
  _row public.invoice_deductions;
begin
  if _reference is null or length(trim(_reference)) = 0 then
    raise exception 'Invoice reference is required';
  end if;
  if _lines is null or jsonb_typeof(_lines) <> 'array' or jsonb_array_length(_lines) = 0 then
    raise exception 'At least one invoice line is required';
  end if;

  select * into _existing from public.invoice_deductions where invoice_reference = _reference for update;
  if found and _existing.status = 'applied' then
    return jsonb_build_object('ok', true, 'idempotent', true, 'status', 'applied',
      'invoice_reference', _reference, 'movement_ids', _existing.movement_ids,
      'total_quantity', _existing.total_quantity);
  end if;

  -- validate every line first, locking products in a deterministic order
  for _line in
    select value from jsonb_array_elements(_lines) order by (value->>'product_id')
  loop
    _pid := (_line->>'product_id')::uuid;
    _qty := coalesce((_line->>'quantity')::int, 0);
    if _qty <= 0 then
      raise exception 'Quantity must be greater than zero for product %', _pid;
    end if;
    select current_stock, name into _stock, _pname from public.products where id = _pid for update;
    if _stock is null then
      raise exception 'Product not found: %', _pid;
    end if;
    if _stock < _qty then
      raise exception 'INSUFFICIENT_STOCK: % (available %, requested %)', _pname, _stock, _qty;
    end if;
  end loop;

  -- all lines valid: write the OUT movements
  for _line in select value from jsonb_array_elements(_lines) order by (value->>'product_id')
  loop
    _pid := (_line->>'product_id')::uuid;
    _qty := (_line->>'quantity')::int;
    insert into public.stock_movements (
      direction, product_id, quantity, currency, unit_price, amount,
      note, movement_date, source, source_reference
    ) values (
      'OUT', _pid, _qty,
      coalesce(_line->>'currency', 'USD'),
      nullif(_line->>'unit_price','')::numeric,
      coalesce(nullif(_line->>'unit_price','')::numeric, 0) * _qty,
      'Invoice ' || _reference,
      coalesce(nullif(_meta->>'invoice_date','')::date, current_date),
      'invoice', _reference
    ) returning id into _mid;
    _movement_ids := _movement_ids || to_jsonb(_mid);
    _total := _total + _qty;
  end loop;

  insert into public.invoice_deductions (invoice_reference, status, lines, movement_ids, total_quantity, meta)
  values (_reference, 'applied', _lines, _movement_ids, _total, coalesce(_meta,'{}'::jsonb))
  on conflict (invoice_reference) do update
    set status = 'applied', lines = excluded.lines, movement_ids = excluded.movement_ids,
        total_quantity = excluded.total_quantity, meta = excluded.meta, reversed_at = null
  returning * into _row;

  insert into public.audit_logs (actor_email, action, entity, entity_id, details)
  values ('invoice-maker (api)', 'INVOICE_STOCK_OUT', 'invoice_deductions', _row.id,
          jsonb_build_object('invoice_reference', _reference, 'total_quantity', _total, 'lines', _lines));

  return jsonb_build_object('ok', true, 'idempotent', false, 'status', 'applied',
    'invoice_reference', _reference, 'movement_ids', _movement_ids, 'total_quantity', _total);
end; $$;

-- 4. reverse deduction (returns stock)
CREATE OR REPLACE FUNCTION public.reverse_invoice_deduction(_reference text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
declare
  _row public.invoice_deductions;
  _line jsonb;
  _pid uuid;
  _qty integer;
  _total integer := 0;
begin
  select * into _row from public.invoice_deductions where invoice_reference = _reference for update;
  if not found then
    return jsonb_build_object('ok', true, 'status', 'not_found', 'invoice_reference', _reference);
  end if;
  if _row.status = 'reversed' then
    return jsonb_build_object('ok', true, 'idempotent', true, 'status', 'reversed', 'invoice_reference', _reference);
  end if;

  for _line in select value from jsonb_array_elements(_row.lines) order by (value->>'product_id')
  loop
    _pid := (_line->>'product_id')::uuid;
    _qty := (_line->>'quantity')::int;
    perform 1 from public.products where id = _pid for update;
    insert into public.stock_movements (
      direction, product_id, quantity, currency, note, movement_date, source, source_reference
    ) values (
      'IN', _pid, _qty, coalesce(_line->>'currency','USD'),
      'Reversal of invoice ' || _reference, current_date, 'invoice', _reference
    );
    _total := _total + _qty;
  end loop;

  update public.invoice_deductions
    set status = 'reversed', reversed_at = now()
    where id = _row.id;

  insert into public.audit_logs (actor_email, action, entity, entity_id, details)
  values ('invoice-maker (api)', 'INVOICE_STOCK_REVERSAL', 'invoice_deductions', _row.id,
          jsonb_build_object('invoice_reference', _reference, 'total_quantity', _total));

  return jsonb_build_object('ok', true, 'idempotent', false, 'status', 'reversed',
    'invoice_reference', _reference, 'total_quantity', _total);
end; $$;

REVOKE EXECUTE ON FUNCTION public.apply_invoice_deduction(text, jsonb, jsonb) FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.reverse_invoice_deduction(text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_invoice_deduction(text, jsonb, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.reverse_invoice_deduction(text) TO service_role;

-- 5. include the new table in scheduled backups
CREATE OR REPLACE FUNCTION public.run_automatic_backup()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    'invoice_deductions', coalesce((select jsonb_agg(to_jsonb(t)) from public.invoice_deductions t), '[]'::jsonb),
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
$function$;