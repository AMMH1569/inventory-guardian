export function normalizeInvoiceNumber(value: string, defaultPrefix = "INV-") {
  const trimmed = value.trim().toUpperCase();
  if (!trimmed) return "";

  const match = /^(.*?)(\d+)$/.exec(trimmed);
  if (!match) return trimmed;

  const prefix = match[1] || defaultPrefix.trim().toUpperCase();
  const normalizedPrefix = prefix && !prefix.endsWith("-") && !match[1] ? `${prefix}-` : prefix;
  const digits = match[2].replace(/^0+(?=\d)/, "").padStart(4, "0");
  return `${normalizedPrefix}${digits}`;
}

export function findSmallestUnusedInvoiceNumber(invoiceNumbers: readonly string[]) {
  const used = new Set<number>();
  for (const invoiceNumber of invoiceNumbers) {
    const match = /(\d+)$/.exec(normalizeInvoiceNumber(invoiceNumber));
    if (!match) continue;
    const number = Number(match[1]);
    if (Number.isSafeInteger(number) && number > 0) used.add(number);
  }

  let nextNumber = 1;
  while (used.has(nextNumber)) nextNumber++;
  return nextNumber;
}
