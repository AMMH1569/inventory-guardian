ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS unit text;

UPDATE public.products
SET unit = 'pcs'
WHERE unit IS NULL;

ALTER TABLE public.products
  ALTER COLUMN unit SET DEFAULT 'kg',
  ALTER COLUMN unit SET NOT NULL;

ALTER TABLE public.products
  DROP CONSTRAINT IF EXISTS products_unit_check;
ALTER TABLE public.products
  ADD CONSTRAINT products_unit_check
  CHECK (unit IN ('kg', 'pcs', 'box', 'bottle', 'item', 'unit'));

ALTER TABLE public.stock_movements
  ADD COLUMN IF NOT EXISTS unit text;

DROP TRIGGER IF EXISTS stock_movement_unit_snapshot ON public.stock_movements;

UPDATE public.stock_movements movement
SET unit = product.unit
FROM public.products product
WHERE movement.product_id = product.id
  AND movement.unit IS NULL;

UPDATE public.stock_movements
SET unit = 'pcs'
WHERE unit IS NULL;

ALTER TABLE public.stock_movements
  ALTER COLUMN unit SET DEFAULT 'pcs',
  ALTER COLUMN unit SET NOT NULL;

ALTER TABLE public.stock_movements
  DROP CONSTRAINT IF EXISTS stock_movements_unit_check;
ALTER TABLE public.stock_movements
  ADD CONSTRAINT stock_movements_unit_check
  CHECK (unit IN ('kg', 'pcs', 'box', 'bottle', 'item', 'unit'));

CREATE OR REPLACE FUNCTION public.stamp_stock_movement_unit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.product_id IS NOT DISTINCT FROM OLD.product_id THEN
    NEW.unit := OLD.unit;
    RETURN NEW;
  END IF;

  SELECT product.unit
  INTO NEW.unit
  FROM public.products product
  WHERE product.id = NEW.product_id;

  IF NEW.unit IS NULL THEN
    RAISE EXCEPTION 'Could not find a unit for stock movement product %', NEW.product_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS stock_movement_unit_snapshot ON public.stock_movements;
CREATE TRIGGER stock_movement_unit_snapshot
BEFORE INSERT OR UPDATE ON public.stock_movements
FOR EACH ROW EXECUTE FUNCTION public.stamp_stock_movement_unit();

REVOKE ALL ON FUNCTION public.stamp_stock_movement_unit()
FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
