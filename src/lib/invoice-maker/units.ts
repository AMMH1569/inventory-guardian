export const UNITS = ["kg", "pcs", "box", "bottle", "item", "unit"] as const;
export type Unit = (typeof UNITS)[number];
export const DEFAULT_UNIT: Unit = "kg";
export const LEGACY_INVOICE_DEFAULT_UNIT: Unit = "pcs";

export function isUnit(value: unknown): value is Unit {
  return typeof value === "string" && (UNITS as readonly string[]).includes(value);
}
