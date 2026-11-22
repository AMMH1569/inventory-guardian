-- Account lifecycle: preserve every existing profile and default existing accounts active.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS account_status text NOT NULL DEFAULT 'active'
  CHECK (account_status IN ('active', 'disabled'));

-- Profile column privileges prevent an authenticated user from changing status or identity fields.
REVOKE ALL PRIVILEGES ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.profiles TO authenticated;
GRANT INSERT ON public.profiles TO authenticated;
GRANT UPDATE (email, full_name) ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;

-- Disabled accounts never pass role checks, even while an old JWT remains in use.
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.user_id = _user_id
      AND ur.role = _role
      AND p.account_status = 'active'
  );
$$;

REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

-- Staff share normal operational permissions. Administrative-only policies remain on settings/backups.
DROP POLICY IF EXISTS "cat write" ON public.categories;
DROP POLICY IF EXISTS "cat update" ON public.categories;
DROP POLICY IF EXISTS "cat delete" ON public.categories;
CREATE POLICY "cat write" ON public.categories FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'));
CREATE POLICY "cat update" ON public.categories FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'));
CREATE POLICY "cat delete" ON public.categories FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'));

DROP POLICY IF EXISTS "brand write" ON public.brands;
DROP POLICY IF EXISTS "brand update" ON public.brands;
DROP POLICY IF EXISTS "brand delete" ON public.brands;
CREATE POLICY "brand write" ON public.brands FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'));
CREATE POLICY "brand update" ON public.brands FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'));
CREATE POLICY "brand delete" ON public.brands FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'));

DROP POLICY IF EXISTS "shop write" ON public.shops;
DROP POLICY IF EXISTS "shop update" ON public.shops;
CREATE POLICY "shop write" ON public.shops FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'));
CREATE POLICY "shop update" ON public.shops FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'));

DROP POLICY IF EXISTS "product write" ON public.products;
DROP POLICY IF EXISTS "product update" ON public.products;
DROP POLICY IF EXISTS "product delete" ON public.products;
CREATE POLICY "product write" ON public.products FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'));
CREATE POLICY "product update" ON public.products FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'));
CREATE POLICY "product delete" ON public.products FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'));

DROP POLICY IF EXISTS "movement write" ON public.stock_movements;
DROP POLICY IF EXISTS "movement update" ON public.stock_movements;
CREATE POLICY "movement write" ON public.stock_movements FOR INSERT TO authenticated
  WITH CHECK (
    (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'))
    AND created_by = auth.uid()
  );
CREATE POLICY "movement update" ON public.stock_movements FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'));

DROP POLICY IF EXISTS "product images write" ON storage.objects;
DROP POLICY IF EXISTS "product images update" ON storage.objects;
DROP POLICY IF EXISTS "product images delete" ON storage.objects;
CREATE POLICY "product images write" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'product-images'
    AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'))
  );
CREATE POLICY "product images update" ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'product-images'
    AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'))
  )
  WITH CHECK (
    bucket_id = 'product-images'
    AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'))
  );
CREATE POLICY "product images delete" ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'product-images'
    AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'))
  );

-- Stock RPC accepts both valid operational roles.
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
  _allow_negative boolean default false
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
  SELECT email INTO _email FROM public.profiles WHERE id = _uid;
  SELECT current_stock INTO _stock FROM public.products WHERE id = _product_id FOR UPDATE;
  IF _stock IS NULL THEN RAISE EXCEPTION 'Product not found'; END IF;
  IF _direction = 'OUT' AND NOT _allow_negative AND _stock < _quantity THEN
    RAISE EXCEPTION 'Insufficient stock: % available', _stock;
  END IF;
  INSERT INTO public.stock_movements (
    direction, product_id, quantity, currency, unit_price, amount,
    carry_fee, carry_fee_currency, carry_fee_note,
    order_fee, order_fee_currency, order_fee_note,
    supplier, shop_id, payment_status, note, movement_date, created_by
  ) VALUES (
    _direction, _product_id, _quantity, coalesce(_currency, 'USD'), _unit_price,
    coalesce(_unit_price, 0) * _quantity,
    coalesce(_carry_fee, 0), _carry_fee_currency, _carry_fee_note,
    coalesce(_order_fee, 0), _order_fee_currency, _order_fee_note,
    _supplier, _shop_id, _payment_status, _note, coalesce(_movement_date, current_date), _uid
  ) RETURNING * INTO _row;
  INSERT INTO public.audit_logs (actor_id, actor_email, action, entity, entity_id, details)
  VALUES (
    _uid, _email,
    CASE WHEN _direction = 'IN' THEN 'STOCK_IN' ELSE 'STOCK_OUT' END,
    'stock_movements', _row.id,
    jsonb_build_object('product_id', _product_id, 'quantity', _quantity, 'shop_id', _shop_id, 'payment_status', _payment_status)
  );
  RETURN _row;
END;
$$;

REVOKE ALL ON FUNCTION public.record_stock_movement(text,uuid,integer,text,numeric,numeric,text,text,numeric,text,text,text,uuid,text,text,date,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_stock_movement(text,uuid,integer,text,numeric,numeric,text,text,numeric,text,text,text,uuid,text,text,date,boolean) TO authenticated, service_role;
