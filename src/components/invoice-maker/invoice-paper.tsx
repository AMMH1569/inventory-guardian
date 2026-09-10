import { forwardRef } from "react";
import {
  computeTotals,
  formatMoney,
  formatQuantity,
  normalizeInvoice,
  type Invoice,
} from "@/lib/invoice-maker/invoice-pdf";
import type { InvoiceSettings } from "@/lib/invoice-maker/invoice-settings";

export const PAPER_W = 800;
export const PAPER_H = Math.round(PAPER_W * 1.414);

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
  /** "preview" clips to a single A4 page; "print" grows so nothing is lost. */
  mode?: "preview" | "print";
};

/**
 * The single invoice layout shared by the live preview, the PDF export and
 * the print view — so all three always look identical.
 */
export const InvoicePaper = forwardRef<HTMLDivElement, Props>(function InvoicePaper(
  { invoice: raw, settings, mode = "preview" },
  ref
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
  const groupedItems = groupItemsByCategory(invoice.items);

  return (
    <div
      ref={ref}
      className="relative flex flex-col bg-white p-16 text-slate-900"
      style={{
        width: PAPER_W,
        ...(mode === "preview" ? { height: PAPER_H } : { minHeight: PAPER_H }),
        fontSize: settings.invoiceFontSize,
        fontFamily: `"${settings.englishFont}", "${settings.myanmarFont}", "Noto Sans Myanmar", ui-sans-serif, sans-serif`,
      }}
    >
      {/* Header */}
      <div className="mb-12 flex items-start justify-between gap-8">
        <div className="flex min-w-0 gap-5">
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
            <h3 className="mt-1 break-words py-0.5 font-serif text-xl font-semibold leading-normal">
              {invoice.fromName || "Your Company"}
            </h3>
            {invoice.fromDetails && (
              <p className="mt-1 whitespace-pre-line break-words text-sm leading-relaxed text-slate-500">
                {invoice.fromDetails}
              </p>
            )}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <h2 className="py-1 font-serif text-5xl font-semibold leading-none">Invoice</h2>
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
        </div>
      </div>

      {/* Metadata grid */}
      <div className="mb-12 grid grid-cols-3 gap-8 border-y border-slate-200 py-8">
        <div className="col-span-2 min-w-0">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            Bill To
          </p>
          <p className="break-words py-0.5 font-semibold leading-normal">{invoice.toName || "Client"}</p>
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
      </div>

      {/* Line items */}
      <div className="flex-1">
        <table className="w-full table-fixed text-left">
          <thead>
            <tr className="text-[11px] font-bold uppercase tracking-widest text-slate-500">
              <th className="pb-3">Description</th>
              <th className="w-28 pb-3 text-center">Qty</th>
              <th className="w-28 pb-3 text-right">Rate</th>
              <th className="w-32 pb-3 text-right">Amount</th>
            </tr>
          </thead>
          {groupedItems.map((group) => (
            <tbody key={group.label} className="divide-y divide-slate-200">
              <tr>
                <th colSpan={4} className="border-y border-slate-200 py-3 text-left text-xs font-bold uppercase tracking-widest" style={{ color: accent }}>
                  {group.label}
                </th>
              </tr>
              {group.items.map((it) => (
                <tr key={it.id} className="break-inside-avoid">
                  <td className="py-4 pr-4 align-top">
                    <p className="whitespace-pre-line break-words font-medium leading-relaxed">
                      {it.description || "—"}
                    </p>
                  </td>
                  <td className="py-4 text-center align-top text-sm text-slate-500">
                    {formatQuantity(it.quantity)} {it.unit}
                  </td>
                  <td className="py-4 text-right align-top text-sm tabular-nums text-slate-500">
                    {fm(it.rate)}
                  </td>
                  <td className="py-4 text-right align-top text-sm font-medium tabular-nums">
                    {fm(it.quantity * it.rate)}
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>

      {/* Totals */}
      <div className="mt-10 flex items-start justify-between gap-8">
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
        <div className="w-80 space-y-3">
          <Line label="Subtotal" value={fm(totals.subtotal)} />
          {totals.discount > 0 && (
            <Line label={`Discount (${invoice.discount}%)`} value={`- ${fm(totals.discount)}`} />
          )}
          {totals.tax > 0 && (
            <Line label={`${taxLabel} (${invoice.taxRate}%)`} value={fm(totals.tax)} />
          )}
          {totals.shipping > 0 && <Line label="Shipping fee" value={fm(totals.shipping)} />}
          {totals.delivery > 0 && <Line label="Delivery fee" value={fm(totals.delivery)} />}
          <div className="flex items-baseline justify-between gap-4 border-t border-slate-200 pt-4">
            <span className="whitespace-nowrap text-xs font-bold uppercase tracking-widest">
              Total Amount
            </span>
            <span className="whitespace-nowrap font-serif text-2xl font-semibold tabular-nums">
              {fm(totals.total)}
            </span>
          </div>
        </div>
      </div>

      {/* Footer */}
      {(invoice.paymentDetails || invoice.notes) && (
        <div className="mt-12 grid grid-cols-2 gap-12 border-t border-slate-200 pt-8">
          {invoice.paymentDetails && (
            <div>
              <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                Payment Instructions
              </p>
              <p className="whitespace-pre-line break-words text-sm leading-relaxed text-slate-500">
                {invoice.paymentDetails}
              </p>
            </div>
          )}
          {invoice.notes && (
            <div>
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
    <div className="flex justify-between gap-4 text-sm">
      <span className="text-slate-500">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

function groupItemsByCategory(items: Invoice["items"]) {
  const groups = new Map<string, Invoice["items"]>();
  for (const item of items) {
    const label = item.categoryName?.trim() || "Uncategorized";
    const existing = groups.get(label) ?? [];
    existing.push(item);
    groups.set(label, existing);
  }

  return [...groups.entries()]
    .sort(([left], [right]) => categoryOrder(left) - categoryOrder(right))
    .map(([label, groupItems]) => ({ label, items: groupItems }));
}

function categoryOrder(label: string) {
  const normalized = label.toLowerCase();
  if (normalized === "cargo") return 0;
  if (normalized === "liquor") return 1;
  return 2;
}
