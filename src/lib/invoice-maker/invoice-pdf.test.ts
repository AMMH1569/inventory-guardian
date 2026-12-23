import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeTotals,
  formatCarryCalculation,
  formatMoney,
  formatMoneyWithCurrencyCode,
  formatMoneyValue,
  parseInvoiceNumber,
  type Invoice,
  type LineItem,
} from "./invoice-pdf.ts";
import { DEFAULT_PAYMENT_METHODS, formatPaymentMethods } from "./invoice-settings.ts";
import { parseSafeNumber } from "../safe-number.ts";

describe("safe numeric parsing", () => {
  it("accepts grouped finite values, treats empty values as zero, and rejects malformed input", () => {
    assert.equal(parseSafeNumber("30,000.50"), 30_000.5);
    assert.equal(parseSafeNumber(""), 0);
    assert.equal(parseSafeNumber("0"), 0);
    assert.equal(parseSafeNumber("0.375"), 0.375);
    assert.equal(parseSafeNumber("12,34"), null);
    assert.equal(parseSafeNumber(Number.POSITIVE_INFINITY), null);
    assert.equal(parseInvoiceNumber("not a number"), 0);
  });
});

describe("currency totals", () => {
  it("formats invoice line values without a currency symbol", () => {
    assert.equal(formatMoneyValue(246_000, "MMK"), "246,000");
    assert.equal(formatMoneyValue(0, "THB"), "0.00");
  });

  it("keeps currency symbols in existing total formatting", () => {
    assert.equal(formatMoney(7_740_000, "MMK"), "MMK 7,740,000");
    assert.equal(formatMoney(0, "THB"), "฿ 0.00");
  });

  it("does not repeat the currency code when it is also the currency symbol", () => {
    assert.equal(formatMoneyWithCurrencyCode(560_000, "MMK"), "MMK 560,000");
  });

  it("keeps the currency code when the formatted amount starts with a symbol", () => {
    assert.equal(formatMoneyWithCurrencyCode(560_000, "THB"), "THB ฿ 560,000.00");
  });
});

function makeInvoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    invoiceNumber: "TEST-1",
    date: "2026-12-12",
    currency: "THB",
    fromName: "Seller",
    fromDetails: "",
    toName: "Buyer",
    toDetails: "",
    items: [],
    taxRate: 0,
    discount: 0,
    shippingFee: 0,
    deliveryFee: 0,
    notes: "",
    paymentDetails: "",
    ...overrides,
  };
}

function makeItem(overrides: Partial<LineItem> = {}): LineItem {
  return {
    id: overrides.id ?? "test-item",
    description: "Bottles",
    quantity: 1,
    unit: "bottle",
    rate: 100,
    ...overrides,
  };
}

describe("default invoice payment details", () => {
  it("formats the default methods in the requested order and layout", () => {
    assert.equal(
      formatPaymentMethods(DEFAULT_PAYMENT_METHODS),
      [
        "Yamin Shwe Sin Kyaw",
        "KBZ Pay / AYA Pay - 095203082",
        "KBZ Special - 20913720900190501",
        "AYA Special - 40029192102",
      ].join("\n"),
    );
  });

  it("keeps the requested account line order even if database sort values differ", () => {
    const reordered = DEFAULT_PAYMENT_METHODS.map((method) =>
      method.id === "kbz-special"
        ? { ...method, sortOrder: 0 }
        : method.id === "kbz-pay"
          ? { ...method, sortOrder: 1 }
          : method.id === "aya-pay"
            ? { ...method, sortOrder: 2 }
            : { ...method, sortOrder: 3 },
    );

    assert.equal(
      formatPaymentMethods(reordered),
      [
        "Yamin Shwe Sin Kyaw",
        "KBZ Pay / AYA Pay - 095203082",
        "KBZ Special - 20913720900190501",
        "AYA Special - 40029192102",
      ].join("\n"),
    );
  });
});

