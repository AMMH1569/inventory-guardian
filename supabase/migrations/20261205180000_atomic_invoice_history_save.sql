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

  INSERT INTO public.invoice_history (id, business_type, invoice_data, saved_at)
  VALUES (
    _id,
    _business_type,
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

REVOKE ALL ON FUNCTION public.save_invoice_history_with_number(text, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_invoice_history_with_number(text, uuid, jsonb)
  TO service_role;
