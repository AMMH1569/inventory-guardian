import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  DatabaseBackup,
  FileText,
  Package,
  Plus,
  RefreshCw,
  ShoppingBag,
  TrendingUp,
  XCircle,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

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
import { supabase } from "@/integrations/supabase/client";
import { formatDate, formatDateTime } from "@/lib/inventory";
import {
  getRestockProducts,
  getSuggestedRestockQuantity,
  type RestockProduct,
} from "@/lib/dashboard-metrics";
import { safeNumber } from "@/lib/safe-number";

const PAGE_SIZE = 1000;
type Period = "7" | "30";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — Air Cargo and Liquor Distribution" },
      { name: "description", content: "Inventory health, movement trends and invoice activity." },
      { property: "og:title", content: "Dashboard — Air Cargo and Liquor Distribution" },
      {
        property: "og:description",
        content: "Inventory health, movement trends and invoice activity.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Dashboard,
});

function getPeriodStart(period: Period) {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - Number(period) + 1);
  return date;
}

async function loadProducts() {
  const products: Array<{
    id: string;
    name: string;
    sku: string;
    current_stock: number;
    min_stock: number;
    unit: string;
  }> = [];

  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("products")
      .select("id, name, sku, current_stock, min_stock, unit")
      .eq("status", "active")
      .is("archived_at", null)
      .order("name")
      .order("id")
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    products.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return products;
  }
}

async function loadMovements(startDate: string, endDate: string) {
  const movements: Array<{
    id: string;
    direction: string;
    product_id: string;
    quantity: number;
    unit: string;
    movement_date: string;
    created_at: string;
    payment_status: string | null;
    customer_name: string | null;
    products: { name: string; sku: string } | null;
    shops: { name: string } | null;
  }> = [];

  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("stock_movements")
      .select(
        "id, direction, product_id, quantity, unit, movement_date, created_at, payment_status, customer_name, products(name, sku), shops(name)",
      )
      .is("deleted_at", null)
      .gte("movement_date", startDate)
      .lte("movement_date", endDate)
      .order("movement_date", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id")
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    movements.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return movements;
  }
}

async function loadInvoices(startAt: string) {
  const invoices: Array<{
    id: string;
    business_type: string;
    invoice_number: string;
    invoice_data: unknown;
    saved_at: string;
  }> = [];

  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("invoice_history")
      .select("id, business_type, invoice_number, invoice_data, saved_at")
      .gte("saved_at", startAt)
      .order("saved_at", { ascending: false })
      .order("id")
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    invoices.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return invoices;
  }
}

function getDateKey(value: string) {
  return value.slice(0, 10);
}

function getLocalDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;
}

