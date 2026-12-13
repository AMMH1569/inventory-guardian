import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Boxes, ShieldCheck } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { adminsExist, setupAdmins } from "@/lib/inventory.functions";
import { sendPasswordResetEmail } from "@/lib/password-reset";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Admin Sign In — Air Cargo and Liquor Distribution" },
      {
        name: "description",
        content:
          "Secure sign-in for inventory administrators. Manage stock in, stock out, shops and protected backups.",
      },
      { property: "og:title", content: "Admin Sign In — Air Cargo and Liquor Distribution" },
      {
        property: "og:description",
        content: "Secure sign-in for inventory administrators.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const runSetup = useServerFn(setupAdmins);
  const checkAdmins = useServerFn(adminsExist);
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [forgotPassword, setForgotPassword] = useState(false);
  const [clientReady, setClientReady] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [suspendedNotice, setSuspendedNotice] = useState(false);
  const [setupState, setSetupState] = useState({
    bootstrapSecret: "",
    email1: "",
    password1: "",
    name1: "Admin One",
    staffCode1: "",
    email2: "",
    password2: "",
    name2: "Admin Two",
    staffCode2: "",
  });

  const admins = useQuery({
    queryKey: ["admins-exist"],
    queryFn: () => checkAdmins({}),
  });

  useEffect(() => {
    setClientReady(true);
    const searchParams = new URLSearchParams(window.location.search);
    const queryMode = searchParams.get("mode");
    const hashType = new URLSearchParams(window.location.hash.slice(1)).get("type");
    const isRecoveryLink = queryMode === "reset" || hashType === "recovery";
    if (isRecoveryLink) setRecoveryMode(true);
    if (searchParams.get("forgot") === "1") {
      setForgotPassword(true);
      setEmail(searchParams.get("email") ?? "");
    }
    if (searchParams.get("password") === "updated") {
      toast.success("Password updated, please sign in");
      window.history.replaceState({}, "", "/auth");
    }

    const { data: authListener } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setRecoveryMode(true);
    });
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session || recoveryMode || isRecoveryLink) return;
      const userId = data.session.user.id;
      const { data: profile } = await supabase
        .from("profiles")
        .select("account_status")
        .eq("id", userId)
        .maybeSingle();
      if (profile?.account_status === "disabled") {
        await supabase.auth.signOut();
        setSuspendedNotice(true);
        return;
      }
      navigate({ to: "/dashboard", replace: true });
    });
    return () => authListener.subscription.unsubscribe();
  }, [navigate, recoveryMode]);

  async function handleForgotPassword(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      await sendPasswordResetEmail(email);
      toast.success("If the account exists, a password reset email has been sent.");
      setForgotPassword(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not request a password reset");
    } finally {
      setLoading(false);
    }
  }

  async function handlePasswordRecovery(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.error("Password must be at least 8 characters");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("Passwords do not match");
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setLoading(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Password updated");
    setRecoveryMode(false);
    window.history.replaceState({}, "", "/auth");
    navigate({ to: "/dashboard", replace: true });
  }

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    let signInResult = await supabase.auth.signInWithPassword({ email, password });
    if (signInResult.error) {
      const { data: claimed } = await supabase.rpc("claim_first_password", {
        _email: email,
        _password: password,
      });
      if (claimed === true) {
        signInResult = await supabase.auth.signInWithPassword({ email, password });
      }
    }
    setLoading(false);
    if (signInResult.error) {
      toast.error(signInResult.error.message);
      return;
    }
    const userId = signInResult.data.user?.id;
    if (userId) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("account_status")
        .eq("id", userId)
        .maybeSingle();
      if (profile?.account_status === "disabled") {
        await supabase.auth.signOut();
        setSuspendedNotice(true);
        return;
      }
    }
    toast.success("Signed in");
    navigate({ to: "/dashboard", replace: true });
  }

  async function handleSetup(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      await runSetup({
        data: {
          bootstrapSecret: setupState.bootstrapSecret,
          accounts: [
            {
              email: setupState.email1,
              password: setupState.password1,
              fullName: setupState.name1,
              staffCode: setupState.staffCode1,
            },
            {
              email: setupState.email2,
              password: setupState.password2,
              fullName: setupState.name2,
              staffCode: setupState.staffCode2,
            },
          ],
        },
      });
      toast.success("Both admin accounts created. You can sign in now.");
      setEmail(setupState.email1);
      setSetupState((s) => ({ ...s, bootstrapSecret: "" }));
      await admins.refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Setup failed");
    } finally {
      setLoading(false);
    }
  }

  const needsSetup = admins.data?.exists === false;

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Boxes className="size-6" />
          </span>
          <div>
            <h1 className="text-lg font-semibold">Air Cargo and Liquor Distribution</h1>
            <p className="text-sm text-muted-foreground">Admin & Staff access</p>
          </div>
        </div>

        <div className="panel p-6">
          {suspendedNotice ? (
            <div
              role="alert"
              className="mb-4 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              Your account has been suspended. Contact an administrator.
            </div>
          ) : null}
          {clientReady && recoveryMode ? (
            <form onSubmit={handlePasswordRecovery} className="space-y-4">
              <div>
                <h2 className="text-base font-semibold">Choose a new password</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Use at least 8 characters for your account password.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-password">New password</Label>
                <Input
                  id="new-password"
                  type="password"
                  minLength={8}
                  required
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirm-password">Confirm new password</Label>
                <Input
                  id="confirm-password"
                  type="password"
                  minLength={8}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? "Updating…" : "Update password"}
              </Button>
            </form>
          ) : needsSetup ? (
            <>
              <p className="mb-4 flex gap-2 rounded-md bg-accent p-3 text-sm text-accent-foreground">
                <ShieldCheck className="mt-0.5 size-4 shrink-0" />
                No administrator accounts exist yet. Create the two admin accounts once — after
                that, this screen only ever offers sign in.
              </p>
              <form onSubmit={handleSetup} className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="bootstrapSecret">One-time setup secret</Label>
                  <Input
                    id="bootstrapSecret"
                    type="password"
                    autoComplete="off"
                    required
                    value={setupState.bootstrapSecret}
                    onChange={(e) =>
                      setSetupState((s) => ({ ...s, bootstrapSecret: e.target.value }))
                    }
                  />
                  <p className="text-xs text-muted-foreground">
                    This secret must be configured by the system administrator.
                  </p>
                </div>
                {[1, 2].map((n) => (
                  <div key={n} className="space-y-3 rounded-md border border-border p-3">
                    <p className="text-sm font-medium">Admin account {n}</p>
                    <div className="space-y-2">
                      <Label htmlFor={`name${n}`}>Name</Label>
                      <Input
                        id={`name${n}`}
                        value={n === 1 ? setupState.name1 : setupState.name2}
                        onChange={(e) =>
                          setSetupState((s) => ({
                            ...s,
                            [n === 1 ? "name1" : "name2"]: e.target.value,
                          }))
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`setupStaffCode${n}`}>Unique staff code</Label>
                      <Input
                        id={`setupStaffCode${n}`}
                        required
                        minLength={2}
                        maxLength={12}
                        autoCapitalize="characters"
                        value={n === 1 ? setupState.staffCode1 : setupState.staffCode2}
                        onChange={(e) =>
                          setSetupState((s) => ({
                            ...s,
                            [n === 1 ? "staffCode1" : "staffCode2"]:
                              e.target.value.toUpperCase(),
                          }))
                        }
                      />
                      <p className="text-xs text-muted-foreground">
                        Use a unique 2-12 character company-only code, such as WW.
                      </p>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`setupEmail${n}`}>Email</Label>
                      <Input
                        id={`setupEmail${n}`}
                        type="email"
                        required
                        value={n === 1 ? setupState.email1 : setupState.email2}
                        onChange={(e) =>
                          setSetupState((s) => ({
                            ...s,
                            [n === 1 ? "email1" : "email2"]: e.target.value,
                          }))
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`setupPassword${n}`}>Password (min. 8 characters)</Label>
                      <Input
                        id={`setupPassword${n}`}
                        type="password"
                        required
                        minLength={8}
                        value={n === 1 ? setupState.password1 : setupState.password2}
                        onChange={(e) =>
                          setSetupState((s) => ({
                            ...s,
                            [n === 1 ? "password1" : "password2"]: e.target.value,
                          }))
                        }
                      />
                    </div>
                  </div>
                ))}
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? "Creating…" : "Create both admin accounts"}
                </Button>
              </form>
            </>
          ) : forgotPassword ? (
            <form onSubmit={handleForgotPassword} className="space-y-4">
              <div>
                <h2 className="text-base font-semibold">Reset password</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  We’ll email a secure reset link to the account address.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="reset-email">Email</Label>
                <Input
                  id="reset-email"
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? "Sending…" : "Send reset link"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                onClick={() => setForgotPassword(false)}
              >
                Back to sign in
              </Button>
            </form>
          ) : (
            <form onSubmit={handleSignIn} className="space-y-4">
              <div>
                <h2 className="text-base font-semibold">Sign in</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Authorized Admin and Staff accounts only. There is no public sign up.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="username"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                />
              </div>
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? "Signing in…" : "Sign in"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                onClick={() => setForgotPassword(true)}
              >
                Forgot password?
              </Button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
