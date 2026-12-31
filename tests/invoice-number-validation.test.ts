import { describe, expect, test } from "bun:test";
import {
  findNextFreeInvoiceNumber,
  getInvoiceNumberSuggestionUpdate,
  hasDuplicateInvoiceNumber,
  isDuplicateInvoiceNumberError,
} from "../src/lib/invoice-maker/invoice-number-validation";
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

describe("invoice number suggestion refresh", () => {
  test("skips used candidates returned by a stale server suggestion", async () => {
    const usedNumbers = new Set([55, 56, 57]);
    await expect(
      findNextFreeInvoiceNumber(56, async (number) => usedNumbers.has(number)),
    ).resolves.toEqual({ number: 58, skippedNumbers: [56, 57] });
  });

  test("keeps a deleted middle number available for reuse", async () => {
    const usedNumbers = new Set([55, 57]);
    await expect(
      findNextFreeInvoiceNumber(56, async (number) => usedNumbers.has(number)),
    ).resolves.toEqual({ number: 56, skippedNumbers: [] });
  });

  test("switches a stale generated number after another invoice takes it", () => {
    expect(getInvoiceNumberSuggestionUpdate("INV-0056", "INV-0057", "suggested", true)).toEqual({
      invoiceNumber: "INV-0057",
      message: "INV-0056 was just taken, switched to INV-0057.",
    });
  });

  test("does not overwrite a number typed by the user or loaded from history", () => {
    expect(getInvoiceNumberSuggestionUpdate("INV-0056", "INV-0057", "manual", true)).toBeNull();
    expect(getInvoiceNumberSuggestionUpdate("INV-0056", "INV-0057", "existing", true)).toBeNull();
  });

  test("recognizes the server duplicate marker and unique-index conflict", () => {
    expect(
      isDuplicateInvoiceNumberError(
        new Error("DUPLICATE_INVOICE_NUMBER: This invoice number is already in use."),
      ),
    ).toBe(true);
    expect(isDuplicateInvoiceNumberError({ code: "23505", message: "unique violation" })).toBe(
      true,
    );
    expect(isDuplicateInvoiceNumberError(new Error("network unavailable"))).toBe(false);
  });
});
