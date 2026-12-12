import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Json } from "@/integrations/supabase/types";
import { saveSharedSettings, SETTINGS_QUERY_KEY, useSharedSettings } from "@/lib/shared-settings";
import {
  DEFAULT_UNIT,
  isCurrency,
  type InvoiceBusinessType,
  type Currency,
  type PaymentStatus,
  type Unit,
  UNITS,
} from "./invoice-pdf";

export type InvoiceSettings = {
  // Invoice settings
  defaultCurrency: Currency;
  invoicePrefix: string;
  invoiceNumberPadding: number;
  /** Legacy counter retained for older settings data; mirrors the liquor counter. */
  nextInvoiceNumber: number;
  nextCargoInvoiceNumber: number;
  nextLiquorInvoiceNumber: number;
  liquorInvoiceSequenceVersion: 1;
  defaultPaymentStatus: PaymentStatus;
  defaultUnit: Unit;
  unitDefaultVersion: 2;
  showTotalKg: boolean;
  defaultTaxName: string;
  defaultTaxRate: number;
  defaultNotes: string;
  // Appearance settings
  myanmarFont: string;
  englishFont: string;
  invoiceFontSize: number; // px, applied to the invoice paper
  accentColor: string; // hex
};

export type PaymentMethod = {
  id: string;
  label: string;
  accountName: string;
  accountNumber: string;
  active: boolean;
  isDefault: boolean;
  sortOrder: number;
};

export const INVOICE_BRAND_BLUE = "#0019aa";

export const DEFAULT_PAYMENT_METHODS: PaymentMethod[] = [
  {
    id: "kbz-special",
    label: "KBZ Special",
    accountName: "Yamin Shwe Sin Kyaw",
    accountNumber: "20913720900190501",
    active: true,
    isDefault: true,
    sortOrder: 2,
  },
  {
    id: "kbz-pay",
    label: "KBZ Pay",
    accountName: "Yamin Shwe Sin Kyaw",
    accountNumber: "095203082",
    active: true,
    isDefault: false,
    sortOrder: 0,
  },
  {
    id: "aya-pay",
    label: "AYA Pay",
    accountName: "Yamin Shwe Sin Kyaw",
    accountNumber: "095203082",
    active: true,
    isDefault: false,
    sortOrder: 1,
  },
  {
    id: "aya-special",
    label: "AYA Special",
    accountName: "Yamin Shwe Sin Kyaw",
    accountNumber: "40029192102",
    active: true,
    isDefault: false,
    sortOrder: 3,
  },
];

export function formatPaymentMethod(method: PaymentMethod) {
  return formatPaymentMethods([method]);
}

export function formatPaymentMethods(methods: PaymentMethod[]) {
  const accountsByName = new Map<string, Map<string, string[]>>();
  const preferredAccountNumbers = [
    "095203082",
    "20913720900190501",
    "40029192102",
  ];
  const orderedMethods = [...methods].sort((a, b) => {
    const accountA = preferredAccountNumbers.indexOf(a.accountNumber.trim());
    const accountB = preferredAccountNumbers.indexOf(b.accountNumber.trim());
    const rankA = accountA === -1 ? preferredAccountNumbers.length : accountA;
    const rankB = accountB === -1 ? preferredAccountNumbers.length : accountB;
    if (rankA !== rankB) return rankA - rankB;
    if (rankA === preferredAccountNumbers.length) {
      return a.sortOrder - b.sortOrder || a.label.localeCompare(b.label);
    }
    return a.label.localeCompare(b.label);
  });

  for (const method of orderedMethods) {
    const accountName = method.accountName.trim();
    const accountNumber = method.accountNumber.trim();
    const label = method.label.trim();
    let accounts = accountsByName.get(accountName);
    if (!accounts) {
      accounts = new Map();
      accountsByName.set(accountName, accounts);
    }
    const labels = accounts.get(accountNumber) ?? [];
    if (!labels.includes(label)) labels.push(label);
    accounts.set(accountNumber, labels);
  }

  const lines = [...accountsByName].flatMap(([accountName, accounts]) => [
    accountName,
    ...[...accounts].map(([accountNumber, labels]) => `${labels.join(" / ")} - ${accountNumber}`),
  ]);
  return lines.join("\n");
}

