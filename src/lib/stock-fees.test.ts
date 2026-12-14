import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculateCarryFeeTotal } from "./stock-fees.ts";

describe("calculateCarryFeeTotal", () => {
  it("multiplies the per-unit fee by the stock-in quantity", () => {
    assert.equal(calculateCarryFeeTotal(1_000, 100), 100_000);
  });

  it("rounds fractional totals to the stored two-decimal precision", () => {
    assert.equal(calculateCarryFeeTotal(3, 0.1), 0.3);
  });
});
