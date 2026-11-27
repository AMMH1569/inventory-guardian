import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowDownToLine, Pencil } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CURRENCIES, CURRENCY_LABELS, formatDate, money, type Currency } from "@/lib/inventory";
import { StockMovementEditDialog } from "@/components/stock-movement-edit-dialog";

export const Route = createFileRoute("/_authenticated/stock-in")({
  head: () => ({
    meta: [
      { title: "Stock In — Inventory Management System" },
      {
        name: "description",
        content: "Record incoming inventory with quantity, currency, carry fee and order fee.",
      },
      { property: "og:title", content: "Stock In — Inventory Management System" },
      { property: "og:description", content: "Record incoming inventory and fees." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: StockInPage,
});

const empty = {
  product_id: "",
  quantity: "1",
  currency: "USD" as Currency,
  unit_price: "",
  carry_fee: "",
  carry_fee_currency: "USD" as Currency,
  carry_fee_note: "",
  order_fee: "",
  order_fee_currency: "USD" as Currency,
  order_fee_note: "",
  supplier: "",
  note: "",
  movement_date: new Date().toISOString().slice(0, 10),
};

function StockInPage() {
  const qc = useQueryClient();
  const [form, setForm] = useState({ ...empty });
  const [editingMovementId, setEditingMovementId] = useState<string | null>(null);

  const products = useQuery({
    queryKey: ["products-active"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select("id, name, sku, current_stock, archived_at")
        .order("name");
      if (error) throw error;
      return data;
    },
  });

  const recent = useQuery({
    queryKey: ["stock-in-recent"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("stock_movements")
        .select("*, products(name, sku)")
        .eq("direction", "IN")
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(25);
      if (error) throw error;
      return data;
    },
  });

  const submit = useMutation({
    mutationFn: async () => {
      if (!form.product_id) throw new Error("Choose a product");
      const quantity = Number(form.quantity);
      if (!Number.isInteger(quantity) || quantity <= 0)
        throw new Error("Quantity must be a whole number above zero");
      const { error } = await supabase.rpc("record_stock_movement", {
        _direction: "IN",
        _product_id: form.product_id,
        _quantity: quantity,
        _currency: form.currency,
        _unit_price: form.unit_price ? Number(form.unit_price) : null,
        _carry_fee: form.carry_fee ? Number(form.carry_fee) : 0,
        _carry_fee_currency: form.carry_fee ? form.carry_fee_currency : null,
        _carry_fee_note: form.carry_fee_note || null,
        _order_fee: form.order_fee ? Number(form.order_fee) : 0,
        _order_fee_currency: form.order_fee ? form.order_fee_currency : null,
        _order_fee_note: form.order_fee_note || null,
        _supplier: form.supplier || null,
        _shop_id: null,
        _payment_status: null,
        _note: form.note || null,
        _movement_date: form.movement_date,
        _allow_negative: false,
      } as never);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Stock In recorded");
      setForm({ ...empty });
      qc.invalidateQueries();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const qty = Number(form.quantity) || 0;
  const unit = Number(form.unit_price) || 0;
  const goods = qty * unit;

  return (
    <>
      <PageHeader
        title="Stock In"
        description="Record incoming inventory. Stock increases and the movement is written to history."
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,420px)_1fr]">
        <form
          className="panel space-y-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            submit.mutate();
          }}
        >
          <div className="space-y-2">
            <Label>Product / item</Label>
            <Select
              value={form.product_id}
              onValueChange={(v) => setForm({ ...form, product_id: v })}
            >
              <SelectTrigger>
                <SelectValue placeholder="Choose a product" />
              </SelectTrigger>
              <SelectContent>
                {(products.data ?? [])
                  .filter((product) => !product.archived_at || product.id === form.product_id)
                  .map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name} · {p.sku} ({p.current_stock})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Quantity / bottles</Label>
              <Input
                type="number"
                min={1}
                required
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Date</Label>
              <Input
                type="date"
                value={form.movement_date}
                onChange={(e) => setForm({ ...form, movement_date: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Currency</Label>
              <Select
                value={form.currency}
                onValueChange={(v) => setForm({ ...form, currency: v as Currency })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CURRENCIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {CURRENCY_LABELS[c]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Amount / price per unit</Label>
              <Input
                type="number"
                step="0.01"
                min={0}
                value={form.unit_price}
                onChange={(e) => setForm({ ...form, unit_price: e.target.value })}
              />
            </div>
          </div>

          <fieldset className="space-y-3 rounded-md border border-border p-3">
            <legend className="px-1 text-sm font-medium">Carry fee</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                type="number"
                step="0.01"
                min={0}
                placeholder="Fee amount"
                value={form.carry_fee}
                onChange={(e) => setForm({ ...form, carry_fee: e.target.value })}
              />
              <Select
                value={form.carry_fee_currency}
                onValueChange={(v) => setForm({ ...form, carry_fee_currency: v as Currency })}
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
            <Input
              placeholder="Fee name / description (optional)"
              value={form.carry_fee_note}
              onChange={(e) => setForm({ ...form, carry_fee_note: e.target.value })}
            />
          </fieldset>

          <fieldset className="space-y-3 rounded-md border border-border p-3">
            <legend className="px-1 text-sm font-medium">Order fee</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                type="number"
                step="0.01"
                min={0}
                placeholder="Fee amount"
                value={form.order_fee}
                onChange={(e) => setForm({ ...form, order_fee: e.target.value })}
              />
              <Select
                value={form.order_fee_currency}
                onValueChange={(v) => setForm({ ...form, order_fee_currency: v as Currency })}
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
            <Input
              placeholder="Fee name / description (optional)"
              value={form.order_fee_note}
              onChange={(e) => setForm({ ...form, order_fee_note: e.target.value })}
            />
          </fieldset>

          <div className="space-y-2">
            <Label>Supplier / source</Label>
            <Input
              value={form.supplier}
              onChange={(e) => setForm({ ...form, supplier: e.target.value })}
            />
          </div>

          <div className="space-y-2">
            <Label>Note</Label>
            <Textarea value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </div>

          <div className="rounded-md bg-secondary p-3 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Goods total</span>
              <span className="font-medium">{money(goods, form.currency)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Carry fee</span>
              <span>{money(Number(form.carry_fee) || 0, form.carry_fee_currency)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Order fee</span>
              <span>{money(Number(form.order_fee) || 0, form.order_fee_currency)}</span>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Fees are kept in their own currency and are not converted automatically.
            </p>
          </div>

          <Button type="submit" className="w-full" disabled={submit.isPending}>
            <ArrowDownToLine className="size-4" />
            {submit.isPending ? "Saving…" : "Record Stock In"}
          </Button>
        </form>

        <div className="panel overflow-x-auto">
          <h2 className="p-4 text-sm font-semibold">Recent incoming records</h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Product</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Unit price</TableHead>
                <TableHead className="text-right">Carry fee</TableHead>
                <TableHead className="text-right">Order fee</TableHead>
                <TableHead>Supplier</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(recent.data ?? []).map((m) => (
                <TableRow key={m.id}>
                  <TableCell>{formatDate(m.movement_date)}</TableCell>
                  <TableCell className="font-medium">{m.products?.name ?? "—"}</TableCell>
                  <TableCell className="text-right text-success">+{m.quantity}</TableCell>
                  <TableCell className="text-right">{money(m.unit_price, m.currency)}</TableCell>
                  <TableCell className="text-right">
                    {money(m.carry_fee, m.carry_fee_currency)}
                  </TableCell>
                  <TableCell className="text-right">
                    {money(m.order_fee, m.order_fee_currency)}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{m.supplier ?? "—"}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setEditingMovementId(m.id)}
                    >
                      <Pencil className="mr-1 size-4" /> Edit
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {(recent.data ?? []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                    No incoming records yet.
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </div>
      </div>
      <StockMovementEditDialog
        movement={(recent.data ?? []).find((movement) => movement.id === editingMovementId) ?? null}
        products={products.data ?? []}
        shops={[]}
        onClose={() => setEditingMovementId(null)}
      />
    </>
  );
}