describe("invoice carry fee totals", () => {
  it("includes the per-bottle carry fee in the final invoice total", () => {
    const totals = computeTotals(
      makeInvoice({
        currency: "MMK",
        items: [
          makeItem({
            quantity: 10,
            rate: 10_000,
            carryFeeRate: 1_000,
            carryFeeCurrency: "MMK",
          }),
        ],
      }),
    );

    assert.equal(totals.subtotal, 100_000);
    assert.equal(totals.carryTotalsByCurrency.MMK, 10_000);
    assert.equal(totals.currencyTotals.MMK, 110_000);
  });

  it("keeps goods in the invoice currency and adds a carry fee in its selected currency", () => {
    const totals = computeTotals(
      makeInvoice({
        currency: "MMK",
        items: [
          makeItem({
            quantity: 1,
            rate: 1_000,
            carryFeeRate: 100,
            carryFeeCurrency: "THB",
          }),
        ],
      }),
    );

    assert.equal(totals.currencyTotals.MMK, 1_000);
    assert.equal(totals.currencyTotals.THB, 100);
  });

  it("calculates 14 and 18 bottle carry fees separately and sums to 960,000 MMK", () => {
    const totals = computeTotals(
      makeInvoice({
        items: [
          makeItem({ quantity: 14, carryFeeRate: "30,000", carryFeeCurrency: "MMK" }),
          makeItem({ quantity: 18, carryFeeRate: 30_000, carryFeeCurrency: "MMK" }),
        ],
      }),
    );

    assert.equal(totals.carryTotalsByCurrency.MMK, 960_000);
    assert.equal(totals.currencyTotals.MMK, 960_000);
    assert.equal(totals.currencyTotals.THB, 3_200);
    assert.equal(
      formatCarryCalculation(
        makeItem({ quantity: 14, carryFeeRate: 30_000, carryFeeCurrency: "MMK" }),
        "THB",
      ),
      "14 × MMK 30,000 = MMK 420,000",
    );
  });

  it("treats an empty carry fee as zero", () => {
    const totals = computeTotals(
      makeInvoice({
        items: [makeItem({ quantity: 14, carryFeeRate: "", carryFeeCurrency: "MMK" })],
      }),
    );

    assert.equal(totals.carryTotalsByCurrency.MMK, 0);
    assert.equal(totals.currencyTotals.MMK, 0);
    assert.equal(totals.currencyTotals.THB, 1_400);
  });

  it("keeps product and order totals separate from carry fees in another currency", () => {
    const totals = computeTotals(
      makeInvoice({
        orderFee: "25",
        orderFeeCurrency: "THB",
        items: [
          makeItem({
            quantity: 14,
            rate: 100,
            carryFeeRate: 30,
            carryFeeCurrency: "MMK",
          }),
        ],
      }),
    );

    assert.equal(totals.currencyTotals.THB, 1_425);
    assert.equal(totals.currencyTotals.MMK, 420);
  });

  it("recalculates the carry total when an item is removed", () => {
    const items = [
      makeItem({ quantity: 14, carryFeeRate: 30_000, carryFeeCurrency: "MMK" }),
      makeItem({ quantity: 18, carryFeeRate: 30_000, carryFeeCurrency: "MMK" }),
    ];

    const beforeRemoval = computeTotals(makeInvoice({ items }));
    const afterRemoval = computeTotals(makeInvoice({ items: items.slice(0, 1) }));

    assert.equal(beforeRemoval.currencyTotals.MMK, 960_000);
    assert.equal(afterRemoval.currencyTotals.MMK, 420_000);
  });

  it("keeps large finite product and carry totals numeric", () => {
    const totals = computeTotals(
      makeInvoice({
        items: [
          makeItem({
            quantity: 1_000_000,
            rate: 1_000_000,
            carryFeeRate: 30_000,
            carryFeeCurrency: "MMK",
          }),
        ],
      }),
    );

    assert.equal(totals.subtotal, 1_000_000_000_000);
    assert.equal(totals.carryTotalsByCurrency.MMK, 30_000_000_000);
    assert.equal(Number.isFinite(totals.currencyTotals.THB), true);
    assert.equal(Number.isFinite(totals.currencyTotals.MMK), true);
  });
});
