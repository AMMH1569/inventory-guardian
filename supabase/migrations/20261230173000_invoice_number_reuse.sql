BEGIN;

DO $$
BEGIN
  IF to_regclass('public.invoice_history') IS NULL THEN
    RAISE EXCEPTION 'Cannot apply invoice number reuse: public.invoice_history does not exist';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'invoice_history'
      AND column_name = 'invoice_data'
  ) THEN
    RAISE EXCEPTION 'Cannot apply invoice number reuse: invoice_history.invoice_data does not exist';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'invoice_history'
      AND column_name = 'business_type'
  ) THEN
    RAISE EXCEPTION 'Cannot apply invoice number reuse: invoice_history.business_type does not exist';
  END IF;
END;
$$;

ALTER TABLE public.invoice_history
  ADD COLUMN IF NOT EXISTS invoice_number text;

CREATE OR REPLACE FUNCTION public.normalize_invoice_number(p_value text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
DECLARE
  _value text := upper(btrim(p_value));
  _parts text[];
  _prefix text;
  _digits text;
BEGIN
  IF _value IS NULL OR _value = '' THEN
    RETURN NULL;
  END IF;

  _parts := regexp_match(_value, '^(.*?)([0-9]+)$');
  IF _parts IS NULL THEN
    RETURN _value;
  END IF;

  _prefix := COALESCE(NULLIF(_parts[1], ''), 'INV-');
  _digits := COALESCE(NULLIF(ltrim(_parts[2], '0'), ''), '0');
  IF length(_digits) < 4 THEN
    _digits := lpad(_digits, 4, '0');
  END IF;
  RETURN _prefix || _digits;
END;
$$;

REVOKE ALL ON FUNCTION public.normalize_invoice_number(text) FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.invoice_history
    WHERE public.normalize_invoice_number(invoice_data->>'invoiceNumber') IS NULL
  ) THEN
    RAISE EXCEPTION
      'Cannot normalize invoice numbers: at least one invoice_data.invoiceNumber is missing or blank';
  END IF;
END;
$$;

UPDATE public.invoice_history
SET invoice_number = public.normalize_invoice_number(invoice_data->>'invoiceNumber'),
    invoice_data = jsonb_set(
      invoice_data,
      '{invoiceNumber}',
      to_jsonb(public.normalize_invoice_number(invoice_data->>'invoiceNumber')),
      true
    )
WHERE invoice_number IS DISTINCT FROM
        public.normalize_invoice_number(invoice_data->>'invoiceNumber')
   OR invoice_data->>'invoiceNumber' IS DISTINCT FROM
        public.normalize_invoice_number(invoice_data->>'invoiceNumber');

ALTER TABLE public.invoice_history
  ALTER COLUMN invoice_number SET NOT NULL;

DO $$
DECLARE
  _duplicate record;
BEGIN
  SELECT business_type, invoice_number, count(*) AS duplicate_count
  INTO _duplicate
  FROM public.invoice_history
  GROUP BY business_type, invoice_number
  HAVING count(*) > 1
  ORDER BY business_type, invoice_number
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION
      'Cannot create invoice number uniqueness: business_type % has % rows using normalized number %; resolve duplicates manually and rerun',
      _duplicate.business_type, _duplicate.duplicate_count, _duplicate.invoice_number;
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS invoice_history_business_number_uidx
  ON public.invoice_history (business_type, invoice_number);

CREATE OR REPLACE FUNCTION public.next_free_invoice_number(p_business_type text)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  _candidate numeric;
BEGIN
  IF p_business_type IS NULL OR p_business_type NOT IN ('cargo', 'liquor') THEN
    RAISE EXCEPTION 'Unsupported invoice business type: %', p_business_type;
  END IF;

  WITH used_numbers AS (
    SELECT 0::numeric AS number
    UNION
    SELECT substring(invoice_number FROM '([0-9]+)$')::numeric
    FROM public.invoice_history
    WHERE business_type = p_business_type
      AND invoice_number ~ '[0-9]+$'
  ),
  ordered_numbers AS (
    SELECT
      number,
      lead(number) OVER (ORDER BY number) AS following_number
    FROM used_numbers
  )
  SELECT number + 1
  INTO _candidate
  FROM ordered_numbers
  WHERE following_number IS DISTINCT FROM number + 1
  ORDER BY number
  LIMIT 1;

  IF _candidate > 2147483647 THEN
    RAISE EXCEPTION 'No available invoice number remains in the supported integer range';
  END IF;
  RETURN _candidate::integer;
END;
$$;

REVOKE ALL ON FUNCTION public.next_free_invoice_number(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_free_invoice_number(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_next_invoice_number(_business_type text)
RETURNS integer
LANGUAGE sql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
  SELECT public.next_free_invoice_number(_business_type);
$$;

CREATE OR REPLACE FUNCTION public.reserve_invoice_number(_business_type text)
RETURNS integer
LANGUAGE sql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
  SELECT public.next_free_invoice_number(_business_type);
$$;

REVOKE ALL ON FUNCTION public.get_next_invoice_number(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reserve_invoice_number(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_next_invoice_number(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.reserve_invoice_number(text) TO service_role;

CREATE OR REPLACE FUNCTION public.save_invoice_history_with_number(
  _business_type text,
  _id uuid,
  _invoice jsonb
) RETURNS public.invoice_history
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  _invoice_number text;
  _record public.invoice_history;
BEGIN
  IF _business_type NOT IN ('cargo', 'liquor') THEN
    RAISE EXCEPTION 'Unsupported invoice business type';
  END IF;
  IF _id IS NULL OR _invoice IS NULL OR jsonb_typeof(_invoice) <> 'object' THEN
    RAISE EXCEPTION 'Invoice history data is invalid';
  END IF;
  IF _invoice->>'businessType' IS NOT NULL
    AND _invoice->>'businessType' <> _business_type THEN
    RAISE EXCEPTION 'Invoice business type does not match its history';
  END IF;

  _invoice_number := public.normalize_invoice_number(_invoice->>'invoiceNumber');
  IF _invoice_number IS NULL THEN
    RAISE EXCEPTION 'Invoice number is required';
  END IF;

  SELECT * INTO _record
  FROM public.invoice_history
  WHERE id = _id
  FOR UPDATE;
  IF FOUND AND _record.business_type <> _business_type THEN
    RAISE EXCEPTION 'Invoice history ID belongs to another business type';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.invoice_history
    WHERE business_type = _business_type
      AND invoice_number = _invoice_number
      AND id <> _id
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '23505',
      MESSAGE = 'DUPLICATE_INVOICE_NUMBER: This invoice number is already in use.';
  END IF;

  INSERT INTO public.invoice_history (
    id, business_type, invoice_number, invoice_data, saved_at
  )
  VALUES (
    _id,
    _business_type,
    _invoice_number,
    jsonb_set(
      jsonb_set(_invoice, '{invoiceNumber}', to_jsonb(_invoice_number), true),
      '{businessType}',
      to_jsonb(_business_type),
      true
    ),
    now()
  )
  ON CONFLICT (id) DO UPDATE
  SET business_type = EXCLUDED.business_type,
      invoice_number = EXCLUDED.invoice_number,
      invoice_data = EXCLUDED.invoice_data,
      saved_at = EXCLUDED.saved_at
  WHERE public.invoice_history.business_type = EXCLUDED.business_type
  RETURNING * INTO _record;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice history ID belongs to another business type';
  END IF;
  RETURN _record;
END;
$$;

REVOKE ALL ON FUNCTION public.save_invoice_history_with_number(text, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_invoice_history_with_number(text, uuid, jsonb)
  TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
