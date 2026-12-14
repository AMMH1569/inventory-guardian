const NUMBER_PATTERN =
  /^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

export function parseSafeNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (value === null || value === undefined) return 0;
  if (typeof value !== "string") return null;

  const normalized = value.trim();
  if (!normalized) return 0;
  if (!NUMBER_PATTERN.test(normalized)) return null;

  const parsed = Number(normalized.replace(/,/g, ""));
  return Number.isFinite(parsed) ? parsed : null;
}

export function safeNumber(value: unknown): number {
  return parseSafeNumber(value) ?? 0;
}
