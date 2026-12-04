CREATE OR REPLACE FUNCTION public.reserve_invoice_number(_business_type text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _settings jsonb;
  _counter_key text;
  _next_number integer;
  _updated_settings jsonb;
BEGIN
  IF _business_type NOT IN ('cargo', 'liquor') THEN
    RAISE EXCEPTION 'Unsupported invoice business type';
  END IF;

  _counter_key := CASE
    WHEN _business_type = 'cargo' THEN 'nextCargoInvoiceNumber'
    ELSE 'nextLiquorInvoiceNumber'
  END;

  SELECT value INTO _settings
  FROM public.system_settings
  WHERE key = 'invoice_defaults'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice settings have not been initialized';
  END IF;

  _next_number := GREATEST(COALESCE(NULLIF(_settings->>_counter_key, '')::integer, 1), 1);
  _updated_settings := jsonb_set(
    COALESCE(_settings, '{}'::jsonb),
    ARRAY[_counter_key],
    to_jsonb(_next_number + 1),
    true
  );
  IF _business_type = 'liquor' THEN
    _updated_settings := jsonb_set(
      _updated_settings,
      '{nextInvoiceNumber}',
      to_jsonb(_next_number + 1),
      true
    );
  END IF;

  UPDATE public.system_settings
  SET value = _updated_settings,
      updated_at = now()
  WHERE key = 'invoice_defaults';

  RETURN _next_number;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_invoice_number(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_invoice_number(text) TO service_role;
