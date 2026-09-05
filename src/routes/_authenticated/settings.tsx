import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CURRENCIES, formatDate, logAudit } from "@/lib/inventory";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: "Settings — Inventory Management System" },
      { name: "description", content: "Company details, backup retention and administrator accounts." },
      { property: "og:title", content: "Settings — Inventory Management System" },
      { property: "og:description", content: "Company details and backup retention settings." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const qc = useQueryClient();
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

  const admins = useQuery({
    queryKey: ["admins"],
    queryFn: async () => {
      const [profiles, roles] = await Promise.all([
        supabase.from("profiles").select("*").order("created_at"),
        supabase.from("user_roles").select("user_id, role"),
      ]);
      if (profiles.error) throw profiles.error;
      return (profiles.data ?? []).map((p) => ({
        ...p,
        role: (roles.data ?? []).find((r) => r.user_id === p.id)?.role ?? "—",
      }));
    },
  });

  useEffect(() => {
    const c = settings.data?.find((s) => s.key === "company")?.value as
      | { name?: string; base_currency?: string }
      | undefined;
    const b = settings.data?.find((s) => s.key === "backup")?.value as
      | { auto_enabled?: boolean; retention_count?: number }
      | undefined;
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

  return (
    <>
      <PageHeader title="Settings" description="Company details, backup policy and admin accounts." />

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
        <h2 className="p-4 text-sm font-semibold">Administrator accounts</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Added</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(admins.data ?? []).map((a) => (
              <TableRow key={a.id}>
                <TableCell className="font-medium">{a.full_name || "—"}</TableCell>
                <TableCell>{a.email}</TableCell>
                <TableCell>
                  <Badge>{a.role}</Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">{formatDate(a.created_at)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="p-4 text-sm text-muted-foreground">
          Both administrators work on the same live business data. Every change is recorded in the
          history with the account that made it, and backups stay protected even if a record is
          archived or deleted.
        </p>
      </div>
    </>
  );
}
