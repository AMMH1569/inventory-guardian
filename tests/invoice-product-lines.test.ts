import { describe, expect, test } from "bun:test";
import type { Invoice, LineItem } from "../src/lib/invoice-maker/invoice-pdf";
import {
  applyInventoryProductSelection,
  buildInventoryDeductionLines,
  findInventoryProductById,
  getInventoryProductDescriptionError,
  type InventoryProductSummary,
} from "../src/lib/invoice-maker/invoice-product-lines";

const gold: InventoryProductSummary = {
  id: "product-gold",
  name: "BKK GOLD",
  sku: "GOLD",
  unit: "bottle",
  category_name: "Liquor",
};

const doubleBlack: InventoryProductSummary = {
  id: "product-double-black",
  name: "BKK DOUBLE BLACK",
  sku: "DBL",
  unit: "bottle",
  category_name: "Liquor",
};

function makeLine(overrides: Partial<LineItem> = {}): LineItem {
  return {
    id: "line-1",
    description: "",
    quantity: 1,
    unit: "bottle",
    rate: 0,
    ...overrides,
  };
}

function makeInvoice(items: LineItem[]): Invoice {
  return {
    businessType: "liquor",
    invoiceNumber: "INV-0001",
    date: "2026-12-31",
    currency: "MMK",
    fromName: "Store",
    fromDetails: "",
    toName: "Customer",
    toDetails: "",
    items,
    taxRate: 0,
    discount: 0,
    shippingFee: 0,
    deliveryFee: 0,
    notes: "",
    paymentDetails: "",
  };
}

describe("inventory-linked invoice lines", () => {
  test("switching products replaces description, rate, and the deduction product id", () => {
    const goldLine = applyInventoryProductSelection(makeLine(), gold, 10_000);
    const blackLine = applyInventoryProductSelection(goldLine, doubleBlack, 25_000);
    const deduction = buildInventoryDeductionLines(makeInvoice([blackLine]));

    expect(blackLine.inventoryProductId).toBe(doubleBlack.id);
    expect(blackLine.description).toBe(doubleBlack.name);
    expect(blackLine.productName).toBe(doubleBlack.name);
    expect(blackLine.rate).toBe(25_000);
    expect(deduction).toEqual([
      {
        product_id: doubleBlack.id,
        quantity: 1,
        unit_price: 25_000,
        currency: "MMK",
      },
    ]);
  });

  test("resolves a filtered search selection by product id", () => {
    const filteredProducts = [doubleBlack];
    const selected = findInventoryProductById(doubleBlack.id, filteredProducts);

    expect(selected).toEqual(doubleBlack);
    expect(
      selected && applyInventoryProductSelection(makeLine(), selected, 25_000).description,
    ).toBe(doubleBlack.name);
  });

  test("keeps the selected product stable when a refreshed list changes order", () => {
    const line = applyInventoryProductSelection(makeLine(), doubleBlack, 25_000);
    const manuallyPricedLine = { ...line, rate: 28_000 };
    const reloadedProducts = [gold, doubleBlack];
    const selected = findInventoryProductById(
      manuallyPricedLine.inventoryProductId!,
      reloadedProducts,
    );

    expect(selected?.id).toBe(doubleBlack.id);
    expect(manuallyPricedLine.rate).toBe(28_000);
    expect(
      getInventoryProductDescriptionError(makeInvoice([manuallyPricedLine]), reloadedProducts),
    ).toBeNull();
    expect(buildInventoryDeductionLines(makeInvoice([manuallyPricedLine]))[0]?.product_id).toBe(
      doubleBlack.id,
    );
  });

  test("keeps different products on separate lines", () => {
    const lines = [
      applyInventoryProductSelection(makeLine({ id: "line-a" }), gold, 10_000),
      applyInventoryProductSelection(makeLine({ id: "line-b" }), doubleBlack, 25_000),
    ];

    expect(buildInventoryDeductionLines(makeInvoice(lines))).toEqual([
      { product_id: gold.id, quantity: 1, unit_price: 10_000, currency: "MMK" },
      { product_id: doubleBlack.id, quantity: 1, unit_price: 25_000, currency: "MMK" },
    ]);
  });

  test("preserves selected product identity and description after save/reopen", () => {
    const savedInvoice = makeInvoice([
      applyInventoryProductSelection(makeLine(), doubleBlack, 25_000),
    ]);
    const reopenedInvoice = JSON.parse(JSON.stringify(savedInvoice)) as Invoice;

    expect(getInventoryProductDescriptionError(reopenedInvoice, [gold, doubleBlack])).toBeNull();
    expect(buildInventoryDeductionLines(reopenedInvoice)[0]?.product_id).toBe(doubleBlack.id);
    expect(reopenedInvoice.items[0]?.description).toBe(doubleBlack.name);
  });

  test("blocks mismatched descriptions unless the user intentionally edited them", () => {
    const mismatch = makeLine({
      inventoryProductId: doubleBlack.id,
      productName: doubleBlack.name,
      description: gold.name,
    });
    expect(
      getInventoryProductDescriptionError(makeInvoice([mismatch]), [gold, doubleBlack]),
    ).toContain(doubleBlack.name);

    const intentional = { ...mismatch, descriptionEdited: true };
    expect(
      getInventoryProductDescriptionError(makeInvoice([intentional]), [gold, doubleBlack]),
    ).toBeNull();
  });
});
