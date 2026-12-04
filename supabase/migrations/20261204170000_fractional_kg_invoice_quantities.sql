ALTER TABLE public.products
  ALTER COLUMN current_stock TYPE numeric(14, 3)
  USING current_stock::numeric;

ALTER TABLE public.stock_movements
  ALTER COLUMN quantity TYPE numeric(14, 3)
  USING quantity::numeric;

ALTER TABLE public.invoice_deductions
  ALTER COLUMN total_quantity TYPE numeric(14, 3)
  USING total_quantity::numeric;

CREATE OR REPLACE FUNCTION public.record_stock_movement(
  _direction text,
  _product_id uuid,
  _quantity integer,
  _currency text,
  _unit_price numeric,
  _carry_fee numeric,
  _carry_fee_currency text,
  _carry_fee_note text,
  _order_fee numeric,
  _order_fee_currency text,
  _order_fee_note text,
  _supplier text,
  _shop_id uuid,
  _payment_status text,
  _note text,
  _movement_date date,
  _allow_negative boolean DEFAULT false,
  _customer_name text DEFAULT NULL
) RETURNS public.stock_movements
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _email text;
  _stock numeric;
  _row public.stock_movements;
  _resolved_shop_id uuid := _shop_id;
  _normalized_customer_name text := NULLIF(trim(_customer_name), '');
BEGIN
  IF _uid IS NULL OR (
    NOT public.has_role(_uid, 'admin')
    AND NOT public.has_role(_uid, 'staff')
  ) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF _quantity IS NULL OR _quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be greater than zero';
  END IF;
  IF _direction = 'OUT' AND _shop_id IS NULL AND _normalized_customer_name IS NULL THEN
    RAISE EXCEPTION 'Choose a shop or enter a customer name';
  END IF;
  SELECT email INTO _email FROM public.profiles WHERE id = _uid;
  SELECT current_stock INTO _stock
  FROM public.products
  WHERE id = _product_id
  FOR UPDATE;
  IF _stock IS NULL THEN
    RAISE EXCEPTION 'Product not found';
  END IF;
  IF _direction = 'OUT' AND NOT _allow_negative AND _stock < _quantity THEN
    RAISE EXCEPTION 'Insufficient stock: % available', _stock;
  END IF;

  IF _direction = 'OUT' AND _resolved_shop_id IS NULL THEN
    SELECT id INTO _resolved_shop_id
    FROM public.shops
    WHERE lower(name) = lower(_normalized_customer_name)
    ORDER BY (archived_at IS NOT NULL), name
    LIMIT 1
    FOR UPDATE;

    IF _resolved_shop_id IS NULL THEN
      INSERT INTO public.shops (name, created_by)
      VALUES (_normalized_customer_name, _uid)
      ON CONFLICT (name) DO UPDATE SET archived_at = NULL
      RETURNING id INTO _resolved_shop_id;
    ELSE
      UPDATE public.shops SET archived_at = NULL WHERE id = _resolved_shop_id;
    END IF;
  END IF;

  INSERT INTO public.stock_movements (
    direction, product_id, quantity, currency, unit_price, amount,
    carry_fee, carry_fee_currency, carry_fee_note,
    order_fee, order_fee_currency, order_fee_note,
    supplier, shop_id, customer_name, payment_status, note, movement_date, created_by
  ) VALUES (
    _direction, _product_id, _quantity, coalesce(_currency, 'USD'), _unit_price,
    coalesce(_unit_price, 0) * _quantity,
    coalesce(_carry_fee, 0), _carry_fee_currency, _carry_fee_note,
    coalesce(_order_fee, 0), _order_fee_currency, _order_fee_note,
    _supplier, _resolved_shop_id, _normalized_customer_name, _payment_status, _note,
    coalesce(_movement_date, current_date), _uid
  ) RETURNING * INTO _row;

  INSERT INTO public.audit_logs (actor_id, actor_email, action, entity, entity_id, details)
  VALUES (
    _uid, _email, CASE WHEN _direction = 'IN' THEN 'STOCK_IN' ELSE 'STOCK_OUT' END,
    'stock_movements', _row.id,
    jsonb_build_object(
      'product_id', _product_id, 'quantity', _quantity, 'shop_id', _resolved_shop_id,
      'customer_name', _normalized_customer_name, 'payment_status', _payment_status
    )
  );
  RETURN _row;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_stock_movement(
  _movement_id uuid,
  _product_id uuid,
  _quantity integer,
  _currency text,
  _unit_price numeric,
  _carry_fee numeric,
  _carry_fee_currency text,
  _carry_fee_note text,
  _order_fee numeric,
  _order_fee_currency text,
  _order_fee_note text,
  _supplier text,
  _shop_id uuid,
  _customer_name text,
  _payment_status text,
  _note text,
  _movement_date date,
  _allow_negative boolean DEFAULT false
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _email text;
  _old public.stock_movements;
  _resolved_shop_id uuid := _shop_id;
  _normalized_customer_name text := NULLIF(trim(_customer_name), '');
  _available_stock numeric;
BEGIN
  IF _uid IS NULL OR (
    NOT public.has_role(_uid, 'admin')
    AND NOT public.has_role(_uid, 'staff')
  ) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF _quantity IS NULL OR _quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be greater than zero';
  END IF;
  IF _product_id IS NULL THEN
    RAISE EXCEPTION 'Choose a product';
  END IF;

  SELECT * INTO _old
  FROM public.stock_movements
  WHERE id = _movement_id AND deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stock movement not found or already deleted';
  END IF;
  IF _old.direction NOT IN ('IN', 'OUT') THEN
    RAISE EXCEPTION 'This stock movement cannot be edited';
  END IF;

  PERFORM 1
  FROM public.products
  WHERE id IN (_old.product_id, _product_id)
  ORDER BY id
  FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM public.products WHERE id = _product_id) THEN
    RAISE EXCEPTION 'Product not found';
  END IF;

  IF _old.direction = 'OUT' THEN
    IF _resolved_shop_id IS NULL AND _normalized_customer_name IS NULL THEN
      RAISE EXCEPTION 'Choose a shop or enter a customer name';
    END IF;

    IF _resolved_shop_id IS NULL THEN
      SELECT id INTO _resolved_shop_id
      FROM public.shops
      WHERE lower(name) = lower(_normalized_customer_name)
      ORDER BY (archived_at IS NOT NULL), name
      LIMIT 1
      FOR UPDATE;

      IF _resolved_shop_id IS NULL THEN
        INSERT INTO public.shops (name, created_by)
        VALUES (_normalized_customer_name, _uid)
        ON CONFLICT (name) DO UPDATE SET archived_at = NULL
        RETURNING id INTO _resolved_shop_id;
      ELSE
        UPDATE public.shops SET archived_at = NULL WHERE id = _resolved_shop_id;
      END IF;
    END IF;

    SELECT COALESCE(SUM(
      CASE WHEN direction = 'IN' THEN quantity ELSE -quantity END
    ), 0) INTO _available_stock
    FROM public.stock_movements
    WHERE product_id = _product_id
      AND deleted_at IS NULL
      AND id <> _movement_id;
    IF NOT _allow_negative AND _available_stock < _quantity THEN
      RAISE EXCEPTION 'Insufficient stock: % available', _available_stock;
    END IF;
  ELSE
    _resolved_shop_id := NULL;
    _normalized_customer_name := NULL;
    _payment_status := NULL;
  END IF;

  SELECT email INTO _email FROM public.profiles WHERE id = _uid;
  UPDATE public.stock_movements
  SET product_id = _product_id,
      quantity = _quantity,
      currency = _currency,
      unit_price = _unit_price,
      amount = COALESCE(_unit_price, 0) * _quantity,
      carry_fee = COALESCE(_carry_fee, 0),
      carry_fee_currency = _carry_fee_currency,
      carry_fee_note = _carry_fee_note,
      order_fee = COALESCE(_order_fee, 0),
      order_fee_currency = _order_fee_currency,
      order_fee_note = _order_fee_note,
      supplier = _supplier,
      shop_id = _resolved_shop_id,
      customer_name = _normalized_customer_name,
      payment_status = _payment_status,
      note = _note,
      movement_date = COALESCE(_movement_date, movement_date)
  WHERE id = _movement_id;

  INSERT INTO public.audit_logs (actor_id, actor_email, action, entity, entity_id, details)
  VALUES (
    _uid, _email, 'STOCK_MOVEMENT_UPDATED', 'stock_movements', _movement_id,
    jsonb_build_object(
      'direction', _old.direction,
      'old_product_id', _old.product_id,
      'new_product_id', _product_id,
      'old_quantity', _old.quantity,
      'new_quantity', _quantity
    )
  );
  RETURN _movement_id;
