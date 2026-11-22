import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";

const paymentMethodSchema = z.object({
  id: z.string().uuid(),
  label: z.string().trim().min(1).max(80),
  accountName: z.string().trim().min(1).max(120),
  accountNumber: z.string().trim().min(1).max(100),
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function requireInvoiceAccess(context: { supabase: any; userId: string }) {
  const { data, error } = await context.supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", context.userId)
    .in("role", ["admin", "staff"])
    .limit(1);
  if (error) throw new Error(`Could not verify invoice access: ${error.message}`);
  if (!data?.length) throw new Error("Unauthorized: Staff or Administrator access required");
}

export const listInvoicePaymentMethods = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireInvoiceAccess(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("system_settings")
      .select("value")
      .like("key", "invoice_payment_method:%");
    if (error) throw new Error(`Could not load payment methods: ${error.message}`);
    return (data ?? []).map((row) => paymentMethodSchema.parse(row.value));
  });

export const addInvoicePaymentMethod = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => paymentMethodSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireInvoiceAccess(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("system_settings").insert({
      key: `invoice_payment_method:${data.id}`,
      value: data as Json,
      updated_by: context.userId,
    });
    if (error) throw new Error(`Could not save payment method: ${error.message}`);
    return data;
  });
