BEGIN;

-- This rollback restores the old sequence-based RPC behavior. It intentionally
-- keeps invoice_number and the normalized backfill; restoring prior mismatches
-- would require a separately captured data snapshot.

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

CREATE OR REPLACE FUNCTION public.save_invoice_history_with_number(
  _business_type text,
  _id uuid,
  _invoice jsonb
) RETURNS public.invoice_history
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _next_number integer;
  _settings jsonb;
  _prefix text;
  _padding integer;
  _number_text text;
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

  SELECT next_invoice_number INTO _next_number
  FROM public.invoice_sequences
  WHERE business_type = _business_type
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice sequence has not been initialized for %', _business_type;
  END IF;

  SELECT * INTO _record
  FROM public.invoice_history
  WHERE id = _id
  FOR UPDATE;
  IF FOUND THEN
    IF _record.business_type <> _business_type THEN
      RAISE EXCEPTION 'Invoice history ID belongs to another business type';
    END IF;
    RETURN _record;
  END IF;

  SELECT value INTO _settings
  FROM public.system_settings
  WHERE key = 'invoice_defaults';

  _prefix := COALESCE(NULLIF(_settings->>'invoicePrefix', ''), 'INV-');
  _padding := COALESCE(NULLIF(_settings->>'invoiceNumberPadding', '')::integer, 4);
  _padding := LEAST(GREATEST(_padding, 1), 10);
  _number_text := _next_number::text;
  _invoice_number := _prefix
    || CASE
      WHEN length(_number_text) < _padding
        THEN repeat('0', _padding - length(_number_text))
      ELSE ''
    END
    || _number_text;

  UPDATE public.invoice_sequences
  SET next_invoice_number = _next_number + 1,
      updated_at = now()
  WHERE business_type = _business_type;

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
  RETURNING * INTO _record;

  RETURN _record;
END;
$$;

REVOKE ALL ON FUNCTION public.get_next_invoice_number(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reserve_invoice_number(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_next_invoice_number(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.reserve_invoice_number(text) TO service_role;
REVOKE ALL ON FUNCTION public.save_invoice_history_with_number(text, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_invoice_history_with_number(text, uuid, jsonb)
  TO service_role;

DROP INDEX IF EXISTS public.invoice_history_business_number_uidx;
DROP FUNCTION IF EXISTS public.next_free_invoice_number(text);
DROP FUNCTION IF EXISTS public.normalize_invoice_number(text);

NOTIFY pgrst, 'reload schema';
COMMIT;
