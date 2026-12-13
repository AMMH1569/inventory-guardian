import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { Boxes, Eye, EyeOff } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Reset Password — Air Cargo and Liquor Distribution" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResetPasswordPage,
});

type RecoveryStatus = "checking" | "ready" | "invalid";

function ResetPasswordPage() {
  const [recoveryStatus, setRecoveryStatus] = useState<RecoveryStatus>("checking");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let recoveryEventSeen = false;
    const url = new URL(window.location.href);
    const hashParams = new URLSearchParams(url.hash.slice(1));
    const code = url.searchParams.get("code");
    const hasRecoveryMarker =
      hashParams.get("type") === "recovery" ||
      url.searchParams.get("type") === "recovery" ||
      (url.searchParams.get("type") === "recovery" &&
        url.searchParams.get("token_hash") !== null);
    const urlError =
      url.searchParams.get("error_description") ??
      url.searchParams.get("error") ??
      hashParams.get("error_description") ??
      hashParams.get("error");

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" && session) {
        recoveryEventSeen = true;
        if (active) setRecoveryStatus("ready");
      }
    });

    const checkRecoverySession = async () => {
      if (urlError) {
        if (active) setRecoveryStatus("invalid");
        return;
      }

      if (code) {
        const { data: existingSession } = await supabase.auth.getSession();
        if (!active) return;
        if (existingSession.session) {
          setRecoveryStatus("ready");
          return;
        }

        const { data, error: exchangeError } =
          await supabase.auth.exchangeCodeForSession(code);
        if (!active) return;
        if (exchangeError || !data.session) {
          const { data: recoveredSession } = await supabase.auth.getSession();
          if (active && recoveredSession.session) {
            setRecoveryStatus("ready");
            return;
          }
          setRecoveryStatus("invalid");
          return;
        }
        setRecoveryStatus("ready");
        return;
      }

      const { data, error: sessionError } = await supabase.auth.getSession();
      if (!active) return;
      if (sessionError) {
        setRecoveryStatus("invalid");
        return;
      }
      if (data.session && hasRecoveryMarker) {
        setRecoveryStatus("ready");
        return;
      }
      if (!recoveryEventSeen) setRecoveryStatus("invalid");
    };

    void checkRecoverySession();
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (newPassword.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    setLoading(true);
    const { data: userData, error: userError } = await supabase.auth.getUser();
    const email = userData.user?.email;
    if (userError || !email) {
      setError(userError?.message ?? "Could not verify the recovery session");
      setLoading(false);
      return;
    }

    const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
    if (updateError) {
      setError(updateError.message);
      setLoading(false);
      return;
    }

    const { error: claimError } = await supabase.rpc("claim_first_password", {
      _email: email,
      _password: newPassword,
    });
    if (claimError) {
      setError(
        `Password updated, but first-password setup could not be finalized: ${claimError.message}`,
      );
      setLoading(false);
      return;
    }

    const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
    if (signOutError) {
      setError(`Password updated, but sign-out failed: ${signOutError.message}`);
      setLoading(false);
      return;
    }

    window.location.replace("/auth?password=updated");
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-8">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Boxes className="size-6" />
          </span>
          <div>
            <h1 className="text-lg font-semibold">Air Cargo and Liquor Distribution</h1>
            <p className="text-sm text-muted-foreground">Admin &amp; Staff access</p>
          </div>
        </div>

        <section className="panel p-6">
          {recoveryStatus === "checking" ? (
            <p className="text-sm text-muted-foreground">Verifying reset link…</p>
          ) : recoveryStatus === "invalid" ? (
            <div className="space-y-4">
              <p role="alert" className="text-sm text-destructive">
                This reset link is invalid or expired
              </p>
              <Button
                type="button"
                className="w-full"
                onClick={() => window.location.assign("/auth?forgot=1")}
              >
                Back to Forgot password
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <h2 className="text-base font-semibold">Choose a new password</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Use at least 8 characters for your account password.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="reset-new-password">New password</Label>
                <Input
                  id="reset-new-password"
                  type={showPasswords ? "text" : "password"}
                  minLength={8}
                  required
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(event) => {
                    setNewPassword(event.target.value);
                    setError("");
                  }}
                  disabled={loading}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="reset-confirm-password">Confirm password</Label>
                <Input
                  id="reset-confirm-password"
                  type={showPasswords ? "text" : "password"}
                  minLength={8}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(event) => {
                    setConfirmPassword(event.target.value);
                    setError("");
                  }}
                  disabled={loading}
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                aria-label={showPasswords ? "Hide passwords" : "Show passwords"}
                onClick={() => setShowPasswords((visible) => !visible)}
                disabled={loading}
              >
                {showPasswords ? <EyeOff /> : <Eye />}
                {showPasswords ? "Hide passwords" : "Show passwords"}
              </Button>
              {error ? (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              ) : null}
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? "Saving…" : "Save"}
              </Button>
            </form>
          )}
        </section>
      </div>
    </main>
  );
}
