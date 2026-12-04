import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";

const paymentMethodSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[a-zA-Z0-9_-]+$/),
  label: z.string().trim().min(1).max(80),
  accountName: z.string().trim().min(1).max(120),
  accountNumber: z.string().trim().min(1).max(100),
  active: z.boolean().default(true),
  isDefault: z.boolean().default(false),
  sortOrder: z.number().int().min(0).max(1000).default(0),
});

const paymentMethodsSchema = z
  .array(paymentMethodSchema)
  .min(1)
  .max(100)
  .superRefine((methods, ctx) => {
    const active = methods.filter((method) => method.active);
    if (active.length === 0) {
      ctx.addIssue({ code: "custom", message: "At least one payment method must be active" });
    }
    if (active.filter((method) => method.isDefault).length !== 1) {
      ctx.addIssue({ code: "custom", message: "Choose exactly one active default payment method" });
    }
    if (new Set(methods.map((method) => method.id)).size !== methods.length) {
      ctx.addIssue({ code: "custom", message: "Payment method IDs must be unique" });
    }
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function requireInvoiceAdmin(context: { supabase: any; userId: string }) {
  const { data, error } = await context.supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", context.userId)
    .eq("role", "admin")
    .limit(1);
  if (error) throw new Error(`Could not verify administrator access: ${error.message}`);
  if (!data?.length) throw new Error("Unauthorized: Administrator access required");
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
    return (data ?? [])
      .map((row) => paymentMethodSchema.parse(row.value))
      .sort(
        (a, b) =>
          Number(b.isDefault) - Number(a.isDefault) ||
          a.sortOrder - b.sortOrder ||
          a.label.localeCompare(b.label),
      );
  });

export const addInvoicePaymentMethod = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => paymentMethodSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireInvoiceAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("system_settings").insert({
      key: `invoice_payment_method:${data.id}`,
      value: data as NonNullable<Json>,
      updated_by: context.userId,
    });
    if (error) throw new Error(`Could not save payment method: ${error.message}`);
    return data;
  });

export const saveInvoicePaymentMethods = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => paymentMethodsSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireInvoiceAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("system_settings").upsert(
      data.map((method) => ({
        key: `invoice_payment_method:${method.id}`,
        value: method as NonNullable<Json>,
        updated_by: context.userId,
      })),
      { onConflict: "key" },
    );
    if (error) throw new Error(`Could not save payment methods: ${error.message}`);
    return data;
  });
