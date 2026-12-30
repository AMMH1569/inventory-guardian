-- Read-only precheck. Run before the invoice-number reuse migration.
WITH source AS (
  SELECT
    id,
    business_type,
    invoice_number,
    invoice_data->>'invoiceNumber' AS json_invoice_number
  FROM public.invoice_history
),
parsed AS (
  SELECT
    source.*,
    upper(btrim(json_invoice_number)) AS trimmed_json_number,
    regexp_match(upper(btrim(json_invoice_number)), '^(.*?)([0-9]+)$') AS json_parts,
    regexp_match(upper(btrim(invoice_number)), '^(.*?)([0-9]+)$') AS column_parts
  FROM source
),
normalized AS (
  SELECT
    parsed.*,
    CASE
      WHEN json_invoice_number IS NULL OR trimmed_json_number = '' THEN NULL
      WHEN json_parts IS NULL THEN trimmed_json_number
      ELSE
        COALESCE(NULLIF(json_parts[1], ''), 'INV-')
        || CASE
          WHEN length(COALESCE(NULLIF(ltrim(json_parts[2], '0'), ''), '0')) < 4
            THEN lpad(COALESCE(NULLIF(ltrim(json_parts[2], '0'), ''), '0'), 4, '0')
          ELSE COALESCE(NULLIF(ltrim(json_parts[2], '0'), ''), '0')
        END
    END AS normalized_json_number,
    CASE
      WHEN invoice_number IS NULL OR btrim(invoice_number) = '' THEN NULL
      WHEN column_parts IS NULL THEN upper(btrim(invoice_number))
      ELSE
        COALESCE(NULLIF(column_parts[1], ''), 'INV-')
        || CASE
          WHEN length(COALESCE(NULLIF(ltrim(column_parts[2], '0'), ''), '0')) < 4
            THEN lpad(COALESCE(NULLIF(ltrim(column_parts[2], '0'), ''), '0'), 4, '0')
          ELSE COALESCE(NULLIF(ltrim(column_parts[2], '0'), ''), '0')
        END
    END AS normalized_column_number
  FROM parsed
)
SELECT
  id,
  business_type,
  invoice_number AS stored_invoice_number,
  json_invoice_number,
  normalized_column_number,
  normalized_json_number
FROM normalized
WHERE normalized_column_number IS DISTINCT FROM normalized_json_number
ORDER BY business_type, id;

WITH source AS (
  SELECT
    id,
    business_type,
    invoice_data->>'invoiceNumber' AS json_invoice_number,
    upper(btrim(invoice_data->>'invoiceNumber')) AS trimmed_number,
    regexp_match(
      upper(btrim(invoice_data->>'invoiceNumber')),
      '^(.*?)([0-9]+)$'
    ) AS number_parts
  FROM public.invoice_history
),
normalized AS (
  SELECT
    id,
    business_type,
    CASE
      WHEN json_invoice_number IS NULL OR btrim(json_invoice_number) = '' THEN NULL
      WHEN number_parts IS NULL THEN trimmed_number
      ELSE
        COALESCE(NULLIF(number_parts[1], ''), 'INV-')
        || CASE
          WHEN length(COALESCE(NULLIF(ltrim(number_parts[2], '0'), ''), '0')) < 4
            THEN lpad(COALESCE(NULLIF(ltrim(number_parts[2], '0'), ''), '0'), 4, '0')
          ELSE COALESCE(NULLIF(ltrim(number_parts[2], '0'), ''), '0')
        END
    END AS normalized_invoice_number
  FROM source
)
SELECT
  business_type,
  normalized_invoice_number,
  count(*) AS duplicate_count,
  array_agg(id ORDER BY id) AS invoice_ids
FROM normalized
WHERE normalized_invoice_number IS NOT NULL
GROUP BY business_type, normalized_invoice_number
HAVING count(*) > 1
ORDER BY business_type, normalized_invoice_number;
