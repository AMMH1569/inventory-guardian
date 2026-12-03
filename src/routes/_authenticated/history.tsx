import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Download, FileJson, Printer } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { downloadBlob, formatDate, formatDateTime, money, toCsv } from "@/lib/inventory";
import { UNITS } from "@/lib/invoice-maker/invoice-pdf";

export const Route = createFileRoute("/_authenticated/history")({
  head: () => ({
    meta: [
      { title: "History — Air Cargo and Liquor Distribution" },
      {
        name: "description",
        content:
          "Complete inventory history filtered by date, month, shop, product, admin and payment status.",
      },
      { property: "og:title", content: "History — Air Cargo and Liquor Distribution" },
      { property: "og:description", content: "Complete inventory movement history with filters." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: HistoryPage,
});

const ALL = "all";

function HistoryPage() {
  const [date, setDate] = useState("");
  const [month, setMonth] = useState("");
  const [shop, setShop] = useState(ALL);
  const [product, setProduct] = useState(ALL);
  const [admin, setAdmin] = useState(ALL);
  const [direction, setDirection] = useState(ALL);
  const [payment, setPayment] = useState(ALL);
  const [unit, setUnit] = useState(ALL);

  const movements = useQuery({
    queryKey: ["history"],
    queryFn: async () => {
      const [movementsRes, profilesRes] = await Promise.all([
        supabase
          .from("stock_movements")
          .select("*, products(name, sku), shops(name)")
          .order("movement_date", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(2000),
        supabase.from("profiles").select("id, email, full_name"),
      ]);
      if (movementsRes.error) throw movementsRes.error;
      if (profilesRes.error) throw profilesRes.error;
      const byId = new Map((profilesRes.data ?? []).map((p) => [p.id, p]));
      return (movementsRes.data ?? []).map((m) => ({
        ...m,
        profiles: m.created_by ? (byId.get(m.created_by) ?? null) : null,
      }));
    },
  });

  const audits = useQuery({
    queryKey: ["audit-history"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("audit_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return data;
    },
  });

  const shops = useMemo(
    () =>
      Array.from(
        new Map(
          (movements.data ?? []).flatMap((m) => {
            if (m.shop_id && m.shops?.name) return [[m.shop_id, m.shops.name]];
            if (m.customer_name) return [[`customer:${m.customer_name}`, m.customer_name]];
            return [];
          }),
        ),
      ),
    [movements.data],
  );

  const products = useMemo(
    () =>
      Array.from(
        new Map(
          (movements.data ?? [])
            .filter((m) => m.products?.name)
            .map((m) => [m.product_id, m.products!.name]),
        ),
      ),
    [movements.data],
  );

  const admins = useMemo(
    () =>
      Array.from(
        new Set(
          (movements.data ?? [])
            .map((m) => (m.profiles as { email?: string } | null)?.email)
            .filter(Boolean) as string[],
        ),
      ),
    [movements.data],
  );

  const rows = useMemo(() => {
    return (movements.data ?? []).filter((m) => {
      if (date && m.movement_date !== date) return false;
      if (month && !m.movement_date.startsWith(month)) return false;
      if (shop !== ALL) {
        if (shop.startsWith("customer:")) {
          if (m.customer_name !== shop.slice("customer:".length)) return false;
        } else if (m.shop_id !== shop) {
          return false;
        }
      }
      if (product !== ALL && m.product_id !== product) return false;
      if (unit !== ALL && m.unit !== unit) return false;
      if (direction !== ALL && m.direction !== direction) return false;
      if (payment !== ALL && m.payment_status !== payment) return false;
      if (admin !== ALL && (m.profiles as { email?: string } | null)?.email !== admin) return false;
      return true;
    });
  }, [movements.data, date, month, shop, product, unit, direction, payment, admin]);

  const exportRows = () =>
    rows.map((m) => ({
      date: m.movement_date,
      time: new Date(m.created_at).toLocaleTimeString(),
      admin: (m.profiles as { email?: string } | null)?.email ?? "",
      made_by: m.created_by_code ?? "",
      action: m.direction === "IN" ? "Stock In" : "Stock Out",
      product: m.products?.name ?? "",
      sku: m.products?.sku ?? "",
      quantity: m.quantity,
      unit: m.unit,
      direction: m.direction,
      shop: m.shops?.name ?? m.customer_name ?? "",
      currency: m.currency,
      unit_price: m.unit_price ?? "",
      carry_fee: m.carry_fee,
      order_fee: m.order_fee,
      payment_status: m.payment_status ?? "",
      note: m.note ?? "",
      voided: m.deleted_at ? "yes" : "no",
    }));

  const reset = () => {
    setDate("");
    setMonth("");
    setShop(ALL);
    setProduct(ALL);
    setUnit(ALL);
    setAdmin(ALL);
    setDirection(ALL);
    setPayment(ALL);
  };

  return (
    <>
      <PageHeader
        title="History"
        description="Every inventory event, with the staff code of the person who recorded it."
        actions={
          <>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                downloadBlob(
                  toCsv(exportRows()),
                  `history-${new Date().toISOString().slice(0, 10)}.csv`,
                  "text/csv",
                )
              }
            >
              <Download className="size-4" /> CSV
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                downloadBlob(
                  JSON.stringify(exportRows(), null, 2),
                  `history-${new Date().toISOString().slice(0, 10)}.json`,
                  "application/json",
                )
              }
            >
              <FileJson className="size-4" /> JSON
            </Button>
            <Button size="sm" variant="outline" onClick={() => window.print()}>
              <Printer className="size-4" /> Print
            </Button>
          </>
        }
      />

      <Tabs defaultValue="movements">
        <TabsList className="mb-4">
          <TabsTrigger value="movements">Stock movements</TabsTrigger>
          <TabsTrigger value="audit">Audit log</TabsTrigger>
        </TabsList>

        <TabsContent value="movements">
          <div className="panel mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <Label className="mb-1.5 block text-xs">Date</Label>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Month</Label>
              <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Shop or customer</Label>
              <Select value={shop} onValueChange={setShop}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All recipients</SelectItem>
                  {shops.map(([id, name]) => (
                    <SelectItem key={id} value={id}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Product</Label>
              <Select value={product} onValueChange={setProduct}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All products</SelectItem>
                  {products.map(([id, name]) => (
                    <SelectItem key={id} value={id}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Unit</Label>
              <Select value={unit} onValueChange={setUnit}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All units</SelectItem>
                  {UNITS.map((value) => (
                    <SelectItem key={value} value={value}>
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Admin</Label>
              <Select value={admin} onValueChange={setAdmin}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All admins</SelectItem>
                  {admins.map((a) => (
                    <SelectItem key={a} value={a}>
                      {a}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Direction</Label>
              <Select value={direction} onValueChange={setDirection}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>IN and OUT</SelectItem>
                  <SelectItem value="IN">IN only</SelectItem>
                  <SelectItem value="OUT">OUT only</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Payment</Label>
              <Select value={payment} onValueChange={setPayment}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Any</SelectItem>
                  <SelectItem value="PAID">PAID</SelectItem>
                  <SelectItem value="UNPAID">UNPAID</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-end">
              <Button variant="outline" className="w-full" onClick={reset}>
                Clear filters
              </Button>
            </div>
          </div>

          <div className="panel overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Time</TableHead>
                  <TableHead>Made by</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead>Shop</TableHead>
                  <TableHead className="text-right">Price</TableHead>
                  <TableHead>Payment</TableHead>
                  <TableHead>Note</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((m) => (
                  <TableRow key={m.id} className={m.deleted_at ? "line-through opacity-60" : ""}>
                    <TableCell>{formatDate(m.movement_date)}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {new Date(m.created_at).toLocaleTimeString(undefined, {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </TableCell>
                    <TableCell className="font-mono text-muted-foreground">
                      {m.created_by_code ?? "—"}
                    </TableCell>
                    <TableCell>
                      <Badge variant={m.direction === "IN" ? "default" : "secondary"}>
                        {m.direction}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-medium">{m.products?.name ?? "—"}</TableCell>
                    <TableCell className="text-right">
                      {m.direction === "IN" ? "+" : "−"}
                      {m.quantity} {m.unit}
                    </TableCell>
                    <TableCell>{m.shops?.name ?? m.customer_name ?? "—"}</TableCell>
                    <TableCell className="text-right">{money(m.unit_price, m.currency)}</TableCell>
                    <TableCell>
                      {m.payment_status ? (
                        <Badge variant={m.payment_status === "PAID" ? "default" : "destructive"}>
                          {m.payment_status}
                        </Badge>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="max-w-40 truncate text-muted-foreground">
                      {m.note ?? "—"}
                    </TableCell>
                  </TableRow>
                ))}
                {rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={10} className="py-8 text-center text-muted-foreground">
                      No records match these filters.
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">{rows.length} records</p>
        </TabsContent>

        <TabsContent value="audit">
          <div className="panel overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Admin</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Area</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(audits.data ?? []).map((a) => (
                  <TableRow key={a.id}>
                    <TableCell>{formatDateTime(a.created_at)}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {a.actor_email ?? "system"}
                    </TableCell>
                    <TableCell className="font-medium">{a.action}</TableCell>
                    <TableCell className="text-muted-foreground">{a.entity}</TableCell>
                  </TableRow>
                ))}
                {(audits.data ?? []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                      No activity recorded yet.
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      </Tabs>
    </>
  );
}
