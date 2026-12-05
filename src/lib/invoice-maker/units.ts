export const UNITS = ["kg", "g", "pcs", "bottle", "box", "item", "unit"] as const;
export type Unit = (typeof UNITS)[number];
export const DEFAULT_UNIT: Unit = "kg";
export const LEGACY_INVOICE_DEFAULT_UNIT: Unit = "pcs";

export function isUnit(value: unknown): value is Unit {
  return typeof value === "string" && (UNITS as readonly string[]).includes(value);
}

export function getInventoryProductUnit(unit: unknown, categoryName?: string): Unit | null {
  if (
    unit === "bottle" ||
    (unit === "kg" &&
      /\b(liquors?|alcohol|wine|beer|whisk(?:e)?y|spirits?|brandy|rum|vodka|gin)\b/i.test(
        categoryName ?? "",
      ))
  ) {
    return "bottle";
  }
  return isUnit(unit) ? unit : null;
}

