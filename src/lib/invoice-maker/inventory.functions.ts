import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Client-callable RPCs. All Inventory API traffic (and the HMAC key) stays in
 * the server-only module loaded inside each handler.
 */

const missingKey = {
  ok: false as const,
  code: "NOT_CONFIGURED",
  error:
    "Inventory integration is not configured yet. The INVENTORY_API_KEY server secret is missing.",
};

async function server() {
  return await import("./inventory.server");
}

type InvoiceAuthContext = {
  supabase: {
    from: (table: "user_roles") => {
      select: (columns: "user_id") => {
        eq: (column: "user_id", value: string) => {
          eq: (column: "role", value: "admin") => {
            maybeSingle: () => Promise<{ data: { user_id: string } | null; error: unknown }>;
          };
        };
      };
    };
  };
  userId: string;
};

async function requireInvoiceAdmin(context: InvoiceAuthContext) {
  const { data, error } = await context.supabase
    .from("user_roles")
    .select("user_id")
    .eq("user_id", context.userId)
    .eq("role", "admin")
    .maybeSingle();
  if (error || !data) throw new Error("Unauthorized: Administrator access required");
}

export const listInventoryProducts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireInvoiceAdmin(context);
    try {
      const { fetchProducts } = await server();
      return await fetchProducts();
    } catch {
      return missingKey;
    }
  });

const lineSchema = z.object({
  product_id: z.string().min(1),
  quantity: z.number().int().positive(),
  unit_price: z.number().min(0),
  currency: z.string().min(1),
});

const deductSchema = z.object({
  invoice_reference: z.string().min(1),
  lines: z.array(lineSchema).min(1),
  meta: z.object({
    invoice_date: z.string(),
    customer: z.string(),
  }),
});

export const deductInventory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => deductSchema.parse(data))
  .handler(async ({ data, context }) => {
    await requireInvoiceAdmin(context);
    try {
      const { deductStock } = await server();
      return await deductStock(data);
    } catch {
      return missingKey;
    }
  });

export const reverseInventory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ invoice_reference: z.string().min(1) }).parse(data)
  )
  .handler(async ({ data, context }) => {
    await requireInvoiceAdmin(context);
    try {
      const { reverseStock } = await server();
      return await reverseStock(data.invoice_reference);
    } catch {
      return missingKey;
    }
  });
