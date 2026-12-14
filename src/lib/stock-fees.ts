export function calculateCarryFeeTotal(quantity: number, feePerUnit: number) {
  const total = quantity * feePerUnit;
  return Math.round((total + Number.EPSILON) * 100) / 100;
}
