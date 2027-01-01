import jsPDF from "jspdf";
import { parseSafeNumber } from "@/lib/safe-number";
import { paginateInvoiceHeight, type InvoicePageSlice } from "./invoice-pagination";
import { DEFAULT_UNIT, isUnit, LEGACY_INVOICE_DEFAULT_UNIT, UNITS, type Unit } from "./units.ts";

export { DEFAULT_UNIT, isUnit, UNITS } from "@/lib/invoice-maker/units";
export type { Unit } from "@/lib/invoice-maker/units";

/* ------------------------------------------------------------------ */
/* Currencies                                                          */
/* ------------------------------------------------------------------ */

export type Currency = "THB" | "MMK" | "USD" | "SGD";

export const CURRENCIES: Record<Currency, { symbol: string; label: string; decimals: number }> = {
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

export type PaymentStatus = "paid" | "unpaid";
export type InvoiceBusinessType = "cargo" | "liquor";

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
  /** True when the description was intentionally changed after selecting a product. */
  descriptionEdited?: boolean;
  /** Display-only inventory reference data. */
  sku?: string;
  productName?: string;
  /** Snapshotted category name for stable historical invoice rendering. */
  categoryName?: string;
  /** Carry fee charged per item unit; absent on legacy invoices. */
  carryFeeRate?: number | string;
  carryFeeCurrency?: Currency;
};

export type Invoice = {
  businessType?: InvoiceBusinessType;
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
  staffCode?: string;
  toName: string;
  toDetails: string;
  items: LineItem[];
  taxRate: number;
  taxName?: string;
  discount: number;
  shippingFee: number;
  deliveryFee: number;
  orderFee?: number | string;
  orderFeeCurrency?: Currency;
  notes: string;
  paymentDetails: string;
  /** Optional for backward compatibility — defaults to "unpaid". */
  paymentStatus?: PaymentStatus;
  isCorrectedCopy?: boolean;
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
      : LEGACY_INVOICE_DEFAULT_UNIT,
    quantity: parseInvoiceNumber(item.quantity),
    rate: parseInvoiceNumber(item.rate),
    carryFeeRate: parseInvoiceNumber(item.carryFeeRate),
  };
}

export function normalizeInvoice(invoice: Invoice): Invoice {
  const currency = isCurrency(invoice.currency) ? invoice.currency : "USD";
  return {
    ...invoice,
    // Old invoices only had issueDate/dueDate — reuse them as the single date.
    date: invoice.date || invoice.issueDate || invoice.dueDate || "",
    currency,
    paymentStatus: invoice.paymentStatus === "paid" ? "paid" : "unpaid",
    items: (invoice.items ?? []).map(normalizeItem),
    discount: parseInvoiceNumber(invoice.discount),
    taxRate: parseInvoiceNumber(invoice.taxRate),
    shippingFee: parseInvoiceNumber(invoice.shippingFee),
    deliveryFee: parseInvoiceNumber(invoice.deliveryFee),
    orderFee: parseInvoiceNumber(invoice.orderFee),
    orderFeeCurrency: isCurrency(invoice.orderFeeCurrency) ? invoice.orderFeeCurrency : currency,
  };
}

/** Parses editable or legacy numeric values without accepting partial numbers. */
export function parseInvoiceNumber(value: unknown): number {
  return parseSafeNumber(value) ?? 0;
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
  return `${c.symbol} ${formatMoneyValue(value, currency)}`;
}

export function formatMoneyValue(value: number, currency: Currency) {
  const c = CURRENCIES[currency] ?? CURRENCIES.USD;
  return roundTo(value, c.decimals).toLocaleString("en-US", {
    minimumFractionDigits: c.decimals,
    maximumFractionDigits: c.decimals,
  });
}

export function formatMoneyWithCurrencyCode(value: number, currency: Currency) {
  const formatted = formatMoney(value, currency);
  return formatted.startsWith(`${currency} `) ? formatted : `${currency} ${formatted}`;
}

