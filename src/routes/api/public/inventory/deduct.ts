import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const bodySchema = z.object({
  invoice_reference: z.string().min(1).max(120),
  lines: z
    .array(
      z.object({
        product_id: z.string().uuid(),
        quantity: z.number().finite().positive().max(1_000_000),
        unit_price: z.number().nonnegative().optional(),
        currency: z.string().min(1).max(8).optional(),
      }),
    )
    .min(1)
    .max(200),
  meta: z.record(z.unknown()).optional(),
});

/** Deducts invoice quantities from stock. Atomic, all-or-nothing and idempotent per invoice. */
export const Route = createFileRoute("/api/public/inventory/deduct")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const raw = await request.text();
        const { verifyInvoiceSignature, jsonError } = await import("@/lib/invoice-api.server");
        const unauthorized = verifyInvoiceSignature(request, raw);
        if (unauthorized) return unauthorized;

        let parsed;
        try {
          parsed = bodySchema.parse(JSON.parse(raw));
        } catch {
          return jsonError("Invalid request body", 400);
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.rpc("apply_invoice_deduction", {
          _reference: parsed.invoice_reference,
          _lines: JSON.parse(JSON.stringify(parsed.lines)),
          _meta: JSON.parse(JSON.stringify(parsed.meta ?? {})),
        });

        if (error) {
          const message = error.message ?? "Deduction failed";
          if (message.includes("INSUFFICIENT_STOCK")) {
            return jsonError(message.replace(/^.*INSUFFICIENT_STOCK:\s*/, "Insufficient stock: "), 409, {
              code: "INSUFFICIENT_STOCK",
            });
          }
          return jsonError(message, 400);
        }
        return Response.json(data);
      },
    },
  },
});