export function mergePaymentMethods(methods: PaymentMethod[]) {
  const merged = new Map(DEFAULT_PAYMENT_METHODS.map((method) => [method.id, method]));
  for (const method of methods) merged.set(method.id, method);
  return [...merged.values()].sort(
    (a, b) =>
      Number(b.isDefault) - Number(a.isDefault) ||
      a.sortOrder - b.sortOrder ||
      a.label.localeCompare(b.label),
  );
}

export const MYANMAR_FONTS = ["Noto Sans Myanmar", "Padauk", "Noto Serif Myanmar"];
export const ENGLISH_FONTS = ["Inter", "Lora", "Georgia", "Helvetica"];

export const DEFAULT_SETTINGS: InvoiceSettings = {
  defaultCurrency: "THB",
  invoicePrefix: "INV-",
  invoiceNumberPadding: 4,
  nextInvoiceNumber: 1,
  nextCargoInvoiceNumber: 1,
  nextLiquorInvoiceNumber: 1,
  liquorInvoiceSequenceVersion: 1,
  defaultPaymentStatus: "unpaid",
  defaultUnit: DEFAULT_UNIT,
  unitDefaultVersion: 2,
  showTotalKg: true,
  defaultTaxName: "Tax",
  defaultTaxRate: 0,
  defaultNotes: "",
  myanmarFont: "Noto Sans Myanmar",
  englishFont: "Inter",
  invoiceFontSize: 16,
  accentColor: INVOICE_BRAND_BLUE,
};

