import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowUpFromLine, Check, ChevronDown } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CURRENCIES, CURRENCY_LABELS, formatDate, money, type Currency } from "@/lib/inventory";

export const Route = createFileRoute("/_authenticated/stock-out")({
  head: () => ({
    meta: [
      { title: "Stock Out — Inventory Management System" },
      {
        name: "description",
        content: "Record outgoing inventory to shops with price and paid or unpaid status.",
      },
      { property: "og:title", content: "Stock Out — Inventory Management System" },
      { property: "og:description", content: "Record outgoing inventory to shops." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: StockOutPage,
});

const empty = {
  product_id: "",
  shop_id: "",
  customer_name: "",
  quantity: "1",
  currency: "USD" as Currency,
  unit_price: "",
  payment_status: "UNPAID" as "PAID" | "UNPAID",
  note: "",
  movement_date: new Date().toISOString().slice(0, 10),
  allow_negative: false,
};

function StockOutPage() {
  const qc = useQueryClient();
  const [form, setForm] = useState({ ...empty });
  const [confirming, setConfirming] = useState(false);
  const [recipientPickerOpen, setRecipientPickerOpen] = useState(false);
  const [recipientSearch, setRecipientSearch] = useState("");

  const products = useQuery({
    queryKey: ["products-active"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select("id, name, sku, current_stock")
        .is("archived_at", null)
        .order("name");
      if (error) throw error;
      return data;
    },
  });

  const shops = useQuery({
    queryKey: ["shops-active"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("shops")
        .select("id, name")
        .is("archived_at", null)
        .order("name");
      if (error) throw error;
      return data;
    },
  });

  const recent = useQuery({
    queryKey: ["stock-out-recent"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("stock_movements")
        .select("*, products(name, sku), shops(name)")
        .eq("direction", "OUT")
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
      if (!form.shop_id && !form.customer_name.trim())
        throw new Error("Choose a shop or enter a customer name");
      const quantity = Number(form.quantity);
      if (!Number.isInteger(quantity) || quantity <= 0)
        throw new Error("Quantity must be a whole number above zero");
      const { error } = await supabase.rpc("record_stock_movement", {
        _direction: "OUT",
        _product_id: form.product_id,
        _quantity: quantity,
        _currency: form.currency,
        _unit_price: form.unit_price ? Number(form.unit_price) : null,
        _carry_fee: 0,
        _carry_fee_currency: null,
        _carry_fee_note: null,
        _order_fee: 0,
        _order_fee_currency: null,
        _order_fee_note: null,
        _supplier: null,
        _shop_id: form.shop_id || null,
        _customer_name: form.shop_id ? null : form.customer_name.trim() || null,
        _payment_status: form.payment_status,
        _note: form.note || null,
        _movement_date: form.movement_date,
        _allow_negative: form.allow_negative,
      } as never);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Stock Out recorded");
      setForm({ ...empty });
      setRecipientSearch("");
      setRecipientPickerOpen(false);
      setConfirming(false);
      qc.invalidateQueries();
    },
    onError: (e: Error) => {
      setConfirming(false);
      toast.error(e.message);
    },
  });

  const selected = (products.data ?? []).find((p) => p.id === form.product_id);
  const shortfall = selected ? Number(form.quantity) > selected.current_stock : false;

  const markPaid = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("stock_movements")
        .update({ payment_status: "PAID" })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Marked as paid");
      qc.invalidateQueries();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <>
      <PageHeader
        title="Stock Out"
        description="Send stock to a shop. Stock decreases and the movement is written to history."
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,420px)_1fr]">
        <form
          className="panel space-y-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            setConfirming(true);
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="stock-out-recipient">Shop or customer</Label>
            <Popover
              open={recipientPickerOpen}
              onOpenChange={(open) => {
                setRecipientPickerOpen(open);
                if (open) setRecipientSearch(form.customer_name);
              }}
            >
              <PopoverTrigger asChild>
                <Button
                  id="stock-out-recipient"
                  type="button"
                  variant="outline"
                  role="combobox"
                  aria-expanded={recipientPickerOpen}
                  className="w-full justify-between font-normal"
                >
                  <span className={form.customer_name ? "truncate" : "truncate text-muted-foreground"}>
                    {form.customer_name || "Choose a shop or type a customer name"}
                  </span>
                  <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                className="w-[--radix-popover-trigger-width] p-0"
                align="start"
              >
                <Command shouldFilter>
                  <CommandInput
                    placeholder="Search shops or type a customer name..."
                    value={recipientSearch}
                    onValueChange={(value) => {
                      setRecipientSearch(value);
                      const matchingShop = (shops.data ?? []).find(
                        (shop) => shop.name.toLowerCase() === value.trim().toLowerCase(),
                      );
                      setForm({
                        ...form,
                        customer_name: value,
                        shop_id: matchingShop?.id ?? "",
                      });
                    }}
                  />
                  <CommandList>
                    <CommandEmpty>
                      {recipientSearch.trim()
                        ? "No matching shops. Use the typed customer name below."
                        : "No shops found. Type a customer name above."}
                    </CommandEmpty>
                    {(shops.data ?? []).length > 0 && (
                      <CommandGroup heading="Shops">
                        {(shops.data ?? []).map((shop) => (
                          <CommandItem
                            key={shop.id}
                            value={shop.name}
                            onSelect={() => {
                              setForm({
                                ...form,
                                customer_name: shop.name,
                                shop_id: shop.id,
                              });
                              setRecipientSearch(shop.name);
                              setRecipientPickerOpen(false);
                            }}
                          >
                            <Check
                              className={`mr-2 h-4 w-4 ${
                                form.shop_id === shop.id ? "opacity-100" : "opacity-0"
                              }`}
                            />
                            {shop.name}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    )}
                    {recipientSearch.trim() &&
                      !(shops.data ?? []).some(
                        (shop) =>
                          shop.name.toLowerCase() === recipientSearch.trim().toLowerCase(),
                      ) && (
                        <CommandGroup heading="Customer">
                          <CommandItem
                            value={`customer ${recipientSearch}`}
                            onSelect={() => {
                              setForm({
                                ...form,
                                customer_name: recipientSearch.trim(),
                                shop_id: "",
                              });
                              setRecipientPickerOpen(false);
                            }}
                          >
                            Use “{recipientSearch.trim()}” as customer
                          </CommandItem>
                        </CommandGroup>
                      )}
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          </div>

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
                {(products.data ?? []).map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name} · {p.sku} ({p.current_stock} in stock)
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Quantity</Label>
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
              <Label>Price per unit</Label>
              <Input
                type="number"
                step="0.01"
                min={0}
                value={form.unit_price}
                onChange={(e) => setForm({ ...form, unit_price: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label>Payment status</Label>
            <Select
              value={form.payment_status}
              onValueChange={(v) => setForm({ ...form, payment_status: v as "PAID" | "UNPAID" })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="PAID">PAID</SelectItem>
                <SelectItem value="UNPAID">UNPAID</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Note</Label>
            <Textarea value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </div>

          {shortfall ? (
            <label className="flex items-start gap-2 rounded-md bg-destructive/10 p-3 text-sm">
              <Checkbox
                checked={form.allow_negative}
                onCheckedChange={(c) => setForm({ ...form, allow_negative: c === true })}
                className="mt-0.5"
              />
              <span>
                This is more than the {selected?.current_stock} currently in stock. Tick to allow
                the stock level to go negative — this is recorded in the history.
              </span>
            </label>
          ) : null}

          <div className="rounded-md bg-secondary p-3 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Sale total</span>
              <span className="font-medium">
                {money((Number(form.quantity) || 0) * (Number(form.unit_price) || 0), form.currency)}
              </span>
            </div>
          </div>

          <Button type="submit" className="w-full" disabled={submit.isPending}>
            <ArrowUpFromLine className="size-4" />
            {submit.isPending ? "Saving…" : "Record Stock Out"}
          </Button>
        </form>

        <div className="panel overflow-x-auto">
          <h2 className="p-4 text-sm font-semibold">Recent outgoing records</h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Shop</TableHead>
                <TableHead>Product</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Price</TableHead>
                <TableHead>Payment</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(recent.data ?? []).map((m) => (
                <TableRow key={m.id}>
                  <TableCell>{formatDate(m.movement_date)}</TableCell>
                  <TableCell>{m.shops?.name ?? m.customer_name ?? "—"}</TableCell>
                  <TableCell className="font-medium">{m.products?.name ?? "—"}</TableCell>
                  <TableCell className="text-right">−{m.quantity}</TableCell>
                  <TableCell className="text-right">{money(m.unit_price, m.currency)}</TableCell>
                  <TableCell>
                    <Badge variant={m.payment_status === "PAID" ? "default" : "destructive"}>
                      {m.payment_status ?? "—"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    {m.payment_status === "UNPAID" ? (
                      <Button size="sm" variant="outline" onClick={() => markPaid.mutate(m.id)}>
                        Mark paid
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
              {(recent.data ?? []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                    No outgoing records yet.
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </div>
      </div>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm this stock adjustment</AlertDialogTitle>
            <AlertDialogDescription>
              {form.quantity} × {selected?.name ?? "item"} will leave your inventory and be recorded
              against {form.customer_name || "the selected shop"} as {form.payment_status}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => submit.mutate()}>Confirm</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
