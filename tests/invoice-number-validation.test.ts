import { describe, expect, test } from "bun:test";
import { hasDuplicateInvoiceNumber } from "../src/lib/invoice-maker/invoice-number-validation";

const records = [
  {
    id: "cargo-1",
    invoice: { invoiceNumber: "INV-0029", businessType: "cargo" as const },
  },
  {
    id: "liquor-1",
    invoice: { invoiceNumber: "INV-0030", businessType: "liquor" as const },
  },
];

describe("hasDuplicateInvoiceNumber", () => {
  test("matches trimmed invoice numbers without regard to letter case", () => {
    expect(hasDuplicateInvoiceNumber(records, "cargo", " inv-0029 ")).toBe(true);
  });

  test("ignores the record being edited and invoices from another business type", () => {
    expect(hasDuplicateInvoiceNumber(records, "cargo", "INV-0029", "cargo-1")).toBe(false);
    expect(hasDuplicateInvoiceNumber(records, "cargo", "INV-0030")).toBe(false);
  });

  test("allows an unchanged number while editing a legacy duplicate", () => {
    const duplicateRecords = [
      ...records,
      {
        id: "cargo-2",
        invoice: { invoiceNumber: "INV-0029", businessType: "cargo" as const },
      },
    ];

    expect(hasDuplicateInvoiceNumber(duplicateRecords, "cargo", "INV-0029", "cargo-1")).toBe(false);
    expect(hasDuplicateInvoiceNumber(duplicateRecords, "cargo", "INV-0029")).toBe(true);
  });

  test("does not treat an empty invoice number as a duplicate", () => {
    expect(hasDuplicateInvoiceNumber(records, "cargo", "   ")).toBe(false);
  });
});
