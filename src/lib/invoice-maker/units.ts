export const UNITS = ["kg", "g", "pcs", "bottle", "box", "item", "unit"] as const;
export type Unit = (typeof UNITS)[number];
export const DEFAULT_UNIT: Unit = "bottle";
export const LEGACY_INVOICE_DEFAULT_UNIT: Unit = "pcs";

const liquorCategoryPattern =
  /\b(liquors?|alcohol|wine|beer|whisk(?:e)?y|spirits?|brandy|rum|vodka|gin)\b/i;
const liquorProductNamePattern =
  /\b(BKK|SIN|Macallan|Hennessy|Gold|Black|Red|Double|Whisk(?:e)?y)\b/i;

export function isUnit(value: unknown): value is Unit {
  return typeof value === "string" && (UNITS as readonly string[]).includes(value);
}

export function getInventoryProductUnit(
  unit: unknown,
  categoryName?: string,
  productName?: string,
): Unit | null {
  if (
    unit === "bottle" ||
    liquorProductNamePattern.test(productName ?? "") ||
    (unit === "kg" && liquorCategoryPattern.test(categoryName ?? ""))
  ) {
    return "bottle";
  }
  return isUnit(unit) ? unit : null;
}

