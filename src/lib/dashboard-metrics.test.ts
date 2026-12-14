import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getRestockProducts,
  getSuggestedRestockQuantity,
  type RestockProduct,
} from "./dashboard-metrics.ts";

const products: RestockProduct[] = [
  { id: "in-stock", name: "In stock", sku: "1", unit: "bottle", current_stock: 8, min_stock: 5 },
  { id: "low", name: "Low", sku: "2", unit: "kg", current_stock: 2, min_stock: 5 },
  { id: "out", name: "Out", sku: "3", unit: "bottle", current_stock: 0, min_stock: 5 },
  { id: "negative", name: "Negative", sku: "4", unit: "kg", current_stock: -3, min_stock: 2 },
  { id: "zero-min", name: "No minimum", sku: "5", unit: "pcs", current_stock: 0, min_stock: 0 },
  { id: "negative-min", name: "Negative with bad minimum", sku: "6", unit: "kg", current_stock: -1, min_stock: -3 },
];

describe("dashboard restock metrics", () => {
  it("prioritizes negative and low-stock products while excluding healthy stock", () => {
    assert.deepEqual(
      getRestockProducts(products).map((product) => product.id),
      ["negative", "negative-min", "out", "zero-min", "low"],
    );
  });

  it("calculates quantities to reach the configured minimum without inventing a target", () => {
    const restock = getRestockProducts(products);
    assert.equal(getSuggestedRestockQuantity(restock[0]), 5);
    assert.equal(getSuggestedRestockQuantity(restock[1]), 1);
    assert.equal(getSuggestedRestockQuantity(restock[2]), 5);
    assert.equal(getSuggestedRestockQuantity(restock[3]), null);
  });
});
