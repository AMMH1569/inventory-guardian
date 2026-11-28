CREATE FUNCTION public.record_stock_in_batch(
  _items jsonb,
  _currency text,
  _carry_fee numeric,
  _carry_fee_currency text,
  _carry_fee_note text,
  _order_fee numeric,
  _order_fee_currency text,
  _order_fee_note text,
  _supplier text,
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
  _item_index integer := 0;
  _product_id uuid;
  _quantity integer;
  _unit_price numeric;
BEGIN
  IF _uid IS NULL OR (
    NOT public.has_role(_uid, 'admin')
    AND NOT public.has_role(_uid, 'staff')
  ) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF jsonb_typeof(_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Stock-in items must be provided as a list';
  END IF;
  IF jsonb_array_length(_items) = 0 THEN
    RAISE EXCEPTION 'Add at least one product';
  END IF;
  IF COALESCE(_carry_fee, 0) < 0 OR COALESCE(_order_fee, 0) < 0 THEN
    RAISE EXCEPTION 'Fees cannot be negative';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(_items) AS entries(value)
    GROUP BY entries.value->>'product_id'
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Choose each product only once per stock-in order';
  END IF;

  FOR _item IN SELECT value FROM jsonb_array_elements(_items)
  LOOP
    IF NULLIF(_item->>'product_id', '') IS NULL
      OR NULLIF(_item->>'quantity', '') IS NULL THEN
      RAISE EXCEPTION 'Each stock-in item requires a product and quantity';
    END IF;
    _product_id := (_item->>'product_id')::uuid;
    _quantity := (_item->>'quantity')::integer;
    _unit_price := NULLIF(_item->>'unit_price', '')::numeric;
    IF _quantity <= 0 THEN
      RAISE EXCEPTION 'Quantity must be greater than zero';
    END IF;
    IF _unit_price < 0 THEN
      RAISE EXCEPTION 'Unit price cannot be negative';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.products
      WHERE id = _product_id AND archived_at IS NULL
    ) THEN
      RAISE EXCEPTION 'Product not found or archived';
    END IF;
    _movement := public.record_stock_movement(
      _direction => 'IN',
      _product_id => _product_id,
      _quantity => _quantity,
      _currency => _currency,
      _unit_price => _unit_price,
      _carry_fee => CASE WHEN _item_index = 0 THEN COALESCE(_carry_fee, 0) ELSE 0 END,
      _carry_fee_currency => CASE WHEN _item_index = 0 THEN _carry_fee_currency ELSE NULL END,
      _carry_fee_note => CASE WHEN _item_index = 0 THEN _carry_fee_note ELSE NULL END,
      _order_fee => CASE WHEN _item_index = 0 THEN COALESCE(_order_fee, 0) ELSE 0 END,
      _order_fee_currency => CASE WHEN _item_index = 0 THEN _order_fee_currency ELSE NULL END,
      _order_fee_note => CASE WHEN _item_index = 0 THEN _order_fee_note ELSE NULL END,
      _supplier => _supplier,
      _shop_id => NULL,
      _payment_status => NULL,
      _note => _note,
      _movement_date => _movement_date,
      _allow_negative => false,
      _customer_name => NULL
    );
    _movement_ids := array_append(_movement_ids, _movement.id);
    _item_index := _item_index + 1;
  END LOOP;

  RETURN _movement_ids;
END;
$$;

REVOKE ALL ON FUNCTION public.record_stock_in_batch(
  jsonb, text, numeric, text, text, numeric, text, text, text, text, date
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_stock_in_batch(
  jsonb, text, numeric, text, text, numeric, text, text, text, text, date
) TO authenticated, service_role;
