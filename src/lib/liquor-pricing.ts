export const LIQUOR_BOTTLE_MARKUP_MMK = 100_000;

export function calculateLiquorBottlePrice(
  bottlePrice: number | null | undefined,
  exchangeRate: number | null | undefined,
): number | null {
  if (
    typeof bottlePrice !== "number" ||
    !Number.isFinite(bottlePrice) ||
    bottlePrice < 0 ||
    typeof exchangeRate !== "number" ||
    !Number.isFinite(exchangeRate) ||
    exchangeRate <= 0
  ) {
    return null;
  }

  const priceInMmk = bottlePrice * exchangeRate + LIQUOR_BOTTLE_MARKUP_MMK;
  const roundedPrice = Math.round(priceInMmk * 100) / 100;
  return Number.isFinite(roundedPrice) ? roundedPrice : null;
}
