import { supabase } from "@/integrations/supabase/client";

export async function getCurrentStaffCode(): Promise<string | null> {
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError) throw new Error(`Could not verify the signed-in account: ${authError.message}`);
  if (!auth.user) throw new Error("You must be signed in to read your staff code");

  const { data, error } = await supabase
    .from("profiles")
    .select("staff_code")
    .eq("id", auth.user.id)
    .maybeSingle();
  if (error) throw new Error(`Could not load your staff code: ${error.message}`);
  return data?.staff_code ?? null;
}
