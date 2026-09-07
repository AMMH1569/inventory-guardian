# Connect the Invoice Maker to Inventory

Goal: when an invoice is saved in the Invoice Maker, the sold quantities are automatically taken out of inventory stock — once and only once. If an invoice is later edited or deleted, the stock goes back. Invoice staff pick products from the real inventory list instead of typing names.

This plan covers the inventory side (this project). The Invoice Maker is a separate app and needs its own matching change afterwards.

## What gets built here

**1. A secure connection key**
A private key that only the Invoice Maker knows. Every request from the Invoice Maker is signed with it; anything unsigned is rejected. Nothing is exposed to the public.

**2. A product list endpoint**
The Invoice Maker can fetch the active products (name, SKU, current stock, product ID) so its invoice lines become a searchable picker instead of free text.

**3. A stock deduction endpoint**
When an invoice is saved, the Invoice Maker sends the invoice reference and its lines. Inventory then:
- checks every line has enough stock before touching anything (all-or-nothing),
- records one Stock Out movement per line, exactly as the manual Stock Out screen does,
- returns a clear "insufficient stock" answer naming the product when it can't proceed, so the Invoice Maker can block the save.

**4. Deduct only once**
Each invoice gets a stored deduction record. If the same invoice is sent again (retry, double click, network hiccup), inventory returns the original result instead of deducting twice.

**5. Automatic stock return**
If an invoice is edited or deleted in the Invoice Maker, inventory reverses that invoice's movements with matching Stock In entries and marks the deduction reversed. An edit is handled as reverse-then-rededuct with the new quantities.

**6. Visibility**
Invoice-driven movements are labelled with their invoice number in History, and each deduction/reversal is written to the audit log. Backups and restore include the new deduction records so nothing is lost after a restore.

## Technical details

- Migration: new table `public.invoice_deductions` (invoice reference unique, status applied/reversed, line payload, totals, timestamps) with GRANTs, RLS (admin read only; writes via service role) and an `updated_at` trigger. New nullable columns on `stock_movements`: `source` (`manual` default / `invoice`) and `source_reference`.
- New SECURITY DEFINER RPCs: `apply_invoice_deduction(_reference text, _lines jsonb, _meta jsonb)` and `reverse_invoice_deduction(_reference text)`. Both lock product rows in a deterministic order (`ORDER BY product_id`), validate all lines up front, insert movements with `direction = 'OUT'`/`'IN'`, write audit rows, and rely on the existing `stock_movements_recalc` trigger for `current_stock`. `_allow_negative` is never exposed.
- New server routes under `src/routes/api/public/inventory/`: `products.ts` (GET), `deduct.ts` (POST), `reverse.ts` (POST). Each verifies an HMAC signature over the raw body plus a timestamp window using a new secret `INVENTORY_API_KEY`, validates the body with Zod, then calls the RPC with the service-role client loaded inside the handler.
- `run_automatic_backup()` and the restore path in `src/lib/inventory.functions.ts` extended to include `invoice_deductions`.
- Existing manual Stock In/Out, products, history, backup and auth behaviour unchanged.

## Invoice Maker side (separate project, after this)

It currently has no backend or database and stores invoices in the browser only, so it needs: a small server route that holds the connection key, a product picker fed by the products endpoint, inventory product ID stored on each invoice line, a call to deduct on save (blocking the save on insufficient stock), and a call to reverse on edit/delete.

## Verification

Deduct from a real invoice reference and confirm stock drops by the exact quantity; send the same reference twice and confirm stock changes only once; attempt a line above available stock and confirm nothing is deducted; reverse and confirm stock returns; confirm invoice movements appear in History with the invoice number; run a backup and restore and confirm deduction records survive.
