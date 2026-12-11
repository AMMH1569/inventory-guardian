ALTER TABLE public.united42_products_backup ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.united42_products_backup FROM anon, authenticated;