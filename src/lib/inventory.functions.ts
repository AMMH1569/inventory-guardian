import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const BACKUP_TABLES = [
  "profiles",
  "categories",
  "brands",
  "shops",
  "products",
  "stock_movements",
  "invoice_deductions",
  "audit_logs",
  "system_settings",
] as const;

export const APP_VERSION = "1.0.0";

type AnyRow = Record<string, unknown>;

// Snapshots are dynamic JSON blobs and tables are addressed by name, so a
// loosely-typed handle is used for those specific calls.
/* eslint-disable @typescript-eslint/no-explicit-any */
type LooseDb = { from: (table: string) => any };
const asJson = (value: unknown) => JSON.parse(JSON.stringify(value)) as any;
/* eslint-enable @typescript-eslint/no-explicit-any */


// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function requireAdmin(context: { supabase: any; userId: string }) {
  const { data, error } = await context.supabase
    .from("user_roles").select("user_id")
    .eq("user_id", context.userId).eq("role", "admin").maybeSingle();
  if (error || !data) throw new Error("Unauthorized: Administrator access required");
}

async function collectSnapshot(admin: {
  from: (t: string) => {
    select: (c: string) => Promise<{ data: AnyRow[] | null; error: { message: string } | null }>;
  };
}) {
  const tables: Record<string, AnyRow[]> = {};
  const counts: Record<string, number> = {};
  for (const table of BACKUP_TABLES) {
    const { data, error } = await admin.from(table).select("*");
    if (error) throw new Error(`Failed reading ${table}: ${error.message}`);
    tables[table] = data ?? [];
    counts[table] = (data ?? []).length;
  }
  return { tables, counts };
}

/** Reports whether admin accounts already exist (no data exposed). */
export const adminsExist = createServerFn({ method: "GET" }).handler(async () => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { count, error } = await supabaseAdmin
    .from("profiles")
    .select("id", { count: "exact", head: true });
  if (error) throw new Error(error.message);
  return { exists: (count ?? 0) > 0 };
});

/** Creates the two admin accounts. Only allowed while no accounts exist yet. */
export const setupAdmins = createServerFn({ method: "POST" })
  .inputValidator(
    (input: {
      accounts: { email: string; password: string; fullName: string }[];
    }) => {
      if (!Array.isArray(input?.accounts) || input.accounts.length !== 2) {
        throw new Error("Exactly two admin accounts are required");
      }
      for (const a of input.accounts) {
        if (!a.email?.includes("@")) throw new Error("A valid email is required");
        if (!a.password || a.password.length < 8)
          throw new Error("Passwords must be at least 8 characters");
      }
      return input;
    },
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { count, error: countError } = await supabaseAdmin
      .from("profiles")
      .select("id", { count: "exact", head: true });
    if (countError) throw new Error(countError.message);
    const { data: users, error: usersError } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1 });
    if (usersError) throw new Error("Unable to verify setup state");
    if ((count ?? 0) > 0 || (users?.users?.length ?? 0) > 0) {
      throw new Error("Admin accounts already exist. Sign in instead.");
    }
    for (const account of data.accounts) {
      const { error } = await supabaseAdmin.auth.admin.createUser({
        email: account.email,
        password: account.password,
        email_confirm: true,
        user_metadata: { full_name: account.fullName || account.email },
      });
      if (error) throw new Error(error.message);
    }
    return { ok: true };
  });

/** Creates a protected, immutable backup snapshot of the whole business dataset. */
export const createBackup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { backupType?: "manual" | "automatic" | "pre-restore" }) => input ?? {})
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const backupType = data.backupType ?? "manual";
    const email = (context.claims as { email?: string } | null)?.email ?? null;

    try {
      const { tables, counts } = await collectSnapshot(supabaseAdmin as never);
      const snapshot = {
        version: APP_VERSION,
        created_at: new Date().toISOString(),
        system: { app: "Inventory Management System", schema_version: 1 },
        counts,
        tables,
      };
      const size = JSON.stringify(snapshot).length;
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      const { data: row, error } = await supabaseAdmin
        .from("backups")
        .insert({
          backup_type: backupType,
          status: "success",
          version: APP_VERSION,
          record_counts: counts,
          total_records: total,
          snapshot: asJson(snapshot),
          size_bytes: size,
          created_by: context.userId,
          created_by_email: email,
        })
        .select("id, created_at, total_records, record_counts, size_bytes, backup_type, status")
        .single();
      if (error) throw new Error(error.message);

      await supabaseAdmin.from("audit_logs").insert({
        actor_id: context.userId,
        actor_email: email,
        action: "BACKUP_CREATED",
        entity: "backups",
        entity_id: row.id,
        details: { backup_type: backupType, total_records: total },
      });
      return row;
    } catch (e) {
      const message = e instanceof Error ? e.message : "Unknown backup error";
      await supabaseAdmin.from("backups").insert({
        backup_type: backupType,
        status: "failed",
        version: APP_VERSION,
        error_message: message,
        created_by: context.userId,
        created_by_email: email,
      });
      throw new Error(message);
    }
  });