/** Quantities keep up to 3 decimals but drop trailing zeros (5.50 -> 5.5). */
export function formatQuantity(value: number) {
  const n = roundTo(parseInvoiceNumber(value), 3);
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

export function getCarryFeeCurrency(item: LineItem, invoiceCurrency: Currency): Currency {
  return isCurrency(item.carryFeeCurrency) ? item.carryFeeCurrency : invoiceCurrency;
}

export function calculateCarryFeeTotal(item: LineItem, currency: Currency) {
  const normalized = normalizeItem(item);
  return roundMoney(normalized.quantity * parseInvoiceNumber(normalized.carryFeeRate), currency);
}

export function formatCarryCalculation(item: LineItem, invoiceCurrency: Currency) {
  const normalized = normalizeItem(item);
  const currency = getCarryFeeCurrency(item, invoiceCurrency);
  return `${formatQuantity(normalized.quantity)} × ${formatMoney(
    parseInvoiceNumber(normalized.carryFeeRate),
    currency,
  )} = ${formatMoney(calculateCarryFeeTotal(normalized, currency), currency)}`;
}

export function calculateSubtotal(items: LineItem[], currency: Currency) {
  return roundMoney(
    items.reduce((sum, i) => sum + calculateLineTotal(i, currency), 0),
    currency,
  );
}

export function calculateTotalKg(items: LineItem[]) {
  return roundTo(
    items
      .map(normalizeItem)
      .reduce(
        (sum, item) =>
          sum + (item.unit === "kg" ? item.quantity : item.unit === "g" ? item.quantity / 1000 : 0),
        0,
      ),
    3,
  );
}

export function calculateDiscount(subtotal: number, percent: number, currency: Currency) {
  return roundMoney((subtotal * parseInvoiceNumber(percent)) / 100, currency);
}

export function calculateTax(taxable: number, percent: number, currency: Currency) {
  return roundMoney((taxable * parseInvoiceNumber(percent)) / 100, currency);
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
    parts.currency,
  );
}

export function computeTotals(invoice: Invoice) {
  const inv = normalizeInvoice(invoice);
  const currency = inv.currency;
  const subtotal = calculateSubtotal(inv.items, currency);
  const discount = calculateDiscount(subtotal, inv.discount, currency);
  const tax = calculateTax(subtotal - discount, inv.taxRate, currency);
  const shipping = roundMoney(parseInvoiceNumber(inv.shippingFee), currency);
  const delivery = roundMoney(parseInvoiceNumber(inv.deliveryFee), currency);
  const orderFee = parseInvoiceNumber(inv.orderFee);
  const orderFeeCurrency = isCurrency(inv.orderFeeCurrency) ? inv.orderFeeCurrency : currency;
  const carryTotalsByCurrency = Object.fromEntries(
    CURRENCY_CODES.map((code) => [code, 0]),
  ) as Record<Currency, number>;
  for (const item of inv.items) {
    const carryCurrency = getCarryFeeCurrency(item, currency);
    carryTotalsByCurrency[carryCurrency] = roundMoney(
      carryTotalsByCurrency[carryCurrency] + calculateCarryFeeTotal(item, carryCurrency),
      carryCurrency,
    );
  }
  const currencyTotals = Object.fromEntries(CURRENCY_CODES.map((code) => [code, 0])) as Record<
    Currency,
    number
  >;
  currencyTotals[currency] = calculateGrandTotal({
    subtotal,
    discount,
    tax,
    shipping,
    delivery,
    currency,
  });
  currencyTotals[orderFeeCurrency] = roundMoney(
    currencyTotals[orderFeeCurrency] + orderFee,
    orderFeeCurrency,
  );
  for (const code of CURRENCY_CODES) {
    currencyTotals[code] = roundMoney(currencyTotals[code] + carryTotalsByCurrency[code], code);
  }
  const totalKg = calculateTotalKg(inv.items);

  return {
    subtotal,
    discount,
    tax,
    shipping,
    delivery,
    orderFee: roundMoney(orderFee, orderFeeCurrency),
    orderFeeCurrency,
    carryTotalsByCurrency,
    currencyTotals,
    totalKg,
    hasKg: totalKg > 0,
    total: currencyTotals[currency],
  };
}

/* ------------------------------------------------------------------ */
/* PDF generation                                                      */
/* ------------------------------------------------------------------ */

