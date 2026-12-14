import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowDownToLine, Check, ChevronDown, Pencil, Plus, Trash2 } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { getLocalDateString } from "@/lib/date";
import { parseSafeNumber, safeNumber } from "@/lib/safe-number";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { calculateCarryFeeTotal } from "@/lib/stock-fees";
import {
  DEFAULT_UNIT,
  getInventoryProductUnit,
  isUnit,
  UNITS,
  type Unit,
} from "@/lib/invoice-maker/units";

export const Route = createFileRoute("/_authenticated/stock-in")({
  head: () => ({
    meta: [
      { title: "Stock In — Air Cargo and Liquor Distribution" },
      {
        name: "description",
        content: "Record incoming inventory with quantity, currency and per-unit carry fees.",
      },
      { property: "og:title", content: "Stock In — Air Cargo and Liquor Distribution" },
      { property: "og:description", content: "Record incoming inventory and fees." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: StockInPage,
});

const newStockInItem = (
  id: string = crypto.randomUUID(),
  carryFeeCurrency: Currency = "USD",
  orderFeeCurrency: Currency = "USD",
) => ({
  id,
  product_id: "",
  quantity: "1",
  unit_price: "",
  unit: DEFAULT_UNIT,
  carry_fee: "",
  carry_fee_currency: carryFeeCurrency,
  carry_fee_note: "",
  order_fee: "",
  order_fee_currency: orderFeeCurrency,
  order_fee_note: "",
});

const empty = {
  currency: "USD" as Currency,
  supplier: "",
  note: "",
  movement_date: getLocalDateString(),
};

function StockInPage() {
  const qc = useQueryClient();
  const sharedSettings = useSharedSettings();
  const staffCodeQuery = useQuery({
    queryKey: ["current-staff-code"],
    queryFn: getCurrentStaffCode,
  });
  const defaults = normalizeInventoryDefaults(sharedSettings.data?.["inventory_defaults"]);
  const [form, setForm] = useState(() => ({
    ...empty,
    items: [
      newStockInItem(
        "initial-stock-in-item",
        defaults.carry_fee_currency,
        defaults.order_fee_currency,
      ),
    ],
  }));
  const defaultsApplied = useRef(false);
  const isSubmittingRef = useRef(false);
  const [openProductId, setOpenProductId] = useState<string | null>(null);
  const [editingMovementId, setEditingMovementId] = useState<string | null>(null);

  useEffect(() => {
    if (!sharedSettings.isSuccess || defaultsApplied.current) return;
    defaultsApplied.current = true;
    setForm((current) => ({
      ...current,
      currency: defaults.stock_in_currency,
      items: current.items.map((item) => ({
        ...item,
        carry_fee_currency: defaults.carry_fee_currency,
        order_fee_currency: defaults.order_fee_currency,
      })),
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

  const recent = useQuery({
    queryKey: ["stock-in-recent"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("stock_movements")
        .select("*, products(name, sku, unit, category:categories(name))")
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
      if (form.items.length === 0) throw new Error("Add at least one product");
      const stockItems = form.items.map((item, index) => {
        if (!item.product_id) throw new Error(`Choose a product for item ${index + 1}`);
        if (!isUnit(item.unit)) throw new Error(`Choose a valid unit for item ${index + 1}`);
        const quantity = parseSafeNumber(item.quantity);
        if (quantity === null || !Number.isInteger(quantity) || quantity <= 0)
          throw new Error(`Quantity for item ${index + 1} must be a whole number above zero`);

        const unitPrice = item.unit_price.trim()
          ? parseSafeNumber(item.unit_price)
          : null;
        if (item.unit_price.trim() && unitPrice === null)
          throw new Error(`Unit price for item ${index + 1} must be a valid number`);
        if (unitPrice !== null && unitPrice < 0)
          throw new Error(`Unit price for item ${index + 1} cannot be negative`);

        const carryFee = parseSafeNumber(item.carry_fee);
        const orderFee = parseSafeNumber(item.order_fee);
        if (carryFee === null || orderFee === null)
          throw new Error(`Fees for item ${index + 1} must be valid numbers`);
        if (carryFee < 0 || orderFee < 0)
          throw new Error(`Fees for item ${index + 1} cannot be negative`);

        const product = products.data?.find((candidate) => candidate.id === item.product_id);
        if (!product) throw new Error("A selected product is no longer available");
        return {
          product_id: item.product_id,
          quantity,
          unit_price: unitPrice,
          unit: item.unit,
          carry_fee: carryFee,
          carry_fee_currency: item.carry_fee ? item.carry_fee_currency : null,
          carry_fee_note: item.carry_fee_note || null,
          order_fee: orderFee,
          order_fee_currency: item.order_fee ? item.order_fee_currency : null,
          order_fee_note: item.order_fee_note || null,
        };
      });
      const { error } = await supabase.rpc("record_stock_in_batch", {
        _items: stockItems,
        _currency: form.currency,
        _carry_fee: 0,
        _carry_fee_currency: null,
        _carry_fee_note: null,
        _order_fee: 0,
        _order_fee_currency: null,
        _order_fee_note: null,
        _supplier: form.supplier || null,
        _note: form.note || null,
        _movement_date: form.movement_date,
      } as never);
      if (error) throw error;
    },
    onSuccess: () => {
      isSubmittingRef.current = false;
      toast.success(
        `${form.items.length} stock-in item${form.items.length === 1 ? "" : "s"} recorded`,
      );
      setForm({
        ...empty,
        currency: defaults.stock_in_currency,
        items: [
          newStockInItem(
            crypto.randomUUID(),
            defaults.carry_fee_currency,
            defaults.order_fee_currency,
          ),
        ],
      });
      setOpenProductId(null);
      qc.invalidateQueries();
    },
    onError: (e: Error) => {
      isSubmittingRef.current = false;
      toast.error(e.message);
    },
  });

  const updateItem = (id: string, patch: Partial<ReturnType<typeof newStockInItem>>) => {
    setForm((current) => ({
      ...current,
      items: current.items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    }));
  };
  const goods = form.items.reduce(
    (total, item) => total + safeNumber(item.quantity) * safeNumber(item.unit_price),
    0,
  );
  const feeTotal = (
    amountKey: "carry_fee" | "order_fee",
    currencyKey: "carry_fee_currency" | "order_fee_currency",
  ) => {
    const totals = new Map<Currency, number>();
    for (const item of form.items) {
      const amount = safeNumber(item[amountKey]);
      const total =
        amountKey === "carry_fee"
          ? calculateCarryFeeTotal(safeNumber(item.quantity), amount)
          : amount;
      if (total > 0) {
        const currency = item[currencyKey];
        totals.set(
          currency,
          calculateCarryFeeTotal(1, (totals.get(currency) ?? 0) + total),
        );
      }
    }
    return [...totals]
      .map(([currency, amount]) => money(amount, currency))
      .join(" · ") || "—";
  };

  return (
    <>
      <PageHeader
        title="Stock In"
        description="Record incoming products with a per-unit carry fee and an order fee."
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
            if (isSubmittingRef.current || submit.isPending) return;
            isSubmittingRef.current = true;
            submit.mutate();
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
                    items: [
                      ...current.items,
                      newStockInItem(
                        crypto.randomUUID(),
                        defaults.carry_fee_currency,
                        defaults.order_fee_currency,
                      ),
                    ],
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
              const carryFeeTotal = calculateCarryFeeTotal(
                safeNumber(item.quantity),
                safeNumber(item.carry_fee),
              );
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
                    <Label htmlFor={`stock-in-product-${item.id}`}>Product / item</Label>
                    <Popover
                      open={openProductId === item.id}
                      onOpenChange={(open) => setOpenProductId(open ? item.id : null)}
                    >
                      <PopoverTrigger asChild>
                        <Button
                          id={`stock-in-product-${item.id}`}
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
                              ? `${selected.name} · ${selected.sku} (${selected.current_stock} ${
                                  getInventoryProductUnit(
                                    selected.unit,
                                    selected.category?.name,
                                    selected.name,
                                  ) ?? selected.unit
                                })`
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
                              {products.isLoading ? "Loading products..." : "No active products available."}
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
                                    value={`${product.name} ${product.sku}`}
                                    onSelect={() => {
                                      if (!isUnit(product.unit)) {
                                        toast.error("This product has an unsupported unit");
                                        return;
                                      }
                                      const selectedUnit = product.unit;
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
                                      {product.current_stock} {product.unit}{" "}
                                      in stock
                                    </span>
                                  </CommandItem>
                                ))}
                            </CommandGroup>
                          </CommandList>
                        </Command>
                      </PopoverContent>
                    </Popover>
                  </div>
                  <div className="space-y-3">
                    <div className="space-y-2">
                      <Label htmlFor={`stock-in-quantity-${item.id}`}>Quantity</Label>
                      <Input
                        id={`stock-in-quantity-${item.id}`}
                        type="number"
                        min={1}
                        step={1}
                        required
                        value={item.quantity}
                        onChange={(event) => updateItem(item.id, { quantity: event.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`stock-in-unit-${item.id}`}>Unit</Label>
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
                        <SelectTrigger id={`stock-in-unit-${item.id}`}>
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
                      <Label htmlFor={`stock-in-price-${item.id}`}>
                        Unit price per {item.unit}
                      </Label>
                      <Input
                        id={`stock-in-price-${item.id}`}
                        type="number"
                        step="0.01"
                        min={0}
                        value={item.unit_price}
                        onChange={(event) =>
                          updateItem(item.id, { unit_price: event.target.value })
                        }
                      />
                      <p className="text-right text-xs text-muted-foreground">
                        Product total:{" "}
                        <span className="font-medium text-foreground">
                          {money(
                            safeNumber(item.quantity) * safeNumber(item.unit_price),
                            form.currency,
                          )}
                        </span>
                      </p>
                    </div>
                  </div>
                  <fieldset className="space-y-2 rounded-md border border-border p-2">
                    <legend className="px-1 text-xs font-medium">
                      Carry fee per {item.unit}
                    </legend>
                    <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-2">
                      <Input
                        type="number"
                        step="0.01"
                        min={0}
                        aria-label={`Carry fee per ${item.unit} for item ${index + 1}`}
                        placeholder="Amount"
                        value={item.carry_fee}
                        onChange={(event) =>
                          updateItem(item.id, { carry_fee: event.target.value })
                        }
                      />
                      <Select
                        value={item.carry_fee_currency}
                        onValueChange={(value) =>
                          updateItem(item.id, { carry_fee_currency: value as Currency })
                        }
                      >
                        <SelectTrigger aria-label={`Carry fee currency for item ${index + 1}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {CURRENCIES.map((currency) => (
                            <SelectItem key={currency} value={currency}>
                              {currency}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <p className="text-right text-xs text-muted-foreground">
                      Total:{" "}
                      <span className="font-medium text-foreground">
                        {money(carryFeeTotal, item.carry_fee_currency)}
                      </span>
                    </p>
                    <Input
                      aria-label={`Carry fee note for item ${index + 1}`}
                      placeholder="Fee note (optional)"
                      value={item.carry_fee_note}
                      onChange={(event) =>
                        updateItem(item.id, { carry_fee_note: event.target.value })
                      }
                    />
                  </fieldset>
                  <fieldset className="space-y-2 rounded-md border border-border p-2">
                    <legend className="px-1 text-xs font-medium">Order fee</legend>
                    <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-2">
                      <Input
                        type="number"
                        step="0.01"
                        min={0}
                        aria-label={`Order fee amount for item ${index + 1}`}
                        placeholder="Amount"
                        value={item.order_fee}
                        onChange={(event) =>
                          updateItem(item.id, { order_fee: event.target.value })
                        }
                      />
                      <Select
                        value={item.order_fee_currency}
                        onValueChange={(value) =>
                          updateItem(item.id, { order_fee_currency: value as Currency })
                        }
                      >
                        <SelectTrigger aria-label={`Order fee currency for item ${index + 1}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {CURRENCIES.map((currency) => (
                            <SelectItem key={currency} value={currency}>
                              {currency}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <Input
                      aria-label={`Order fee note for item ${index + 1}`}
                      placeholder="Fee note (optional)"
                      value={item.order_fee_note}
                      onChange={(event) =>
                        updateItem(item.id, { order_fee_note: event.target.value })
                      }
                    />
                  </fieldset>
                </div>
              );
            })}
          </section>

          <div className="grid gap-4 sm:grid-cols-2">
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
          </div>

          <div className="space-y-2">
            <Label>Supplier / source</Label>
            <Input
              value={form.supplier}
              onChange={(e) => setForm({ ...form, supplier: e.target.value })}
            />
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
              <span className="text-muted-foreground">Order goods total</span>
              <span className="font-medium">{money(goods, form.currency)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Total carry fees</span>
              <span>{feeTotal("carry_fee", "carry_fee_currency")}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Total order fees</span>
              <span>{feeTotal("order_fee", "order_fee_currency")}</span>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Fees are kept in their own currency and are not converted automatically.
            </p>
          </div>

          <Button
            type="submit"
            className="w-full"
            disabled={submit.isPending || !staffCodeQuery.data}
          >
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
                <TableHead className="text-right">Line total</TableHead>
                <TableHead className="text-right">Carry fee total</TableHead>
                <TableHead className="text-right">Order fee</TableHead>
                <TableHead>Supplier</TableHead>
                <TableHead>Made by</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(recent.data ?? []).map((m) => (
                <TableRow key={m.id}>
                  <TableCell>{formatDate(m.movement_date)}</TableCell>
                  <TableCell className="font-medium">{m.products?.name ?? "—"}</TableCell>
                  <TableCell className="text-right text-success">
                    +{m.quantity}{" "}
                    {getInventoryProductUnit(
                      m.products?.unit,
                      m.products?.category?.name,
                      m.products?.name,
                    ) ?? m.unit}
                  </TableCell>
                  <TableCell className="text-right">{money(m.unit_price, m.currency)}</TableCell>
                  <TableCell className="text-right font-medium">
                    {money(m.amount, m.currency)}
                  </TableCell>
                  <TableCell className="text-right">
                    {money(
                      calculateCarryFeeTotal(m.quantity, m.carry_fee),
                      m.carry_fee_currency,
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {money(m.order_fee, m.order_fee_currency)}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{m.supplier ?? "—"}</TableCell>
                  <TableCell className="font-mono">{m.created_by_code ?? "—"}</TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline" onClick={() => setEditingMovementId(m.id)}>
                      <Pencil className="mr-1 size-4" /> Edit
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {(recent.data ?? []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} className="py-8 text-center text-muted-foreground">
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
