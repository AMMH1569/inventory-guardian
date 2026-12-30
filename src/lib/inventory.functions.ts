import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { claimInitialBootstrap, runInitialBootstrap } from "@/lib/bootstrap-state";
import { normalizeInvoiceNumber } from "@/lib/invoice-maker/invoice-number";

export const BACKUP_TABLES = [
  "profiles",
  "categories",
  "brands",
  "shops",
  "products",
  "stock_movements",
  "invoice_deductions",
  "invoice_history",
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
    .from("user_roles")
    .select("user_id")
    .eq("user_id", context.userId)
    .eq("role", "admin")
    .maybeSingle();
  if (error || !data) throw new Error("Unauthorized: Administrator access required");
}

const staffCodeSchema = z
  .string()
  .trim()
  .min(2)
  .max(12)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/)
  .transform((value) => value.toUpperCase());

const accountInputSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().max(120).optional(),
  staffCode: staffCodeSchema,
  role: z.enum(["admin", "staff"]),
});

const staffCodeInputSchema = z.object({
  userId: z.string().uuid(),
  staffCode: staffCodeSchema,
});

const roleInputSchema = z.object({
  userId: z.string().uuid(),
  role: z.enum(["admin", "staff"]),
});

const statusInputSchema = z.object({
  userId: z.string().uuid(),
  status: z.enum(["active", "disabled"]),
});

const accountDetailsInputSchema = z.object({
  userId: z.string().uuid(),
  email: z.string().trim().email().max(320),
  password: z
    .string()
    .max(128)
    .refine((password) => password === "" || password.length >= 8, {
      message: "Password must be at least 8 characters",
    }),
  fullName: z.string().trim().max(120),
});

const deleteAccountInputSchema = z.object({
  userId: z.string().uuid(),
});

const setupInputSchema = z.object({
  bootstrapSecret: z.string().min(1),
  accounts: z
    .array(
      z.object({
        email: z.string().trim().email().max(320),
        password: z.string().min(8).max(128),
        fullName: z.string().trim().max(120).optional(),
        staffCode: staffCodeSchema,
      }),
    )
    .length(2)
    .refine(
      (accounts) => new Set(accounts.map((account) => account.staffCode)).size === accounts.length,
      "Each initial Admin must have a unique staff code",
    ),
});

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

/** Reports whether an Admin role assignment exists (no account data exposed). */
export const adminsExist = createServerFn({ method: "GET" }).handler(async () => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { count, error } = await supabaseAdmin
    .from("user_roles")
    .select("user_id", { count: "exact", head: true })
    .eq("role", "admin");
  if (error) throw new Error(error.message);
  return { exists: (count ?? 0) > 0 };
});

/**
 * One-time bootstrap for a new deployment. The secret is configured server-side
 * and is required because no authenticated administrator exists yet.
 */
