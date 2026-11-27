CREATE FUNCTION public.record_stock_out_batch(
  _items jsonb,
  _currency text,
  _shop_id uuid,
  _customer_name text,
  _payment_status text,
  _note text,
  _movement_date date
) RETURNS uuid[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _item jsonb;
  _movement public.stock_movements;
  _movement_ids uuid[] := ARRAY[]::uuid[];
  _normalized_customer_name text := NULLIF(trim(_customer_name), '');
BEGIN
  IF _uid IS NULL OR (
    NOT public.has_role(_uid, 'admin')
    AND NOT public.has_role(_uid, 'staff')
  ) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF jsonb_typeof(_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Stock-out items must be provided as a list';
  END IF;
  IF jsonb_array_length(_items) = 0 THEN
    RAISE EXCEPTION 'Add at least one product';
  END IF;
  IF _shop_id IS NULL AND _normalized_customer_name IS NULL THEN
    RAISE EXCEPTION 'Choose a shop or enter a customer name';
  END IF;

  FOR _item IN SELECT value FROM jsonb_array_elements(_items)
  LOOP
    IF NULLIF(_item->>'product_id', '') IS NULL
      OR NULLIF(_item->>'quantity', '') IS NULL THEN
      RAISE EXCEPTION 'Each stock-out item requires a product and quantity';
    END IF;

    _movement := public.record_stock_movement(
      _direction => 'OUT',
      _product_id => (_item->>'product_id')::uuid,
      _quantity => (_item->>'quantity')::integer,
      _currency => _currency,
      _unit_price => NULLIF(_item->>'unit_price', '')::numeric,
      _carry_fee => 0,
      _carry_fee_currency => NULL,
      _carry_fee_note => NULL,
      _order_fee => 0,
      _order_fee_currency => NULL,
      _order_fee_note => NULL,
      _supplier => NULL,
      _shop_id => _shop_id,
      _payment_status => _payment_status,
      _note => _note,
      _movement_date => _movement_date,
      _allow_negative => COALESCE((_item->>'allow_negative')::boolean, false),
      _customer_name => CASE
        WHEN _shop_id IS NULL THEN _normalized_customer_name
        ELSE NULL
      END
    );
    _movement_ids := array_append(_movement_ids, _movement.id);
  END LOOP;

  RETURN _movement_ids;
END;
$$;

REVOKE ALL ON FUNCTION public.record_stock_out_batch(
  jsonb, text, uuid, text, text, text, date
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_stock_out_batch(
  jsonb, text, uuid, text, text, text, date
) TO authenticated, service_role;
