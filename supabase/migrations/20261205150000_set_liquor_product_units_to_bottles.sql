-- Liquor product stock is counted in bottles even when legacy rows say kg.
ALTER TABLE public.products DISABLE TRIGGER products_unit_requires_empty_stock;
ALTER TABLE public.stock_movements DISABLE TRIGGER stock_movement_unit_snapshot;

UPDATE public.products AS product
SET unit = 'bottle'
FROM public.categories AS category
WHERE category.id = product.category_id
  AND category.name ~* '(^|[^[:alnum:]])(liquors?|alcohol|wine|beer|whisk(e?y)|spirits?|brandy|rum|vodka|gin)([^[:alnum:]]|$)'
  AND product.unit IS DISTINCT FROM 'bottle';

UPDATE public.stock_movements AS movement
SET unit = 'bottle'
FROM public.products AS product
JOIN public.categories AS category ON category.id = product.category_id
WHERE movement.product_id = product.id
  AND category.name ~* '(^|[^[:alnum:]])(liquors?|alcohol|wine|beer|whisk(e?y)|spirits?|brandy|rum|vodka|gin)([^[:alnum:]]|$)'
  AND movement.unit IS DISTINCT FROM 'bottle';

ALTER TABLE public.products ENABLE TRIGGER products_unit_requires_empty_stock;
ALTER TABLE public.stock_movements ENABLE TRIGGER stock_movement_unit_snapshot;

NOTIFY pgrst, 'reload schema';