export const setupAdmins = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => setupInputSchema.parse(input))
  .handler(async ({ data }) => {
    const expectedSecret = process.env["INITIAL_ADMIN_SETUP_SECRET"];
    if (!expectedSecret) {
      throw new Error(
        "Initial administrator setup is unavailable: bootstrap secret is not configured",
      );
    }
    const { timingSafeEqual } = await import("node:crypto");
    const supplied = new TextEncoder().encode(data.bootstrapSecret);
    const expected = new TextEncoder().encode(expectedSecret);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      throw new Error("Unauthorized: Invalid bootstrap secret");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: existingClaim, error: existingClaimError } = await supabaseAdmin
      .from("admin_bootstrap_state")
      .select("status")
      .eq("id", 1)
      .maybeSingle();
    if (existingClaimError) throw new Error(existingClaimError.message);
    if (existingClaim) {
      throw new Error(`Initial Admin setup is already claimed (status: ${existingClaim.status}).`);
    }

    const { count, error: countError } = await supabaseAdmin
      .from("profiles")
      .select("id", { count: "exact", head: true });
    if (countError) throw new Error(countError.message);
    const { data: users, error: usersError } = await supabaseAdmin.auth.admin.listUsers({
      page: 1,
      perPage: 1,
    });
    if (usersError) throw new Error("Unable to verify setup state");
    if ((count ?? 0) > 0 || (users?.users?.length ?? 0) > 0) {
      throw new Error("Admin accounts already exist. Sign in instead.");
    }

    await claimInitialBootstrap(
      async () =>
        await supabaseAdmin
          .from("admin_bootstrap_state")
          .insert({ id: 1, status: "pending" })
          .select("id")
          .maybeSingle(),
      async () =>
        await supabaseAdmin
          .from("admin_bootstrap_state")
          .select("status")
          .eq("id", 1)
          .maybeSingle(),
    );

    const updateBootstrapStatus = async (
      status: "completed" | "failed",
      failureReason?: string,
    ) => {
      const { data: updated, error: updateError } = await supabaseAdmin
        .from("admin_bootstrap_state")
        .update({
          status,
          finished_at: new Date().toISOString(),
          failure_reason: status === "failed" ? (failureReason ?? "Unknown setup failure") : null,
        })
        .eq("id", 1)
        .eq("status", "pending")
        .select("id")
        .maybeSingle();
      if (updateError) throw new Error(updateError.message);
      if (!updated) throw new Error("Initial Admin bootstrap state is no longer pending");
    };

    await runInitialBootstrap(async () => {
      const createdUserIds: string[] = [];
      for (const account of data.accounts) {
        const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
          email: account.email,
          password: account.password,
          email_confirm: true,
          user_metadata: { full_name: account.fullName || account.email },
        });
        if (error) throw new Error(error.message);
        if (!created.user)
          throw new Error(`Supabase did not return the created user for ${account.email}`);
        createdUserIds.push(created.user.id);

        const { data: tracked, error: trackingError } = await supabaseAdmin
          .from("admin_bootstrap_state")
          .update({ created_user_ids: createdUserIds })
          .eq("id", 1)
          .eq("status", "pending")
          .select("id")
          .maybeSingle();
        if (trackingError) throw new Error(trackingError.message);
        if (!tracked) throw new Error("Could not record an initial Admin account for recovery");

        const { error: staffCodeError } = await supabaseAdmin
          .from("profiles")
          .update({ staff_code: account.staffCode })
          .eq("id", created.user.id)
          .select("id")
          .single();
        if (staffCodeError) {
          throw new Error(
            `Could not assign a staff code to ${account.email}: ${staffCodeError.message}`,
          );
        }

        const { error: roleError } = await supabaseAdmin.from("user_roles").insert({
          user_id: created.user.id,
          role: "admin",
        });
        if (roleError)
          throw new Error(`Could not assign the initial Admin role: ${roleError.message}`);
      }
    }, updateBootstrapStatus);

    return { ok: true };
  });

/** Creates an account and explicitly grants its selected role to an Admin. */
export const createAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => accountInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
      user_metadata: { full_name: data.fullName || data.email },
    });
    if (createError) throw new Error(`Could not create account: ${createError.message}`);
    if (!created.user) throw new Error("Supabase did not return the created user");

    const { error: codeError } = await supabaseAdmin
      .from("profiles")
      .update({ staff_code: data.staffCode })
      .eq("id", created.user.id)
      .select("id")
      .single();
    if (codeError) {
      const { error: cleanupError } = await supabaseAdmin.auth.admin.deleteUser(created.user.id);
      throw new Error(
        `Could not assign the staff code: ${codeError.message}.${cleanupError ? ` Account cleanup failed: ${cleanupError.message}` : " The new account was rolled back."}`,
      );
    }

    // Older Auth triggers may assign a role when the user row is created.
    // Replace any trigger-assigned role with the Admin's explicit selection.
    const { error: existingRoleError } = await supabaseAdmin
      .from("user_roles")
      .delete()
      .eq("user_id", created.user.id);
    if (existingRoleError) {
      const { error: cleanupError } = await supabaseAdmin.auth.admin.deleteUser(created.user.id);
      throw new Error(
        `Could not prepare the account role: ${existingRoleError.message}.${cleanupError ? ` Account cleanup failed: ${cleanupError.message}` : " The newly created account was rolled back."}`,
      );
    }

    const { error: roleError } = await supabaseAdmin.from("user_roles").insert({
      user_id: created.user.id,
      role: data.role,
    });
    if (roleError) {
      const { error: roleCleanupError } = await supabaseAdmin
        .from("user_roles")
        .delete()
        .eq("user_id", created.user.id);
      const { error: userCleanupError } = await supabaseAdmin.auth.admin.deleteUser(
        created.user.id,
      );
      const cleanupErrors = [
        roleCleanupError ? `role cleanup failed: ${roleCleanupError.message}` : null,
        userCleanupError ? `Auth cleanup failed: ${userCleanupError.message}` : null,
      ].filter((message): message is string => message !== null);
      const cleanupStatus =
        cleanupErrors.length > 0
          ? ` Account ${created.user.id} may require manual cleanup (${cleanupErrors.join("; ")}).`
          : " The newly created account was rolled back.";
      throw new Error(`Could not assign the requested role: ${roleError.message}.${cleanupStatus}`);
    }

    return { id: created.user.id, email: created.user.email, role: data.role };
  });

