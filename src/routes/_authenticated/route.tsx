import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/app-shell";
import { isAppRole } from "@/lib/app-role";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("account_status")
      .eq("id", data.user.id)
      .maybeSingle();
    if (profileError || profile?.account_status === "disabled") {
      await supabase.auth.signOut();
      throw redirect({ to: "/auth" });
    }
    const { data: roleRows, error: roleError } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", data.user.id)
      .in("role", ["admin", "staff"])
      .limit(1);
    if (roleError) throw roleError;
    const role = roleRows?.[0]?.role;

    const { data: isAdmin } = await supabase.rpc("has_role", {
      _user_id: data.user.id,
      _role: "admin",
    });
    const { data: isStaff } = await supabase.rpc("has_role", {
      _user_id: data.user.id,
      _role: "staff",
    });
    if (!isAdmin && !isStaff) {
      throw redirect({ to: "/auth" });
    }
    return { user: data.user, role: isAppRole(role) ? role : null };
    return { user: data.user, role: isAppRole(role) ? role : null };
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { role } = Route.useRouteContext();
  if (!role) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4">
        <Alert className="max-w-lg">
          <AlertTitle>Access denied</AlertTitle>
          <AlertDescription>
            This account does not have an Admin or Staff role. Contact an administrator for access.
          </AlertDescription>
        </Alert>
      </main>
    );
  }

  return (
    <AppShell role={role}>
      <Outlet />
    </AppShell>
  );
}
