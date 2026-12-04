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
        const products = [];
        for (let offset = 0; ; offset += 1000) {
          const { data, error } = await supabaseAdmin
            .from("products")
            .select(
              "id, name, sku, unit, current_stock, cost_amount, cost_currency, category:categories(id, name)",
            )
            .is("archived_at", null)
            .order("name")
            .range(offset, offset + 999);

          if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
          products.push(...(data ?? []));
          if (!data || data.length < 1000) break;
        }

        return Response.json({
          ok: true,
          products: products.map((product) => ({
            id: product.id,
            name: product.name,
            sku: product.sku,
            unit: product.unit,
            current_stock: product.current_stock,
            cost_amount: product.cost_amount,
            cost_currency: product.cost_currency,
            category_id: product.category?.id ?? null,
            category_name: product.category?.name ?? null,
          })),
        });
      },
    },
  },
});
