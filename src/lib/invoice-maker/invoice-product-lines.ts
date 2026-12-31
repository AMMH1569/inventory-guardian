import type { Invoice, LineItem } from "@/lib/invoice-maker/invoice-pdf";
import type { Unit } from "@/lib/invoice-maker/units";

export type InventoryProductSummary = {
  id: string;
  name: string;
  sku: string;
  unit: Unit;
  category_name: string | null;
};

export function findInventoryProductById(
  productId: string,
  products: readonly InventoryProductSummary[],
) {
  return products.find((product) => product.id === productId);
}

export function applyInventoryProductSelection(
  item: LineItem,
  product: InventoryProductSummary,
  defaultRate: number,
): LineItem {
  return {
    ...item,
    inventoryProductId: product.id,
    description: product.name,
    descriptionEdited: false,
    productName: product.name,
    sku: product.sku,
    unit: product.unit,
    categoryName: product.category_name ?? undefined,
    rate: defaultRate,
  };
}

export function getInventoryProductDescriptionError(
  invoice: Invoice,
  products: readonly InventoryProductSummary[],
) {
  for (const [index, item] of invoice.items.entries()) {
    if (!item.inventoryProductId) continue;

    const product = findInventoryProductById(item.inventoryProductId, products) ?? null;
    const productName = product?.name || item.productName;
    if (!productName) {
      return `Could not verify the selected inventory product on line ${index + 1}. Reload products before saving or exporting.`;
    }
    if (!item.descriptionEdited && item.description !== productName) {
      return `Line ${index + 1} description does not match selected product "${productName}". Reselect the product or edit the description intentionally.`;
    }
  }

  return null;
}

export function buildInventoryDeductionLines(invoice: Invoice) {
  return invoice.items
    .filter((item) => !!item.inventoryProductId)
    .map((item) => ({
      product_id: item.inventoryProductId!,
      quantity: item.quantity,
      unit_price: item.rate,
      currency: invoice.currency,
    }));
}
