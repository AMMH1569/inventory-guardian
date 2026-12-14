import { supabase } from "@/integrations/supabase/client";
import { parseSafeNumber } from "@/lib/safe-number";
import type { Unit } from "@/lib/invoice-maker/units";

export const CURRENCIES = ["USD", "SGD", "THB", "VND", "KRW", "MMK"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const CURRENCY_LABELS: Record<Currency, string> = {
  USD: "USD — US Dollar",
  SGD: "SGD — Singapore Dollar",
  THB: "THB — Baht",
  VND: "VND — Vietnamese Dong",
  KRW: "KRW — Korean Won",
  MMK: "MMK — Myanmar Kyat",
};

export type Product = {
  id: string;
  name: string;
  sku: string;
  category_id: string | null;
  brand_id: string | null;
  image_url: string | null;
  current_stock: number;
  unit: Unit;
  min_stock: number;
  cost_amount: number | null;
  cost_currency: string | null;
  note: string | null;
  status: string;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
};

export type Movement = {
  id: string;
  direction: "IN" | "OUT";
  product_id: string;
  quantity: number;
  unit: Unit;
  currency: string;
  unit_price: number | null;
  amount: number | null;
  carry_fee: number;
  carry_fee_currency: string | null;
  carry_fee_note: string | null;
  order_fee: number;
  order_fee_currency: string | null;
  order_fee_note: string | null;
  supplier: string | null;
  shop_id: string | null;
  customer_name: string | null;
  payment_status: "PAID" | "UNPAID" | null;
  note: string | null;
  movement_date: string;
  created_by: string | null;
  created_by_code: string | null;
  created_at: string;
  deleted_at: string | null;
};

export type Shop = {
  id: string;
  name: string;
  contact: string | null;
  address: string | null;
  note: string | null;
  archived_at: string | null;
  created_at: string;
};

export type NamedRow = { id: string; name: string; archived_at: string | null };

export function money(value: number | null | undefined, currency?: string | null) {
  if (value === null || value === undefined) return "—";
  const amount = parseSafeNumber(value);
  if (amount === null) return "—";
  return `${amount.toLocaleString(undefined, { maximumFractionDigits: 2 })}${
    currency ? ` ${currency}` : ""
  }`;
}

export function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const d = new Date(value);
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "2-digit" });
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  return new Date(value).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export async function logAudit(
  action: string,
  entity: string,
  entityId: string | null,
  details: Record<string, unknown> = {},
) {
  const { data } = await supabase.auth.getUser();
  if (!data.user) return;
  await supabase.from("audit_logs").insert({
    actor_id: data.user.id,
    actor_email: data.user.email ?? null,
    action,
    entity,
    entity_id: entityId,
    details: details as never,
  });
}

export function downloadBlob(content: BlobPart, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function toCsv(rows: Record<string, unknown>[]) {
  if (rows.length === 0) return "";
  const headers = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  const esc = (v: unknown) => {
    if (v === null || v === undefined) return "";
    let s = typeof v === "object" ? JSON.stringify(v) : String(v);
    if (
      typeof v === "string" &&
      (/^[\t\r]/.test(s) || /^[\s\u0000-\u001F]*[=+\-@]/.test(s))
    ) {
      s = `'${s}`;
    }
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.join(","), ...rows.map((r) => headers.map((h) => esc(r[h])).join(","))].join(
    "\n",
  );
}
