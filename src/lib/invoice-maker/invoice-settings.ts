import { useCallback, useEffect, useState } from "react";
import {
  DEFAULT_UNIT,
  isCurrency,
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
  nextInvoiceNumber: number;
  defaultPaymentStatus: PaymentStatus;
  defaultUnit: Unit;
  showTotalKg: boolean;
  defaultTaxName: string;
  defaultTaxRate: number;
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
};

export const DEFAULT_PAYMENT_METHODS: PaymentMethod[] = [
  {
    id: "kbz-special",
    label: "KBZ Special",
    accountName: "Yamin Shwe Sin Kyaw",
    accountNumber: "20913720900190501",
  },
  {
    id: "kbz-pay",
    label: "KBZ Pay",
    accountName: "Yamin Shwe Sin Kyaw",
    accountNumber: "095203082",
  },
  {
    id: "aya-pay",
    label: "AYA Pay",
    accountName: "Yamin Shwe Sin Kyaw",
    accountNumber: "095203082",
  },
  {
    id: "aya-special",
    label: "AYA Special",
    accountName: "Yamin Shwe Sin Kyaw",
    accountNumber: "40029192102",
  },
];

export function formatPaymentMethod(method: PaymentMethod) {
  return `${method.label}\nAccount name: ${method.accountName}\nAccount number: ${method.accountNumber}`;
}

export function formatPaymentMethods(methods: PaymentMethod[]) {
  return methods.map(formatPaymentMethod).join("\n\n");
}

export const MYANMAR_FONTS = ["Noto Sans Myanmar", "Padauk", "Noto Serif Myanmar"];
export const ENGLISH_FONTS = ["Inter", "Lora", "Georgia", "Helvetica"];

export const DEFAULT_SETTINGS: InvoiceSettings = {
  defaultCurrency: "THB",
  invoicePrefix: "INV-",
  invoiceNumberPadding: 4,
  nextInvoiceNumber: 1,
  defaultPaymentStatus: "unpaid",
  defaultUnit: DEFAULT_UNIT,
  showTotalKg: true,
  defaultTaxName: "Tax",
  defaultTaxRate: 0,
  myanmarFont: "Noto Sans Myanmar",
  englishFont: "Inter",
  invoiceFontSize: 16,
  accentColor: "#2563eb",
};

const STORAGE_KEY = "invoice-settings-v1";

/** Merges stored settings over the defaults so older/partial data never breaks. */
export function normalizeSettings(raw: unknown): InvoiceSettings {
  const s = (raw ?? {}) as Partial<InvoiceSettings>;
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    defaultCurrency: isCurrency(s.defaultCurrency)
      ? s.defaultCurrency
      : DEFAULT_SETTINGS.defaultCurrency,
    defaultUnit: (UNITS as readonly string[]).includes(s.defaultUnit as string)
      ? (s.defaultUnit as Unit)
      : DEFAULT_SETTINGS.defaultUnit,
    defaultPaymentStatus: s.defaultPaymentStatus === "paid" ? "paid" : "unpaid",
    invoiceFontSize: Number(s.invoiceFontSize) || DEFAULT_SETTINGS.invoiceFontSize,
  };
}

export function formatInvoiceNumber(settings: InvoiceSettings) {
  return `${settings.invoicePrefix}${String(settings.nextInvoiceNumber).padStart(
    Math.max(0, settings.invoiceNumberPadding),
    "0"
  )}`;
}

/** Settings persist with localStorage — the app has no backend today. */
export function useInvoiceSettings() {
  const [settings, setSettings] = useState<InvoiceSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) setSettings(normalizeSettings(JSON.parse(raw)));
    } catch {
      /* ignore corrupt data — fall back to defaults */
    }
    setLoaded(true);
  }, []);

  const save = useCallback((next: InvoiceSettings) => {
    const normalized = normalizeSettings(next);
    setSettings(normalized);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      /* storage unavailable (private mode) — keep in-memory value */
    }
  }, []);

  return { settings, save, loaded };
}