export const updateAccountStaffCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => staffCodeInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: updated, error } = await supabaseAdmin
      .from("profiles")
      .update({ staff_code: data.staffCode })
      .eq("id", data.userId)
      .select("staff_code")
      .maybeSingle();
    if (error) throw new Error(`Could not update staff code: ${error.message}`);
    if (!updated) throw new Error("Account profile not found");
    return { staffCode: updated.staff_code };
  });

export const updateAccountDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => accountDetailsInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const authUpdate: {
      email: string;
      password?: string;
      email_confirm: true;
      user_metadata: { full_name: string };
    } = {
      email: data.email,
      email_confirm: true,
      user_metadata: { full_name: data.fullName },
    };
    if (data.password) authUpdate.password = data.password;

    const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(
      data.userId,
      authUpdate,
    );
    if (authError) throw new Error(`Could not update account login: ${authError.message}`);

    const { error: profileError } = await supabaseAdmin
      .from("profiles")
      .update({ email: data.email, full_name: data.fullName })
      .eq("id", data.userId);
    if (profileError) throw new Error(`Could not update account profile: ${profileError.message}`);

    return { ok: true, email: data.email, fullName: data.fullName };
  });

export const deleteAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => deleteAccountInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    if (data.userId === context.userId) {
      throw new Error("You cannot delete your own account");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [{ data: targetRole }, { data: activeProfiles }, { data: adminRoles }] =
      await Promise.all([
        supabaseAdmin
          .from("user_roles")
          .select("role")
          .eq("user_id", data.userId)
          .eq("role", "admin")
          .maybeSingle(),
        supabaseAdmin
          .from("profiles")
          .select("id")
          .eq("account_status", "active"),
        supabaseAdmin
          .from("user_roles")
          .select("user_id")
          .eq("role", "admin"),
      ]);

    if (targetRole) {
      const activeIds = new Set((activeProfiles ?? []).map((row) => row.id));
      const activeAdminCount = (adminRoles ?? []).filter((row) =>
        activeIds.has(row.user_id),
      ).length;
      if (activeAdminCount <= 1) {
        throw new Error("Cannot delete the sole active Admin account");
      }
    }

    await supabaseAdmin
      .from("categories")
      .update({ created_by: null })
      .eq("created_by", data.userId);
    await supabaseAdmin
      .from("brands")
      .update({ created_by: null })
      .eq("created_by", data.userId);
    await supabaseAdmin
      .from("shops")
      .update({ created_by: null })
      .eq("created_by", data.userId);
    await supabaseAdmin
      .from("products")
      .update({ created_by: null })
      .eq("created_by", data.userId);
    await supabaseAdmin
      .from("stock_movements")
      .update({ created_by: null, deleted_by: null })
      .or(`created_by.eq.${data.userId},deleted_by.eq.${data.userId}`);
    await supabaseAdmin
      .from("audit_logs")
      .update({ actor_id: null })
      .eq("actor_id", data.userId);
    await supabaseAdmin
      .from("backups")
      .update({ created_by: null })
      .eq("created_by", data.userId);
    await supabaseAdmin
      .from("restore_events")
      .update({ performed_by: null })
      .eq("performed_by", data.userId);
    await supabaseAdmin
      .from("system_settings")
      .update({ updated_by: null })
      .eq("updated_by", data.userId);

    const { error } = await supabaseAdmin.auth.admin.deleteUser(data.userId);
    if (error) throw new Error(`Could not delete account: ${error.message}`);
    return { ok: true };
  });

export const listAccounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [profilesResult, rolesResult] = await Promise.all([
      supabaseAdmin
        .from("profiles")
        .select("id, email, full_name, staff_code, account_status, created_at")
        .order("created_at", { ascending: true }),
      supabaseAdmin.from("user_roles").select("user_id, role"),
    ]);
    if (profilesResult.error) throw new Error(profilesResult.error.message);
    if (rolesResult.error) throw new Error(rolesResult.error.message);
    return (profilesResult.data ?? []).map((profile) => ({
      ...profile,
      role:
        (rolesResult.data ?? []).find((row) => row.user_id === profile.id)?.role ?? "unassigned",
    }));
  });

