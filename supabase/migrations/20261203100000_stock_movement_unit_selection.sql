CREATE OR REPLACE FUNCTION public.prevent_product_unit_change_with_stock()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.unit IS DISTINCT FROM OLD.unit AND OLD.current_stock IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'Product unit can only be changed when current stock is zero';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS products_unit_requires_empty_stock ON public.products;
CREATE TRIGGER products_unit_requires_empty_stock
BEFORE UPDATE OF unit ON public.products
FOR EACH ROW
EXECUTE FUNCTION public.prevent_product_unit_change_with_stock();

REVOKE ALL ON FUNCTION public.prevent_product_unit_change_with_stock()
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_stock_in_batch(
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
  _unit text;
  _product_unit text;
  _stock integer;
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

    SELECT current_stock, unit
    INTO _stock, _product_unit
    FROM public.products
    WHERE id = _product_id AND archived_at IS NULL
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product not found or archived';
    END IF;

    _unit := COALESCE(NULLIF(_item->>'unit', ''), _product_unit);
    IF _unit NOT IN ('kg', 'pcs', 'box', 'bottle', 'item', 'unit') THEN
      RAISE EXCEPTION 'Choose a valid unit';
    END IF;
    IF _unit IS DISTINCT FROM _product_unit THEN
      IF _stock IS DISTINCT FROM 0 THEN
        RAISE EXCEPTION 'Product unit can only be changed when current stock is zero';
      END IF;
      UPDATE public.products SET unit = _unit WHERE id = _product_id;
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

CREATE OR REPLACE FUNCTION public.record_stock_out_batch(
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
  _product_id uuid;
  _product_unit text;
  _unit text;
  _stock integer;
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

    _product_id := (_item->>'product_id')::uuid;
    SELECT current_stock, unit
    INTO _stock, _product_unit
    FROM public.products
    WHERE id = _product_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product not found';
    END IF;

    _unit := COALESCE(NULLIF(_item->>'unit', ''), _product_unit);
    IF _unit NOT IN ('kg', 'pcs', 'box', 'bottle', 'item', 'unit') THEN
      RAISE EXCEPTION 'Choose a valid unit';
    END IF;
    IF _unit IS DISTINCT FROM _product_unit THEN
      IF _stock IS DISTINCT FROM 0 THEN
        RAISE EXCEPTION 'Product unit can only be changed when current stock is zero';
      END IF;
      UPDATE public.products SET unit = _unit WHERE id = _product_id;
    END IF;

    _movement := public.record_stock_movement(
      _direction => 'OUT',
      _product_id => _product_id,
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

NOTIFY pgrst, 'reload schema';
