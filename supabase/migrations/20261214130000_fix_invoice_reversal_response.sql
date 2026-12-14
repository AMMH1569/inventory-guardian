CREATE OR REPLACE FUNCTION public.reverse_invoice_deduction(_reference text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _row public.invoice_deductions;
  _line jsonb;
  _pid uuid;
  _qty numeric;
  _total numeric := 0;
BEGIN
  SELECT * INTO _row
  FROM public.invoice_deductions
  WHERE invoice_reference = _reference
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'status', 'not_found',
      'invoice_reference', _reference,
      'total_quantity', 0
    );
  END IF;

  IF _row.status = 'reversed' THEN
    RETURN jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'status', 'reversed',
      'invoice_reference', _reference,
      'total_quantity', coalesce(_row.total_quantity, 0)
    );
  END IF;

  FOR _line IN
    SELECT value FROM jsonb_array_elements(_row.lines) ORDER BY value->>'product_id'
  LOOP
    _pid := (_line->>'product_id')::uuid;
    _qty := (_line->>'quantity')::numeric;
    PERFORM 1 FROM public.products WHERE id = _pid FOR UPDATE;
    INSERT INTO public.stock_movements (
      direction, product_id, quantity, currency, note, movement_date, source, source_reference
    ) VALUES (
      'IN', _pid, _qty, coalesce(_line->>'currency', 'USD'),
      'Reversal of invoice ' || _reference, current_date, 'invoice', _reference
    );
    _total := _total + _qty;
  END LOOP;

  UPDATE public.invoice_deductions
  SET status = 'reversed', reversed_at = now()
  WHERE id = _row.id;

  INSERT INTO public.audit_logs (actor_email, action, entity, entity_id, details)
  VALUES (
    'invoice-maker (api)', 'INVOICE_STOCK_REVERSAL', 'invoice_deductions', _row.id,
    jsonb_build_object('invoice_reference', _reference, 'total_quantity', _total)
  );

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'status', 'reversed',
    'invoice_reference', _reference,
    'total_quantity', _total
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reverse_invoice_deduction(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reverse_invoice_deduction(text) TO service_role;

NOTIFY pgrst, 'reload schema';