export const updateAccountRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => roleInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    if (data.userId === context.userId) {
      throw new Error("You cannot change your own role");
    }
    const { error } = await context.supabase.rpc("update_account_role", {
      _target_user_id: data.userId,
      _requested_role: data.role,
    });
    if (error) throw new Error(error.message);
    return { ok: true, role: data.role };
  });

export const updateAccountStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => statusInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    if (data.userId === context.userId) {
      throw new Error("You cannot change your own account status");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (data.status === "disabled") {
      const [activeProfiles, adminRoles] = await Promise.all([
        supabaseAdmin
          .from("profiles")
          .select("id")
          .eq("account_status", "active"),
        supabaseAdmin
          .from("user_roles")
          .select("user_id")
          .eq("role", "admin"),
      ]);
      if (activeProfiles.error) throw new Error(activeProfiles.error.message);
      if (adminRoles.error) throw new Error(adminRoles.error.message);
      const activeIds = new Set((activeProfiles.data ?? []).map((row) => row.id));
      const activeAdminCount = (adminRoles.data ?? []).filter((row) => activeIds.has(row.user_id)).length;
      const { data: targetRole } = await supabaseAdmin
        .from("user_roles")
        .select("role")
        .eq("user_id", data.userId)
        .eq("role", "admin")
        .maybeSingle();
      if (targetRole && activeAdminCount <= 1) {
        throw new Error("Cannot suspend the sole active Admin account");
      }
    }

    const { error: profileError } = await supabaseAdmin
      .from("profiles")
      .update({ account_status: data.status })
      .eq("id", data.userId);
    if (profileError) throw new Error(profileError.message);
    const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(data.userId, {
      ban_duration: data.status === "disabled" ? "876000h" : "none",
    });
    if (authError) {
      await supabaseAdmin
        .from("profiles")
        .update({ account_status: data.status === "disabled" ? "active" : "disabled" })
        .eq("id", data.userId);
      throw new Error(`Could not update authentication status: ${authError.message}`);
    }
    return { ok: true, status: data.status };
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
        system: { app: "Air Cargo and Liquor Distribution", schema_version: 1 },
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
    if (
      typeof v === "string" &&
      (/^[\t\r]/.test(s) || /^[\s\u0000-\u001F]*[=+\-@]/.test(s))
    ) {
      s = `'${s}`;
    }
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.join(","), ...rows.map((r) => headers.map((h) => escape(r[h])).join(","))].join(
    "\n",
  );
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
          app: "Air Cargo and Liquor Distribution",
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
      if (!Array.isArray(snapshot.tables[table]) && table !== "invoice_history") {
        issues.push(`Missing table: ${table}`);
      }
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
      throw new Error("Type RESTORE to confirm a full restore");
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

    const restoreTables = [
      "categories",
      "brands",
      "shops",
      "products",
      "stock_movements",
      "invoice_deductions",
      "invoice_history",
    ];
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
        snapshot: asJson({
          version: APP_VERSION,
          created_at: new Date().toISOString(),
          counts,
          tables,
        }),
        size_bytes: JSON.stringify(tables).length,
        created_by: context.userId,
        created_by_email: email,
      });

      for (const table of restoreTables) {
        const rows = snapshot.tables[table] ?? [];
        if (rows.length === 0) continue;
        const rowsToRestore =
          table === "invoice_history"
            ? rows.map((row) => {
                const invoiceData = row["invoice_data"];
                if (!invoiceData || typeof invoiceData !== "object" || Array.isArray(invoiceData)) {
                  throw new Error("Backup contains invalid invoice history data");
                }
                const rawInvoiceNumber = (invoiceData as Record<string, unknown>)["invoiceNumber"];
                if (typeof rawInvoiceNumber !== "string") {
                  throw new Error("Backup contains an invoice without a number");
                }
                const invoiceNumber = normalizeInvoiceNumber(rawInvoiceNumber);
                if (!invoiceNumber) throw new Error("Backup contains an invoice without a number");
                return {
                  ...row,
                  invoice_number: invoiceNumber,
                  invoice_data: { ...invoiceData, invoiceNumber },
                };
              })
            : rows;
        const { error: upsertError } = await (supabaseAdmin as unknown as LooseDb)
          .from(table)
          .upsert(rowsToRestore, { onConflict: "id" });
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