/**
 * The PDF is produced by rasterising the rendered invoice paper (the exact
 * same DOM used for the live preview and the print view) into A4 pages.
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
  await waitForInvoiceAssets(node);
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const bounds = node.getBoundingClientRect();
  const width = Math.ceil(bounds.width);
  const height = Math.ceil(bounds.height);
  if (!width || !height) throw new Error("The invoice has no content to export.");

  const canvas = await html2canvas(node, {
    x: 0,
    y: 0,
    width,
    height,
    scale: 1.5,
    backgroundColor: "#ffffff",
    useCORS: true,
    logging: false,
  });

  try {
    const slices = measureInvoicePages(node, width, height, pageW, pageH);
    if (slices.length === 1) {
      const blob = await canvasToBlob(canvas, "image/jpeg", 0.92);
      doc.addImage(
        new Uint8Array(await blob.arrayBuffer()),
        "JPEG",
        0,
        0,
        pageW,
        pageH,
      );
    } else {
      const pixelSlices = toCanvasPixelSlices(canvas, width, slices);
      for (const [index, pixelSlice] of pixelSlices.entries()) {
        const contentPage = copyCanvasSlice(canvas, pixelSlice.start, pixelSlice.end);
        const pageCanvas = document.createElement("canvas");
        pageCanvas.width = canvas.width;
        pageCanvas.height = Math.round((pageCanvas.width * 297) / 210);
        try {
          const context = pageCanvas.getContext("2d");
          if (!context) throw new Error("Could not prepare an A4 invoice page.");
          context.fillStyle = "#ffffff";
          context.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
          context.drawImage(contentPage, 0, 0);
          drawInvoicePageFrame(pageCanvas);
          const blob = await canvasToBlob(pageCanvas, "image/jpeg", 0.92);
          if (index > 0) doc.addPage();
          doc.addImage(
            new Uint8Array(await blob.arrayBuffer()),
            "JPEG",
            0,
            0,
            pageW,
            pageH,
          );
        } finally {
          contentPage.width = 0;
          contentPage.height = 0;
          pageCanvas.width = 0;
          pageCanvas.height = 0;
        }
      }
    }
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }

  doc.save(`Invoice-${invoice.invoiceNumber || "draft"}.pdf`);
}

export type InvoiceImageExportResult = {
  pageCount: number;
  format: "png";
  action: "shared" | "downloaded" | "cancelled" | "manual-save";
  pages?: File[];
};

export async function shareInvoiceImageFiles(pages: File[], invoiceNumber: string) {
  if (
    typeof navigator.share !== "function" ||
    typeof navigator.canShare !== "function" ||
    !navigator.canShare({ files: pages })
  ) {
    throw new Error(
      "This browser cannot open the photo share sheet. Press and hold an image to save it.",
    );
  }
  await navigator.share({ title: `Invoice ${invoiceNumber}`, files: pages });
}

function canShareInvoiceImages(pages: File[]) {
  try {
    return (
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: pages })
    );
  } catch {
    return false;
  }
}

/** Starts a PNG download for every invoice page and leaves sharing available separately. */
export function downloadInvoiceImageFiles(pages: File[]) {
  for (const page of pages) downloadBlob(page, page.name);
}

/** Downloads mobile PNGs automatically, then exposes sharing and manual-save fallbacks. */
export async function generateInvoiceImage(node: HTMLElement, invoice: Invoice) {
  const { default: html2canvas } = await import("html2canvas-pro");
  await waitForInvoiceAssets(node);
  const bounds = node.getBoundingClientRect();
  const width = Math.ceil(bounds.width);
  const height = Math.ceil(bounds.height);
  if (!width || !height) throw new Error("The invoice has no content to export.");

  const baseName = `Invoice-${invoice.invoiceNumber || "draft"}`;
  const contentCanvas = await html2canvas(node, {
    x: 0,
    y: 0,
    width,
    height,
    scale: 3,
    backgroundColor: "#ffffff",
    useCORS: true,
    logging: false,
  });
  if (!contentCanvas.width || !contentCanvas.height) {
    contentCanvas.width = 0;
    contentCanvas.height = 0;
    throw new Error("Could not capture the invoice content.");
  }

  const pages: File[] = [];
  try {
    const pageSlices = measureInvoicePages(node, width, height, 210, 297);
    const pixelSlices = toCanvasPixelSlices(contentCanvas, width, pageSlices);
    for (const [index, pixelSlice] of pixelSlices.entries()) {
      const contentPage = copyCanvasSlice(contentCanvas, pixelSlice.start, pixelSlice.end);
      const pageCanvas = document.createElement("canvas");
      pageCanvas.width = contentCanvas.width;
      pageCanvas.height = Math.round((pageCanvas.width * 297) / 210);
      try {
        const context = pageCanvas.getContext("2d");
        if (!context) throw new Error("Could not prepare an A4 invoice image.");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, pageCanvas.width, pageCanvas.height);

        if (pixelSlices.length === 1) {
          context.drawImage(contentPage, 0, 0, pageCanvas.width, pageCanvas.height);
        } else {
          context.drawImage(contentPage, 0, 0);
        }
        drawInvoicePageFrame(pageCanvas);

        const blob = await canvasToBlob(pageCanvas, "image/png");
        const suffix =
          pixelSlices.length === 1 ? "" : `-page-${String(index + 1).padStart(3, "0")}`;
        pages.push(new File([blob], `${baseName}${suffix}.png`, { type: "image/png" }));
      } finally {
        contentPage.width = 0;
        contentPage.height = 0;
        pageCanvas.width = 0;
        pageCanvas.height = 0;
      }
    }
  } finally {
    contentCanvas.width = 0;
    contentCanvas.height = 0;
  }

  const pageCount = pages.length;

  if (isMobileDevice()) {
    // A website cannot silently write to iOS Photos or every Android Gallery.
    // Start the browser download immediately, then keep explicit Share/Save Image
    // and per-page download controls available in the mobile fallback dialog.
    downloadInvoiceImageFiles(pages);
    return {
      pageCount,
      format: "png",
      action: "manual-save",
      pages,
    } satisfies InvoiceImageExportResult;
  }

  if (canShareInvoiceImages(pages)) {
    try {
      await shareInvoiceImageFiles(pages, invoice.invoiceNumber || "");
      return { pageCount, format: "png", action: "shared" } satisfies InvoiceImageExportResult;
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        return { pageCount, format: "png", action: "cancelled" } satisfies InvoiceImageExportResult;
      }
      console.warn("Invoice image sharing failed; downloading the generated image instead.", error);
      downloadInvoiceImageFiles(pages);
      return {
        pageCount,
        format: "png",
        action: "manual-save",
        pages,
      } satisfies InvoiceImageExportResult;
    }
  }

  const page = pages[0];
  if (!page) throw new Error("Could not generate the invoice image.");
  downloadBlob(page, page.name);
  return { pageCount, format: "png", action: "downloaded" } satisfies InvoiceImageExportResult;
}

