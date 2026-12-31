import { forwardRef, type CSSProperties } from "react";
import {
  computeTotals,
  calculateLineTotal,
  formatMoney,
  formatMoneyValue,
  formatQuantity,
  normalizeInvoice,
  CURRENCY_CODES,
  type Invoice,
} from "@/lib/invoice-maker/invoice-pdf";
import { INVOICE_BRAND_BLUE, type InvoiceSettings } from "@/lib/invoice-maker/invoice-settings";

export const PAPER_W = 800;
export const PAPER_H = Math.round(PAPER_W * 1.414);
const invoiceSerifStyle: CSSProperties = {
  fontFamily: '"Lora", Georgia, serif',
  fontVariantNumeric: "oldstyle-nums",
  fontFeatureSettings: '"onum"',
};

/** Renders a YYYY-MM-DD value as DD/MM/YYYY without any timezone shifting. */
export function formatDate(dateStr?: string) {
  if (!dateStr) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

type Props = {
  invoice: Invoice;
  settings: InvoiceSettings;
  /** Preview uses one A4 page; print content can grow before fitting to the page. */
  mode?: "preview" | "print";
};

/**
 * The single invoice layout shared by the live preview, the PDF export and
 * the print view — so all three always look identical.
 */
export const InvoicePaper = forwardRef<HTMLDivElement, Props>(function InvoicePaper(
  { invoice: raw, settings, mode = "preview" },
  ref,
) {
  const invoice = normalizeInvoice(raw);
  const totals = computeTotals(invoice);
  const cur = invoice.currency;
  const fm = (v: number) => formatMoney(v, cur);
  const fromInitial = invoice.fromName?.trim()?.[0]?.toUpperCase() || "C";
  const paid = invoice.paymentStatus === "paid";
  const accent = settings.accentColor;
  const showKg = settings.showTotalKg && totals.hasKg;
  const taxLabel = settings.defaultTaxName || "Tax";
  const paymentBlocks = invoice.paymentDetails
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);
  const hasMultiplePaymentBlocks = paymentBlocks.length > 1;

  return (
    <div
      ref={ref}
      className={`invoice-paper relative flex flex-col bg-white p-16 text-slate-900 ${
        invoice.items.length === 5
          ? "invoice-paper-five-items"
          : invoice.items.length >= 6
            ? "invoice-paper-compact"
            : ""
      }`}
      style={{
        width: PAPER_W,
        height: PAPER_H,
        overflow: "hidden",
        border: `6px solid ${INVOICE_BRAND_BLUE}`,
        boxSizing: "border-box",
        padding: 64,
        display: "flex",
        flexDirection: "column",
        fontSize: settings.invoiceFontSize,
        fontFamily: `"${settings.englishFont}", "${settings.myanmarFont}", "Noto Sans Myanmar", ui-sans-serif, sans-serif`,
      }}
    >
      {/* Header */}
      <div
        className="invoice-paper-header mb-12 flex items-start justify-between gap-8"
        style={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 32,
          marginBottom: 48,
        }}
      >
        <div className="flex min-w-0 gap-5" style={{ display: "flex", minWidth: 0, gap: 20 }}>
          {invoice.logoUrl ? (
            <img
              src={invoice.logoUrl}
              alt="Business logo"
              className="h-14 w-14 shrink-0 rounded-xl object-contain"
            />
          ) : (
            <div
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl text-2xl font-bold text-white"
              style={{ backgroundColor: accent }}
            >
              {fromInitial}
            </div>
          )}
          <div className="min-w-0">
            <p
              className="text-[10px] font-bold uppercase tracking-widest"
              style={{ color: accent }}
            >
              From
            </p>
            <h3
              className="mt-1 break-words py-0.5 text-xl font-semibold leading-normal"
              style={invoiceSerifStyle}
            >
              {invoice.fromName || "Your Company"}
            </h3>
            {invoice.fromDetails && (
              <p className="mt-1 whitespace-pre-line break-words text-sm leading-relaxed text-slate-500">
                {invoice.fromDetails}
              </p>
            )}
          </div>
        </div>
        <div className="shrink-0 text-right" style={{ flexShrink: 0, textAlign: "right" }}>
          <h2 className="py-1 text-5xl font-semibold leading-none" style={invoiceSerifStyle}>
            Invoice
          </h2>
          <div className="mt-2 space-y-1">
            <p className="text-xs text-slate-500">Number</p>
            <p className="text-sm font-bold">{invoice.invoiceNumber || "—"}</p>
          </div>
          <span
            className="mt-3 inline-block rounded-full border px-3 py-1 text-[10px] font-bold uppercase tracking-widest"
            style={
              paid
                ? { borderColor: "#16a34a", color: "#15803d", backgroundColor: "#f0fdf4" }
                : { borderColor: "#dc2626", color: "#b91c1c", backgroundColor: "#fef2f2" }
            }
          >
            {paid ? "Paid" : "Unpaid"}
          </span>
          {invoice.isCorrectedCopy && (
            <div className="mt-2 inline-block -rotate-2 border-2 border-red-700 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-red-700">
              Corrected Copy
            </div>
          )}
        </div>
      </div>

      {/* Metadata grid */}
      <div
        className="invoice-paper-metadata mb-12 grid grid-cols-3 gap-8 border-y border-slate-200 py-8"
        style={{
          display: "grid",
          gridTemplateColumns: "2fr 1fr",
          gap: 32,
          marginBottom: 48,
          paddingTop: 32,
          paddingBottom: 32,
        }}
      >
        <div className="col-span-2 min-w-0" style={{ gridColumn: "span 2 / span 2", minWidth: 0 }}>
          <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            Bill To
          </p>
          <p className="break-words py-0.5 font-semibold leading-normal">
            {invoice.toName || "Client"}
          </p>
          {invoice.toDetails && (
            <p className="mt-1 whitespace-pre-line break-words text-sm leading-relaxed text-slate-500">
              {invoice.toDetails}
            </p>
          )}
        </div>
        <div>
          <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            Date
          </p>
          <p className="text-sm font-semibold">{formatDate(invoice.date)}</p>
        </div>
        <div>
          <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            Staff Code
          </p>
          <p className="text-sm font-semibold">{invoice.staffCode || "—"}</p>
        </div>
      </div>

      {/* Line items */}
      <div
        className={mode === "preview" ? "flex-1" : "flex-none"}
        style={{ flex: mode === "preview" ? "1 1 0%" : "0 0 auto" }}
      >
        <table
          className="w-full table-fixed text-left"
          style={{ width: "100%", tableLayout: "fixed" }}
        >
          <thead>
            <tr className="text-[11px] font-bold uppercase tracking-widest text-slate-500">
              <th className="pb-3" style={{ textAlign: "left" }}>
                Description
              </th>
              <th className="pb-3 text-right" style={{ width: 140, textAlign: "right" }}>
                Rate ({cur})
              </th>
              <th className="pb-3 text-center" style={{ width: 100, textAlign: "center" }}>
                Qty
              </th>
              <th className="pb-3 text-right" style={{ width: 150, textAlign: "right" }}>
                Amount ({cur})
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {invoice.items.map((it) => (
              <tr key={it.id} className="invoice-paper-row break-inside-avoid">
                <td className="py-4 pr-4 align-top" style={{ padding: 16, verticalAlign: "top" }}>
                  <p
                    className="whitespace-pre-line break-words font-medium leading-relaxed"
                    style={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}
                  >
                    {it.description || "—"}
                  </p>
                </td>
                <td
                  className="py-4 text-right align-top text-sm tabular-nums text-slate-500"
                  style={{ padding: 16, textAlign: "right", verticalAlign: "top" }}
                >
                  {formatMoneyValue(it.rate, invoice.currency)}
                </td>
                <td
                  className="py-4 text-center align-top text-sm tabular-nums text-slate-500"
                  style={{ padding: 16, textAlign: "center", verticalAlign: "top" }}
                >
                  {formatQuantity(it.quantity)} {it.unit}
                </td>
                <td
                  className="py-4 text-right align-top text-sm font-medium tabular-nums"
                  style={{ padding: 16, textAlign: "right", verticalAlign: "top" }}
                >
                  {formatMoneyValue(calculateLineTotal(it, invoice.currency), invoice.currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Totals */}
      <div
        className="invoice-paper-totals mt-10 flex items-start justify-between gap-8"
        style={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 32,
          marginTop: 40,
        }}
      >
        <div>
          {showKg && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                Total Weight
              </p>
              <p className="text-lg font-semibold tabular-nums">
                {formatQuantity(totals.totalKg)} kg
              </p>
            </div>
          )}
        </div>
        <div className="w-96 space-y-3" style={{ width: 384 }}>
          <Line label="Subtotal" value={fm(totals.subtotal)} />
          {totals.discount > 0 && (
            <Line label={`Discount (${invoice.discount}%)`} value={`- ${fm(totals.discount)}`} />
          )}
          {totals.tax > 0 && (
            <Line label={`${taxLabel} (${invoice.taxRate}%)`} value={fm(totals.tax)} />
          )}
          {totals.shipping > 0 && <Line label="Shipping fee" value={fm(totals.shipping)} />}
          {totals.delivery > 0 && <Line label="Delivery fee" value={fm(totals.delivery)} />}
          {CURRENCY_CODES.filter((code) => totals.carryTotalsByCurrency[code] !== 0).map((code) => (
            <Line
              key={`carry-fee-${code}`}
              label={`Carry fee (${code})`}
              value={formatMoney(totals.carryTotalsByCurrency[code], code)}
            />
          ))}
          {totals.orderFee > 0 && (
            <Line
              label={`Order fee (${totals.orderFeeCurrency})`}
              value={formatMoney(totals.orderFee, totals.orderFeeCurrency)}
            />
          )}
          {CURRENCY_CODES.filter(
            (code) => totals.currencyTotals[code] !== 0 || code === invoice.currency,
          ).map((code) => (
            <div
              key={`total-${code}`}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2 border-t border-slate-200 pt-4"
            >
              <span className="whitespace-nowrap text-xs font-bold uppercase tracking-widest">
                Total {code}
              </span>
              <span
                className="ml-auto basis-full whitespace-nowrap text-right text-2xl font-semibold"
                style={{
                  ...invoiceSerifStyle,
                  fontVariantNumeric: "oldstyle-nums tabular-nums",
                  fontFeatureSettings: '"onum" "tnum"',
                }}
              >
                {formatMoney(totals.currencyTotals[code], code)}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Footer */}
      {(invoice.paymentDetails || invoice.notes) && (
        <div
          className="invoice-paper-footer mt-12 grid grid-cols-2 gap-12 border-t border-slate-200 pt-8"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            gap: 48,
            marginTop: 48,
            paddingTop: 32,
          }}
        >
          {invoice.paymentDetails && (
            <div className={`min-w-0 ${hasMultiplePaymentBlocks ? "col-span-2" : ""}`}>
              <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                Notes & Payments Instructions
              </p>
              {hasMultiplePaymentBlocks ? (
                <div
                  className="invoice-payment-methods grid grid-cols-2 gap-x-8 gap-y-4"
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                    columnGap: 32,
                    rowGap: 16,
                  }}
                >
                  {paymentBlocks.map((block, index) => (
                    <p
                      key={index}
                      className="invoice-payment-block min-w-0 whitespace-pre-line break-words text-sm leading-relaxed text-slate-500"
                      style={{ minWidth: 0, whiteSpace: "pre-line", overflowWrap: "anywhere" }}
                    >
                      {block}
                    </p>
                  ))}
                </div>
              ) : (
                <p
                  className="whitespace-pre-line break-words text-sm leading-relaxed text-slate-500"
                  style={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}
                >
                  {invoice.paymentDetails}
                </p>
              )}
            </div>
          )}
          {invoice.notes && (
            <div className={`min-w-0 ${hasMultiplePaymentBlocks ? "col-span-2" : ""}`}>
              <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                Notes
              </p>
              <p className="whitespace-pre-line break-words text-sm leading-relaxed text-slate-500">
                {invoice.notes}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
});

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div
      className="flex justify-between gap-4 text-sm"
      style={{ display: "flex", justifyContent: "space-between", gap: 16 }}
    >
      <span className="text-slate-500">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
