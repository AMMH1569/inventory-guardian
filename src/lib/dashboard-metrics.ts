export type RestockProduct = {
  id: string;
  name: string;
  sku: string;
  unit: string;
  current_stock: number;
  min_stock: number;
};

export function getRestockProducts(products: RestockProduct[]) {
  return products
    .filter((product) => product.current_stock < 0 || product.current_stock <= product.min_stock)
    .sort((a, b) => {
      const aNegative = a.current_stock < 0;
      const bNegative = b.current_stock < 0;
      if (aNegative !== bNegative) return aNegative ? -1 : 1;
      return a.current_stock - b.current_stock;
    });
}

export function getSuggestedRestockQuantity(product: RestockProduct): number | null {
  const minimum = Math.max(0, product.min_stock);
  if (minimum === 0 && product.current_stock >= 0) return null;
  return minimum - product.current_stock;
}
