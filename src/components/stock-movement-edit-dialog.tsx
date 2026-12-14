import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { Currency } from "@/lib/inventory";
import { CURRENCIES, CURRENCY_LABELS } from "@/lib/inventory";
import { getInventoryProductUnit } from "@/lib/invoice-maker/units";
import { supabase } from "@/integrations/supabase/client";
import { parseSafeNumber, safeNumber } from "@/lib/safe-number";
import type { Database } from "@/integrations/supabase/types";

type Movement = Database["public"]["Tables"]["stock_movements"]["Row"];
type Product = {
  id: string;
  name: string;
  sku: string;
  unit: Database["public"]["Tables"]["products"]["Row"]["unit"];
  current_stock: number;
  archived_at: string | null;
  category?: { name: string } | null;
};
type Shop = { id: string; name: string };

type EditForm = {
  product_id: string;
  quantity: string;
  currency: Currency;
  unit_price: string;
  carry_fee: string;
  carry_fee_currency: Currency;
  carry_fee_note: string;
  order_fee: string;
  order_fee_currency: Currency;
  order_fee_note: string;
  supplier: string;
  recipient: string;
  payment_status: "PAID" | "UNPAID";
  note: string;
  movement_date: string;
  allow_negative: boolean;
};

const currencies: Currency[] = [...CURRENCIES];

