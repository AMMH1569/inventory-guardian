import { describe, expect, test } from "bun:test";
import { hasDuplicateInvoiceNumber } from "../src/lib/invoice-maker/invoice-number-validation";
import {
  findSmallestUnusedInvoiceNumber,
  normalizeInvoiceNumber,
} from "../src/lib/invoice-maker/invoice-number";

const records = [
  {
    id: "cargo-1",
    invoiceNumber: "INV-0029",
    businessType: "cargo" as const,
  },
  {
    id: "liquor-1",
    invoiceNumber: "INV-0030",
    businessType: "liquor" as const,
  },
];

describe("normalizeInvoiceNumber", () => {
  test("trims and uppercases numbers and pads numeric suffixes to four digits", () => {
    expect(normalizeInvoiceNumber(" inv-7 ")).toBe("INV-0007");
    expect(normalizeInvoiceNumber(" test-7 ")).toBe("TEST-0007");
    expect(normalizeInvoiceNumber(" 7 ")).toBe("INV-0007");
  });

  test("preserves non-numeric custom invoice numbers after trimming and uppercasing", () => {
    expect(normalizeInvoiceNumber(" test-internal ")).toBe("TEST-INTERNAL");
  });
});

describe("findSmallestUnusedInvoiceNumber", () => {
  test("uses a gap before larger existing numbers", () => {
    expect(findSmallestUnusedInvoiceNumber(["INV-0001", "INV-0003"])).toBe(2);
  });

  test("reuses the deleted last number", () => {
    expect(findSmallestUnusedInvoiceNumber(["INV-0001", "INV-0002"])).toBe(3);
  });

  test("starts at one when history is empty", () => {
    expect(findSmallestUnusedInvoiceNumber([])).toBe(1);
  });

  test("counts typed TEST numbers when finding the smallest unused numeric suffix", () => {
    expect(findSmallestUnusedInvoiceNumber(["TEST-0001", "TEST-0003"])).toBe(2);
  });
});

describe("hasDuplicateInvoiceNumber", () => {
  test("detects typed duplicates after normalization", () => {
    expect(hasDuplicateInvoiceNumber(records, "cargo", " inv-29 ")).toBe(true);
  });

  test("ignores the record being edited and invoices from another business type", () => {
    expect(hasDuplicateInvoiceNumber(records, "cargo", "INV-0029", "cargo-1")).toBe(false);
    expect(hasDuplicateInvoiceNumber(records, "cargo", "INV-0030")).toBe(false);
  });

  test("excludes the record being edited but still rejects another matching record", () => {
    const duplicateRecords = [
      ...records,
      {
        id: "cargo-2",
        invoiceNumber: "INV-0029",
        businessType: "cargo" as const,
      },
    ];

    expect(hasDuplicateInvoiceNumber(records, "cargo", "INV-0029", "cargo-1")).toBe(false);
    expect(hasDuplicateInvoiceNumber(duplicateRecords, "cargo", "INV-0029", "cargo-1")).toBe(true);
    expect(hasDuplicateInvoiceNumber(duplicateRecords, "cargo", "INV-0029")).toBe(true);
  });

  test("does not treat an empty invoice number as a duplicate", () => {
    expect(hasDuplicateInvoiceNumber(records, "cargo", "   ")).toBe(false);
  });
});
