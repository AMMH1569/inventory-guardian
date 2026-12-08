function toIsoDate(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }

  if (typeof value !== "string" && typeof value !== "number") return null;
  if (typeof value === "string" && value.trim() === "") return null;
  if (typeof value === "number" && !Number.isFinite(value)) return null;

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/**
 * Converts dates saved by older invoice versions into the ISO format required by
 * shared history. The invoice date is a stable fallback for unreadable values.
 */
export function normalizeHistorySavedAt(value: unknown, invoiceDate?: unknown): string {
  return toIsoDate(value) ?? toIsoDate(invoiceDate) ?? new Date().toISOString();
}
