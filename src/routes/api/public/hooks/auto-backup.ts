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
          const { data: setting } = await supabaseAdmin
            .from("system_settings")
            .select("value")
            .eq("key", "backup")
            .maybeSingle();
          const retention =
            Number((setting?.value as { retention_count?: number } | null)?.retention_count) || 30;
          const { data: old } = await supabaseAdmin
            .from("backups")
            .select("id")
            .eq("backup_type", "automatic")
            .not("snapshot", "is", null)
            .order("created_at", { ascending: false })
            .range(retention, retention + 500);
          if (old && old.length > 0) {
            await supabaseAdmin
              .from("backups")
              .update({ snapshot: null })
              .in(
                "id",
                old.map((b) => b.id),
              );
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
