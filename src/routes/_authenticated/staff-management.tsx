import { createFileRoute, redirect } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { KeyRound, Pencil, Save, Trash2 } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
  deleteAccount,
  listAccounts,
  updateAccountDetails,
  updateAccountRole,
  updateAccountStaffCode,
  updateAccountStatus,
} from "@/lib/inventory.functions";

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
  const runUpdateAccountDetails = useServerFn(updateAccountDetails);
  const runDeleteAccount = useServerFn(deleteAccount);
  const runUpdateRole = useServerFn(updateAccountRole);
  const runUpdateStaffCode = useServerFn(updateAccountStaffCode);
  const runUpdateStatus = useServerFn(updateAccountStatus);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [accountDialogOpen, setAccountDialogOpen] = useState(false);
  const [editAccount, setEditAccount] = useState<{
    id: string;
    email: string;
    fullName: string;
  } | null>(null);
  const [editPassword, setEditPassword] = useState("");
  const [passwordAccount, setPasswordAccount] = useState<{
    id: string;
    email: string;
  } | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [accountToDelete, setAccountToDelete] = useState<{
    id: string;
    email: string;
  } | null>(null);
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

  const detailsMutation = useMutation({
    mutationFn: (input: {
      userId: string;
      email: string;
      password: string;
      fullName: string;
    }) => runUpdateAccountDetails({ data: input }),
    onSuccess: () => {
      toast.success("Account details updated");
      setEditAccount(null);
      setEditPassword("");
      qc.invalidateQueries({ queryKey: ["accounts"] });
      qc.invalidateQueries({ queryKey: ["current-staff-code"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const changePasswordMutation = useMutation({
    mutationFn: async (input: { userId: string; newPassword: string }) => {
      const { error } = await supabase.rpc("admin_set_password", {
        _user_id: input.userId,
        _new_password: input.newPassword,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Password changed");
      setPasswordAccount(null);
      setNewPassword("");
      setConfirmPassword("");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (userId: string) => runDeleteAccount({ data: { userId } }),
    onSuccess: () => {
      toast.success("Account deleted");
      setAccountToDelete(null);
      qc.invalidateQueries({ queryKey: ["accounts"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  function savePassword() {
    if (!passwordAccount) return;
    if (newPassword.length < 8) {
      toast.error("Password must be at least 8 characters");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("Passwords do not match");
      return;
    }
    changePasswordMutation.mutate({
      userId: passwordAccount.id,
      newPassword,
    });
  }

  function closePasswordDialog() {
    setPasswordAccount(null);
    setNewPassword("");
    setConfirmPassword("");
  }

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
      <Dialog
        open={editAccount !== null}
        onOpenChange={(open) => {
          if (!open) {
            setEditAccount(null);
            setEditPassword("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit account</DialogTitle>
          </DialogHeader>
          {editAccount ? (
            <div className="grid gap-4 py-2">
              <div className="space-y-2">
                <Label htmlFor="edit-account-name">Full name</Label>
                <Input
                  id="edit-account-name"
                  value={editAccount.fullName}
                  onChange={(event) =>
                    setEditAccount({ ...editAccount, fullName: event.target.value })
                  }
                  autoComplete="name"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-account-email">Email</Label>
                <Input
                  id="edit-account-email"
                  type="email"
                  required
                  value={editAccount.email}
                  onChange={(event) =>
                    setEditAccount({ ...editAccount, email: event.target.value })
                  }
                  autoComplete="username"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-account-password">New password</Label>
                <Input
                  id="edit-account-password"
                  type="password"
                  minLength={8}
                  value={editPassword}
                  onChange={(event) => setEditPassword(event.target.value)}
                  placeholder="Leave blank to keep the current password"
                  autoComplete="new-password"
                />
                <p className="text-xs text-muted-foreground">
                  Enter at least 8 characters only if you want to change the password.
                </p>
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setEditAccount(null);
                setEditPassword("");
              }}
            >
              Cancel
            </Button>
            <Button
              disabled={
                detailsMutation.isPending ||
                !editAccount?.email ||
                (editPassword !== "" && editPassword.length < 8)
              }
              onClick={() => {
                if (!editAccount) return;
                detailsMutation.mutate({
                  userId: editAccount.id,
                  email: editAccount.email,
                  password: editPassword,
                  fullName: editAccount.fullName,
                });
              }}
            >
              {detailsMutation.isPending ? "Saving…" : "Save changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={passwordAccount !== null}
        onOpenChange={(open) => {
          if (!open) closePasswordDialog();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change password</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="staff-new-password">New password</Label>
              <Input
                id="staff-new-password"
                type="password"
                minLength={8}
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="staff-confirm-password">Confirm password</Label>
              <Input
                id="staff-confirm-password"
                type="password"
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={closePasswordDialog}
              disabled={changePasswordMutation.isPending}
            >
              Cancel
            </Button>
            <Button onClick={savePassword} disabled={changePasswordMutation.isPending}>
              {changePasswordMutation.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={accountToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setAccountToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete account?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes {accountToDelete?.email ?? "this account"} and removes its
              login access. Stock records and other history are preserved with their recorded staff
              codes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (accountToDelete) deleteMutation.mutate(accountToDelete.id);
              }}
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete account"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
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
                    <div className="flex justify-end gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setEditAccount({
                            id: account.id,
                            email: account.email,
                            fullName: account.full_name || "",
                          })
                        }
                      >
                        <Pencil className="size-4" /> Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setNewPassword("");
                          setConfirmPassword("");
                          setPasswordAccount({ id: account.id, email: account.email });
                        }}
                      >
                        <KeyRound className="size-4" /> Change password
                      </Button>
                      {!isCurrentUser ? (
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
                      ) : null}
                      {!isCurrentUser ? (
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
                      ) : null}
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-destructive hover:text-destructive"
                        disabled={isCurrentUser || soleActiveAdmin || deleteMutation.isPending}
                        title={
                          isCurrentUser
                            ? "You cannot delete your current account"
                            : soleActiveAdmin
                              ? "Cannot delete the sole active Admin"
                              : "Delete account"
                        }
                        onClick={() =>
                          setAccountToDelete({
                            id: account.id,
                            email: account.email,
                          })
                        }
                      >
                        <Trash2 className="size-4" /> Delete
                      </Button>
                    </div>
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
