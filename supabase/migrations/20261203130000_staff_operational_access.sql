ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS staff_code text;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_staff_code_format;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_staff_code_format
  CHECK (
    staff_code IS NULL
    OR staff_code ~ '^[A-Z0-9][A-Z0-9_-]{1,11}$'
  );

CREATE UNIQUE INDEX IF NOT EXISTS profiles_staff_code_unique
  ON public.profiles (upper(staff_code))
  WHERE staff_code IS NOT NULL;

DO $$
DECLARE
  _profile record;
  _next_code integer := 1;
  _candidate text;
BEGIN
  FOR _profile IN
    SELECT p.id
    FROM public.profiles p
    JOIN public.user_roles ur ON ur.user_id = p.id
    WHERE ur.role = 'staff'::public.app_role
      AND p.staff_code IS NULL
    ORDER BY p.created_at, p.id
  LOOP
    LOOP
      _candidate := 'STAFF' || lpad(_next_code::text, 7, '0');
      _next_code := _next_code + 1;
      EXIT WHEN NOT EXISTS (
        SELECT 1
        FROM public.profiles
        WHERE upper(staff_code) = _candidate
      );
    END LOOP;

    UPDATE public.profiles
    SET staff_code = _candidate
    WHERE id = _profile.id;
  END LOOP;
END;
$$;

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

DROP POLICY IF EXISTS "product read" ON public.products;
CREATE POLICY "product read" ON public.products FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff'));
GRANT SELECT ON public.products TO authenticated;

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

GRANT EXECUTE ON FUNCTION public.record_stock_in_batch(
  jsonb, text, numeric, text, text, numeric, text, text, text, text, date
) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_stock_out_batch(
  jsonb, text, uuid, text, text, text, date
) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
