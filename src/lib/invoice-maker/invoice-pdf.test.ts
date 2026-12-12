import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeTotals, type Invoice, type LineItem } from "./invoice-pdf.ts";
import { DEFAULT_PAYMENT_METHODS, formatPaymentMethods } from "./invoice-settings.ts";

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
});
