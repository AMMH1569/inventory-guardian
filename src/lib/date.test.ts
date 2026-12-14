import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getLocalDateString } from "./date";

describe("getLocalDateString", () => {
  it("uses the local calendar date rather than the UTC date", () => {
    const localDate = new Date(2026, 11, 14, 1, 0, 0);

    assert.equal(getLocalDateString(localDate), "2026-12-14");
  });
});