END;
$$;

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
    IF _stock < _qty THEN
      RAISE EXCEPTION 'INSUFFICIENT_STOCK: % (available %, requested %)', _pname, _stock, _qty;
    END IF;
  END LOOP;

  FOR _line IN
    SELECT value FROM jsonb_array_elements(_lines) ORDER BY value->>'product_id'
  LOOP
    _pid := (_line->>'product_id')::uuid;
    _qty := (_line->>'quantity')::numeric;
    INSERT INTO public.stock_movements (
      direction, product_id, quantity, currency, unit_price, amount,
      note, movement_date, source, source_reference
    ) VALUES (
      'OUT', _pid, _qty,
      coalesce(_line->>'currency', 'USD'),
      nullif(_line->>'unit_price', '')::numeric,
      coalesce(nullif(_line->>'unit_price', '')::numeric, 0) * _qty,
      'Invoice ' || _reference,
      coalesce(nullif(_meta->>'invoice_date', '')::date, current_date),
      'invoice', _reference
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

CREATE OR REPLACE FUNCTION public.reverse_invoice_deduction(_reference text)
RETURNS jsonb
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
BEGIN
  SELECT * INTO _row
  FROM public.invoice_deductions
  WHERE invoice_reference = _reference
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', true, 'status', 'not_found', 'invoice_reference', _reference);
  END IF;
  IF _row.status = 'reversed' THEN
    RETURN jsonb_build_object('ok', true, 'idempotent', true, 'status', 'reversed', 'invoice_reference', _reference);
  END IF;

  FOR _line IN
    SELECT value FROM jsonb_array_elements(_row.lines) ORDER BY value->>'product_id'
  LOOP
    _pid := (_line->>'product_id')::uuid;
    _qty := (_line->>'quantity')::numeric;
    PERFORM 1 FROM public.products WHERE id = _pid FOR UPDATE;
    INSERT INTO public.stock_movements (
      direction, product_id, quantity, currency, note, movement_date, source, source_reference
    ) VALUES (
      'IN', _pid, _qty, coalesce(_line->>'currency', 'USD'),
      'Reversal of invoice ' || _reference, current_date, 'invoice', _reference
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
    'ok', true, 'idempotent', false, 'status', 'reversed',
    'invoice_reference', _reference, 'total_quantity', _total
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.apply_invoice_deduction(text, jsonb, jsonb) FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.reverse_invoice_deduction(text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_invoice_deduction(text, jsonb, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.reverse_invoice_deduction(text) TO service_role;

NOTIFY pgrst, 'reload schema';
