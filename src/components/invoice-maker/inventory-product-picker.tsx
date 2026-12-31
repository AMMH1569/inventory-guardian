import { useEffect, useMemo, useState } from "react";
import { Check, ChevronsUpDown, Loader2, PackageSearch, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { listInventoryProducts } from "@/lib/invoice-maker/inventory.functions";
import { findInventoryProductById } from "@/lib/invoice-maker/invoice-product-lines";
import type { Unit } from "@/lib/invoice-maker/units";

export type InventoryProduct = {
  id: string;
  name: string;
  sku: string;
  unit: Unit;
  current_stock: number;
  cost_amount: number;
  cost_currency: string;
  category_id: string | null;
  category_name: string | null;
};

type Store = {
  products: InventoryProduct[];
  loading: boolean;
  error: string | null;
  loaded: boolean;
};

let cache: Store = { products: [], loading: false, error: null, loaded: false };
const listeners = new Set<(s: Store) => void>();

function emit(next: Partial<Store>) {
  cache = { ...cache, ...next };
  listeners.forEach((l) => l(cache));
}

export async function refreshInventoryProducts() {
  if (cache.loading) return;
  emit({ loading: true, error: null });
  try {
    const res = await listInventoryProducts({});
    if (res?.ok) emit({ products: res.products ?? [], loading: false, loaded: true, error: null });
    else
      emit({
        loading: false,
        loaded: true,
        error: res?.error ?? "Could not load inventory products.",
      });
  } catch (error) {
    console.error("Could not load inventory products", error);
    const detail = error instanceof Error ? error.message : "Unknown error";
    emit({
      loading: false,
      loaded: true,
      error: `Could not load inventory products: ${detail}`,
    });
  }
}

export function useInventoryProducts() {
  const [state, setState] = useState<Store>(cache);
  useEffect(() => {
    listeners.add(setState);
    if (!cache.loaded && !cache.loading) void refreshInventoryProducts();
    return () => {
      listeners.delete(setState);
    };
  }, []);
  return state;
}

export function InventoryProductPicker({
  value,
  productName,
  sku,
  onSelect,
}: {
  value?: string | undefined;
  productName?: string | undefined;
  sku?: string | undefined;
  onSelect: (p: InventoryProduct) => void;
}) {
  const { products, loading, error } = useInventoryProducts();
  const [open, setOpen] = useState(false);

  const label = useMemo(() => {
    const found = products.find((p) => p.id === value);
    if (found) {
      return `${found.name}${found.sku ? ` · ${found.sku}` : ""} · Qty in stock: ${found.current_stock}`;
    }
    if (productName) return `${productName}${sku ? ` · ${sku}` : ""}`;
    return "Search inventory products…";
  }, [products, value, productName, sku]);

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-[10px] uppercase text-muted-foreground">Inventory product</span>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-7 w-7"
          aria-label="Reload inventory products"
          title="Reload inventory products"
          disabled={loading}
          onClick={() => void refreshInventoryProducts()}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
        </Button>
      </div>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="h-9 w-full justify-between text-left text-xs font-medium"
          >
            <span className="flex min-w-0 items-center gap-2">
              <PackageSearch className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className={`truncate ${value ? "" : "text-muted-foreground"}`}>{label}</span>
            </span>
            <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
          <Command>
            <CommandInput placeholder="Search products…" className="h-9" />
            <CommandList>
              {loading && products.length === 0 && (
                <div className="flex items-center gap-2 p-3 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading inventory…
                </div>
              )}
              {!loading && error && products.length === 0 && (
                <div className="space-y-2 p-3 text-xs text-destructive">
                  <p>{error}</p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() => void refreshInventoryProducts()}
                  >
                    <RefreshCw className="mr-1 h-3 w-3" /> Retry
                  </Button>
                </div>
              )}
              {error && products.length > 0 && (
                <div className="space-y-2 p-3 text-xs text-destructive">
                  <p>{error} Showing previously loaded products.</p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    disabled={loading}
                    onClick={() => void refreshInventoryProducts()}
                  >
                    <RefreshCw className="mr-1 h-3 w-3" /> Retry
                  </Button>
                </div>
              )}
              {loading && products.length > 0 && (
                <div className="flex items-center gap-2 p-3 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Refreshing inventory…
                </div>
              )}
              {!loading && !error && products.length === 0 && (
                <CommandEmpty>No products found.</CommandEmpty>
              )}
              {products.length > 0 && (
                <CommandGroup>
                  {products.map((p) => (
                    <CommandItem
                      key={p.id}
                      value={p.id}
                      keywords={[p.name, p.sku, p.category_name ?? ""]}
                      onSelect={(productId) => {
                        const selected = findInventoryProductById(productId, products);
                        if (!selected) return;
                        onSelect(selected);
                        setOpen(false);
                      }}
                    >
                      <Check
                        className={`mr-2 h-3.5 w-3.5 ${p.id === value ? "opacity-100" : "opacity-0"}`}
                      />
                      <span className="flex-1 truncate">{p.name}</span>
                      <span className="ml-2 shrink-0 text-[10px] text-muted-foreground">
                        {p.category_name ? `${p.category_name} · ` : ""}
                        {p.sku} · Qty in stock: {p.current_stock}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
