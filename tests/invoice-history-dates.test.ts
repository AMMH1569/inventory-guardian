import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { normalizeHistorySavedAt } from "../src/lib/invoice-maker/invoice-history-dates";

const sharedHistoryDateSchema = z.string().datetime();

describe("normalizeHistorySavedAt", () => {
  test("normalizes ISO dates with a timezone offset for shared history", () => {
    expect(normalizeHistorySavedAt("2026-12-08T10:08:00+06:30")).toBe("2026-12-08T03:38:00.000Z");
  });

  test("accepts readable legacy dates and numeric timestamps", () => {
    expect(normalizeHistorySavedAt("December 8, 2026 03:38:00 UTC")).toBe(
      "2026-12-08T03:38:00.000Z",
    );
    expect(normalizeHistorySavedAt(Date.UTC(2026, 11, 8, 3, 38))).toBe("2026-12-08T03:38:00.000Z");
  });

  test("uses the invoice date instead of discarding a record with an unreadable saved date", () => {
    expect(normalizeHistorySavedAt("not a date", "2026-11-15")).toBe("2026-11-15T00:00:00.000Z");
  });

  test("always returns a date accepted by the shared-history validator", () => {
    for (const value of [undefined, null, "", "12/08/2026 10:08 AM", 0]) {
      const normalized = normalizeHistorySavedAt(value);
      expect(sharedHistoryDateSchema.safeParse(normalized).success).toBe(true);
    }
  });
});
