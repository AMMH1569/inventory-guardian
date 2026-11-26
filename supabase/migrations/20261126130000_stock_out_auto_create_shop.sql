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
  _stock integer;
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
  IF _direction = 'OUT'
    AND _shop_id IS NULL
    AND _normalized_customer_name IS NULL THEN
    RAISE EXCEPTION 'Choose a shop or enter a customer name';
  END IF;

  SELECT email INTO _email FROM public.profiles WHERE id = _uid;
  SELECT current_stock INTO _stock FROM public.products WHERE id = _product_id FOR UPDATE;
  IF _stock IS NULL THEN RAISE EXCEPTION 'Product not found'; END IF;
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
    _uid, _email,
    CASE WHEN _direction = 'IN' THEN 'STOCK_IN' ELSE 'STOCK_OUT' END,
    'stock_movements', _row.id,
    jsonb_build_object(
      'product_id', _product_id,
      'quantity', _quantity,
      'shop_id', _resolved_shop_id,
      'customer_name', _row.customer_name,
      'payment_status', _payment_status
    )
  );
  RETURN _row;
END;
$$;
