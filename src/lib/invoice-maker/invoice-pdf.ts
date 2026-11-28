import jsPDF from "jspdf";

/* ------------------------------------------------------------------ */
/* Currencies                                                          */
/* ------------------------------------------------------------------ */

export type Currency = "THB" | "MMK" | "USD" | "SGD";

export const CURRENCIES: Record<
  Currency,
  { symbol: string; label: string; decimals: number }
> = {
  THB: { symbol: "฿", label: "Thai Baht", decimals: 2 },
  MMK: { symbol: "MMK", label: "Myanmar Kyat", decimals: 0 },
  USD: { symbol: "$", label: "US Dollar", decimals: 2 },
  SGD: { symbol: "S$", label: "Singapore Dollar", decimals: 2 },
};

export const CURRENCY_CODES = Object.keys(CURRENCIES) as Currency[];

export function isCurrency(v: unknown): v is Currency {
  return typeof v === "string" && v in CURRENCIES;
}

/* ------------------------------------------------------------------ */
/* Units                                                               */
/* ------------------------------------------------------------------ */

export const UNITS = ["kg", "pcs", "box", "item", "unit"] as const;
export type Unit = (typeof UNITS)[number];
export const DEFAULT_UNIT: Unit = "pcs";

export type PaymentStatus = "paid" | "unpaid";

/* ------------------------------------------------------------------ */
/* Data model                                                          */
/* ------------------------------------------------------------------ */

export type LineItem = {
  id: string;
  description: string;
  quantity: number;
  /** Optional for backward compatibility with invoices saved before units existed. */
  unit?: Unit;
  rate: number;
  /** Authoritative inventory product id (new inventory-linked lines only). */
  inventoryProductId?: string;
  /** Display-only inventory reference data. */
  sku?: string;
  productName?: string;
  /** Snapshotted category name for stable historical invoice rendering. */
  categoryName?: string;
};

export type Invoice = {
  invoiceNumber: string;
  /** The single invoice date (YYYY-MM-DD). */
  date: string;
  /** Legacy fields kept only so old saved invoices still parse. */
  issueDate?: string;
  dueDate?: string;
  currency: Currency;
  fromName: string;
  fromDetails: string;
  logoUrl?: string;
  toName: string;
  toDetails: string;
  items: LineItem[];
  taxRate: number;
  taxName?: string;
  discount: number;
  shippingFee: number;
  deliveryFee: number;
  notes: string;
  paymentDetails: string;
  /** Optional for backward compatibility — defaults to "unpaid". */
  paymentStatus?: PaymentStatus;
  /** Stable reference used for all inventory deduct/reverse calls. */
  inventoryReference?: string;
  inventoryDeducted?: boolean;
  inventoryReversed?: boolean;
  inventoryDeductedAt?: string;
  inventoryReversedAt?: string;
};

/** True when the invoice has at least one line linked to a real inventory product. */
export function hasInventoryLines(invoice: Invoice) {
  return (invoice.items ?? []).some((i) => !!i.inventoryProductId);
}


/** Safe defaults for invoice data created before the new fields existed. */
export function normalizeItem(item: LineItem): Required<Pick<LineItem, "unit">> & LineItem {
  return {
    ...item,
    unit: (UNITS as readonly string[]).includes(item.unit as string)
      ? (item.unit as Unit)
      : DEFAULT_UNIT,
    quantity: Number(item.quantity) || 0,
    rate: Number(item.rate) || 0,
  };
}

export function normalizeInvoice(invoice: Invoice): Invoice {
  return {
    ...invoice,
    // Old invoices only had issueDate/dueDate — reuse them as the single date.
    date: invoice.date || invoice.issueDate || invoice.dueDate || "",
    currency: isCurrency(invoice.currency) ? invoice.currency : "USD",
    paymentStatus: invoice.paymentStatus === "paid" ? "paid" : "unpaid",
    items: (invoice.items ?? []).map(normalizeItem),
  };
}

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

/** Avoids floating point drift such as 0.1 + 0.2. */
export function roundTo(value: number, decimals: number) {
  const f = Math.pow(10, decimals);
  return Math.round((value + Number.EPSILON) * f) / f;
}

export function roundMoney(value: number, currency: Currency) {
  return roundTo(value, CURRENCIES[currency]?.decimals ?? 2);
}

export function formatMoney(value: number, currency: Currency) {
  const c = CURRENCIES[currency] ?? CURRENCIES.USD;
  return `${c.symbol} ${roundTo(value, c.decimals).toLocaleString("en-US", {
    minimumFractionDigits: c.decimals,
    maximumFractionDigits: c.decimals,
  })}`;
}

/** Quantities keep up to 3 decimals but drop trailing zeros (5.50 -> 5.5). */
export function formatQuantity(value: number) {
  const n = roundTo(Number(value) || 0, 3);
  return n.toLocaleString("en-US", { maximumFractionDigits: 3 });
}

export function formatQuantityWithUnit(item: LineItem) {
  const it = normalizeItem(item);
  return `${formatQuantity(it.quantity)} ${it.unit}`;
}

/* ------------------------------------------------------------------ */
/* Calculations — single source of truth                               */
/* ------------------------------------------------------------------ */

export function calculateLineTotal(item: LineItem, currency: Currency) {
  const it = normalizeItem(item);
  return roundMoney(it.quantity * it.rate, currency);
}

export function calculateSubtotal(items: LineItem[], currency: Currency) {
  return roundMoney(
    items.reduce((sum, i) => sum + calculateLineTotal(i, currency), 0),
    currency
  );
}

export function calculateTotalKg(items: LineItem[]) {
  return roundTo(
    items
      .map(normalizeItem)
      .filter((i) => i.unit === "kg")
      .reduce((sum, i) => sum + i.quantity, 0),
    3
  );
}