export function validateInvoiceSettings(settings: InvoiceSettings) {
  if (!isCurrency(settings.defaultCurrency)) throw new Error("Choose a supported invoice currency");
  if (!(UNITS as readonly string[]).includes(settings.defaultUnit))
    throw new Error("Choose a supported invoice unit");
  if (!settings.invoicePrefix.trim() || settings.invoicePrefix.length > 20)
    throw new Error("Invoice prefix must be between 1 and 20 characters");
  if (
    !Number.isInteger(settings.invoiceNumberPadding) ||
    settings.invoiceNumberPadding < 1 ||
    settings.invoiceNumberPadding > 10
  )
    throw new Error("Invoice number digits must be between 1 and 10");
  if (!Number.isInteger(settings.nextInvoiceNumber) || settings.nextInvoiceNumber < 1)
    throw new Error("Next invoice number must be a whole number above zero");
  if (!Number.isInteger(settings.nextCargoInvoiceNumber) || settings.nextCargoInvoiceNumber < 1)
    throw new Error("Next cargo invoice number must be a whole number above zero");
  if (!Number.isInteger(settings.nextLiquorInvoiceNumber) || settings.nextLiquorInvoiceNumber < 1)
    throw new Error("Next liquor invoice number must be a whole number above zero");
  if (settings.defaultTaxRate < 0 || !Number.isFinite(settings.defaultTaxRate))
    throw new Error("Default tax rate cannot be negative");
  if (settings.invoiceFontSize < 12 || settings.invoiceFontSize > 22)
    throw new Error("Invoice font size must be between 12 and 22 pixels");
  if (!MYANMAR_FONTS.includes(settings.myanmarFont))
    throw new Error("Choose a supported Myanmar font");
  if (!ENGLISH_FONTS.includes(settings.englishFont))
    throw new Error("Choose a supported English font");
  if (!/^#[0-9a-f]{6}$/i.test(settings.accentColor)) throw new Error("Choose a valid accent color");
  if (settings.defaultNotes.length > 2000)
    throw new Error("Default invoice notes cannot exceed 2,000 characters");
}

/** Merges stored settings over the defaults so older/partial data never breaks. */
export function normalizeSettings(raw: unknown): InvoiceSettings {
  const s = (raw ?? {}) as Partial<InvoiceSettings>;
  const nextCargoInvoiceNumber =
    typeof s.nextCargoInvoiceNumber === "number" &&
    Number.isInteger(s.nextCargoInvoiceNumber) &&
    s.nextCargoInvoiceNumber > 0
      ? s.nextCargoInvoiceNumber
      : DEFAULT_SETTINGS.nextCargoInvoiceNumber;
  const hasLiquorSequenceVersion = s.liquorInvoiceSequenceVersion === 1;
  const nextLiquorInvoiceNumber =
    hasLiquorSequenceVersion &&
    typeof s.nextLiquorInvoiceNumber === "number" &&
    Number.isInteger(s.nextLiquorInvoiceNumber) &&
    s.nextLiquorInvoiceNumber > 0
      ? s.nextLiquorInvoiceNumber
      : DEFAULT_SETTINGS.nextLiquorInvoiceNumber;
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    invoicePrefix:
      typeof s.invoicePrefix === "string" ? s.invoicePrefix : DEFAULT_SETTINGS.invoicePrefix,
    invoiceNumberPadding:
      typeof s.invoiceNumberPadding === "number" &&
      Number.isInteger(s.invoiceNumberPadding) &&
      s.invoiceNumberPadding > 0
        ? Math.min(s.invoiceNumberPadding, 10)
        : DEFAULT_SETTINGS.invoiceNumberPadding,
    nextInvoiceNumber: nextLiquorInvoiceNumber,
    nextCargoInvoiceNumber,
    nextLiquorInvoiceNumber,
    liquorInvoiceSequenceVersion: 1,
    defaultCurrency: isCurrency(s.defaultCurrency)
      ? s.defaultCurrency
      : DEFAULT_SETTINGS.defaultCurrency,
    defaultUnit:
      s.unitDefaultVersion !== DEFAULT_SETTINGS.unitDefaultVersion && s.defaultUnit === "pcs"
        ? DEFAULT_SETTINGS.defaultUnit
        : (UNITS as readonly string[]).includes(s.defaultUnit as string)
          ? (s.defaultUnit as Unit)
          : DEFAULT_SETTINGS.defaultUnit,
    unitDefaultVersion: DEFAULT_SETTINGS.unitDefaultVersion,
    defaultPaymentStatus: s.defaultPaymentStatus === "paid" ? "paid" : "unpaid",
    invoiceFontSize: Number(s.invoiceFontSize) || DEFAULT_SETTINGS.invoiceFontSize,
    defaultTaxName:
      typeof s.defaultTaxName === "string" ? s.defaultTaxName : DEFAULT_SETTINGS.defaultTaxName,
    defaultTaxRate:
      typeof s.defaultTaxRate === "number" &&
      Number.isFinite(s.defaultTaxRate) &&
      s.defaultTaxRate >= 0
        ? s.defaultTaxRate
        : DEFAULT_SETTINGS.defaultTaxRate,
    defaultNotes:
      typeof s.defaultNotes === "string" ? s.defaultNotes : DEFAULT_SETTINGS.defaultNotes,
    accentColor:
      typeof s.accentColor === "string" && /^#[0-9a-f]{6}$/i.test(s.accentColor)
        ? ["#2563eb", "#0b1f3a"].includes(s.accentColor.toLowerCase())
          ? INVOICE_BRAND_BLUE
          : s.accentColor
        : DEFAULT_SETTINGS.accentColor,
  };
}

export function formatInvoiceNumber(
  settings: InvoiceSettings,
  businessType: InvoiceBusinessType = "cargo",
) {
  const nextNumber =
    businessType === "cargo" ? settings.nextCargoInvoiceNumber : settings.nextLiquorInvoiceNumber;
  return `${settings.invoicePrefix}${String(nextNumber).padStart(
    Math.max(0, settings.invoiceNumberPadding),
    "0",
  )}`;
}

export function useInvoiceSettings() {
  const queryClient = useQueryClient();
  const sharedSettings = useSharedSettings();
  const settings = normalizeSettings(sharedSettings.data?.["invoice_defaults"]);
  const save = useCallback(
    async (next: InvoiceSettings) => {
      validateInvoiceSettings(next);
      const normalized = normalizeSettings(next);
      await saveSharedSettings({ invoice_defaults: normalized });
      queryClient.setQueryData(SETTINGS_QUERY_KEY, (current: Record<string, Json> | undefined) => ({
        ...current,
        invoice_defaults: JSON.parse(JSON.stringify(normalized)) as Json,
      }));
    },
    [queryClient],
  );

  return {
    settings,
    save,
    loaded: sharedSettings.isSuccess,
    error: sharedSettings.error,
  };
}