function toCsv(rows: AnyRow[]): string {
  if (rows.length === 0) return "";
  const headers = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  const escape = (v: unknown) => {
    if (v === null || v === undefined) return "";
    let s = typeof v === "object" ? JSON.stringify(v) : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [
    headers.join(","),
    ...rows.map((r) => headers.map((h) => escape(r[h])).join(",")),
  ].join("\n");
}

/** Builds a downloadable ZIP (JSON snapshot + CSV per table + metadata). */
export const downloadBackupArchive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { backupId: string }) => {
    if (!input?.backupId) throw new Error("backupId is required");
    return input;
  })
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: backup, error } = await supabaseAdmin
      .from("backups")
      .select("*")
      .eq("id", data.backupId)
      .single();
    if (error) throw new Error(error.message);
    if (!backup.snapshot) throw new Error("This backup's data is no longer retained.");

    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    const snapshot = backup.snapshot as {
      tables: Record<string, AnyRow[]>;
      counts: Record<string, number>;
    };
    zip.file("snapshot.json", JSON.stringify(snapshot, null, 2));
    const csvFolder = zip.folder("csv")!;
    for (const [table, rows] of Object.entries(snapshot.tables)) {
      csvFolder.file(`${table}.csv`, toCsv(rows));
    }
    zip.file(
      "metadata.json",
      JSON.stringify(
        {
          backup_id: backup.id,
          backup_type: backup.backup_type,
          status: backup.status,
          created_at: backup.created_at,
          created_by: backup.created_by_email,
          version: backup.version,
          app: "Inventory Management System",
          record_counts: snapshot.counts,
          total_records: backup.total_records,
        },
        null,
        2,
      ),
    );
    const base64 = await zip.generateAsync({ type: "base64" });

    await supabaseAdmin.from("audit_logs").insert({
      actor_id: context.userId,
      actor_email: (context.claims as { email?: string } | null)?.email ?? null,
      action: "BACKUP_DOWNLOADED",
      entity: "backups",
      entity_id: backup.id,
      details: {},
    });

    return {
      base64,
      filename: `inventory-backup-${new Date(backup.created_at as string)
        .toISOString()
        .slice(0, 19)
        .replace(/[:T]/g, "-")}.zip`,
    };
  });

/** Verifies a backup is readable and complete. */
export const verifyBackup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { backupId: string }) => input)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: backup, error } = await supabaseAdmin
      .from("backups")
      .select("id, snapshot, record_counts, status")
      .eq("id", data.backupId)
      .single();
    if (error) throw new Error(error.message);
    const snapshot = backup.snapshot as { tables?: Record<string, AnyRow[]> } | null;
    if (!snapshot?.tables) return { valid: false, reason: "No retained data in this backup" };
    const issues: string[] = [];
    for (const table of BACKUP_TABLES) {
      if (!Array.isArray(snapshot.tables[table])) issues.push(`Missing table: ${table}`);
    }
    return { valid: issues.length === 0, issues };
  });

/**
 * Restore. "staging" only reports what would change (nothing is written).
 * "full" takes a pre-restore backup first, then re-inserts the backed-up rows
 * without deleting anything that exists today.
 */
export const restoreBackup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { backupId: string; mode: "staging" | "full"; confirm?: string }) => {
    if (!input?.backupId) throw new Error("backupId is required");
    if (input.mode === "full" && input.confirm !== "RESTORE") {
      throw new Error('Type RESTORE to confirm a full restore');
    }
    return input;
  })
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const email = (context.claims as { email?: string } | null)?.email ?? null;
    const { data: backup, error } = await supabaseAdmin
      .from("backups")
      .select("*")
      .eq("id", data.backupId)
      .single();
    if (error) throw new Error(error.message);
    const snapshot = backup.snapshot as { tables: Record<string, AnyRow[]> } | null;
    if (!snapshot?.tables) throw new Error("This backup no longer retains data.");

    const restoreTables = ["categories", "brands", "shops", "products", "stock_movements", "invoice_deductions"];
    const summary: Record<string, { in_backup: number; currently: number; restored?: number }> = {};

    for (const table of restoreTables) {
      const { count } = await (supabaseAdmin as unknown as LooseDb)
        .from(table)
        .select("id", { count: "exact", head: true });
      summary[table] = {
        in_backup: (snapshot.tables[table] ?? []).length,
        currently: count ?? 0,
      };
    }

    if (data.mode === "full") {
      // protect current state first
      const { tables, counts } = await collectSnapshot(supabaseAdmin as never);
      await supabaseAdmin.from("backups").insert({
        backup_type: "pre-restore",
        status: "success",
        version: APP_VERSION,
        record_counts: counts,
        total_records: Object.values(counts).reduce((a, b) => a + b, 0),
        snapshot: asJson({ version: APP_VERSION, created_at: new Date().toISOString(), counts, tables }),
        size_bytes: JSON.stringify(tables).length,
        created_by: context.userId,
        created_by_email: email,
      });

      for (const table of restoreTables) {
        const rows = snapshot.tables[table] ?? [];
        if (rows.length === 0) continue;
        const { error: upsertError } = await (supabaseAdmin as unknown as LooseDb)
          .from(table)
          .upsert(rows, { onConflict: "id" });
        if (upsertError) throw new Error(`Restore failed on ${table}: ${upsertError.message}`);
        summary[table]!.restored = rows.length;
      }
    }

    const { data: eventRow } = await supabaseAdmin
      .from("restore_events")
      .insert({
        backup_id: backup.id,
        mode: data.mode,
        status: "success",
        summary,
        performed_by: context.userId,
        performed_by_email: email,
      })
      .select("id")
      .single();

    await supabaseAdmin.from("audit_logs").insert({
      actor_id: context.userId,
      actor_email: email,
      action: data.mode === "full" ? "RESTORE_APPLIED" : "RESTORE_PREVIEWED",
      entity: "backups",
      entity_id: backup.id,
      details: { summary, restore_event: eventRow?.id },
    });

    return { mode: data.mode, summary };
  });
