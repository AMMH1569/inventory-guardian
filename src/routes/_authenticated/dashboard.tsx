import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Package,
  Layers,
  AlertTriangle,
  XCircle,
  ArrowDownToLine,
  ArrowUpFromLine,
  DatabaseBackup,
  CheckCircle2,
} from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { safeNumber } from "@/lib/safe-number";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatDate, formatDateTime, money } from "@/lib/inventory";

interface DashboardStats {
  total_products?: number;
  total_stock?: number;
  bottle_stock?: number;
  kg_stock?: number;
  low_stock?: number;
  out_of_stock?: number;
}

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — Air Cargo and Liquor Distribution" },
      { name: "description", content: "Live stock levels, recent movements and backup status." },
      { property: "og:title", content: "Dashboard — Air Cargo and Liquor Distribution" },
      { property: "og:description", content: "Live stock levels, recent movements and backup status." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Dashboard,
});

function useDashboard() {
  return useQuery({
    queryKey: ["dashboard"],
    queryFn: async () => {
      const [products, movements, backups, audits] = await Promise.all([
        supabase
          .from("products")
          .select("id, name, sku, current_stock, min_stock, status", { count: "exact" })
          .eq("status", "active")
          .is("archived_at", null)
          .range(0, 29999),
        supabase
          .from("stock_movements")
          .select("*, products(name, sku), shops(name)")
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .limit(20),
        supabase
          .from("backups")
          .select("id, created_at, status, backup_type, total_records, created_by_email")
          .order("created_at", { ascending: false })
          .limit(5),
        supabase
          .from("audit_logs")
          .select("id, action, entity, actor_email, created_at")
          .order("created_at", { ascending: false })
          .limit(8),
      ]);
      if (products.error) throw products.error;
      if (movements.error) throw movements.error;
      if (backups.error) throw backups.error;
      if (audits.error) throw audits.error;
      const { data: stats, error: statsError } = await supabase.rpc(
        "get_dashboard_inventory_stats",
      );
      if (statsError) throw statsError;
      return {
        products: products.data ?? [],
        totalProductCount: products.count,
        inventoryStats: stats,
        movements: movements.data ?? [],
        backups: backups.data ?? [],
        audits: audits.data ?? [],
      };
    },
  });
}

function StatCard({
  icon: Icon,
  label,
  value,
  tone = "default",
}: {
  icon: typeof Package;
  label: string;
  value: string | number;
  tone?: "default" | "warning" | "destructive";
}) {
  return (
    <div className="panel p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{label}</p>
        <Icon
          className={
            tone === "warning"
              ? "size-4 text-warning"
              : tone === "destructive"
                ? "size-4 text-destructive"
                : "size-4 text-primary"
          }
        />
      </div>
      <p className="mt-2 text-2xl font-semibold">{value}</p>
    </div>
  );
}

