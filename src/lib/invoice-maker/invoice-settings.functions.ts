import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";

export const reserveInvoiceNumber = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ businessType: z.enum(["cargo", "liquor"]) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as SupabaseClient<Database>;
    const { data: roles, error: roleError } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId)
      .in("role", ["admin", "staff"])
      .limit(1);
    if (roleError) throw new Error(`Could not verify invoice access: ${roleError.message}`);
    if (!roles?.length) throw new Error("Unauthorized: Staff or Administrator access required");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: invoiceNumber, error } = await supabaseAdmin.rpc("reserve_invoice_number", {
      _business_type: data.businessType,
    });
    if (error) throw new Error(`Could not reserve invoice number: ${error.message}`);
    return invoiceNumber;
  });
