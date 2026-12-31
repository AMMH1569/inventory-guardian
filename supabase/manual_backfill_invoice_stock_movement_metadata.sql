-- Review this count before running the transaction below.
-- Invoice history stores the shop/customer display name as toName, not a shop ID.
WITH current_invoices AS (
  SELECT DISTINCT ON (invoice_data->>'inventoryReference')
    invoice_data
  FROM public.invoice_history
  WHERE nullif(invoice_data->>'inventoryReference', '') IS NOT NULL
  ORDER BY invoice_data->>'inventoryReference', saved_at DESC
)
SELECT count(*) AS rows_to_change
FROM public.stock_movements AS movement
JOIN current_invoices AS history
  ON history.invoice_data->>'inventoryReference' = movement.source_reference
WHERE movement.source = 'invoice'
  AND (
    movement.payment_status IS DISTINCT FROM
      CASE WHEN lower(history.invoice_data->>'paymentStatus') = 'paid' THEN 'PAID' ELSE 'UNPAID' END
    OR nullif(btrim(movement.created_by_code), '') IS DISTINCT FROM
      nullif(btrim(history.invoice_data->>'staffCode'), '')
    OR nullif(btrim(movement.customer_name), '') IS DISTINCT FROM
      nullif(btrim(history.invoice_data->>'toName'), '')
  );

BEGIN;

ALTER TABLE public.stock_movements DISABLE TRIGGER stock_movement_staff_code_snapshot;

WITH current_invoices AS (
  SELECT DISTINCT ON (invoice_data->>'inventoryReference')
    invoice_data
  FROM public.invoice_history
  WHERE nullif(invoice_data->>'inventoryReference', '') IS NOT NULL
  ORDER BY invoice_data->>'inventoryReference', saved_at DESC
)
UPDATE public.stock_movements AS movement
SET payment_status =
      CASE WHEN lower(history.invoice_data->>'paymentStatus') = 'paid' THEN 'PAID' ELSE 'UNPAID' END,
    created_by_code = nullif(btrim(history.invoice_data->>'staffCode'), ''),
    customer_name = nullif(btrim(history.invoice_data->>'toName'), '')
FROM current_invoices AS history
WHERE movement.source = 'invoice'
  AND history.invoice_data->>'inventoryReference' = movement.source_reference
  AND (
    movement.payment_status IS DISTINCT FROM
      CASE WHEN lower(history.invoice_data->>'paymentStatus') = 'paid' THEN 'PAID' ELSE 'UNPAID' END
    OR nullif(btrim(movement.created_by_code), '') IS DISTINCT FROM
      nullif(btrim(history.invoice_data->>'staffCode'), '')
    OR nullif(btrim(movement.customer_name), '') IS DISTINCT FROM
      nullif(btrim(history.invoice_data->>'toName'), '')
  );

ALTER TABLE public.stock_movements ENABLE TRIGGER stock_movement_staff_code_snapshot;

COMMIT;