function Dashboard() {
  const { role } = Route.useRouteContext();
  const { data, isLoading, isError, error } = useDashboard();

  const products = data?.products ?? [];
  const stats = data?.inventoryStats as DashboardStats | undefined;
  const bottleStock = Math.round(safeNumber(stats?.bottle_stock));
  const kgStock = safeNumber(stats?.kg_stock);
  const stockDisplay = stats
    ? `${bottleStock.toLocaleString("en-US")} bottles · ${kgStock.toLocaleString("en-US", {
        maximumFractionDigits: 3,
      })} kg`
    : "—";
  const low = products.filter((p) => p.current_stock > 0 && p.current_stock <= p.min_stock);
  const out = products.filter((p) => p.current_stock <= 0);
  const lowStockCount = stats?.low_stock ?? low.length;
  const outOfStockCount = stats?.out_of_stock ?? out.length;
  const movements = data?.movements ?? [];
  const recentIn = movements.filter((m) => m.direction === "IN").slice(0, 5);
  const recentOut = movements.filter((m) => m.direction === "OUT").slice(0, 5);
  const paid = movements.filter((m) => m.direction === "OUT" && m.payment_status === "PAID").length;
  const unpaid = movements.filter(
    (m) => m.direction === "OUT" && m.payment_status === "UNPAID",
  ).length;
  const lastBackup = (data?.backups ?? []).find((b) => b.status === "success");

  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Overview of stock, recent movements and data protection."
        actions={
          <>
            <Button asChild size="sm">
              <Link to="/stock-in">
                <ArrowDownToLine className="size-4" /> Stock In
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link to="/stock-out">
                <ArrowUpFromLine className="size-4" /> Stock Out
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link to="/products">Add product</Link>
            </Button>
            {role === "admin" ? (
              <Button asChild size="sm" variant="outline">
                <Link to="/backups">
                  <DatabaseBackup className="size-4" /> Backups
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      {isError ? (
        <p role="alert" className="text-sm text-destructive">
          Could not load dashboard: {error instanceof Error ? error.message : "Unknown error"}
        </p>
      ) : isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              icon={Package}
              label="Total products"
              value={stats?.total_products ?? data?.totalProductCount ?? "—"}
            />
            <StatCard icon={Layers} label="Bottles / kg stock" value={stockDisplay} />
            <StatCard
              icon={AlertTriangle}
              label="Low stock"
              value={lowStockCount}
              tone="warning"
            />
            <StatCard
              icon={XCircle}
              label="Out of stock"
              value={outOfStockCount}
              tone="destructive"
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="panel p-4 lg:col-span-2">
              <h2 className="mb-3 text-sm font-semibold">Recent Stock In</h2>
              <MovementList rows={recentIn} kind="IN" />
              <h2 className="mb-3 mt-6 text-sm font-semibold">Recent Stock Out</h2>
              <MovementList rows={recentOut} kind="OUT" />
            </div>

            <div className="space-y-4">
              <div className="panel p-4">
                <h2 className="mb-3 text-sm font-semibold">Outgoing payments</h2>
                <div className="flex gap-3">
                  <div className="flex-1 rounded-md bg-secondary p-3">
                    <p className="text-xs text-muted-foreground">Paid</p>
                    <p className="text-xl font-semibold text-success">{paid}</p>
                  </div>
                  <div className="flex-1 rounded-md bg-secondary p-3">
                    <p className="text-xs text-muted-foreground">Unpaid</p>
                    <p className="text-xl font-semibold text-destructive">{unpaid}</p>
                  </div>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">Based on the latest movements.</p>
              </div>

              <div className="panel p-4">
                <h2 className="mb-3 text-sm font-semibold">Latest backup</h2>
                {lastBackup ? (
                  <div className="space-y-1 text-sm">
                    <p className="flex items-center gap-2 text-success">
                      <CheckCircle2 className="size-4" /> Successful
                    </p>
                    <p className="text-muted-foreground">{formatDateTime(lastBackup.created_at)}</p>
                    <p className="text-muted-foreground">
                      {lastBackup.total_records} records · {lastBackup.backup_type}
                    </p>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No backup yet. Create one from the Backups page.
                  </p>
                )}
              </div>

              <div className="panel p-4">
                <h2 className="mb-3 text-sm font-semibold">Recent activity</h2>
                <ul className="space-y-2 text-sm">
                  {(data?.audits ?? []).map((a) => (
                    <li key={a.id} className="flex justify-between gap-2">
                      <span className="truncate">
                        <span className="font-medium">{a.action}</span>{" "}
                        <span className="text-muted-foreground">{a.actor_email ?? "system"}</span>
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {formatDate(a.created_at)}
                      </span>
                    </li>
                  ))}
                  {(data?.audits ?? []).length === 0 ? (
                    <li className="text-muted-foreground">No activity yet.</li>
                  ) : null}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

type Row = {
  id: string;
  quantity: number;
  unit_price: number | null;
  currency: string;
  movement_date: string;
  payment_status: string | null;
  customer_name: string | null;
  products: { name: string; sku: string } | null;
  shops: { name: string } | null;
};

function MovementList({ rows, kind }: { rows: Row[]; kind: "IN" | "OUT" }) {
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">No {kind === "IN" ? "incoming" : "outgoing"} records yet.</p>;
  }
  return (
    <ul className="divide-y divide-border text-sm">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <div className="min-w-0">
            <p className="truncate font-medium">{r.products?.name ?? "—"}</p>
            <p className="text-xs text-muted-foreground">
              {formatDate(r.movement_date)}
              {r.shops?.name ?? r.customer_name
                ? ` · ${r.shops?.name ?? r.customer_name}`
                : ""}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {kind === "OUT" && r.payment_status ? (
              <Badge variant={r.payment_status === "PAID" ? "default" : "destructive"}>
                {r.payment_status}
              </Badge>
            ) : null}
            <span className="text-muted-foreground">{money(r.unit_price, r.currency)}</span>
            <span className={kind === "IN" ? "font-semibold text-success" : "font-semibold text-primary"}>
              {kind === "IN" ? "+" : "−"}
              {r.quantity}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
