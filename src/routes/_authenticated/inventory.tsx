import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Download, Search } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { getLocalDateString } from "@/lib/date";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { downloadBlob, formatDate, toCsv } from "@/lib/inventory";
import { UNITS } from "@/lib/invoice-maker/invoice-pdf";

export const Route = createFileRoute("/_authenticated/inventory")({
  head: () => ({
    meta: [
      { title: "Inventory — Air Cargo and Liquor Distribution" },
      {
        name: "description",
        content: "Current stock levels with search, filters and low-stock alerts.",
      },
      { property: "og:title", content: "Inventory — Air Cargo and Liquor Distribution" },
      { property: "og:description", content: "Current stock levels with search and filters." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: InventoryPage,
});

const PAGE_SIZE = 15;

function InventoryPage() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [category, setCategory] = useState("all");
  const [unit, setUnit] = useState("all");
  const [sort, setSort] = useState("name");
  const [page, setPage] = useState(1);

  const { data, isLoading } = useQuery({
    queryKey: ["inventory"],
    queryFn: async () => {
      const [products, lastMoves] = await Promise.all([
        supabase
          .from("products")
          .select("*, categories(name), brands(name)")
          .is("archived_at", null)
          .order("name"),
        supabase
          .from("stock_movements")
          .select("product_id, direction, quantity, unit, movement_date, created_at")
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .limit(1000),
      ]);
      if (products.error) throw products.error;
      if (lastMoves.error) throw lastMoves.error;
      const latest = new Map<
        string,
        { direction: string; quantity: number; unit: string; date: string }
      >();
      for (const m of lastMoves.data ?? []) {
        if (!latest.has(m.product_id)) {
          latest.set(m.product_id, {
            direction: m.direction,
            quantity: m.quantity,
            unit: m.unit,
            date: m.movement_date,
          });
        }
      }
      return { products: products.data ?? [], latest };
    },
  });

  const categories = useMemo(
    () =>
      Array.from(
        new Set((data?.products ?? []).map((p) => p.categories?.name).filter(Boolean) as string[]),
      ),
    [data],
  );

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = data?.products ?? [];
    if (q)
      list = list.filter(
        (p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q),
      );
    if (category !== "all") list = list.filter((p) => p.categories?.name === category);
    if (unit !== "all") list = list.filter((p) => p.unit === unit);
    if (status === "low")
      list = list.filter((p) => p.current_stock > 0 && p.current_stock <= p.min_stock);
    if (status === "out") list = list.filter((p) => p.current_stock <= 0);
    if (status === "ok") list = list.filter((p) => p.current_stock > p.min_stock);
    return [...list].sort((a, b) => {
      if (sort === "stock-asc") return a.current_stock - b.current_stock;
      if (sort === "stock-desc") return b.current_stock - a.current_stock;
      if (sort === "updated")
        return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
      return a.name.localeCompare(b.name);
    });
  }, [data, search, status, category, unit, sort]);

  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  function exportCsv() {
    downloadBlob(
      toCsv(
        rows.map((p) => ({
          product: p.name,
          sku: p.sku,
          category: p.categories?.name ?? "",
          brand: p.brands?.name ?? "",
          unit: p.unit,
          current_stock: p.current_stock,
          min_stock: p.min_stock,
          updated_at: p.updated_at,
        })),
      ),
      `inventory-${getLocalDateString()}.csv`,
      "text/csv",
    );
  }

  return (
    <>
      <PageHeader
        title="Inventory"
        description="Live stock for every active product."
        actions={
          <Button size="sm" variant="outline" onClick={exportCsv}>
            <Download className="size-4" /> Export CSV
          </Button>
        }
      />

      <div className="panel mb-4 flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-56 flex-1">
          <Label className="mb-1.5 block text-xs">Search</Label>
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder="Product or SKU"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
        </div>
        <div>
          <Label className="mb-1.5 block text-xs">Unit</Label>
          <Select
            value={unit}
            onValueChange={(value) => {
              setUnit(value);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All units</SelectItem>
              {UNITS.map((value) => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="mb-1.5 block text-xs">Stock status</Label>
          <Select
            value={status}
            onValueChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              <SelectItem value="ok">In stock</SelectItem>
              <SelectItem value="low">Low stock</SelectItem>
              <SelectItem value="out">Out of stock</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="mb-1.5 block text-xs">Category</Label>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All categories</SelectItem>
              {categories.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="mb-1.5 block text-xs">Sort</Label>
          <Select value={sort} onValueChange={setSort}>
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="name">Name</SelectItem>
              <SelectItem value="stock-asc">Stock (low first)</SelectItem>
              <SelectItem value="stock-desc">Stock (high first)</SelectItem>
              <SelectItem value="updated">Recently updated</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="panel overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead>SKU</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Brand</TableHead>
              <TableHead>Unit</TableHead>
              <TableHead className="text-right">Quantity</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Last movement</TableHead>
              <TableHead>Updated</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={9} className="py-8 text-center text-muted-foreground">
                  Loading…
                </TableCell>
              </TableRow>
            ) : null}
            {current.map((p) => {
              const last = data?.latest.get(p.id);
              const low = p.current_stock > 0 && p.current_stock <= p.min_stock;
              return (
                <TableRow key={p.id} className={low ? "bg-warning/10" : ""}>
                  <TableCell className="font-medium">{p.name}</TableCell>
                  <TableCell className="text-muted-foreground">{p.sku}</TableCell>
                  <TableCell>{p.categories?.name ?? "—"}</TableCell>
                  <TableCell>{p.brands?.name ?? "—"}</TableCell>
                  <TableCell>{p.unit}</TableCell>
                  <TableCell className="text-right font-semibold">{p.current_stock}</TableCell>
                  <TableCell>
                    {p.current_stock <= 0 ? (
                      <Badge variant="destructive">Out of stock</Badge>
                    ) : low ? (
                      <Badge variant="outline">Low stock</Badge>
                    ) : (
                      <Badge>In stock</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {last
                      ? `${last.direction} ${last.quantity} ${last.unit} · ${formatDate(last.date)}`
                      : "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDate(p.updated_at)}
                  </TableCell>
                </TableRow>
              );
            })}
            {!isLoading && current.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="py-8 text-center text-muted-foreground">
                  No products match these filters.
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>

      <div className="mt-4 flex items-center justify-between text-sm">
        <p className="text-muted-foreground">
          {rows.length} products · page {page} of {pageCount}
        </p>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= pageCount}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      </div>
    </>
  );
}