export function calculateDiscount(subtotal: number, percent: number, currency: Currency) {
  return roundMoney((subtotal * (Number(percent) || 0)) / 100, currency);
}

export function calculateTax(taxable: number, percent: number, currency: Currency) {
  return roundMoney((taxable * (Number(percent) || 0)) / 100, currency);
}

export function calculateGrandTotal(parts: {
  subtotal: number;
  discount: number;
  tax: number;
  shipping: number;
  delivery: number;
  currency: Currency;
}) {
  return roundMoney(
    parts.subtotal - parts.discount + parts.tax + parts.shipping + parts.delivery,
    parts.currency
  );
}

export function computeTotals(invoice: Invoice) {
  const inv = normalizeInvoice(invoice);
  const currency = inv.currency;
  const subtotal = calculateSubtotal(inv.items, currency);
  const discount = calculateDiscount(subtotal, inv.discount, currency);
  const tax = calculateTax(subtotal - discount, inv.taxRate, currency);
  const shipping = roundMoney(Number(inv.shippingFee) || 0, currency);
  const delivery = roundMoney(Number(inv.deliveryFee) || 0, currency);
  const totalKg = calculateTotalKg(inv.items);

  return {
    subtotal,
    discount,
    tax,
    shipping,
    delivery,
    totalKg,
    hasKg: totalKg > 0,
    total: calculateGrandTotal({ subtotal, discount, tax, shipping, delivery, currency }),
  };
}

/* ------------------------------------------------------------------ */
/* PDF generation                                                      */
/* ------------------------------------------------------------------ */

/**
 * The PDF is produced by rasterising the rendered invoice paper (the exact
 * same DOM used for the live preview and the print view) into an A4 page.
 *
 * This is what guarantees correct Myanmar Unicode rendering: the browser's
 * own text-shaping engine (with the Noto Sans Myanmar webfont) lays out the
 * glyphs, so complex scripts, stacked characters, currency symbols and mixed
 * Myanmar/English text come out exactly as they appear on screen — something
 * jsPDF's built-in fonts cannot do.
 */
export async function generateInvoicePdf(node: HTMLElement, invoice: Invoice) {
  const { default: html2canvas } = await import("html2canvas-pro");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const width = node.scrollWidth;
  const height = Math.max(node.scrollHeight, Math.ceil(node.getBoundingClientRect().height));
  if (!width || !height) throw new Error("The invoice has no content to export.");

  const pageCssHeight = (width * pageH) / pageW;
  const pageCount = Math.max(1, Math.ceil(height / pageCssHeight));

  for (let page = 0; page < pageCount; page++) {
    const y = page * pageCssHeight;
    const pageHeight = Math.min(pageCssHeight, height - y);
    const canvas = await html2canvas(node, {
      x: 0,
      y,
      width,
      height: pageHeight,
      scale: 1.5,
      backgroundColor: "#ffffff",
      useCORS: true,
      logging: false,
    });

    try {
      const blob = await canvasToBlob(canvas, "image/jpeg", 0.92);
      if (page > 0) doc.addPage();
      doc.addImage(
        new Uint8Array(await blob.arrayBuffer()),
        "JPEG",
        0,
        0,
        pageW,
        (pageHeight * pageW) / width
      );
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  doc.save(`Invoice-${invoice.invoiceNumber || "draft"}.pdf`);
}

/** Shares invoice PNGs to the device share sheet when available, otherwise downloads them. */
export async function generateInvoiceImage(node: HTMLElement, invoice: Invoice) {
  const { default: html2canvas } = await import("html2canvas-pro");
  const width = node.scrollWidth;
  const height = Math.max(node.scrollHeight, Math.ceil(node.getBoundingClientRect().height));
  if (!width || !height) throw new Error("The invoice has no content to export.");

  const pageCssHeight = (width * 297) / 210;
  const pageCount = Math.max(1, Math.ceil(height / pageCssHeight));
  const baseName = `Invoice-${invoice.invoiceNumber || "draft"}`;
  const pages: File[] = [];

  for (let page = 0; page < pageCount; page++) {
    const y = page * pageCssHeight;
    const pageHeight = Math.min(pageCssHeight, height - y);
    const canvas = await html2canvas(node, {
      x: 0,
      y,
      width,
      height: pageHeight,
      scale: 2,
      backgroundColor: "#ffffff",
      useCORS: true,
      logging: false,
    });

    try {
      const blob = await canvasToBlob(canvas, "image/png");
      const filename =
        pageCount > 1
          ? `${baseName}-page-${String(page + 1).padStart(3, "0")}.png`
          : `${baseName}.png`;
      pages.push(new File([blob], filename, { type: "image/png" }));
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  if (typeof navigator.share === "function" && navigator.canShare?.({ files: pages })) {
    try {
      await navigator.share({
        files: pages,
        title: baseName,
      });
      return { pageCount, format: "png" as const, action: "shared" as const };
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return { pageCount, format: "png" as const, action: "cancelled" as const };
      }
      throw error;
    }
  }

  if (pages.length === 1) {
    const page = pages[0];
    if (!page) throw new Error("Could not generate the invoice image.");
    downloadBlob(page, page.name);
    return { pageCount, format: "png" as const, action: "downloaded" as const };
  }

  const zip = new (await import("jszip")).default();
  pages.forEach((page) => zip.file(page.name, page));
  const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
  downloadBlob(blob, `${baseName}-pages.zip`);
  return { pageCount, format: "zip" as const, action: "downloaded" as const };
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode an invoice page."))),
      type,
      quality
    );
  });
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
