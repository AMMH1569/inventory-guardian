import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { CURRENCIES, type Currency } from "@/lib/inventory";
import { getSharedSettings } from "@/lib/shared-settings.functions";

export const SETTINGS_QUERY_KEY = ["settings"] as const;

export type CompanySettings = {
  name: string;
  address: string;
  phone: string;
  email: string;
  tax_id: string;
  logo_url: string;
  base_currency: Currency;
};

export type InventoryDefaults = {
  stock_in_currency: Currency;
  carry_fee_currency: Currency;
  order_fee_currency: Currency;
  stock_out_currency: Currency;
  stock_out_payment_status: "PAID" | "UNPAID";
  product_cost_currency: Currency;
  product_min_stock: number;
  product_status: "active" | "inactive";
  liquor_exchange_rate: number | null;
};

export type BackupSettings = {
  auto_enabled: boolean;
  retention_count: number;
  schedule_time: string;
  timezone: string;
};

export const DEFAULT_COMPANY_SETTINGS: CompanySettings = {
  name: "United 42 Air Cargo and Logistics",
  address: "7st/ Kha Yae Pin Ave (1), Mingalardon",
  phone: "U9 -------- 09 978 424242\nATOM -------- 09 761 424242\nMPT -------- 09 88 171 4242",
  email: "",
  tax_id: "",
  logo_url: "/42-united-logo.jpg",
  base_currency: "USD",
};

export const DEFAULT_INVENTORY_DEFAULTS: InventoryDefaults = {
  stock_in_currency: "USD",
  carry_fee_currency: "USD",
  order_fee_currency: "USD",
  stock_out_currency: "USD",
  stock_out_payment_status: "UNPAID",
  product_cost_currency: "USD",
  product_min_stock: 0,
  product_status: "active",
  liquor_exchange_rate: null,
};

export const DEFAULT_BACKUP_SETTINGS: BackupSettings = {
  auto_enabled: true,
  retention_count: 30,
  schedule_time: "02:00",
  timezone: "UTC",
};

export type SharedSettings = Record<string, Json>;

export function useSharedSettings() {
  const runGetSharedSettings = useServerFn(getSharedSettings);
  return useQuery({
    queryKey: SETTINGS_QUERY_KEY,
    queryFn: () => runGetSharedSettings({}),
    refetchInterval: 15_000,
  });
}

export async function saveSharedSettings(
  values: Partial<Record<"company" | "backup" | "invoice_defaults" | "inventory_defaults", object>>,
) {
  const { data, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (!data.user) throw new Error("You must be signed in to save settings");

  const rows = Object.entries(values).map(([key, value]) => ({
    key,
    value: JSON.parse(JSON.stringify(value)) as NonNullable<Json>,
    updated_by: data.user.id,
  }));
  const { error } = await supabase.from("system_settings").upsert(rows, { onConflict: "key" });
  if (error) throw error;
}

export function normalizeCurrency(value: unknown, fallback: Currency): Currency {
  return CURRENCIES.includes(value as Currency) ? (value as Currency) : fallback;
}

export function normalizeCompanySettings(value: unknown): CompanySettings {
  const raw = value && typeof value === "object" ? (value as Partial<CompanySettings>) : {};
  const name =
    typeof raw.name === "string" && raw.name.trim() && raw.name !== "Inventory HQ"
      ? raw.name
      : DEFAULT_COMPANY_SETTINGS.name;
  return {
    name,
    address:
      typeof raw.address === "string" && raw.address
        ? raw.address
        : DEFAULT_COMPANY_SETTINGS.address,
    phone: typeof raw.phone === "string" ? raw.phone : "",
    email: typeof raw.email === "string" ? raw.email : "",
    tax_id: typeof raw.tax_id === "string" ? raw.tax_id : "",
    logo_url: typeof raw.logo_url === "string" ? raw.logo_url : DEFAULT_COMPANY_SETTINGS.logo_url,
    base_currency: normalizeCurrency(raw.base_currency, DEFAULT_COMPANY_SETTINGS.base_currency),
  };
}

export function normalizeInventoryDefaults(value: unknown): InventoryDefaults {
  const raw = value && typeof value === "object" ? (value as Partial<InventoryDefaults>) : {};
  return {
    stock_in_currency: normalizeCurrency(
      raw.stock_in_currency,
      DEFAULT_INVENTORY_DEFAULTS.stock_in_currency,
    ),
    carry_fee_currency: normalizeCurrency(
      raw.carry_fee_currency,
      DEFAULT_INVENTORY_DEFAULTS.carry_fee_currency,
    ),
    order_fee_currency: normalizeCurrency(
      raw.order_fee_currency,
      DEFAULT_INVENTORY_DEFAULTS.order_fee_currency,
    ),
    stock_out_currency: normalizeCurrency(
      raw.stock_out_currency,
      DEFAULT_INVENTORY_DEFAULTS.stock_out_currency,
    ),
    stock_out_payment_status: raw.stock_out_payment_status === "PAID" ? "PAID" : "UNPAID",
    product_cost_currency: normalizeCurrency(
      raw.product_cost_currency,
      DEFAULT_INVENTORY_DEFAULTS.product_cost_currency,
    ),
    product_min_stock:
      typeof raw.product_min_stock === "number" && raw.product_min_stock >= 0
        ? Math.floor(raw.product_min_stock)
        : DEFAULT_INVENTORY_DEFAULTS.product_min_stock,
    product_status: raw.product_status === "inactive" ? "inactive" : "active",
    liquor_exchange_rate:
      typeof raw.liquor_exchange_rate === "number" &&
      Number.isFinite(raw.liquor_exchange_rate) &&
      raw.liquor_exchange_rate > 0
        ? raw.liquor_exchange_rate
        : null,
  };
}

export function normalizeBackupSettings(value: unknown): BackupSettings {
  const raw = value && typeof value === "object" ? (value as Partial<BackupSettings>) : {};
  const scheduleTime =
    typeof raw.schedule_time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.schedule_time)
      ? raw.schedule_time
      : DEFAULT_BACKUP_SETTINGS.schedule_time;
  const timezone =
    typeof raw.timezone === "string" && raw.timezone.trim()
      ? raw.timezone.trim()
      : DEFAULT_BACKUP_SETTINGS.timezone;
  return {
    auto_enabled: raw.auto_enabled !== false,
    retention_count:
      typeof raw.retention_count === "number" && raw.retention_count >= 1
        ? Math.min(365, Math.floor(raw.retention_count))
        : DEFAULT_BACKUP_SETTINGS.retention_count,
    schedule_time: scheduleTime,
    timezone,
  };
}
