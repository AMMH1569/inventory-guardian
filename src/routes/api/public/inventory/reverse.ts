import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const bodySchema = z.object({ invoice_reference: z.string().min(1).max(120) });

/** Returns an invoice's deducted quantities to stock (used on invoice edit/delete). */
export const Route = createFileRoute("/api/public/inventory/reverse")({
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
        const { data, error } = await supabaseAdmin.rpc("reverse_invoice_deduction", {
          _reference: parsed.invoice_reference,
        });
        if (error) return jsonError(error.message ?? "Reversal failed", 400);
        return Response.json(data);
      },
    },
  },
});
