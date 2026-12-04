INSERT INTO public.system_settings AS existing_settings (key, value)
VALUES (
  'invoice_defaults',
  jsonb_build_object(
    'nextCargoInvoiceNumber', 1,
    'nextLiquorInvoiceNumber', 1,
    'nextInvoiceNumber', 1,
    'liquorInvoiceSequenceVersion', 1
  )
)
ON CONFLICT (key) DO UPDATE
SET value = existing_settings.value || EXCLUDED.value,
    updated_at = now();

INSERT INTO public.system_settings AS existing_settings (key, value)
VALUES (
  'company',
  jsonb_build_object(
    'phone',
    E'U9 -------- 09 978 424242\nATOM -------- 09 761 424242\nMPT -------- 09 88 171 4242'
  )
)
ON CONFLICT (key) DO UPDATE
SET value = existing_settings.value || EXCLUDED.value,
    updated_at = now();
