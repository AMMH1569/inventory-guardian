import { createHmac } from "crypto";
import { getRequest } from "@tanstack/react-start/server";

/**
 * Server-only Inventory API client.
 *
 * The INVENTORY_API_KEY never leaves the server: every request is signed here
 * and only sanitised results are returned to the browser.
 */

function baseUrl() {
  const configured = process.env["INVENTORY_API_BASE_URL"];
  if (configured) return configured.replace(/\/+$/, "");
  const request = getRequest();
  if (request) return new URL(request.url).origin;
  throw new Error("INVENTORY_API_BASE_URL is not configured");
}

export type InventoryProduct = {
  id: string;
  name: string;
  sku: string;
  current_stock: number;
  cost_amount: number;
  cost_currency: string;
  category_id: string | null;
  category_name: string | null;
};

export type InventoryResult<T> =
  | ({ ok: true } & T)
  | { ok: false; code: string; error: string; status: number };

function fail(code: string, error: string, status = 500) {
  return { ok: false as const, code, error, status };
}

async function signedRequest(
  path: string,
  method: "GET" | "POST",
  body?: unknown
): Promise<{ status: number; json: any } | { networkError: string }> {
  const key = process.env["INVENTORY_API_KEY"];
  if (!key) throw new Error("MISSING_KEY");

  const rawBody = method === "POST" ? JSON.stringify(body ?? {}) : "";
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const stringToSign = `${timestamp}.${rawBody}`;
  const signature = createHmac("sha256", key).update(stringToSign, "utf8").digest("hex");

  const headers: Record<string, string> = {
    "x-inventory-timestamp": timestamp,
    "x-inventory-signature": signature,
  };
  if (method === "POST") headers["content-type"] = "application/json";

  try {
    const res = await fetch(`${baseUrl()}${path}`, {
      method,
      headers,
      ...(method === "POST" ? { body: rawBody } : {}),
    });
    let json: any = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }
    return { status: res.status, json };
  } catch (e) {
    return { networkError: e instanceof Error ? e.message : "network error" };
  }
}

function handleCommon(
  r: Awaited<ReturnType<typeof signedRequest>>
): { ok: false; code: string; error: string; status: number } | null {
  if ("networkError" in r) {
    return fail(
      "INVENTORY_UNAVAILABLE",
      "Could not reach the inventory system. Please try again.",
      503
    );
  }
  if (r.status === 401 || r.status === 403) {
    // Never surface signing details.
    return fail("INTEGRATION_ERROR", "Inventory integration error. Please contact support.", 502);
  }
  return null;
}

export async function fetchProducts(): Promise<
  InventoryResult<{ products: InventoryProduct[] }>
> {
  const r = await signedRequest("/api/public/inventory/products", "GET");
  const common = handleCommon(r);
  if (common) return common;
  const res = r as { status: number; json: any };
  if (!res.json?.ok) {
    return fail(
      res.json?.code ?? "PRODUCTS_FAILED",
      res.json?.error ?? "Could not load inventory products.",
      res.status
    );
  }
  const products: InventoryProduct[] = (res.json.products ?? []).map((p: any) => ({
    id: String(p.id),
    name: String(p.name ?? ""),
    sku: String(p.sku ?? ""),
    current_stock: Number(p.current_stock) || 0,
    cost_amount: Number(p.cost_amount) || 0,
    cost_currency: String(p.cost_currency ?? ""),
    category_id: p.category_id ? String(p.category_id) : null,
    category_name: p.category_name ? String(p.category_name) : null,
  }));
  return { ok: true, products };
}

export type DeductLine = {
  product_id: string;
  quantity: number;
  unit_price: number;
  currency: string;
};

export async function deductStock(payload: {
  invoice_reference: string;
  lines: DeductLine[];
  meta: { invoice_date: string; customer: string };
}): Promise<InventoryResult<{ idempotent?: boolean }>> {
  const r = await signedRequest("/api/public/inventory/deduct", "POST", payload);
  const common = handleCommon(r);
  if (common) return common;
  const res = r as { status: number; json: any };
  if (!res.json?.ok) {
    return fail(
      res.json?.code ?? "DEDUCT_FAILED",
      res.json?.error ?? "Inventory deduction failed.",
      res.status
    );
  }
  return { ok: true, idempotent: Boolean(res.json.idempotent) };
}

export async function reverseStock(
  invoice_reference: string
): Promise<InventoryResult<{ idempotent?: boolean; total_quantity?: number }>> {
  const r = await signedRequest("/api/public/inventory/reverse", "POST", { invoice_reference });
  const common = handleCommon(r);
  if (common) return common;
  const res = r as { status: number; json: any };
  if (!res.json?.ok) {
    return fail(
      res.json?.code ?? "REVERSE_FAILED",
      res.json?.error ?? "Inventory reversal failed.",
      res.status
    );
  }
  return {
    ok: true,
    idempotent: Boolean(res.json.idempotent),
    total_quantity: Number(res.json.total_quantity) || 0,
  };
}
