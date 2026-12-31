import { deductInventory, reverseInventory } from "@/lib/invoice-maker/inventory.functions";
import { hasInventoryLines, normalizeItem, type Invoice } from "@/lib/invoice-maker/invoice-pdf";
import { buildInventoryDeductionLines } from "@/lib/invoice-maker/invoice-product-lines";
import { parseSafeNumber } from "@/lib/safe-number";

export type SyncResult =
  { ok: true; invoice: Invoice } | { ok: false; error: string; invoice?: Invoice };

/** Stable reference for the invoice's whole lifecycle — never regenerated. */
export function ensureReference(invoice: Invoice): string {
  return invoice.inventoryReference || crypto.randomUUID();
}

function buildLines(invoice: Invoice) {
  return buildInventoryDeductionLines({
    ...invoice,
    items: invoice.items.map(normalizeItem),
  });
}

function buildInvoiceMeta(invoice: Invoice) {
  return {
    invoice_date: invoice.date,
    customer: invoice.toName ?? "",
    staff_code: invoice.staffCode ?? "",
    payment_status: invoice.paymentStatus === "paid" ? "PAID" : "UNPAID",
  };
}

/** Lines that have text/quantity but no inventory product selected. */
export function unlinkedLineCount(invoice: Invoice) {
  return invoice.items.filter(
    (i) =>
      !i.inventoryProductId && (i.description?.trim() || (parseSafeNumber(i.quantity) ?? 0) > 0),
  ).length;
}

/**
 * Runs the inventory side of saving an invoice.
 * - Not inventory-linked (e.g. old invoices) → no inventory calls at all.
 * - Editing an already-deducted invoice → reverse first, then deduct again
 *   with the SAME reference.
 */
export async function syncInvoiceInventory(
  invoice: Invoice,
  opts: { isEdit: boolean },
): Promise<SyncResult> {
  if (!hasInventoryLines(invoice)) return { ok: true, invoice };

  if (unlinkedLineCount(invoice) > 0) {
    return {
      ok: false,
      error: "Every line must be a real inventory product. Please select a product for each line.",
    };
  }

  const linkedItems = invoice.items.filter((i) => !!i.inventoryProductId);
  if (
    linkedItems.some((item) => {
      const quantity = parseSafeNumber(item.quantity);
      return (
        quantity === null ||
        quantity <= 0 ||
        (item.unit !== "kg" && !Number.isInteger(quantity)) ||
        Number(quantity.toFixed(3)) !== quantity
      );
    })
  ) {
    return {
      ok: false,
      error: "Inventory quantities must be positive; kg quantities can use up to 3 decimal places.",
    };
  }

  if (opts.isEdit && invoice.inventoryDeducted && !invoice.inventoryReference) {
    return {
      ok: false,
      error: "This invoice has no safe inventory reference and cannot be edited yet.",
    };
  }

  const reference = ensureReference(invoice);
  const lines = buildLines(invoice);
  if (lines.length === 0) return { ok: true, invoice };

  if (opts.isEdit && invoice.inventoryDeducted) {
    const rev: any = await reverseInventory({
      data: { invoice_reference: reference, meta: buildInvoiceMeta(invoice) },
    });
    if (!rev?.ok) {
      return { ok: false, error: rev?.error ?? "Could not update inventory. Please try again." };
    }
  }

  const res: any = await deductInventory({
    data: {
      invoice_reference: reference,
      lines,
      meta: buildInvoiceMeta(invoice),
    },
  });

  if (!res?.ok) {
    if (opts.isEdit && invoice.inventoryDeducted) {
      return {
        ok: false,
        error: `${res?.error ?? "Inventory deduction failed."} Stock was returned, but the edited invoice is not synchronized. Retry the save to reconcile it.`,
        invoice: {
          ...invoice,
          inventoryReference: reference,
          inventoryDeducted: false,
          inventoryReversed: true,
          inventoryReversedAt: new Date().toISOString(),
        },
      };
    }
    return { ok: false, error: res?.error ?? "Inventory deduction failed." };
  }

  return {
    ok: true,
    invoice: {
      ...invoice,
      inventoryReference: reference,
      inventoryDeducted: true,
      inventoryReversed: false,
      inventoryDeductedAt: new Date().toISOString(),
    },
  };
}

/** Reverses stock before an inventory-linked invoice is deleted. */
export async function reverseInvoiceInventory(invoice: Invoice): Promise<SyncResult> {
  if (!invoice.inventoryDeducted || !invoice.inventoryReference) return { ok: true, invoice };
  const res: any = await reverseInventory({
    data: {
      invoice_reference: invoice.inventoryReference,
      meta: buildInvoiceMeta(invoice),
    },
  });
  if (!res?.ok) {
    return { ok: false, error: res?.error ?? "Could not return stock to inventory." };
  }
  return {
    ok: true,
    invoice: {
      ...invoice,
      inventoryReversed: true,
      inventoryReversedAt: new Date().toISOString(),
    },
  };
}
