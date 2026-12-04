CREATE TABLE public.invoice_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_type text NOT NULL CHECK (business_type IN ('cargo', 'liquor')),
  invoice_data jsonb NOT NULL CHECK (jsonb_typeof(invoice_data) = 'object'),
  saved_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX invoice_history_type_saved_idx
  ON public.invoice_history (business_type, saved_at DESC);

ALTER TABLE public.invoice_history ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.invoice_history TO authenticated;
GRANT ALL ON public.invoice_history TO service_role;

CREATE POLICY "invoice history read"
  ON public.invoice_history FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'staff'::public.app_role)
  );

CREATE POLICY "invoice history insert"
  ON public.invoice_history FOR INSERT TO authenticated
  WITH CHECK (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'staff'::public.app_role)
  );

CREATE POLICY "invoice history update"
  ON public.invoice_history FOR UPDATE TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'staff'::public.app_role)
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'staff'::public.app_role)
  );

CREATE POLICY "invoice history delete"
  ON public.invoice_history FOR DELETE TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'staff'::public.app_role)
  );
