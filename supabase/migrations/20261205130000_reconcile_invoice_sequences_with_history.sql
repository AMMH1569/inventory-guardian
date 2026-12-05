WITH history_next AS (
  SELECT
    business_type,
    COALESCE(
      MAX(substring(invoice_data->>'invoiceNumber' FROM '([0-9]+)$')::integer),
      0
    ) + 1 AS next_number
  FROM public.invoice_history
  GROUP BY business_type
),
settings AS (
  SELECT value FROM public.system_settings WHERE key = 'invoice_defaults'
),
initial_next AS (
  SELECT
    types.business_type,
    GREATEST(
      1,
      COALESCE(history_next.next_number, 1),
      CASE
        WHEN types.business_type = 'cargo'
          AND settings.value->>'nextCargoInvoiceNumber' ~ '^[0-9]+$'
          THEN (settings.value->>'nextCargoInvoiceNumber')::integer
        WHEN types.business_type = 'liquor'
          AND settings.value->>'nextLiquorInvoiceNumber' ~ '^[0-9]+$'
          THEN (settings.value->>'nextLiquorInvoiceNumber')::integer
        ELSE 1
      END
    ) AS next_number
  FROM (VALUES ('cargo'), ('liquor')) AS types(business_type)
  LEFT JOIN history_next USING (business_type)
  LEFT JOIN settings ON true
)
INSERT INTO public.invoice_sequences (business_type, next_invoice_number)
SELECT business_type, next_number FROM initial_next
ON CONFLICT (business_type) DO UPDATE
SET next_invoice_number = GREATEST(
      public.invoice_sequences.next_invoice_number,
      EXCLUDED.next_invoice_number
    ),
    updated_at = now();

CREATE OR REPLACE FUNCTION public.get_next_invoice_number(_business_type text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _sequence_next integer;
  _history_next integer;
  _settings_next integer := 1;
BEGIN
  IF _business_type NOT IN ('cargo', 'liquor') THEN
    RAISE EXCEPTION 'Unsupported invoice business type';
  END IF;

  SELECT next_invoice_number INTO _sequence_next
  FROM public.invoice_sequences
  WHERE business_type = _business_type;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice sequence has not been initialized for %', _business_type;
  END IF;

  SELECT COALESCE(
    MAX(substring(invoice_data->>'invoiceNumber' FROM '([0-9]+)$')::integer),
    0
  ) + 1 INTO _history_next
  FROM public.invoice_history
  WHERE business_type = _business_type;

  SELECT CASE
    WHEN _business_type = 'cargo'
      AND value->>'nextCargoInvoiceNumber' ~ '^[0-9]+$'
      THEN (value->>'nextCargoInvoiceNumber')::integer
    WHEN _business_type = 'liquor'
      AND value->>'nextLiquorInvoiceNumber' ~ '^[0-9]+$'
      THEN (value->>'nextLiquorInvoiceNumber')::integer
    ELSE 1
  END INTO _settings_next
  FROM public.system_settings
  WHERE key = 'invoice_defaults';

  RETURN GREATEST(_sequence_next, COALESCE(_history_next, 1), COALESCE(_settings_next, 1));
END;
$$;

CREATE OR REPLACE FUNCTION public.reserve_invoice_number(_business_type text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _sequence_next integer;
  _history_next integer;
  _settings_next integer := 1;
  _reserved_number integer;
BEGIN
  IF _business_type NOT IN ('cargo', 'liquor') THEN
    RAISE EXCEPTION 'Unsupported invoice business type';
  END IF;

  SELECT next_invoice_number INTO _sequence_next
  FROM public.invoice_sequences
  WHERE business_type = _business_type
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice sequence has not been initialized for %', _business_type;
  END IF;

  SELECT COALESCE(
    MAX(substring(invoice_data->>'invoiceNumber' FROM '([0-9]+)$')::integer),
    0
  ) + 1 INTO _history_next
  FROM public.invoice_history
  WHERE business_type = _business_type;

  SELECT CASE
    WHEN _business_type = 'cargo'
      AND value->>'nextCargoInvoiceNumber' ~ '^[0-9]+$'
      THEN (value->>'nextCargoInvoiceNumber')::integer
    WHEN _business_type = 'liquor'
      AND value->>'nextLiquorInvoiceNumber' ~ '^[0-9]+$'
      THEN (value->>'nextLiquorInvoiceNumber')::integer
    ELSE 1
  END INTO _settings_next
  FROM public.system_settings
  WHERE key = 'invoice_defaults';

  _reserved_number := GREATEST(
    _sequence_next,
    COALESCE(_history_next, 1),
    COALESCE(_settings_next, 1)
  );

  UPDATE public.invoice_sequences
  SET next_invoice_number = _reserved_number + 1,
      updated_at = now()
  WHERE business_type = _business_type;

  RETURN _reserved_number;
END;
$$;

REVOKE ALL ON FUNCTION public.get_next_invoice_number(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reserve_invoice_number(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_next_invoice_number(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.reserve_invoice_number(text) TO service_role;
