import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const STAFF_SETTING_KEYS = ["company", "invoice_defaults", "inventory_defaults"];

export const getSharedSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: roles, error: rolesError } = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId)
      .in("role", ["admin", "staff"])
      .limit(2);
    if (rolesError) throw new Error(`Could not verify settings access: ${rolesError.message}`);

    const isAdmin = roles?.some(({ role }) => role === "admin") ?? false;
    if (!isAdmin && !roles?.some(({ role }) => role === "staff")) {
      throw new Error("Unauthorized: Staff or Administrator access required");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let query = supabaseAdmin.from("system_settings").select("key, value");
    if (!isAdmin) query = query.in("key", STAFF_SETTING_KEYS);

    const { data, error } = await query;
    if (error) throw new Error(`Could not load shared settings: ${error.message}`);
    return Object.fromEntries((data ?? []).map(({ key, value }) => [key, value]));
  });
