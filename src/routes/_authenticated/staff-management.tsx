import { createFileRoute, redirect } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Mail, Save } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { formatDate } from "@/lib/inventory";
import {
  createAccount,
  listAccounts,
  updateAccountRole,
  updateAccountStaffCode,
  updateAccountStatus,
} from "@/lib/inventory.functions";
import { sendPasswordResetEmail } from "@/lib/password-reset";

export const Route = createFileRoute("/_authenticated/staff-management")({
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
    const { data: isAdmin } = await supabase.rpc("has_role", {
      _user_id: data.user.id,
      _role: "admin",
    });
    if (!isAdmin) throw redirect({ to: "/dashboard" });
  },
  component: StaffManagementPage,
});

function StaffManagementPage() {
  const qc = useQueryClient();
  const runCreateAccount = useServerFn(createAccount);
  const runUpdateRole = useServerFn(updateAccountRole);
  const runUpdateStaffCode = useServerFn(updateAccountStaffCode);
  const runUpdateStatus = useServerFn(updateAccountStatus);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [accountDialogOpen, setAccountDialogOpen] = useState(false);
  const [staffCodeDrafts, setStaffCodeDrafts] = useState<Record<string, string>>({});
  const [accountForm, setAccountForm] = useState({
    email: "",
    password: "",
    fullName: "",
    staffCode: "",
    role: "staff" as "admin" | "staff",
  });

  const accounts = useQuery({
    queryKey: ["accounts"],
    queryFn: () => listAccounts({}),
  });

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setCurrentUserId(data.user?.id ?? null));
  }, []);

  const createAccountMutation = useMutation({
    mutationFn: () =>
      runCreateAccount({
        data: {
          email: accountForm.email,
          password: accountForm.password,
          fullName: accountForm.fullName || undefined,
          staffCode: accountForm.staffCode,
          role: accountForm.role,
        },
      }),
    onSuccess: () => {
      toast.success("Account created");
      setAccountDialogOpen(false);
      setAccountForm({ email: "", password: "", fullName: "", staffCode: "", role: "staff" });
      qc.invalidateQueries({ queryKey: ["accounts"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const roleMutation = useMutation({
    mutationFn: (input: { userId: string; role: "admin" | "staff" }) =>
      runUpdateRole({ data: input }),
    onSuccess: () => {
      toast.success("Role updated");
      qc.invalidateQueries({ queryKey: ["accounts"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const staffCodeMutation = useMutation({
    mutationFn: (input: { userId: string; staffCode: string }) =>
      runUpdateStaffCode({ data: input }),
    onSuccess: (_, input) => {
      toast.success("Staff code updated");
      setStaffCodeDrafts((current) => {
        const next = { ...current };
        delete next[input.userId];
        return next;
      });
      qc.invalidateQueries({ queryKey: ["accounts"] });
      qc.invalidateQueries({ queryKey: ["current-staff-code"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const statusMutation = useMutation({
    mutationFn: (input: { userId: string; status: "active" | "disabled" }) =>
      runUpdateStatus({ data: input }),
    onSuccess: (_, input) => {
      toast.success(input.status === "disabled" ? "Account suspended" : "Account activated");
      qc.invalidateQueries({ queryKey: ["accounts"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const rows = accounts.data ?? [];
  const activeAdminCount = rows.filter(
    (account) => account.role === "admin" && account.account_status === "active",
  ).length;

  return (
    <>
      <PageHeader
        title="Staff Management"
        description="Manage account roles and account access."
        actions={<Button onClick={() => setAccountDialogOpen(true)}>Add account</Button>}
      />
      <Dialog open={accountDialogOpen} onOpenChange={setAccountDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add staff account</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="account-full-name">Full name</Label>
              <Input
                id="account-full-name"
                value={accountForm.fullName}
                onChange={(event) =>
                  setAccountForm({ ...accountForm, fullName: event.target.value })
                }
                autoComplete="name"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="account-staff-code">Staff code</Label>
              <Input
                id="account-staff-code"
                value={accountForm.staffCode}
                onChange={(event) =>
                  setAccountForm({ ...accountForm, staffCode: event.target.value.toUpperCase() })
                }
                placeholder="WW"
                maxLength={12}
                autoCapitalize="characters"
                required
              />
              <p className="text-xs text-muted-foreground">
                Unique company identifier (2–12 letters, numbers, hyphens, or underscores).
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="account-email">Email</Label>
              <Input
                id="account-email"
                type="email"
                required
                value={accountForm.email}
                onChange={(event) => setAccountForm({ ...accountForm, email: event.target.value })}
                autoComplete="username"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="account-password">Password</Label>
              <Input
                id="account-password"
                type="password"
                required
                minLength={8}
                value={accountForm.password}
                onChange={(event) =>
                  setAccountForm({ ...accountForm, password: event.target.value })
                }
                autoComplete="new-password"
              />
              <p className="text-xs text-muted-foreground">
                Minimum 8 characters. Share these credentials securely with the user.
              </p>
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
                !accountForm.staffCode.trim() ||
                accountForm.password.length < 8
              }
            >
              {createAccountMutation.isPending ? "Creating…" : "Create account"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <div className="panel overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Email</TableHead>
              <TableHead>Full Name</TableHead>
              <TableHead>Staff Code</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Join Date</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((account) => {
              const soleActiveAdmin =
                account.role === "admin" &&
                account.account_status === "active" &&
                activeAdminCount <= 1;
              const isCurrentUser = account.id === currentUserId;
              const suspended = account.account_status === "disabled";

              return (
                <TableRow key={account.id}>
                  <TableCell>{account.email}</TableCell>
                  <TableCell className="font-medium">{account.full_name || "—"}</TableCell>
                  <TableCell>
                    <div className="flex min-w-40 items-center gap-2">
                      <Input
                        aria-label={`Staff code for ${account.full_name || account.email}`}
                        className="h-8 w-24 font-mono uppercase"
                        value={staffCodeDrafts[account.id] ?? account.staff_code ?? ""}
                        onChange={(event) =>
                          setStaffCodeDrafts((current) => ({
                            ...current,
                            [account.id]: event.target.value.toUpperCase(),
                          }))
                        }
                        maxLength={12}
                      />
                      <Button
                        size="icon"
                        variant="outline"
                        className="size-8 shrink-0"
                        aria-label={`Save staff code for ${account.full_name || account.email}`}
                        title="Save staff code"
                        disabled={
                          staffCodeMutation.isPending ||
                          !(staffCodeDrafts[account.id] ?? account.staff_code ?? "").trim() ||
                          (staffCodeDrafts[account.id] ?? account.staff_code ?? "") ===
                            (account.staff_code ?? "")
                        }
                        onClick={() =>
                          staffCodeMutation.mutate({
                            userId: account.id,
                            staffCode: staffCodeDrafts[account.id] ?? account.staff_code ?? "",
                          })
                        }
                      >
                        <Save className="size-4" />
                      </Button>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant={account.role === "admin" ? "default" : "secondary"}>
                      {account.role === "admin" ? "Admin" : "Staff"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={suspended ? "destructive" : "secondary"}>
                      {suspended ? "Suspended" : "Active"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDate(account.created_at)}
                  </TableCell>
                  <TableCell className="text-right">
                    {isCurrentUser ? (
                      <span className="text-xs text-muted-foreground">Current account</span>
                    ) : (
                      <div className="flex justify-end gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            try {
                              await sendPasswordResetEmail(account.email);
                              toast.success(
                                "Password reset email sent if the address is registered",
                              );
                            } catch (error) {
                              toast.error(
                                error instanceof Error
                                  ? error.message
                                  : "Could not send reset email",
                              );
                            }
                          }}
                        >
                          <Mail className="size-4" /> Reset password
                        </Button>
                        <Select
                          value={account.role}
                          disabled={soleActiveAdmin}
                          onValueChange={(role: "admin" | "staff") =>
                            roleMutation.mutate({ userId: account.id, role })
                          }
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
                          disabled={soleActiveAdmin}
                          onClick={() =>
                            statusMutation.mutate({
                              userId: account.id,
                              status: suspended ? "active" : "disabled",
                            })
                          }
                        >
                          {suspended ? "Activate" : "Suspend"}
                        </Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
