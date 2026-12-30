import type { InvoiceBusinessType } from "@/lib/invoice-maker/invoice-pdf";
import type { InvoiceSettings } from "@/lib/invoice-maker/invoice-settings";

export function getInvoiceResetSettings(
  settings: InvoiceSettings,
  businessType: InvoiceBusinessType,
): InvoiceSettings {
  if (businessType !== "liquor") return settings;
  return {
    ...settings,
    defaultCurrency: "MMK",
    defaultUnit: "bottle",
  };
}
