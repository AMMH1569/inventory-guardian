import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Archive,
  Image as ImageIcon,
  Pencil,
  Plus,
  Search,
  Trash2,
  Undo2,
  Upload,
  X,
} from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { parseSafeNumber } from "@/lib/safe-number";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { CURRENCIES, formatDate, logAudit, type Product } from "@/lib/inventory";
import { DEFAULT_UNIT, UNITS, type Unit } from "@/lib/invoice-maker/invoice-pdf";
import { normalizeInventoryDefaults, useSharedSettings } from "@/lib/shared-settings";

export const Route = createFileRoute("/_authenticated/products")({
  head: () => ({
    meta: [
      { title: "Products — Air Cargo and Liquor Distribution" },
      { name: "description", content: "Add, edit and archive products." },
      { property: "og:title", content: "Products — Air Cargo and Liquor Distribution" },
      { property: "og:description", content: "Add, edit and archive products." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ProductsPage,
});

type FormState = {
  id?: string;
  name: string;
  sku: string;
  unit: Unit;
  image_url: string;
  min_stock: string;
  cost_amount: string;
  cost_currency: string;
  note: string;
  status: string;
};

const emptyForm: FormState = {
  name: "",
  sku: "",
  unit: DEFAULT_UNIT,
  image_url: "",
  min_stock: "0",
  cost_amount: "",
  cost_currency: "USD",
  note: "",
  status: "active",
};

function ProductsPage() {
  const qc = useQueryClient();
  const sharedSettings = useSharedSettings();
  const inventoryDefaults = normalizeInventoryDefaults(sharedSettings.data?.["inventory_defaults"]);
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [sort, setSort] = useState("name");
  const [unitFilter, setUnitFilter] = useState("all");
  const [form, setForm] = useState<FormState | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Product | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);

  const productsQuery = useQuery({
    queryKey: ["products"],
    queryFn: async () => {
      let allProducts: Product[] = [];
      let from = 0;
      const pageSize = 1000;

      while (true) {
        const { data, error } = await supabase
          .from("products")
          .select("*")
          .order("name")
          .range(from, from + pageSize - 1);

        if (error) throw error;
        if (!data || data.length === 0) break;

        allProducts = allProducts.concat(data as Product[]);
        if (data.length < pageSize) break;
        from += pageSize;
      }

      return allProducts;
    },
  });

  const save = useMutation({
    mutationFn: async (values: FormState) => {
      const minStock = parseSafeNumber(values.min_stock);
      if (minStock === null || !Number.isInteger(minStock) || minStock < 0)
        throw new Error("Minimum stock must be a whole number zero or above");
      const costAmount = values.cost_amount.trim()
        ? parseSafeNumber(values.cost_amount)
        : null;
      if (values.cost_amount.trim() && costAmount === null)
        throw new Error("Cost amount must be a valid number");
      if (costAmount !== null && costAmount < 0)
        throw new Error("Cost amount cannot be negative");

      const payload = {
        name: values.name.trim(),
        sku: values.sku.trim(),
        unit: values.unit,
        image_url: values.image_url.trim() || null,
        min_stock: minStock,
        cost_amount: costAmount,
        cost_currency: values.cost_amount ? values.cost_currency : null,
        note: values.note.trim() || null,
        status: values.status,
      };
      if (!payload.name || !payload.sku) throw new Error("Name and SKU are required");
      if (values.id) {
        const { error } = await supabase.from("products").update(payload).eq("id", values.id);
        if (error) throw error;
        await logAudit("PRODUCT_UPDATED", "products", values.id, { name: payload.name });
      } else {
        const { data: user } = await supabase.auth.getUser();
        const { data, error } = await supabase
          .from("products")
          .insert({ ...payload, created_by: user.user?.id ?? null })
          .select("id")
          .single();
        if (error) throw error;
        await logAudit("PRODUCT_CREATED", "products", data.id, { name: payload.name });
      }
    },
    onSuccess: () => {
      toast.success("Product saved");
      setForm(null);
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const archive = useMutation({
    mutationFn: async ({ product, restore }: { product: Product; restore: boolean }) => {
      const { error } = await supabase
        .from("products")
        .update({ archived_at: restore ? null : new Date().toISOString() })
        .eq("id", product.id);
      if (error) throw error;
      await logAudit(restore ? "PRODUCT_RESTORED" : "PRODUCT_ARCHIVED", "products", product.id, {
        name: product.name,
      });
    },
    onSuccess: () => {
      toast.success("Product updated");
      setArchiveTarget(null);
      qc.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: async (product: Product) => {
      const { data, error } = await supabase
        .from("products")
        .delete()
        .eq("id", product.id)
        .select("id");
      if (error) throw error;
      if (!data.length) throw new Error("Delete not allowed or item not found");
      await logAudit("PRODUCT_DELETED", "products", product.id, { name: product.name });
    },
    onSuccess: () => {
      toast.success("Product deleted");
      setDeleteTarget(null);
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const rows = useMemo(() => {
    const list = (productsQuery.data ?? []).filter((p) => (showArchived ? true : !p.archived_at));
    const q = search.trim().toLowerCase();
    const searched = q
      ? list.filter((p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q))
      : list;
    const filtered =
      unitFilter === "all" ? searched : searched.filter((p) => p.unit === unitFilter);
    return [...filtered].sort((a, b) => {
      if (sort === "stock") return b.current_stock - a.current_stock;
      if (sort === "updated")
        return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
      return a.name.localeCompare(b.name);
    });
  }, [productsQuery.data, search, showArchived, sort, unitFilter]);

  return (
    <>
      <PageHeader
        title="Products"
        description="Catalogue of every item you buy and sell. Archiving keeps all history intact."
        actions={
          <Button
            size="sm"
            onClick={() =>
              setForm({
                ...emptyForm,
                cost_currency: inventoryDefaults.product_cost_currency,
                min_stock: String(inventoryDefaults.product_min_stock),
                status: inventoryDefaults.product_status,
              })
            }
            disabled={sharedSettings.isLoading || sharedSettings.isError}
          >
            <Plus className="size-4" /> Add product
          </Button>
        }
      />
      {sharedSettings.isError ? (
        <p
          role="alert"
          className="mb-4 rounded-md border border-destructive/40 p-3 text-sm text-destructive"
        >
          Could not load shared defaults: {sharedSettings.error.message}
        </p>
      ) : null}

      <div className="panel mb-4 flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-56 flex-1">
          <Label className="mb-1.5 block text-xs">Search</Label>
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder="Name or SKU"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        <div>
          <Label className="mb-1.5 block text-xs">Unit</Label>
          <Select value={unitFilter} onValueChange={setUnitFilter}>
            <SelectTrigger className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All units</SelectItem>
              {UNITS.map((unit) => (
                <SelectItem key={unit} value={unit}>
                  {unit}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="mb-1.5 block text-xs">Sort by</Label>
          <Select value={sort} onValueChange={setSort}>
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="name">Name</SelectItem>
              <SelectItem value="stock">Stock (high to low)</SelectItem>
              <SelectItem value="updated">Recently updated</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button variant="outline" size="sm" onClick={() => setShowArchived((v) => !v)}>
          {showArchived ? "Hide archived" : "Show archived"}
        </Button>
      </div>

      <div className="panel overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead>SKU</TableHead>
              <TableHead>Unit</TableHead>
              <TableHead className="text-right">Stock</TableHead>
              <TableHead className="text-right">Min</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Updated</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((p) => (
              <TableRow key={p.id} className={p.archived_at ? "opacity-60" : ""}>
                <TableCell className="font-medium">
                  <div className="flex items-center gap-2">
                    <Thumb value={p.image_url ?? ""} />
                    {p.name}
                  </div>
                </TableCell>

                <TableCell className="text-muted-foreground">{p.sku}</TableCell>
                <TableCell>{p.unit}</TableCell>
                <TableCell className="text-right font-medium">{p.current_stock}</TableCell>
                <TableCell className="text-right text-muted-foreground">{p.min_stock}</TableCell>
                <TableCell>
                  {p.archived_at ? (
                    <Badge variant="secondary">Archived</Badge>
                  ) : p.current_stock <= 0 ? (
                    <Badge variant="destructive">Out of stock</Badge>
                  ) : p.current_stock <= p.min_stock ? (
                    <Badge variant="outline">Low stock</Badge>
                  ) : (
                    <Badge>Active</Badge>
                  )}
                </TableCell>
                <TableCell className="text-muted-foreground">{formatDate(p.updated_at)}</TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() =>
                        setForm({
                          id: p.id,
                          name: p.name,
                          sku: p.sku,
                          unit: p.unit,
                          image_url: p.image_url ?? "",
                          min_stock: String(p.min_stock),
                          cost_amount: p.cost_amount ? String(p.cost_amount) : "",
                          cost_currency: p.cost_currency ?? "USD",
                          note: p.note ?? "",
                          status: p.status,
                        })
                      }
                      aria-label="Edit product"
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => setArchiveTarget(p as unknown as Product)}
                      aria-label={p.archived_at ? "Restore product" : "Archive product"}
                    >
                      {p.archived_at ? (
                        <Undo2 className="size-4" />
                      ) : (
                        <Archive className="size-4" />
                      )}
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => setDeleteTarget(p as unknown as Product)}
                      aria-label="Delete product"
                    >
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                  No products found.
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{form?.id ? "Edit product" : "Add product"}</DialogTitle>
            <DialogDescription>
              Stock levels are updated only through Stock In and Stock Out records.
            </DialogDescription>
          </DialogHeader>
          {form ? (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                save.mutate(form);
              }}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Product name</Label>
                  <Input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label>SKU / code</Label>
                  <Input
                    required
                    value={form.sku}
                    onChange={(e) => setForm({ ...form, sku: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Unit used for stock and invoices</Label>
                  <Select
                    value={form.unit}
                    onValueChange={(unit: Unit) => setForm({ ...form, unit })}
                  >
                    <SelectTrigger>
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
                  <p className="text-xs text-muted-foreground">
                    Stock In and Stock Out use this product unit automatically.
                  </p>
                </div>
                <div className="space-y-2">
                  <Label>Minimum stock level</Label>
                  <Input
                    type="number"
                    min={0}
                    value={form.min_stock}
                    onChange={(e) => setForm({ ...form, min_stock: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Status</Label>
                  <Select
                    value={form.status}
                    onValueChange={(v) => setForm({ ...form, status: v })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">Active</SelectItem>
                      <SelectItem value="inactive">Inactive</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Cost amount</Label>
                  <Input
                    type="number"
                    step="0.01"
                    min={0}
                    value={form.cost_amount}
                    onChange={(e) => setForm({ ...form, cost_amount: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Cost currency</Label>
                  <Select
                    value={form.cost_currency}
                    onValueChange={(v) => setForm({ ...form, cost_currency: v })}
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
              </div>
              <div className="space-y-2">
                <Label>Product photo</Label>
                <ImagePicker
                  value={form.image_url}
                  onChange={(v) => setForm({ ...form, image_url: v })}
                />
              </div>

              <div className="space-y-2">
                <Label>Notes</Label>
                <Textarea
                  value={form.note}
                  onChange={(e) => setForm({ ...form, note: e.target.value })}
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setForm(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={save.isPending}>
                  {save.isPending ? "Saving…" : "Save product"}
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!archiveTarget} onOpenChange={(o) => !o && setArchiveTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {archiveTarget?.archived_at ? "Restore this product?" : "Archive this product?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {archiveTarget?.archived_at
                ? "The product becomes active again and can be used for stock records."
                : "The product is hidden from day-to-day lists. Nothing is deleted — all stock history stays intact and it can be restored at any time."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                archiveTarget &&
                archive.mutate({ product: archiveTarget, restore: !!archiveTarget.archived_at })
              }
            >
              Confirm
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleteTarget?.name}” permanently?</AlertDialogTitle>
            <AlertDialogDescription>
              This cannot be undone. Products that already have stock records cannot be deleted —
              archive those instead so your history stays complete.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteTarget && remove.mutate(deleteTarget)}
              disabled={remove.isPending}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function useImageSrc(value: string) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    if (!value) {
      setSrc(null);
      return;
    }
    if (/^https?:\/\//.test(value)) {
      setSrc(value);
      return;
    }
    supabase.storage
      .from("product-images")
      .createSignedUrl(value, 300)
      .then(({ data }) => {
        if (active) setSrc(data?.signedUrl ?? null);
      });
    return () => {
      active = false;
    };
  }, [value]);
  return src;
}

function ImagePicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const src = useImageSrc(value);

  const pick = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image must be smaller than 5 MB");
      return;
    }
    setUploading(true);
    const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
    const path = `${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage
      .from("product-images")
      .upload(path, file, { contentType: file.type, upsert: false });
    setUploading(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    onChange(path);
    toast.success("Photo uploaded");
  };

  return (
    <div className="flex items-center gap-3">
      <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted">
        {src ? (
          <img src={src} alt="Product preview" className="size-full object-cover" />
        ) : (
          <ImageIcon className="size-6 text-muted-foreground" />
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void pick(file);
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
        >
          <Upload className="size-4" />
          {uploading ? "Uploading…" : value ? "Change photo" : "Choose from device"}
        </Button>
        {value ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange("")}>
            <X className="size-4" /> Remove
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function Thumb({ value }: { value: string }) {
  const src = useImageSrc(value);
  return (
    <span className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded border bg-muted">
      {src ? (
        <img src={src} alt="" className="size-full object-cover" />
      ) : (
        <ImageIcon className="size-3.5 text-muted-foreground" />
      )}
    </span>
  );
}
