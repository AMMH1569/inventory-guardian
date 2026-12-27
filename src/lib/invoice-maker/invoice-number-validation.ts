import type { InvoiceBusinessType } from "@/lib/invoice-maker/invoice-pdf";

type InvoiceNumberHistoryEntry = {
  id: string;
  invoice: {
    invoiceNumber: string;
    businessType?: InvoiceBusinessType;
  };
};

export function hasDuplicateInvoiceNumber(
  records: readonly InvoiceNumberHistoryEntry[],
  businessType: InvoiceBusinessType,
  invoiceNumber: string,
  excludeId?: string | null,
): boolean {
  const candidate = invoiceNumber.trim().toLowerCase();
  if (!candidate) return false;

  const editedRecord = records.find((record) => record.id === excludeId);
  if (
    editedRecord &&
    (editedRecord.invoice.businessType ?? "cargo") === businessType &&
    editedRecord.invoice.invoiceNumber.trim().toLowerCase() === candidate
  ) {
    return false;
  }

  return records.some(
    (record) =>
      record.id !== excludeId &&
      (record.invoice.businessType ?? "cargo") === businessType &&
      record.invoice.invoiceNumber.trim().toLowerCase() === candidate,
  );
}