export function StockMovementEditDialog({
  movement,
  recipientName,
  products,
  shops,
  onClose,
}: {
  movement: Movement | null;
  recipientName?: string | undefined;
  products: Product[];
  shops: Shop[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<EditForm | null>(null);

  useEffect(() => {
    if (!movement) {
      setForm(null);
      return;
    }

    const currency = currencies.includes(movement.currency as Currency)
      ? (movement.currency as Currency)
      : "USD";
    const carryFeeCurrency = currencies.includes(movement.carry_fee_currency as Currency)
      ? (movement.carry_fee_currency as Currency)
      : "USD";
    const orderFeeCurrency = currencies.includes(movement.order_fee_currency as Currency)
      ? (movement.order_fee_currency as Currency)
      : "USD";
    setForm({
      product_id: movement.product_id,
      quantity: String(movement.quantity),
      currency,
      unit_price: movement.unit_price === null ? "" : String(movement.unit_price),
      carry_fee: String(movement.carry_fee || ""),
      carry_fee_currency: carryFeeCurrency,
      carry_fee_note: movement.carry_fee_note ?? "",
      order_fee: String(movement.order_fee || ""),
      order_fee_currency: orderFeeCurrency,
      order_fee_note: movement.order_fee_note ?? "",
      supplier: movement.supplier ?? "",
      recipient: movement.shop_id
        ? (shops.find((shop) => shop.id === movement.shop_id)?.name ??
          recipientName ??
          movement.customer_name ??
          "")
        : (movement.customer_name ?? ""),
      payment_status: movement.payment_status === "PAID" ? "PAID" : "UNPAID",
      note: movement.note ?? "",
      movement_date: movement.movement_date,
      allow_negative: false,
    });
  }, [movement, recipientName, shops]);

  const selectedProduct = products.find((product) => product.id === form?.product_id);
  const carryFeeUnit = selectedProduct
    ? (getInventoryProductUnit(
        selectedProduct.unit,
        selectedProduct.category?.name,
        selectedProduct.name,
      ) ?? selectedProduct.unit)
    : movement?.unit;
  const availableStock = useMemo(() => {
    if (!movement || !selectedProduct) return 0;
    let stock = selectedProduct.current_stock;
    if (selectedProduct.id === movement.product_id) {
      stock += movement.direction === "OUT" ? movement.quantity : -movement.quantity;
    }
    return stock;
  }, [movement, selectedProduct]);
  const needsNegativeStockApproval =
    movement?.direction === "OUT" && safeNumber(form?.quantity) > availableStock;

  const save = useMutation({
    mutationFn: async () => {
      if (!movement || !form) throw new Error("Select a stock movement to edit");
      if (!form.product_id) throw new Error("Choose a product");
      const quantity = parseSafeNumber(form.quantity);
      if (quantity === null || !Number.isInteger(quantity) || quantity <= 0)
        throw new Error("Quantity must be a whole number above zero");

      const unitPrice = form.unit_price.trim() ? parseSafeNumber(form.unit_price) : null;
      const carryFee = parseSafeNumber(form.carry_fee);
      const orderFee = parseSafeNumber(form.order_fee);
      if (form.unit_price.trim() && unitPrice === null)
        throw new Error("Unit price must be a valid number");
      if (unitPrice !== null && unitPrice < 0) throw new Error("Unit price cannot be negative");
      if (carryFee === null || orderFee === null)
        throw new Error("Fees must be valid numbers");
      if (carryFee < 0 || orderFee < 0) throw new Error("Fees cannot be negative");

      const matchedShop = shops.find(
        (shop) => shop.name.toLowerCase() === form.recipient.trim().toLowerCase(),
      );
      const { error } = await supabase.rpc("update_stock_movement", {
        _movement_id: movement.id,
        _product_id: form.product_id,
        _quantity: quantity,
        _currency: form.currency,
        _unit_price: unitPrice,
        _carry_fee: carryFee,
        _carry_fee_currency: form.carry_fee ? form.carry_fee_currency : null,
        _carry_fee_note: form.carry_fee_note || null,
        _order_fee: orderFee,
        _order_fee_currency: form.order_fee ? form.order_fee_currency : null,
        _order_fee_note: form.order_fee_note || null,
        _supplier: movement.direction === "IN" ? form.supplier || null : null,
        _shop_id: movement.direction === "OUT" ? (matchedShop?.id ?? null) : null,
        _customer_name:
          movement.direction === "OUT" && !matchedShop ? form.recipient.trim() || null : null,
        _payment_status: movement.direction === "OUT" ? form.payment_status : null,
        _note: form.note || null,
        _movement_date: form.movement_date,
        _allow_negative: form.allow_negative,
      } as never);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Stock movement updated");
      void queryClient.invalidateQueries();
      onClose();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const set = <K extends keyof EditForm>(key: K, value: EditForm[K]) => {
    setForm((current) => (current ? { ...current, [key]: value } : current));
  };

  return (
    <Dialog
      open={!!movement}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            Edit {movement?.direction === "IN" ? "Stock In" : "Stock Out"} record
          </DialogTitle>
        </DialogHeader>
        {form && movement && (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              save.mutate();
            }}
          >
            <div className="space-y-2">
              <Label>Product / item</Label>
              <Select value={form.product_id} onValueChange={(value) => set("product_id", value)}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose a product" />
                </SelectTrigger>
                <SelectContent className="max-h-[60dvh] w-[var(--radix-select-trigger-width)] max-w-[calc(100vw-2rem)]">
                  {products
                    .filter((product) => !product.archived_at || product.id === movement.product_id)
                    .map((product) => (
                      <SelectItem key={product.id} value={product.id} className="min-w-0">
                        <span className="block w-full min-w-0 truncate">
                          {product.name} · {product.sku} · {product.current_stock}{" "}
                          {getInventoryProductUnit(
                            product.unit,
                            product.category?.name,
                            product.name,
                          ) ?? product.unit}{" "}
                          in stock
                        </span>
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>

            {movement.direction === "OUT" ? (
              <div className="space-y-2">
                <Label htmlFor="edit-movement-recipient">Shop or customer</Label>
                <Input
                  id="edit-movement-recipient"
                  list="edit-movement-shops"
                  value={form.recipient}
                  onChange={(event) => set("recipient", event.target.value)}
                />
                <datalist id="edit-movement-shops">
                  {shops.map((shop) => (
                    <option key={shop.id} value={shop.name} />
                  ))}
                </datalist>
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="edit-movement-supplier">Supplier / source</Label>
                <Input
                  id="edit-movement-supplier"
                  value={form.supplier}
                  onChange={(event) => set("supplier", event.target.value)}
                />
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="edit-movement-quantity">
                  Quantity /{" "}
                  {selectedProduct
                    ? (getInventoryProductUnit(
                        selectedProduct.unit,
                        selectedProduct.category?.name,
                        selectedProduct.name,
                      ) ?? movement.unit)
                    : movement.unit}
                </Label>
                <Input
                  id="edit-movement-quantity"
                  type="number"
                  min={1}
                  step={1}
                  value={form.quantity}
                  onChange={(event) => set("quantity", event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-movement-date">Date</Label>
                <Input
                  id="edit-movement-date"
                  type="date"
                  value={form.movement_date}
                  onChange={(event) => set("movement_date", event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Currency</Label>
                <Select
                  value={form.currency}
                  onValueChange={(value) => set("currency", value as Currency)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map((currency) => (
                      <SelectItem key={currency} value={currency}>
                        {CURRENCY_LABELS[currency]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-movement-price">Price per unit</Label>
                <Input
                  id="edit-movement-price"
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.unit_price}
                  onChange={(event) => set("unit_price", event.target.value)}
                />
              </div>
            </div>

            {movement.direction === "IN" ? (
              <>
                <FeeFields
                  title={`Carry fee per ${carryFeeUnit ?? "unit"}`}
                  amount={form.carry_fee}
                  currency={form.carry_fee_currency}
                  note={form.carry_fee_note}
                  onAmountChange={(value) => set("carry_fee", value)}
                  onCurrencyChange={(value) => set("carry_fee_currency", value)}
                  onNoteChange={(value) => set("carry_fee_note", value)}
                />
                <FeeFields
                  title="Order fee"
                  amount={form.order_fee}
                  currency={form.order_fee_currency}
                  note={form.order_fee_note}
                  onAmountChange={(value) => set("order_fee", value)}
                  onCurrencyChange={(value) => set("order_fee_currency", value)}
                  onNoteChange={(value) => set("order_fee_note", value)}
                />
              </>
            ) : (
              <>
                <div className="space-y-2">
                  <Label>Payment status</Label>
                  <Select
                    value={form.payment_status}
                    onValueChange={(value) => set("payment_status", value as "PAID" | "UNPAID")}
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
                {needsNegativeStockApproval && (
                  <label className="flex items-start gap-2 rounded-md bg-destructive/10 p-3 text-sm">
                    <Checkbox
                      checked={form.allow_negative}
                      onCheckedChange={(checked) => set("allow_negative", checked === true)}
                    />
                    <span>
                      This edit leaves {availableStock} in stock before this outgoing quantity.
                      Allow the stock level to go negative.
                    </span>
                  </label>
                )}
              </>
            )}

            <div className="space-y-2">
              <Label htmlFor="edit-movement-note">Note</Label>
              <Textarea
                id="edit-movement-note"
                value={form.note}
                onChange={(event) => set("note", event.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={save.isPending || (needsNegativeStockApproval && !form.allow_negative)}
              >
                <Pencil className="size-4" />
                {save.isPending ? "Saving…" : "Save changes"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function FeeFields({
  title,
  amount,
  currency,
  note,
  onAmountChange,
  onCurrencyChange,
  onNoteChange,
}: {
  title: string;
  amount: string;
  currency: Currency;
  note: string;
  onAmountChange: (value: string) => void;
  onCurrencyChange: (value: Currency) => void;
  onNoteChange: (value: string) => void;
}) {
  return (
    <fieldset className="space-y-3 rounded-md border border-border p-3">
      <legend className="px-1 text-sm font-medium">{title}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          type="number"
          min={0}
          step="0.01"
          aria-label={`${title} amount`}
          value={amount}
          onChange={(event) => onAmountChange(event.target.value)}
        />
        <Select value={currency} onValueChange={(value) => onCurrencyChange(value as Currency)}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CURRENCIES.map((item) => (
              <SelectItem key={item} value={item}>
                {item}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Input
        aria-label={`${title} description`}
        placeholder="Fee name / description"
        value={note}
        onChange={(event) => onNoteChange(event.target.value)}
      />
    </fieldset>
  );
}
