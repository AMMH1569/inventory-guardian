import { createFileRoute, redirect } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import {
  CheckCircle2,
  Download,
  DatabaseBackup,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import {
  createBackup,
  downloadBackupArchive,
  restoreBackup,
  verifyBackup,
} from "@/lib/inventory.functions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { downloadBlob, formatDateTime } from "@/lib/inventory";
import { normalizeBackupSettings, useSharedSettings } from "@/lib/shared-settings";

export const Route = createFileRoute("/_authenticated/backups")({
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
      { title: "Backups & Recovery — Air Cargo and Liquor Distribution" },
      {
        name: "description",
        content: "Create and download protected backups, review backup history and restore data.",
      },
      { property: "og:title", content: "Backups & Recovery — Air Cargo and Liquor Distribution" },
      { property: "og:description", content: "Protected backups and recovery points." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: BackupsPage,
});

type BackupRow = {
  id: string;
  backup_type: string;
  status: string;
  total_records: number;
  size_bytes: number;
  created_at: string;
  created_by_email: string | null;
  snapshot_retained: boolean;
  error_message: string | null;
};

function BackupsPage() {
  const qc = useQueryClient();
  const sharedSettings = useSharedSettings();
  const backupSettings = normalizeBackupSettings(sharedSettings.data?.["backup"]);
  const runCreate = useServerFn(createBackup);
  const runDownload = useServerFn(downloadBackupArchive);
  const runRestore = useServerFn(restoreBackup);
  const runVerify = useServerFn(verifyBackup);

  const [restoreTarget, setRestoreTarget] = useState<BackupRow | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [preview, setPreview] = useState<Record<
    string,
    { in_backup: number; currently: number; restored?: number }
  > | null>(null);

  const backups = useQuery({
    queryKey: ["backups"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("backups")
        .select(
          "id, backup_type, status, total_records, size_bytes, created_at, created_by_email, error_message, snapshot",
        )
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []).map((b) => ({
        id: b.id,
        backup_type: b.backup_type,
        status: b.status,
        total_records: b.total_records,
        size_bytes: b.size_bytes,
        created_at: b.created_at,
        created_by_email: b.created_by_email,
        error_message: b.error_message,
        snapshot_retained: b.snapshot !== null,
      })) as BackupRow[];
    },
  });

  const restoreEvents = useQuery({
    queryKey: ["restore-events"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("restore_events")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(25);
      if (error) throw error;
      return data;
    },
  });

  const create = useMutation({
    mutationFn: async () => runCreate({ data: { backupType: "manual" } }),
    onSuccess: () => {
      toast.success("Backup created and stored safely");
      qc.invalidateQueries({ queryKey: ["backups"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const download = useMutation({
    mutationFn: async (id: string) => runDownload({ data: { backupId: id } }),
    onSuccess: (res) => {
      const bytes = Uint8Array.from(atob(res.base64), (c) => c.charCodeAt(0));
      downloadBlob(bytes, res.filename, "application/zip");
      toast.success("Backup downloaded");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const verify = useMutation({
    mutationFn: async (id: string) => runVerify({ data: { backupId: id } }),
    onSuccess: (res) =>
      res.valid
        ? toast.success("Backup verified — all tables present")
        : toast.error(`Backup problem: ${res.issues?.join(", ") ?? res.reason}`),
    onError: (e: Error) => toast.error(e.message),
  });

  const restore = useMutation({
    mutationFn: async ({ id, mode }: { id: string; mode: "staging" | "full" }) =>
      runRestore({
        data: { backupId: id, mode, ...(mode === "full" ? { confirm: "RESTORE" } : {}) },
      }),
    onSuccess: (res) => {
      setPreview(res.summary);
      if (res.mode === "full") {
        toast.success("Restore applied. A pre-restore backup was taken first.");
        setRestoreTarget(null);
        setConfirmText("");
        qc.invalidateQueries();
      } else {
        toast.success("Preview ready — nothing has been changed yet");
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const latest = (backups.data ?? []).find((b) => b.status === "success");

  return (
    <>
      <PageHeader
        title="Backups & Recovery"
        description="Backups are stored separately from your live data and cannot be edited or erased from the app."
        actions={
          <>
            <Button size="sm" onClick={() => create.mutate()} disabled={create.isPending}>
              <DatabaseBackup className="size-4" />
              {create.isPending ? "Creating…" : "Create backup now"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!latest || download.isPending}
              onClick={() => latest && download.mutate(latest.id)}
            >
              <Download className="size-4" /> Download latest
            </Button>
          </>
        }
      />
      {sharedSettings.isError ? (
        <p
          role="alert"
          className="mb-4 rounded-md border border-destructive/40 p-3 text-sm text-destructive"
        >
          Could not load backup schedule settings: {sharedSettings.error.message}
        </p>
      ) : null}

      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <div className="panel p-4">
          <p className="text-sm text-muted-foreground">Last successful backup</p>
          {latest ? (
            <>
              <p className="mt-1 flex items-center gap-2 font-medium text-success">
                <CheckCircle2 className="size-4" /> {formatDateTime(latest.created_at)}
              </p>
              <p className="text-sm text-muted-foreground">
                {latest.total_records} records · {latest.backup_type}
              </p>
            </>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">No successful backup yet.</p>
          )}
        </div>
        <div className="panel p-4">
          <p className="text-sm text-muted-foreground">Recovery points kept</p>
          <p className="mt-1 text-2xl font-semibold">
            {(backups.data ?? []).filter((b) => b.snapshot_retained).length}
          </p>
        </div>
        <div className="panel p-4">
          <p className="text-sm text-muted-foreground">Automatic backups</p>
          <p className="mt-1 flex items-center gap-2 font-medium">
            <ShieldCheck className="size-4 text-primary" />
            {backupSettings.auto_enabled
              ? `Daily at ${backupSettings.schedule_time} (${backupSettings.timezone})`
              : "Disabled"}
          </p>
          <p className="text-sm text-muted-foreground">
            {backupSettings.auto_enabled
              ? "Failures are recorded in the list below."
              : "Enable automatic backups in Settings to resume scheduled recovery points."}
          </p>
        </div>
      </div>

      <div className="panel overflow-x-auto">
        <h2 className="p-4 text-sm font-semibold">Backup history</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Created by</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Records</TableHead>
              <TableHead className="text-right">Size</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(backups.data ?? []).map((b) => (
              <TableRow key={b.id}>
                <TableCell>{formatDateTime(b.created_at)}</TableCell>
                <TableCell className="text-muted-foreground">{b.created_by_email ?? "—"}</TableCell>
                <TableCell>
                  <Badge variant="secondary">{b.backup_type}</Badge>
                </TableCell>
                <TableCell>
                  {b.status === "success" ? (
                    <Badge>Success</Badge>
                  ) : (
                    <Badge variant="destructive" title={b.error_message ?? ""}>
                      <XCircle className="size-3" /> Failed
                    </Badge>
                  )}
                </TableCell>
                <TableCell className="text-right">{b.total_records}</TableCell>
                <TableCell className="text-right text-muted-foreground">
                  {b.size_bytes ? `${Math.round(b.size_bytes / 1024)} KB` : "—"}
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!b.snapshot_retained}
                      onClick={() => download.mutate(b.id)}
                    >
                      <Download className="size-4" />
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!b.snapshot_retained}
                      onClick={() => verify.mutate(b.id)}
                    >
                      Verify
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!b.snapshot_retained}
                      onClick={() => {
                        setRestoreTarget(b);
                        setPreview(null);
                        setConfirmText("");
                      }}
                    >
                      <RotateCcw className="size-4" /> Restore
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {(backups.data ?? []).length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                  No backups yet — create your first one above.
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>

      <div className="panel mt-4 overflow-x-auto">
        <h2 className="p-4 text-sm font-semibold">Restore history</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Performed by</TableHead>
              <TableHead>Mode</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(restoreEvents.data ?? []).map((r) => (
              <TableRow key={r.id}>
                <TableCell>{formatDateTime(r.created_at)}</TableCell>
                <TableCell className="text-muted-foreground">
                  {r.performed_by_email ?? "—"}
                </TableCell>
                <TableCell>{r.mode === "full" ? "Applied" : "Preview only"}</TableCell>
                <TableCell>{r.status}</TableCell>
              </TableRow>
            ))}
            {(restoreEvents.data ?? []).length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="py-6 text-center text-muted-foreground">
                  No restores have been performed.
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!restoreTarget} onOpenChange={(o) => !o && setRestoreTarget(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Restore from backup</DialogTitle>
            <DialogDescription>
              Restoring puts the records from{" "}
              {restoreTarget ? formatDateTime(restoreTarget.created_at) : ""} back into the live
              data. Nothing you have today is deleted, and a fresh pre-restore backup is taken
              first, so this step is always reversible.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <Button
              variant="outline"
              className="w-full"
              disabled={restore.isPending}
              onClick={() =>
                restoreTarget && restore.mutate({ id: restoreTarget.id, mode: "staging" })
              }
            >
              Step 1 — Preview what would change
            </Button>

            {preview ? (
              <div className="rounded-md border border-border p-3 text-sm">
                {Object.entries(preview).map(([table, v]) => (
                  <div key={table} className="flex justify-between py-0.5">
                    <span className="capitalize text-muted-foreground">
                      {table.replace("_", " ")}
                    </span>
                    <span>
                      {v.currently} now → {v.in_backup} in backup
                    </span>
                  </div>
                ))}
              </div>
            ) : null}

            <div className="space-y-2">
              <Label>Step 2 — Type RESTORE to confirm</Label>
              <Input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setRestoreTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={confirmText !== "RESTORE" || restore.isPending}
              onClick={() =>
                restoreTarget && restore.mutate({ id: restoreTarget.id, mode: "full" })
              }
            >
              {restore.isPending ? "Restoring…" : "Apply restore"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
