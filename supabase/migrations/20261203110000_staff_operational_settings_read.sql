DROP POLICY IF EXISTS "settings read" ON public.system_settings;

CREATE POLICY "settings read" ON public.system_settings
FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin'::public.app_role)
  OR (
    public.has_role(auth.uid(), 'staff'::public.app_role)
    AND key IN ('company', 'invoice_defaults', 'inventory_defaults')
  )
);

NOTIFY pgrst, 'reload schema';
