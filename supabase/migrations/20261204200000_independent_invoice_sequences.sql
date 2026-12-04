CREATE TABLE IF NOT EXISTS public.invoice_sequences (
  business_type text PRIMARY KEY CHECK (business_type IN ('cargo', 'liquor')),
  next_invoice_number integer NOT NULL CHECK (next_invoice_number > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.invoice_sequences (business_type, next_invoice_number)
VALUES ('cargo', 1), ('liquor', 1)
ON CONFLICT (business_type) DO NOTHING;

ALTER TABLE public.invoice_sequences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invoice_sequences FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.invoice_sequences TO service_role;

CREATE OR REPLACE FUNCTION public.get_next_invoice_number(_business_type text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _next_number integer;
BEGIN
  IF _business_type NOT IN ('cargo', 'liquor') THEN
    RAISE EXCEPTION 'Unsupported invoice business type';
  END IF;

  SELECT next_invoice_number INTO _next_number
  FROM public.invoice_sequences
  WHERE business_type = _business_type;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice sequence has not been initialized for %', _business_type;
  END IF;

  RETURN _next_number;
END;
$$;

CREATE OR REPLACE FUNCTION public.reserve_invoice_number(_business_type text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _next_number integer;
BEGIN
  IF _business_type NOT IN ('cargo', 'liquor') THEN
    RAISE EXCEPTION 'Unsupported invoice business type';
  END IF;

  SELECT next_invoice_number INTO _next_number
  FROM public.invoice_sequences
  WHERE business_type = _business_type
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice sequence has not been initialized for %', _business_type;
  END IF;

  UPDATE public.invoice_sequences
  SET next_invoice_number = _next_number + 1,
      updated_at = now()
  WHERE business_type = _business_type;

  RETURN _next_number;
END;
$$;

REVOKE ALL ON FUNCTION public.get_next_invoice_number(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reserve_invoice_number(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_next_invoice_number(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.reserve_invoice_number(text) TO service_role;
