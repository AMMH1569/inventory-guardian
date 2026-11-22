export const APP_ROLES = ["admin", "staff"] as const;
export type AppRole = (typeof APP_ROLES)[number];

export function isAppRole(value: unknown): value is AppRole {
  return value === "admin" || value === "staff";
}
