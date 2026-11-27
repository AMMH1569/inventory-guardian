CREATE FUNCTION public.update_stock_movement(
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
  _available_stock integer;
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
    ), 0)::integer INTO _available_stock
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

REVOKE ALL ON FUNCTION public.update_stock_movement(
  uuid, uuid, integer, text, numeric, numeric, text, text, numeric, text, text, text,
  uuid, text, text, text, date, boolean
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_stock_movement(
  uuid, uuid, integer, text, numeric, numeric, text, text, numeric, text, text, text,
  uuid, text, text, text, date, boolean
) TO authenticated, service_role;
