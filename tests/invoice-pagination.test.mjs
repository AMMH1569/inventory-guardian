import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { paginateInvoiceHeight } from "../src/lib/invoice-maker/invoice-pagination.ts";

describe("invoice page splitting", () => {
  it("splits a long invoice after whole rows and keeps its payment footer intact", () => {
    const rowEnds = [280, 390, 510, 640, 760, 880, 1010, 1140];
    const footer = { start: 1320, end: 1570 };
    const pages = paginateInvoiceHeight(
      1600,
      1131,
      [...rowEnds, footer.start, footer.end],
      [footer],
    );

    assert.deepEqual(pages, [
      { start: 0, end: 1010 },
      { start: 1010, end: 1600 },
    ]);
    assert.ok(pages.every((page) => page.end - page.start <= 1131));
    assert.equal(pages[0]?.end, pages[1]?.start);
    assert.ok(
      pages.slice(0, -1).every((page) => page.end <= footer.start || page.end >= footer.end),
    );
  });

  it("moves a payment footer to the next page rather than splitting it", () => {
    const footer = { start: 1040, end: 1320 };
    const pages = paginateInvoiceHeight(
      1450,
      1131,
      [300, 600, 900, footer.start, footer.end],
      [footer],
    );

    assert.deepEqual(pages, [
      { start: 0, end: 1040 },
      { start: 1040, end: 1450 },
    ]);
  });

  it("rejects a keep-together section that cannot fit on a page", () => {
    assert.throws(
      () => paginateInvoiceHeight(1600, 1000, [], [{ start: 0, end: 1200 }]),
      /keep-together section taller than an A4 page/,
    );
  });
});