function makeMovementTrend(
  movements: Awaited<ReturnType<typeof loadMovements>>,
  period: Period,
) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Number(period);
  const series = Array.from({ length: days }, (_, index) => {
    const day = new Date(today);
    day.setDate(today.getDate() - days + index + 1);
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(
      day.getDate(),
    ).padStart(2, "0")}`;
    return {
      date: key,
      label: day.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      incoming: 0,
      outgoing: 0,
    };
  });
  const byDate = new Map(series.map((day) => [day.date, day]));

  for (const movement of movements) {
    const day = byDate.get(getDateKey(movement.movement_date));
    if (!day) continue;
    if (movement.direction === "IN") day.incoming += 1;
    if (movement.direction === "OUT") day.outgoing += 1;
  }
  return series;
}

function getInvoiceSummary(value: unknown, invoiceNumber: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const invoice = value as Record<string, unknown>;
  const status = invoice.paymentStatus === "paid" ? "paid" : "unpaid";
  return {
    invoiceNumber: invoiceNumber || "Invoice",
    customer:
      typeof invoice.toName === "string" && invoice.toName ? invoice.toName : "Customer not set",
    status,
  };
}

function useDashboard(period: Period) {
  return useQuery({
    queryKey: ["dashboard", period],
    queryFn: async () => {
      const startDate = getPeriodStart(period);
      const startAt = startDate.toISOString();
      const startDateKey = getLocalDateKey(startDate);
      const endDate = getLocalDateKey(new Date());
      const [products, movements, invoices, audits, backups] = await Promise.all([
        loadProducts(),
        loadMovements(startDateKey, endDate),
        loadInvoices(startAt),
        supabase
          .from("audit_logs")
          .select("id, action, entity, actor_email, created_at")
          .gte("created_at", startAt)
          .order("created_at", { ascending: false })
          .limit(10),
        supabase
          .from("backups")
          .select("id, created_at, status, backup_type, total_records")
          .order("created_at", { ascending: false })
          .limit(1),
      ]);
      if (audits.error) throw audits.error;
      if (backups.error) throw backups.error;
      return {
        products,
        movements,
        invoices,
        audits: audits.data ?? [],
        backups: backups.data ?? [],
      };
    },
  });
}

function StatCard({
  icon: Icon,
  label,
  value,
  detail,
  tone = "default",
}: {
  icon: typeof Package;
  label: string;
  value: string | number;
  detail: string;
  tone?: "default" | "warning" | "destructive";
}) {
  return (
    <div className="panel p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p>
        </div>
        <span
          className={
            tone === "warning"
              ? "rounded-lg bg-warning/10 p-2 text-warning"
              : tone === "destructive"
                ? "rounded-lg bg-destructive/10 p-2 text-destructive"
                : "rounded-lg bg-primary/10 p-2 text-primary"
          }
        >
          <Icon className="size-4" />
        </span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

function Dashboard() {
  const { role } = Route.useRouteContext();
  const [period, setPeriod] = useState<Period>("7");
  const { data, isLoading, isError, error } = useDashboard(period);

  const products = data?.products ?? [];
  const movements = data?.movements ?? [];
  const invoices = data?.invoices ?? [];
  const stockStats = useMemo(() => {
    const restock = getRestockProducts(products);
    const negative = products.filter((product) => product.current_stock < 0);
    const low = products.filter(
      (product) =>
        product.min_stock > 0 &&
        product.current_stock > 0 &&
        product.current_stock <= product.min_stock,
    );
    const byUnit = new Map<string, number>();
    for (const product of products) {
      byUnit.set(product.unit, (byUnit.get(product.unit) ?? 0) + safeNumber(product.current_stock));
    }
    return { restock, negative, low, byUnit };
  }, [products]);

  const trend = useMemo(() => makeMovementTrend(movements, period), [movements, period]);
  const topMovers = useMemo(() => {
    const totals = new Map<
      string,
      { id: string; name: string; unit: string; incoming: number; outgoing: number }
    >();
    for (const movement of movements) {
      const key = `${movement.product_id}:${movement.unit}`;
      const entry = totals.get(key) ?? {
        id: key,
        name: movement.products?.name ?? "Unknown product",
        unit: movement.unit,
        incoming: 0,
        outgoing: 0,
      };
      if (movement.direction === "IN") entry.incoming += safeNumber(movement.quantity);
      if (movement.direction === "OUT") entry.outgoing += safeNumber(movement.quantity);
      totals.set(key, entry);
    }
    return [...totals.values()]
      .sort((a, b) => b.incoming + b.outgoing - (a.incoming + a.outgoing))
      .slice(0, 5);
  }, [movements]);

  const invoiceCounts = useMemo(() => {
    const counts = {
      cargo: { total: 0, paid: 0, unpaid: 0 },
      liquor: { total: 0, paid: 0, unpaid: 0 },
    };
    for (const row of invoices) {
      if (row.business_type !== "cargo" && row.business_type !== "liquor") continue;
      const summary = getInvoiceSummary(row.invoice_data, row.invoice_number);
      if (!summary) continue;
      const group = counts[row.business_type];
      group.total += 1;
      group[summary.status] += 1;
    }
    return counts;
  }, [invoices]);

  const recentActivity = useMemo(() => {
    const activities = [
      ...movements.slice(0, 8).map((movement) => ({
        id: `movement-${movement.id}`,
        kind: movement.direction === "IN" ? "Stock in" : "Stock out",
        label: movement.products?.name ?? "Product",
        detail: `${movement.direction === "IN" ? "+" : "−"}${safeNumber(
          movement.quantity,
        ).toLocaleString()} ${movement.unit}`,
        date: movement.created_at,
      })),
      ...invoices.slice(0, 8).map((invoice) => {
        const summary = getInvoiceSummary(invoice.invoice_data, invoice.invoice_number);
        return {
          id: `invoice-${invoice.id}`,
          kind: invoice.business_type === "liquor" ? "Liquor invoice" : "Cargo invoice",
          label: summary?.invoiceNumber ?? "Invoice",
          detail: summary?.customer ?? "Customer not set",
          date: invoice.saved_at,
        };
      }),
      ...(data?.audits ?? []).map((audit) => ({
        id: `audit-${audit.id}`,
        kind: audit.entity,
        label: audit.action,
        detail: audit.actor_email ?? "System",
        date: audit.created_at,
      })),
    ];
    return activities.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
  }, [data?.audits, invoices, movements]);

  const lastBackup = data?.backups[0];
  const startDate = getPeriodStart(period);

  return (
    <>
      <PageHeader
        title="Operations dashboard"
        description="A clear view of stock health, movement, and invoice activity."
        actions={
          <>
            <Button asChild size="sm">
              <Link to="/stock-in">
                <ArrowDownToLine className="size-4" /> Stock in
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link to="/stock-out">
                <ArrowUpFromLine className="size-4" /> Stock out
              </Link>
            </Button>
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium">Business overview</p>
          <p className="text-xs text-muted-foreground">
            Activity from {formatDate(startDate.toISOString())} through today
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">Period</span>
          <Select
            value={period}
            onValueChange={(value) => {
              if (value === "7" || value === "30") setPeriod(value);
            }}
          >
            <SelectTrigger aria-label="Dashboard date range" className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="7">Last 7 days</SelectItem>
              <SelectItem value="30">Last 30 days</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {isError ? (
        <p role="alert" className="text-sm text-destructive">
          Could not load dashboard: {error instanceof Error ? error.message : "Unknown error"}
        </p>
      ) : isLoading ? (
        <p className="text-sm text-muted-foreground">Loading dashboard…</p>
      ) : (
        <div className="space-y-5">
          <section aria-label="Inventory and activity summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              icon={Package}
              label="Active products"
              value={products.length.toLocaleString()}
              detail="Available in your catalog"
            />
            <StatCard
              icon={RefreshCw}
              label="Needs restocking"
              value={stockStats.restock.length.toLocaleString()}
              detail={`${stockStats.low.length} low · ${
                products.filter((product) => product.current_stock <= 0).length
              } out of stock`}
              tone="warning"
            />
            <StatCard
              icon={XCircle}
              label="Negative stock"
              value={stockStats.negative.length.toLocaleString()}
              detail="Requires inventory reconciliation"
              tone="destructive"
            />
            <StatCard
              icon={Activity}
              label="Stock movements"
              value={movements.length.toLocaleString()}
              detail={`Recorded in the last ${period} days`}
            />
          </section>

          <section className="grid gap-5 xl:grid-cols-5">
            <div className="panel p-4 xl:col-span-3">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="font-semibold">Restock priorities</h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Negative and below-minimum products are listed first.
                  </p>
                </div>
                <Button asChild size="sm" variant="outline">
                  <Link to="/inventory">View inventory</Link>
                </Button>
              </div>
              {stockStats.restock.length === 0 ? (
                <div className="rounded-lg border border-dashed p-6 text-center">
                  <p className="text-sm font-medium">Stock levels look healthy</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    No active products have negative stock or are at or below minimum.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-left text-sm">
                    <thead>
                      <tr className="border-b text-xs text-muted-foreground">
                        <th className="pb-2 pr-3 font-medium">Product</th>
                        <th className="pb-2 pr-3 font-medium">Current</th>
                        <th className="pb-2 pr-3 font-medium">Minimum</th>
                        <th className="pb-2 pr-3 font-medium">Suggested</th>
                        <th className="pb-2 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {stockStats.restock.slice(0, 8).map((product) => (
                        <RestockRow key={product.id} product={product} />
                      ))}
                    </tbody>
                  </table>
                  {stockStats.restock.length > 8 ? (
                    <p className="pt-3 text-xs text-muted-foreground">
                      Showing 8 of {stockStats.restock.length} products needing attention.
                    </p>
                  ) : null}
                </div>
              )}
            </div>

            <div className="panel p-4 xl:col-span-2">
              <div className="mb-3">
                <h2 className="font-semibold">Movement trend</h2>
                <p className="mt-1 text-xs text-muted-foreground">Number of stock records per day</p>
              </div>
              <div role="img" aria-label="Daily stock in and stock out movement counts" className="h-[250px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={trend} margin={{ top: 8, right: 4, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
                    <Tooltip
                      cursor={{ fill: "var(--muted)", opacity: 0.35 }}
                      contentStyle={{
                        borderRadius: "0.5rem",
                        border: "1px solid var(--border)",
                        background: "var(--popover)",
                        color: "var(--popover-foreground)",
                      }}
                    />
                    <Bar dataKey="incoming" name="Stock in" fill="var(--primary)" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="outgoing" name="Stock out" fill="var(--chart-2)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-1 flex justify-center gap-5 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-sm bg-primary" /> Stock in
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-sm bg-[var(--chart-2)]" /> Stock out
                </span>
              </div>
            </div>
          </section>

          <section className="grid gap-5 lg:grid-cols-3">
            <div className="panel p-4">
              <div className="mb-4 flex items-center gap-2">
                <Boxes className="size-4 text-primary" />
                <div>
                  <h2 className="font-semibold">Stock by unit</h2>
                  <p className="text-xs text-muted-foreground">Current inventory; units are kept separate</p>
                </div>
              </div>
              {stockStats.byUnit.size === 0 ? (
                <EmptyMessage>No active inventory found.</EmptyMessage>
              ) : (
                <ul className="space-y-3">
                  {[...stockStats.byUnit.entries()]
                    .sort(([a], [b]) => a.localeCompare(b))
                    .map(([unit, quantity]) => (
                      <li key={unit} className="flex items-center justify-between gap-3 text-sm">
                        <span className="capitalize text-muted-foreground">{unit}</span>
                        <span className="font-semibold tabular-nums">
                          {quantity.toLocaleString(undefined, { maximumFractionDigits: 3 })}
                        </span>
                      </li>
                    ))}
                </ul>
              )}
            </div>

            <div className="panel p-4">
              <div className="mb-4 flex items-center gap-2">
                <FileText className="size-4 text-primary" />
                <div>
                  <h2 className="font-semibold">Invoice activity</h2>
                  <p className="text-xs text-muted-foreground">Saved in the selected period</p>
                </div>
              </div>
              <div className="space-y-3">
                <InvoiceCount label="Cargo" count={invoiceCounts.cargo} />
                <InvoiceCount label="Liquor" count={invoiceCounts.liquor} />
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                Invoice counts and payment status only; no monetary totals.
              </p>
            </div>

            <div className="panel p-4">
              <div className="mb-4 flex items-center gap-2">
                <TrendingUp className="size-4 text-primary" />
                <div>
                  <h2 className="font-semibold">Top-moving products</h2>
                  <p className="text-xs text-muted-foreground">By quantity moved; grouped by unit</p>
                </div>
              </div>
              {topMovers.length === 0 ? (
                <EmptyMessage>No movements in this period.</EmptyMessage>
              ) : (
                <ol className="space-y-3">
                  {topMovers.map((product, index) => (
                    <li key={product.id} className="flex items-center gap-3 text-sm">
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-medium">
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{product.name}</p>
                        <p className="text-xs text-muted-foreground">
                          In {product.incoming.toLocaleString()} · Out{" "}
                          {product.outgoing.toLocaleString()}
                        </p>
                      </div>
                      <span className="shrink-0 font-semibold tabular-nums">
                        {(product.incoming + product.outgoing).toLocaleString()} {product.unit}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </section>

          <section className="grid gap-5 lg:grid-cols-3">
            <div className="panel p-4 lg:col-span-2">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-semibold">Recent activity</h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Stock, invoices, and staff actions
                  </p>
                </div>
                <Button asChild size="sm" variant="ghost">
                  <Link to="/history">View history</Link>
                </Button>
              </div>
              {recentActivity.length === 0 ? (
                <EmptyMessage>No activity in this period.</EmptyMessage>
              ) : (
                <ul className="divide-y divide-border">
                  {recentActivity.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="rounded-md bg-secondary p-2">
                          {item.kind.toLowerCase().includes("invoice") ? (
                            <FileText className="size-4 text-muted-foreground" />
                          ) : (
                            <Activity className="size-4 text-muted-foreground" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{item.label}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {item.kind} · {item.detail}
                          </p>
                        </div>
                      </div>
                      <span className="pl-11 text-xs text-muted-foreground sm:pl-0">
                        {formatDateTime(item.date)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-5">
              <div className="panel p-4">
                <h2 className="font-semibold">Quick actions</h2>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <QuickAction to="/products" icon={Plus} label="Products" />
                  <QuickAction to="/shops" icon={ShoppingBag} label="Shops" />
                  <QuickAction to="/invoice-maker" icon={FileText} label="Cargo invoice" />
                  <QuickAction to="/liquor-invoice" icon={FileText} label="Liquor invoice" />
                </div>
              </div>

              {role === "admin" ? (
                <div className="panel p-4">
                  <div className="flex items-center gap-2">
                    <DatabaseBackup className="size-4 text-primary" />
                    <h2 className="font-semibold">Latest backup</h2>
                  </div>
                  {lastBackup ? (
                    <div className="mt-3 space-y-1 text-sm">
                      <Badge variant={lastBackup.status === "success" ? "default" : "destructive"}>
                        {lastBackup.status}
                      </Badge>
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(lastBackup.created_at)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {lastBackup.total_records.toLocaleString()} records · {lastBackup.backup_type}
                      </p>
                    </div>
                  ) : (
                    <p className="mt-2 text-sm text-muted-foreground">No backup has been created yet.</p>
                  )}
                  <Button asChild size="sm" variant="outline" className="mt-3 w-full">
                    <Link to="/backups">Manage backups</Link>
                  </Button>
                </div>
              ) : null}
            </div>
          </section>
        </div>
      )}
    </>
  );
}

function RestockRow({ product }: { product: RestockProduct }) {
  const suggested = getSuggestedRestockQuantity(product);
  const status =
    product.current_stock < 0
      ? "Negative"
      : product.current_stock <= 0
        ? "Out of stock"
        : "Low stock";
  return (
    <tr>
      <td className="py-2.5 pr-3">
        <p className="max-w-[200px] truncate font-medium">{product.name}</p>
        <p className="text-xs text-muted-foreground">{product.sku}</p>
      </td>
      <td className="py-2.5 pr-3 tabular-nums">
        {product.current_stock.toLocaleString()} {product.unit}
      </td>
      <td className="py-2.5 pr-3 tabular-nums">
        {product.min_stock.toLocaleString()} {product.unit}
      </td>
      <td className="py-2.5 pr-3 tabular-nums">
        {suggested === null ? (
          <span className="text-xs text-muted-foreground">Set minimum</span>
        ) : (
          `${suggested.toLocaleString()} ${product.unit}`
        )}
      </td>
      <td className="py-2.5">
        <Badge variant={status === "Negative" ? "destructive" : "outline"}>{status}</Badge>
      </td>
    </tr>
  );
}

function InvoiceCount({
  label,
  count,
}: {
  label: string;
  count: { total: number; paid: number; unpaid: number };
}) {
  return (
    <div className="rounded-lg bg-secondary/60 p-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium">{label}</p>
        <p className="text-lg font-semibold tabular-nums">{count.total}</p>
      </div>
      <div className="mt-2 flex gap-2 text-xs">
        <span className="rounded bg-background px-2 py-1 text-success">Paid {count.paid}</span>
        <span className="rounded bg-background px-2 py-1 text-destructive">
          Unpaid {count.unpaid}
        </span>
      </div>
    </div>
  );
}

function QuickAction({
  to,
  icon: Icon,
  label,
}: {
  to: "/products" | "/shops" | "/invoice-maker" | "/liquor-invoice-maker";
  icon: typeof Plus;
  label: string;
}) {
  return (
    <Button asChild variant="outline" className="h-auto justify-start gap-2 px-2.5 py-2 text-xs">
      <Link to={to}>
        <Icon className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate">{label}</span>
      </Link>
    </Button>
  );
}

function EmptyMessage({ children }: { children: string }) {
  return <p className="py-3 text-sm text-muted-foreground">{children}</p>;
}
