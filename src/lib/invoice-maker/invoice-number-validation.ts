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

export type InvoiceNumberSource = "suggested" | "manual" | "existing";

export type FreeInvoiceNumberResult = {
  number: number;
  skippedNumbers: number[];
};

export async function findNextFreeInvoiceNumber(
  candidate: number,
  isUsed: (number: number) => Promise<boolean>,
): Promise<FreeInvoiceNumberResult> {
  if (!Number.isSafeInteger(candidate) || candidate < 1) {
    throw new Error("The invoice number source returned an invalid candidate.");
  }

  const skippedNumbers: number[] = [];
  while (candidate <= 2_147_483_647 && (await isUsed(candidate))) {
    skippedNumbers.push(candidate);
    candidate += 1;
  }
  if (candidate > 2_147_483_647) {
    throw new Error("No available invoice number remains in the supported integer range.");
  }
  return { number: candidate, skippedNumbers };
}

export function getInvoiceNumberSuggestionUpdate(
  currentNumber: string,
  nextNumber: string,
  source: InvoiceNumberSource,
  wasDuplicate = false,
) {
  const next = normalizeInvoiceNumber(nextNumber);
  if (source !== "suggested" || !next || normalizeInvoiceNumber(currentNumber) === next) {
    return null;
  }

  const current = normalizeInvoiceNumber(currentNumber);
  return {
    invoiceNumber: next,
    message: current
      ? wasDuplicate
        ? `${current} was just taken, switched to ${next}.`
        : `Invoice number suggestion updated to ${next}.`
      : null,
  };
}

export function isDuplicateInvoiceNumberError(error: unknown): boolean {
  if (error instanceof Error) {
    return /DUPLICATE_INVOICE_NUMBER|23505|duplicate key/i.test(error.message);
  }
  if (typeof error !== "object" || error === null) return false;
  const value = error as { code?: unknown; message?: unknown };
  return (
    value.code === "23505" ||
    (typeof value.message === "string" &&
      /DUPLICATE_INVOICE_NUMBER|duplicate key/i.test(value.message))
  );
}
