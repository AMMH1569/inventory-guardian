import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowUpFromLine, Check, ChevronDown, Pencil, Plus, Trash2 } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CURRENCIES, CURRENCY_LABELS, formatDate, money, type Currency } from "@/lib/inventory";
import { StockMovementEditDialog } from "@/components/stock-movement-edit-dialog";
import { normalizeInventoryDefaults, useSharedSettings } from "@/lib/shared-settings";
import { calculateLiquorBottlePrice } from "@/lib/liquor-pricing";
import { getCurrentStaffCode } from "@/lib/staff-code";
import {
  DEFAULT_UNIT,
  getInventoryProductUnit,
  isUnit,
  UNITS,
  type Unit,
} from "@/lib/invoice-maker/units";

export const Route = createFileRoute("/_authenticated/stock-out")({
  head: () => ({
    meta: [
      { title: "Stock Out — Air Cargo and Liquor Distribution" },
      {
        name: "description",
        content: "Record outgoing inventory to shops with price and paid or unpaid status.",
      },
      { property: "og:title", content: "Stock Out — Air Cargo and Liquor Distribution" },
      { property: "og:description", content: "Record outgoing inventory to shops." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: StockOutPage,
});

const newStockOutItem = (id: string = crypto.randomUUID()) => ({
  id,
  product_id: "",
  quantity: "1",
  unit_price: "",
  unit: DEFAULT_UNIT,
});

const empty = {
  shop_id: "",
  customer_name: "",
  currency: "USD" as Currency,
  payment_status: "UNPAID" as "PAID" | "UNPAID",
  note: "",
  movement_date: new Date().toISOString().slice(0, 10),
};

function StockOutPage() {
  const qc = useQueryClient();
  const sharedSettings = useSharedSettings();
  const staffCodeQuery = useQuery({
    queryKey: ["current-staff-code"],
    queryFn: getCurrentStaffCode,
  });
  const defaults = normalizeInventoryDefaults(sharedSettings.data?.["inventory_defaults"]);
  const [form, setForm] = useState(() => ({
    ...empty,
    items: [newStockOutItem("initial-stock-out-item")],
  }));
  const defaultsApplied = useRef(false);
  const isSubmittingRef = useRef(false);
  const [editingMovementId, setEditingMovementId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [recipientPickerOpen, setRecipientPickerOpen] = useState(false);
  const [recipientSearch, setRecipientSearch] = useState("");
  const [openProductId, setOpenProductId] = useState<string | null>(null);

  useEffect(() => {
    if (!sharedSettings.isSuccess || defaultsApplied.current) return;
    defaultsApplied.current = true;
    setForm((current) => ({
      ...current,
      currency: defaults.stock_out_currency,
      payment_status: defaults.stock_out_payment_status,
    }));
  }, [sharedSettings.isSuccess, defaults]);

  const products = useQuery({
    queryKey: ["products-active"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select(
          "id, name, sku, unit, current_stock, cost_amount, archived_at, category:categories(name)",
        )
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
        .select("*, products(name, sku, unit, category:categories(name)), shops(name)")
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
      if (!staffCodeQuery.data) {
        throw new Error("Ask an administrator to assign your staff code before recording stock.");
      }
      if (!sharedSettings.isSuccess) {
        throw new Error(
          sharedSettings.error instanceof Error
            ? `Could not load shared settings: ${sharedSettings.error.message}`
            : "Shared settings are still loading",
        );
      }
      if (!form.shop_id && !form.customer_name.trim())
        throw new Error("Choose a shop or enter a customer name");
      if (form.items.length === 0) throw new Error("Add at least one product");
      if (form.items.some((item) => item.unit === "bottle") && form.currency !== "MMK")
        throw new Error(
          "Liquor bottle prices are calculated in MMK. Set the order currency to MMK.",
        );
      for (const [index, item] of form.items.entries()) {
        if (!item.product_id) throw new Error(`Choose a product for item ${index + 1}`);
        if (!isUnit(item.unit)) throw new Error(`Choose a valid unit for item ${index + 1}`);
        const quantity = Number(item.quantity);
        if (!Number.isInteger(quantity) || quantity <= 0)
          throw new Error(`Quantity for item ${index + 1} must be a whole number above zero`);
      }
      const stockItems = form.items.map((item) => {
        const product = products.data?.find((candidate) => candidate.id === item.product_id);
        if (!product) throw new Error("A selected product is no longer available");
        return {
          product_id: item.product_id,
          quantity: Number(item.quantity),
          unit_price: item.unit_price ? Number(item.unit_price) : null,
          unit: item.unit,
          allow_negative: true,
        };
      });
      const { error } = await supabase.rpc("record_stock_out_batch", {
        _items: stockItems,
        _currency: form.currency,
        _shop_id: form.shop_id || null,
        _customer_name: form.shop_id ? null : form.customer_name.trim() || null,
        _payment_status: form.payment_status,
        _note: form.note || null,
        _movement_date: form.movement_date,
      } as never);
      if (error) throw error;
    },
    onSuccess: () => {
      isSubmittingRef.current = false;
      toast.success(
        `${form.items.length} stock-out item${form.items.length === 1 ? "" : "s"} recorded`,
      );
      setForm({
        ...empty,
        currency: defaults.stock_out_currency,
        payment_status: defaults.stock_out_payment_status,
        items: [newStockOutItem()],
      });
      setRecipientSearch("");
      setRecipientPickerOpen(false);
      setConfirming(false);
      qc.invalidateQueries();
    },
    onError: (e: Error) => {
      isSubmittingRef.current = false;
      setConfirming(false);
      toast.error(e.message);
    },
  });

  const updateItem = (id: string, patch: Partial<ReturnType<typeof newStockOutItem>>) => {
    setForm((current) => ({
      ...current,
      items: current.items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    }));
  };
  const saleTotal = form.items.reduce(
    (total, item) => total + (Number(item.quantity) || 0) * (Number(item.unit_price) || 0),
    0,
  );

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
        description="Send one or more products to a shop or customer in a single order."
      />
      {sharedSettings.isError ? (
        <p
          role="alert"
          className="mb-4 rounded-md border border-destructive/40 p-3 text-sm text-destructive"
        >
          Could not load shared defaults: {sharedSettings.error.message}
        </p>
      ) : null}
      {staffCodeQuery.isError ? (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {staffCodeQuery.error.message}
        </p>
      ) : null}
      {products.isError ? (
        <p role="alert" className="mb-4 text-sm text-destructive">
          Could not load products: {products.error.message}
        </p>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,420px)_1fr]">
        <form
          className="panel space-y-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            setConfirming(true);
          }}
        >
          <div className="rounded-md bg-muted px-3 py-2 text-sm">
            Staff code:{" "}
            <span className="font-mono font-semibold">
              {staffCodeQuery.data || (staffCodeQuery.isLoading ? "Loading…" : "Not assigned")}
            </span>
          </div>
          {staffCodeQuery.isSuccess && !staffCodeQuery.data ? (
            <p className="text-sm text-destructive">
              Ask an administrator to assign your unique staff code.
            </p>
          ) : null}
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
                  <span
                    className={form.customer_name ? "truncate" : "truncate text-muted-foreground"}
                  >
                    {form.customer_name || "Choose a shop or type a customer name"}
                  </span>
                  <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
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
                        (shop) => shop.name.toLowerCase() === recipientSearch.trim().toLowerCase(),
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

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <Label>Products</Label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setForm((current) => ({
                    ...current,
                    items: [...current.items, newStockOutItem()],
                  }))
                }
              >
                <Plus className="size-4" /> Add product
              </Button>
            </div>
            {form.items.map((item, index) => {
              const selected = (products.data ?? []).find(
                (product) => product.id === item.product_id,
              );
              const projectedStock =
                selected === undefined
                  ? null
                  : selected.current_stock - (Number(item.quantity) || 0);
              return (
                <div key={item.id} className="space-y-3 rounded-md border border-border p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">Item {index + 1}</span>
                    {form.items.length > 1 && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Remove item ${index + 1}`}
                        onClick={() =>
                          setForm((current) => ({
                            ...current,
                            items: current.items.filter(
                              (currentItem) => currentItem.id !== item.id,
                            ),
                          }))
                        }
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor={`stock-out-product-${item.id}`}>Product / item</Label>
                    <Popover
                      open={openProductId === item.id}
                      onOpenChange={(open) => setOpenProductId(open ? item.id : null)}
                    >
                      <PopoverTrigger asChild>
                        <Button
                          id={`stock-out-product-${item.id}`}
                          type="button"
                          variant="outline"
                          role="combobox"
                          aria-expanded={openProductId === item.id}
                          className="w-full justify-between font-normal"
                        >
                          <span
                            className={selected ? "truncate" : "truncate text-muted-foreground"}
                          >
                            {selected
                              ? `${selected.name} · ${selected.sku} · Qty in stock: ${
                                  selected.current_stock
                                } ${
                                  getInventoryProductUnit(
                                    selected.unit,
                                    selected.category?.name,
                                    selected.name,
                                  ) ?? selected.unit
                                }`
                              : "Choose a product"}
                          </span>
                          <ChevronDown className="ml-2 size-4 shrink-0 opacity-50" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent
                        className="w-[--radix-popover-trigger-width] p-0"
                        align="start"
                      >
                        <Command>
                          <CommandInput placeholder="Search products..." />
                          <CommandList>
                            <CommandEmpty>
                              {products.isLoading
                                ? "Loading products..."
                                : "No active products available."}
                            </CommandEmpty>
                            <CommandGroup>
                              {(products.data ?? [])
                                .filter(
                                  (product) =>
                                    product.id === item.product_id ||
                                    (!product.archived_at &&
                                      !form.items.some((other) => other.product_id === product.id)),
                                )
                                .map((product) => (
                                  <CommandItem
                                    key={product.id}
                                    value={`${product.name} ${product.sku} ${
                                      getInventoryProductUnit(
                                        product.unit,
                                        product.category?.name,
                                        product.name,
                                      ) ?? product.unit
                                    }`}
                                    onSelect={() => {
                                      if (!isUnit(product.unit)) {
                                        toast.error("This product has an unsupported unit");
                                        return;
                                      }
                                      const selectedUnit =
                                        product.current_stock === 0
                                          ? getInventoryProductUnit(
                                              product.unit,
                                              product.category?.name,
                                              product.name,
                                            )
                                          : product.unit;
                                      if (!selectedUnit) {
                                        toast.error("This product has an unsupported unit");
                                        return;
                                      }
                                      const bottlePrice =
                                        selectedUnit === "bottle"
                                          ? calculateLiquorBottlePrice(
                                              product.cost_amount,
                                              defaults.liquor_exchange_rate,
                                            )
                                          : null;
                                      if (selectedUnit === "bottle" && bottlePrice === null) {
                                        toast.error(
                                          "Set this product's cost and the liquor exchange rate in Settings to calculate its bottle price. You can enter a price manually.",
                                        );
                                      }
                                      setForm((current) => ({
                                        ...current,
                                        currency:
                                          selectedUnit === "bottle" ? "MMK" : current.currency,
                                        items: current.items.map((currentItem) =>
                                          currentItem.id === item.id
                                            ? {
                                                ...currentItem,
                                                product_id: product.id,
                                                unit: selectedUnit,
                                                unit_price:
                                                  selectedUnit === "bottle"
                                                    ? (bottlePrice?.toFixed(2) ?? "")
                                                    : "",
                                              }
                                            : currentItem,
                                        ),
                                      }));
                                      setOpenProductId(null);
                                    }}
                                  >
                                    <Check
                                      className={`mr-2 size-4 ${
                                        product.id === item.product_id ? "opacity-100" : "opacity-0"
                                      }`}
                                    />
                                    <span className="flex-1 truncate">
                                      {product.name} · {product.sku} ·{" "}
                                      {getInventoryProductUnit(
                                        product.unit,
                                        product.category?.name,
                                        product.name,
                                      ) ?? product.unit}
                                    </span>
                                    <span className="ml-2 shrink-0 text-xs text-muted-foreground">
                                      Qty in stock: {product.current_stock} {product.unit}
                                    </span>
                                  </CommandItem>
                                ))}
                            </CommandGroup>
                          </CommandList>
                        </Command>
                      </PopoverContent>
                    </Popover>
                    {form.items.some((item) => item.unit === "bottle") ? (
                      <p className="text-xs text-muted-foreground">
                        Bottle prices use the formula; all item prices in this order are in MMK.
                      </p>
                    ) : null}
                  </div>
                  <div className="space-y-3">
                    <div className="space-y-2">
                      <Label htmlFor={`stock-out-quantity-${item.id}`}>Quantity</Label>
                      <Input
                        id={`stock-out-quantity-${item.id}`}
                        type="number"
                        min={1}
                        required
                        value={item.quantity}
                        onChange={(event) => updateItem(item.id, { quantity: event.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`stock-out-unit-${item.id}`}>Unit</Label>
                      <Select
                        value={item.unit}
                        onValueChange={(unit: Unit) => {
                          const bottlePrice =
                            unit === "bottle" && selected
                              ? calculateLiquorBottlePrice(
                                  selected.cost_amount,
                                  defaults.liquor_exchange_rate,
                                )
                              : null;
                          if (unit === "bottle" && bottlePrice === null) {
                            toast.error(
                              "Set this product's cost and the liquor exchange rate in Settings to calculate its bottle price. You can enter a price manually.",
                            );
                          }
                          setForm((current) => ({
                            ...current,
                            currency: unit === "bottle" ? "MMK" : current.currency,
                            items: current.items.map((currentItem) =>
                              currentItem.id === item.id
                                ? {
                                    ...currentItem,
                                    unit,
                                    unit_price:
                                      unit === "bottle"
                                        ? (bottlePrice?.toFixed(2) ?? "")
                                        : item.unit === "bottle"
                                          ? ""
                                          : currentItem.unit_price,
                                  }
                                : currentItem,
                            ),
                          }));
                        }}
                      >
                        <SelectTrigger id={`stock-out-unit-${item.id}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {UNITS.map((unit) => (
                            <SelectItem key={unit} value={unit}>
                              {unit}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`stock-out-price-${item.id}`}>
                        Price per {item.unit}
                      </Label>
                      <Input
                        id={`stock-out-price-${item.id}`}
                        type="number"
                        step="0.01"
                        min={0}
                        value={item.unit_price}
                        onChange={(event) =>
                          updateItem(item.id, { unit_price: event.target.value })
                        }
                      />
                    </div>
                  </div>
                  {selected && projectedStock !== null && projectedStock < 0 && (
                    <p className="rounded-md bg-destructive/10 p-3 text-sm">
                      This stock-out will leave {selected.name} at {projectedStock}{" "}
                      {item.unit}.
                      Negative stock is recorded and future stock-in will add to this balance.
                    </p>
                  )}
                </div>
              );
            })}
          </section>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="stock-out-date">Date</Label>
              <Input
                id="stock-out-date"
                type="date"
                value={form.movement_date}
                onChange={(e) => setForm({ ...form, movement_date: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="stock-out-currency">Currency</Label>
              <Select
                value={form.currency}
                onValueChange={(v) => setForm({ ...form, currency: v as Currency })}
                disabled={form.items.some((item) => item.unit === "bottle")}
              >
                <SelectTrigger id="stock-out-currency">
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
            <Textarea
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
            />
          </div>

          <div className="rounded-md bg-secondary p-3 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Order total</span>
              <span className="font-medium">{money(saleTotal, form.currency)}</span>
            </div>
          </div>

          <Button
            type="submit"
            className="w-full"
            disabled={submit.isPending || !staffCodeQuery.data}
          >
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
                <TableHead>Made by</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(recent.data ?? []).map((m) => (
                <TableRow key={m.id}>
                  <TableCell>{formatDate(m.movement_date)}</TableCell>
                  <TableCell>{m.shops?.name ?? m.customer_name ?? "—"}</TableCell>
                  <TableCell className="font-medium">{m.products?.name ?? "—"}</TableCell>
                  <TableCell className="text-right">
                    −{m.quantity}{" "}
                    {getInventoryProductUnit(
                      m.products?.unit,
                      m.products?.category?.name,
                      m.products?.name,
                    ) ?? m.unit}
                  </TableCell>
                  <TableCell className="text-right">{money(m.unit_price, m.currency)}</TableCell>
                  <TableCell>
                    <Badge variant={m.payment_status === "PAID" ? "default" : "destructive"}>
                      {m.payment_status ?? "—"}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-mono">{m.created_by_code ?? "—"}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setEditingMovementId(m.id)}
                      >
                        <Pencil className="mr-1 size-4" /> Edit
                      </Button>
                      {m.payment_status === "UNPAID" ? (
                        <Button size="sm" variant="outline" onClick={() => markPaid.mutate(m.id)}>
                          Mark paid
                        </Button>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {(recent.data ?? []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                    No outgoing records yet.
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </div>
      </div>

      <StockMovementEditDialog
        movement={(recent.data ?? []).find((movement) => movement.id === editingMovementId) ?? null}
        recipientName={
          (recent.data ?? []).find((movement) => movement.id === editingMovementId)?.shops?.name
        }
        products={products.data ?? []}
        shops={shops.data ?? []}
        onClose={() => setEditingMovementId(null)}
      />

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm this stock adjustment</AlertDialogTitle>
            <AlertDialogDescription>
              {form.items.length} product{form.items.length === 1 ? "" : "s"} will leave inventory
              and be recorded against {form.customer_name || "the selected shop"} as{" "}
              {form.payment_status}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={submit.isPending}
              onClick={(event) => {
                if (isSubmittingRef.current || submit.isPending) {
                  event.preventDefault();
                  return;
                }
                isSubmittingRef.current = true;
                event.preventDefault();
                submit.mutate();
              }}
            >
              {submit.isPending ? "Saving…" : "Confirm"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
