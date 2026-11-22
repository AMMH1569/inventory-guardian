import { createFileRoute, redirect } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  listAccounts,
  updateAccountRole,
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
  const runUpdateRole = useServerFn(updateAccountRole);
  const runUpdateStatus = useServerFn(updateAccountStatus);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  const accounts = useQuery({
    queryKey: ["accounts"],
    queryFn: () => listAccounts({}),
  });

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setCurrentUserId(data.user?.id ?? null));
  }, []);

  const roleMutation = useMutation({
    mutationFn: (input: { userId: string; role: "admin" | "staff" }) =>
      runUpdateRole({ data: input }),
    onSuccess: () => {
      toast.success("Role updated");
      qc.invalidateQueries({ queryKey: ["accounts"] });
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
      />
      <div className="panel overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Email</TableHead>
              <TableHead>Full Name</TableHead>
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
