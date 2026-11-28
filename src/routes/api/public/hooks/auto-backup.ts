import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { BACKUP_TABLES, APP_VERSION } from "@/lib/inventory.functions";

export const Route = createFileRoute("/api/public/hooks/auto-backup")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const unauthorized = await authenticateCronRequest(request);
        if (unauthorized) return unauthorized;

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        try {
          const { data: setting, error: settingsError } = await supabaseAdmin
            .from("system_settings")
            .select("value")
            .eq("key", "backup")
            .maybeSingle();
          if (settingsError)
            throw new Error(`Could not load backup settings: ${settingsError.message}`);
          const backupSettings = (setting?.value ?? {}) as {
            auto_enabled?: boolean;
            retention_count?: number;
            schedule_time?: string;
            timezone?: string;
          };
          if (backupSettings.auto_enabled === false) {
            return Response.json({
              ok: true,
              skipped: true,
              reason: "Automatic backups are disabled",
            });
          }
          const timezone = backupSettings.timezone || "UTC";
          const scheduleTime = backupSettings.schedule_time || "02:00";
          const localParts = new Intl.DateTimeFormat("en-GB", {
            timeZone: timezone,
            hour: "2-digit",
            minute: "2-digit",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hourCycle: "h23",
          }).formatToParts(new Date());
          const localValue = (type: string) => localParts.find((part) => part.type === type)?.value;
          const localTime = `${localValue("hour")}:${localValue("minute")}`;
          const localDate = `${localValue("year")}-${localValue("month")}-${localValue("day")}`;
          if (localTime !== scheduleTime) {
            return Response.json({
              ok: true,
              skipped: true,
              reason: "Not the configured backup time",
            });
          }

          const { data: recentAutomatic, error: recentError } = await supabaseAdmin
            .from("backups")
            .select("created_at")
            .eq("backup_type", "automatic")
            .order("created_at", { ascending: false })
            .limit(100);
          if (recentError)
            throw new Error(`Could not check previous backups: ${recentError.message}`);
          const alreadyBackedUpToday = (recentAutomatic ?? []).some((backup) => {
            const parts = new Intl.DateTimeFormat("en-CA", {
              timeZone: timezone,
              year: "numeric",
              month: "2-digit",
              day: "2-digit",
            }).formatToParts(new Date(backup.created_at));
            const date = `${parts.find((part) => part.type === "year")?.value}-${parts.find((part) => part.type === "month")?.value}-${parts.find((part) => part.type === "day")?.value}`;
            return date === localDate;
          });
          if (alreadyBackedUpToday) {
            return Response.json({
              ok: true,
              skipped: true,
              reason: "Backup already created today",
            });
          }

          const tables: Record<string, unknown[]> = {};
          const counts: Record<string, number> = {};
          for (const table of BACKUP_TABLES) {
            const { data, error } = await supabaseAdmin.from(table).select("*");
            if (error) throw new Error(`${table}: ${error.message}`);
            tables[table] = data ?? [];
            counts[table] = (data ?? []).length;
          }
          const snapshot = {
            version: APP_VERSION,
            created_at: new Date().toISOString(),
            counts,
            tables,
          };
          const total = Object.values(counts).reduce((a, b) => a + b, 0);
          const { error: insertError } = await supabaseAdmin.from("backups").insert({
            backup_type: "automatic",
            status: "success",
            version: APP_VERSION,
            record_counts: counts,
            total_records: total,
            snapshot: JSON.parse(JSON.stringify(snapshot)),
            size_bytes: JSON.stringify(snapshot).length,
            created_by_email: "system (scheduled)",
          });
          if (insertError) throw new Error(insertError.message);

          // retention: keep snapshot data for the newest N automatic backups
          const retention = Math.min(
            Math.max(Number(backupSettings.retention_count) || 30, 1),
            365,
          );
          const { data: old, error: oldError } = await supabaseAdmin
            .from("backups")
            .select("id")
            .eq("backup_type", "automatic")
            .not("snapshot", "is", null)
            .order("created_at", { ascending: false })
            .range(retention, retention + 500);
          if (oldError) throw new Error(`Could not apply backup retention: ${oldError.message}`);
          if (old && old.length > 0) {
            const { error: retentionError } = await supabaseAdmin
              .from("backups")
              .update({ snapshot: null })
              .in(
                "id",
                old.map((b) => b.id),
              );
            if (retentionError)
              throw new Error(`Could not apply backup retention: ${retentionError.message}`);
          }

          return Response.json({ ok: true, total_records: total });
        } catch (e) {
          const message = e instanceof Error ? e.message : "Unknown error";
          await supabaseAdmin.from("backups").insert({
            backup_type: "automatic",
            status: "failed",
            version: APP_VERSION,
            error_message: message,
            created_by_email: "system (scheduled)",
          });
          return Response.json({ ok: false, error: message }, { status: 500 });
        }
      },
    },
  },
});
