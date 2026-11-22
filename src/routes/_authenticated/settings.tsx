import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { redirect } from "@tanstack/react-router";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CURRENCIES, formatDate, logAudit } from "@/lib/inventory";
import {
  createAccount,
  listAccounts,
  updateAccountRole,
  updateAccountStatus,
} from "@/lib/inventory.functions";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/settings")({
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
    const { data: roleRows } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", data.user.id)
      .eq("role", "admin")
      .limit(1);
    if (!roleRows?.length) throw redirect({ to: "/dashboard" });
  },
  head: () => ({
    meta: [
      { title: "Settings — Inventory Management System" },
      {
        name: "description",
        content: "Company details, backup retention and administrator accounts.",
      },
      { property: "og:title", content: "Settings — Inventory Management System" },
      { property: "og:description", content: "Company details and backup retention settings." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const qc = useQueryClient();
  const runCreateAccount = useServerFn(createAccount);
  const runUpdateRole = useServerFn(updateAccountRole);
  const runUpdateStatus = useServerFn(updateAccountStatus);
  const [accountDialogOpen, setAccountDialogOpen] = useState(false);
  const [accountForm, setAccountForm] = useState({
    email: "",
    password: "",
    fullName: "",
    role: "staff" as "admin" | "staff",
  });
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [company, setCompany] = useState({ name: "", base_currency: "USD" });
  const [backup, setBackup] = useState({ auto_enabled: true, retention_count: 30 });

  const settings = useQuery({
    queryKey: ["settings"],
    queryFn: async () => {
      const { data, error } = await supabase.from("system_settings").select("*");
      if (error) throw error;
      return data;
    },
  });

  const accounts = useQuery({
    queryKey: ["accounts"],
    queryFn: () => listAccounts({}),
  });

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setCurrentUserId(data.user?.id ?? null));
  }, []);

  useEffect(() => {
    const c = settings.data?.find((s) => s.key === "company")?.value as
      { name?: string; base_currency?: string } | undefined;
    const b = settings.data?.find((s) => s.key === "backup")?.value as
      { auto_enabled?: boolean; retention_count?: number } | undefined;
    if (c) setCompany({ name: c.name ?? "", base_currency: c.base_currency ?? "USD" });
    if (b)
      setBackup({
        auto_enabled: b.auto_enabled ?? true,
        retention_count: Number(b.retention_count ?? 30),
      });
  }, [settings.data]);

  const save = useMutation({
    mutationFn: async () => {
      const { data: user } = await supabase.auth.getUser();
      const rows = [
        { key: "company", value: company as never, updated_by: user.user?.id ?? null },
        { key: "backup", value: backup as never, updated_by: user.user?.id ?? null },
      ];
      const { error } = await supabase.from("system_settings").upsert(rows, { onConflict: "key" });
      if (error) throw error;
      await logAudit("SETTINGS_UPDATED", "system_settings", null, { company, backup });
    },
    onSuccess: () => {
      toast.success("Settings saved");
      qc.invalidateQueries({ queryKey: ["settings"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const createAccountMutation = useMutation({
    mutationFn: () =>
      runCreateAccount({
        data: {
          email: accountForm.email,
          password: accountForm.password,
          fullName: accountForm.fullName || undefined,
          role: accountForm.role,
        },
      }),
    onSuccess: () => {
      toast.success("Account created");
      setAccountDialogOpen(false);
      setAccountForm({ email: "", password: "", fullName: "", role: "staff" });
      qc.invalidateQueries({ queryKey: ["accounts"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <>
      <PageHeader
        title="Settings"
        description="Company details, backup policy and admin accounts."
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="panel space-y-4 p-5">
          <h2 className="text-sm font-semibold">Company</h2>
          <div className="space-y-2">
            <Label>Business name</Label>
            <Input
              value={company.name}
              onChange={(e) => setCompany({ ...company, name: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label>Base currency</Label>
            <Select
              value={company.base_currency}
              onValueChange={(v) => setCompany({ ...company, base_currency: v })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CURRENCIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="panel space-y-4 p-5">
          <h2 className="text-sm font-semibold">Backup policy</h2>
          <div className="flex items-center justify-between">
            <div>
              <Label>Automatic daily backups</Label>
              <p className="text-xs text-muted-foreground">
                Runs on a schedule and keeps several recovery points.
              </p>
            </div>
            <Switch
              checked={backup.auto_enabled}
              onCheckedChange={(v) => setBackup({ ...backup, auto_enabled: v })}
            />
          </div>
          <div className="space-y-2">
            <Label>Recovery points to keep</Label>
            <Input
              type="number"
              min={1}
              max={365}
              value={backup.retention_count}
              onChange={(e) => setBackup({ ...backup, retention_count: Number(e.target.value) })}
            />
            <p className="text-xs text-muted-foreground">
              Older automatic backups keep their record in the history, but their data copy is
              released once this many newer copies exist.
            </p>
          </div>
        </div>
      </div>

      <div className="mt-4">
        <Button onClick={() => save.mutate()} disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save settings"}
        </Button>
      </div>

      <div className="panel mt-6 overflow-x-auto">
        <div className="flex items-center justify-between p-4">
          <h2 className="text-sm font-semibold">Accounts</h2>
          <Button size="sm" onClick={() => setAccountDialogOpen(true)}>
            Create account
          </Button>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Added</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(accounts.data ?? []).map((a) => (
              <TableRow key={a.id}>
                <TableCell className="font-medium">{a.full_name || "—"}</TableCell>
                <TableCell>{a.email}</TableCell>
                <TableCell>
                  <Badge>{a.role}</Badge>
                </TableCell>
                <TableCell>
                  <Badge variant={a.account_status === "disabled" ? "destructive" : "secondary"}>
                    {a.account_status}
                  </Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">{formatDate(a.created_at)}</TableCell>
                <TableCell className="text-right">
                  {a.id === currentUserId ? (
                    <span className="text-xs text-muted-foreground">Current account</span>
                  ) : (
                    <div className="flex justify-end gap-2">
                      <Select
                        value={a.role}
                        onValueChange={async (role: "admin" | "staff") => {
                          try {
                            await runUpdateRole({ data: { userId: a.id, role } });
                            toast.success("Role updated");
                            qc.invalidateQueries({ queryKey: ["accounts"] });
                          } catch (e) {
                            toast.error(e instanceof Error ? e.message : "Could not update role");
                          }
                        }}
                      >
                        <SelectTrigger className="h-8 w-28">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="admin">Admin</SelectItem>
                          <SelectItem value="staff">Staff</SelectItem>
                        </SelectContent>
                      </Select>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          const nextStatus =
                            a.account_status === "disabled" ? "active" : "disabled";
                          try {
                            await runUpdateStatus({ data: { userId: a.id, status: nextStatus } });
                            toast.success(
                              nextStatus === "disabled" ? "Account disabled" : "Account enabled",
                            );
                            qc.invalidateQueries({ queryKey: ["accounts"] });
                          } catch (e) {
                            toast.error(e instanceof Error ? e.message : "Could not update status");
                          }
                        }}
                      >
                        {a.account_status === "disabled" ? "Enable" : "Disable"}
                      </Button>
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={accountDialogOpen} onOpenChange={setAccountDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create account</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Full name</Label>
              <Input
                value={accountForm.fullName}
                onChange={(e) => setAccountForm({ ...accountForm, fullName: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Email</Label>
              <Input
                type="email"
                value={accountForm.email}
                onChange={(e) => setAccountForm({ ...accountForm, email: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Password</Label>
              <Input
                type="password"
                minLength={8}
                value={accountForm.password}
                onChange={(e) => setAccountForm({ ...accountForm, password: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Role</Label>
              <Select
                value={accountForm.role}
                onValueChange={(role: "admin" | "staff") =>
                  setAccountForm({ ...accountForm, role })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="staff">Staff</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAccountDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => createAccountMutation.mutate()}
              disabled={
                createAccountMutation.isPending ||
                !accountForm.email ||
                accountForm.password.length < 8
              }
            >
              {createAccountMutation.isPending ? "Creating…" : "Create account"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
