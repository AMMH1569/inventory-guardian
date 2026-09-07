REVOKE ALL ON FUNCTION public.apply_invoice_deduction(text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reverse_invoice_deduction(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_invoice_deduction(text, jsonb, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.reverse_invoice_deduction(text) TO service_role;