function drawInvoicePageFrame(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not draw the invoice page frame.");
  context.strokeStyle = "#0019aa";
  context.lineWidth = Math.max(1, (canvas.width * 6) / 800);
  context.strokeRect(
    context.lineWidth / 2,
    context.lineWidth / 2,
    canvas.width - context.lineWidth,
    canvas.height - context.lineWidth,
  );
}

function measureInvoicePages(
  node: HTMLElement,
  width: number,
  height: number,
  pageWidth: number,
  pageHeight: number,
): InvoicePageSlice[] {
  const nodeTop = node.getBoundingClientRect().top;
  const safeBreaks = Array.from(
    node.querySelectorAll(".invoice-paper-row, .invoice-paper-totals, .invoice-paper-footer"),
  ).map((element) => element.getBoundingClientRect().bottom - nodeTop);
  const footer = node.querySelector(".invoice-paper-footer");
  const footerRect = footer?.getBoundingClientRect();
  const keepTogether = footerRect
    ? [{ start: footerRect.top - nodeTop, end: footerRect.bottom - nodeTop }]
    : [];
  safeBreaks.push(height);
  return paginateInvoiceHeight(height, (width * pageHeight) / pageWidth, safeBreaks, keepTogether);
}

function toCanvasPixelSlices(canvas: HTMLCanvasElement, width: number, slices: InvoicePageSlice[]) {
  const pixelsPerCssPixel = canvas.width / width;
  let start = 0;
  return slices.map((slice, index) => {
    const end =
      index === slices.length - 1
        ? canvas.height
        : Math.min(canvas.height, Math.round(slice.end * pixelsPerCssPixel));
    const pixelSlice = { start, end };
    start = end;
    return pixelSlice;
  });
}

function copyCanvasSlice(canvas: HTMLCanvasElement, start: number, end: number) {
  const slice = document.createElement("canvas");
  slice.width = canvas.width;
  slice.height = end - start;
  const context = slice.getContext("2d");
  if (!context) {
    slice.width = 0;
    slice.height = 0;
    throw new Error("Could not prepare an invoice page.");
  }
  context.drawImage(canvas, 0, start, canvas.width, slice.height, 0, 0, slice.width, slice.height);
  return slice;
}

export function isMobileDevice(
  userAgent = navigator.userAgent,
  platform = navigator.platform,
  maxTouchPoints = navigator.maxTouchPoints,
) {
  return (
    /Android|iPhone|iPad|iPod/i.test(userAgent) || (platform === "MacIntel" && maxTouchPoints > 1)
  );
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode an invoice page."))),
      type,
      quality,
    );
  });
}

async function waitForInvoiceAssets(node: HTMLElement) {
  const serifFonts = await document.fonts.load('600 48px "Lora"', node.textContent ?? "");
  if (!serifFonts.length || serifFonts.some((font) => font.status !== "loaded")) {
    throw new Error("Could not load the invoice serif font.");
  }
  await document.fonts.ready;
  await Promise.all(
    Array.from(node.querySelectorAll("img")).map(async (image) => {
      if (!image.complete) {
        await new Promise<void>((resolve, reject) => {
          const cleanup = () => {
            image.removeEventListener("load", onLoad);
            image.removeEventListener("error", onError);
          };
          const onLoad = () => {
            cleanup();
            resolve();
          };
          const onError = () => {
            cleanup();
            reject(new Error("Could not load an invoice image."));
          };
          image.addEventListener("load", onLoad, { once: true });
          image.addEventListener("error", onError, { once: true });
        });
      }

      if (image.naturalWidth === 0 || image.naturalHeight === 0) {
        throw new Error("Could not load an invoice image.");
      }
      if (typeof image.decode === "function") await image.decode();
    }),
  );
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
