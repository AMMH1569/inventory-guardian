CREATE OR REPLACE FUNCTION public.apply_invoice_deduction(
  _reference text,
  _lines jsonb,
  _meta jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _existing public.invoice_deductions;
  _line jsonb;
  _pid uuid;
  _qty numeric;
  _stock numeric;
  _product_unit text;
  _pname text;
  _movement_ids jsonb := '[]'::jsonb;
  _total numeric := 0;
  _mid uuid;
  _row public.invoice_deductions;
BEGIN
  IF _reference IS NULL OR length(trim(_reference)) = 0 THEN
    RAISE EXCEPTION 'Invoice reference is required';
  END IF;
  IF _lines IS NULL OR jsonb_typeof(_lines) <> 'array' OR jsonb_array_length(_lines) = 0 THEN
    RAISE EXCEPTION 'At least one invoice line is required';
  END IF;

  SELECT * INTO _existing
  FROM public.invoice_deductions
  WHERE invoice_reference = _reference
  FOR UPDATE;
  IF FOUND AND _existing.status = 'applied' THEN
    RETURN jsonb_build_object(
      'ok', true, 'idempotent', true, 'status', 'applied',
      'invoice_reference', _reference, 'movement_ids', _existing.movement_ids,
      'total_quantity', _existing.total_quantity
    );
  END IF;

  FOR _line IN
    SELECT value FROM jsonb_array_elements(_lines) ORDER BY value->>'product_id'
  LOOP
    _pid := (_line->>'product_id')::uuid;
    _qty := coalesce((_line->>'quantity')::numeric, 0);
    IF _qty <= 0 OR _qty <> round(_qty, 3) THEN
      RAISE EXCEPTION 'Quantity must be positive and have at most 3 decimal places for product %', _pid;
    END IF;

    SELECT current_stock, unit, name
    INTO _stock, _product_unit, _pname
    FROM public.products
    WHERE id = _pid
    FOR UPDATE;
    IF _stock IS NULL THEN
      RAISE EXCEPTION 'Product not found: %', _pid;
    END IF;
    IF _product_unit <> 'kg' AND _qty <> trunc(_qty) THEN
      RAISE EXCEPTION 'Fractional quantities are only supported for kg products: %', _pname;
    END IF;
  END LOOP;

  FOR _line IN
    SELECT value FROM jsonb_array_elements(_lines) ORDER BY value->>'product_id'
  LOOP
    _pid := (_line->>'product_id')::uuid;
    _qty := (_line->>'quantity')::numeric;
    INSERT INTO public.stock_movements (
      direction, product_id, quantity, currency, unit_price, amount,
      note, movement_date, source, source_reference,
      payment_status, created_by_code, customer_name
    ) VALUES (
      'OUT', _pid, _qty,
      coalesce(_line->>'currency', 'USD'),
      nullif(_line->>'unit_price', '')::numeric,
      coalesce(nullif(_line->>'unit_price', '')::numeric, 0) * _qty,
      'Invoice ' || _reference,
      coalesce(nullif(_meta->>'invoice_date', '')::date, current_date),
      'invoice', _reference,
      CASE WHEN lower(_meta->>'payment_status') = 'paid' THEN 'PAID' ELSE 'UNPAID' END,
      nullif(btrim(_meta->>'staff_code'), ''),
      nullif(btrim(_meta->>'customer'), '')
    ) RETURNING id INTO _mid;
    _movement_ids := _movement_ids || to_jsonb(_mid);
    _total := _total + _qty;
  END LOOP;

  INSERT INTO public.invoice_deductions (invoice_reference, status, lines, movement_ids, total_quantity, meta)
  VALUES (_reference, 'applied', _lines, _movement_ids, _total, coalesce(_meta, '{}'::jsonb))
  ON CONFLICT (invoice_reference) DO UPDATE
    SET status = 'applied', lines = excluded.lines, movement_ids = excluded.movement_ids,
        total_quantity = excluded.total_quantity, meta = excluded.meta, reversed_at = null
  RETURNING * INTO _row;

  INSERT INTO public.audit_logs (actor_email, action, entity, entity_id, details)
  VALUES (
    'invoice-maker (api)', 'INVOICE_STOCK_OUT', 'invoice_deductions', _row.id,
    jsonb_build_object('invoice_reference', _reference, 'total_quantity', _total, 'lines', _lines)
  );

  RETURN jsonb_build_object(
    'ok', true, 'idempotent', false, 'status', 'applied',
    'invoice_reference', _reference, 'movement_ids', _movement_ids, 'total_quantity', _total
  );
END;
$$;

DROP FUNCTION public.reverse_invoice_deduction(text);

CREATE OR REPLACE FUNCTION public.reverse_invoice_deduction(
  _reference text,
  _meta jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _row public.invoice_deductions;
  _line jsonb;
  _pid uuid;
  _qty numeric;
  _total numeric := 0;
  _invoice_data jsonb;
  _customer text;
  _staff_code text;
  _payment_status text;
BEGIN
  SELECT * INTO _row
  FROM public.invoice_deductions
  WHERE invoice_reference = _reference
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'status', 'not_found',
      'invoice_reference', _reference,
      'total_quantity', 0
    );
  END IF;

  IF _row.status = 'reversed' THEN
    RETURN jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'status', 'reversed',
      'invoice_reference', _reference,
      'total_quantity', coalesce(_row.total_quantity, 0)
    );
  END IF;

  SELECT invoice_data INTO _invoice_data
  FROM public.invoice_history
  WHERE invoice_data->>'inventoryReference' = _reference
  ORDER BY saved_at DESC
  LIMIT 1;

  _customer := coalesce(
    nullif(btrim(_meta->>'customer'), ''),
    nullif(btrim(_row.meta->>'customer'), ''),
    nullif(btrim(_invoice_data->>'toName'), '')
  );
  _staff_code := coalesce(
    nullif(btrim(_meta->>'staff_code'), ''),
    nullif(btrim(_row.meta->>'staff_code'), ''),
    nullif(btrim(_invoice_data->>'staffCode'), '')
  );
  _payment_status := CASE
    WHEN lower(coalesce(
      nullif(_meta->>'payment_status', ''),
      nullif(_row.meta->>'payment_status', ''),
      _invoice_data->>'paymentStatus'
    )) = 'paid' THEN 'PAID'
    ELSE 'UNPAID'
  END;

  FOR _line IN
    SELECT value FROM jsonb_array_elements(_row.lines) ORDER BY value->>'product_id'
  LOOP
    _pid := (_line->>'product_id')::uuid;
    _qty := (_line->>'quantity')::numeric;
    PERFORM 1 FROM public.products WHERE id = _pid FOR UPDATE;
    INSERT INTO public.stock_movements (
      direction, product_id, quantity, currency, note, movement_date, source, source_reference,
      payment_status, created_by_code, customer_name
    ) VALUES (
      'IN', _pid, _qty, coalesce(_line->>'currency', 'USD'),
      'Reversal of invoice ' || _reference, current_date, 'invoice', _reference,
      _payment_status, _staff_code, _customer
    );
    _total := _total + _qty;
  END LOOP;

  UPDATE public.invoice_deductions
  SET status = 'reversed', reversed_at = now()
  WHERE id = _row.id;

  INSERT INTO public.audit_logs (actor_email, action, entity, entity_id, details)
  VALUES (
    'invoice-maker (api)', 'INVOICE_STOCK_REVERSAL', 'invoice_deductions', _row.id,
    jsonb_build_object('invoice_reference', _reference, 'total_quantity', _total)
  );

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'status', 'reversed',
    'invoice_reference', _reference,
    'total_quantity', _total
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.apply_invoice_deduction(text, jsonb, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_invoice_deduction(text, jsonb, jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.reverse_invoice_deduction(text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reverse_invoice_deduction(text, jsonb) TO service_role;

NOTIFY pgrst, 'reload schema';
