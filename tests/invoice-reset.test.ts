import { describe, expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "../src/lib/invoice-maker/invoice-settings";
import { getInvoiceResetSettings } from "../src/lib/invoice-maker/invoice-reset";

describe("invoice form reset settings", () => {
  test("resets liquor invoices with bottle and MMK defaults after save", () => {
    const resetSettings = getInvoiceResetSettings(
      { ...DEFAULT_SETTINGS, defaultCurrency: "THB", defaultUnit: "kg" },
      "liquor",
    );

    expect(resetSettings.defaultCurrency).toBe("MMK");
    expect(resetSettings.defaultUnit).toBe("bottle");
  });

  test("keeps cargo defaults unchanged after save", () => {
    const resetSettings = getInvoiceResetSettings(
      { ...DEFAULT_SETTINGS, defaultCurrency: "THB", defaultUnit: "kg" },
      "cargo",
    );

    expect(resetSettings.defaultCurrency).toBe("THB");
    expect(resetSettings.defaultUnit).toBe("kg");
  });
});
