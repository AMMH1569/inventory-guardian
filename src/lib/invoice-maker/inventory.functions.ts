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

function handleInventoryError(error: unknown) {
  if (error instanceof Error && error.message === "MISSING_KEY") return missingKey;
  throw error;
}

async function server() {
  return await import("./inventory.server");
}

type InvoiceAuthContext = {
  // The generated Supabase client type is very deep; a loose handle keeps the
  // role check simple without blowing the TypeScript instantiation limit.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any;
  userId: string;
};

async function requireInvoiceStaffOrAdmin(context: InvoiceAuthContext) {
  const { data, error } = await context.supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", context.userId)
    .in("role", ["admin", "staff"])
    .limit(1);
  if (error) throw new Error(`Could not verify invoice access: ${error.message}`);
  if (!data?.length) throw new Error("Unauthorized: Staff or Administrator access required");
}

export const listInventoryProducts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireInvoiceStaffOrAdmin(context);
    const { fetchProducts } = await server();
    return await fetchProducts();
  });

const lineSchema = z.object({
  product_id: z.string().min(1),
  quantity: z.number().finite().positive(),
  unit_price: z.number().min(0),
  currency: z.string().min(1),
});

const deductSchema = z.object({
  invoice_reference: z.string().min(1),
  lines: z.array(lineSchema).min(1),
  meta: z.object({
    invoice_date: z.string(),
    customer: z.string(),
    staff_code: z.string(),
    payment_status: z.enum(["PAID", "UNPAID"]),
  }),
});

export const deductInventory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => deductSchema.parse(data))
  .handler(async ({ data, context }) => {
    await requireInvoiceStaffOrAdmin(context);
    try {
      const { deductStock } = await server();
      return await deductStock(data);
    } catch (error) {
      return handleInventoryError(error);
    }
  });

export const reverseInventory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        invoice_reference: z.string().min(1),
        meta: z
          .object({
            invoice_date: z.string(),
            customer: z.string(),
            staff_code: z.string(),
            payment_status: z.enum(["PAID", "UNPAID"]),
          })
          .optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await requireInvoiceStaffOrAdmin(context);
    try {
      const { reverseStock } = await server();
      return await reverseStock(data.invoice_reference, data.meta);
    } catch (error) {
      return handleInventoryError(error);
    }
  });
