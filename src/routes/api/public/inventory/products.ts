import { createFileRoute } from "@tanstack/react-router";

/** Product catalogue for the Invoice Maker product picker (signed requests only). */
export const Route = createFileRoute("/api/public/inventory/products")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { verifyInvoiceSignature } = await import("@/lib/invoice-api.server");
        const unauthorized = verifyInvoiceSignature(request, "");
        if (unauthorized) return unauthorized;

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin
          .from("products")
          .select("id, name, sku, current_stock, cost_amount, cost_currency")
          .eq("status", "active")
          .is("archived_at", null)
          .order("name");

        if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
        return Response.json({ ok: true, products: data ?? [] });
      },
    },
  },
});
