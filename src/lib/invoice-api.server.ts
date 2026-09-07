import { createHmac, timingSafeEqual } from "node:crypto";

const MAX_SKEW_SECONDS = 300;

/**
 * Verifies an HMAC-signed request from the Invoice Maker.
 * Signature = hex HMAC-SHA256 of `${timestamp}.${rawBody}` using INVENTORY_API_KEY.
 * Returns an error Response when the caller is not trusted, otherwise null.
 */
export function verifyInvoiceSignature(request: Request, rawBody: string): Response | null {
  const secret = process.env["INVENTORY_API_KEY"];
  if (!secret) return new Response("Server configuration error", { status: 500 });

  const timestamp = request.headers.get("x-inventory-timestamp") ?? "";
  const signature = request.headers.get("x-inventory-signature") ?? "";
  if (!timestamp || !signature) return new Response("Unauthorized", { status: 401 });

  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > MAX_SKEW_SECONDS) {
    return new Response("Request expired", { status: 401 });
  }

  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest("hex");
  const a = Buffer.from(signature, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return new Response("Unauthorized", { status: 401 });
  }
  return null;
}

export function jsonError(message: string, status: number, extra?: Record<string, unknown>) {
  return Response.json({ ok: false, error: message, ...extra }, { status });
}
