import type { InvoiceBusinessType } from "@/lib/invoice-maker/invoice-pdf";
import { normalizeInvoiceNumber } from "@/lib/invoice-maker/invoice-number";

type InvoiceNumberHistoryEntry = {
  id: string;
  invoiceNumber: string;
  businessType: InvoiceBusinessType;
};

export function hasDuplicateInvoiceNumber(
  records: readonly InvoiceNumberHistoryEntry[],
  businessType: InvoiceBusinessType,
  invoiceNumber: string,
  excludeId?: string | null,
): boolean {
  const candidate = normalizeInvoiceNumber(invoiceNumber);
  if (!candidate) return false;

  return records.some(
    (record) =>
      record.id !== excludeId &&
      record.businessType === businessType &&
      normalizeInvoiceNumber(record.invoiceNumber) === candidate,
  );
}
