export type AppRole = "owner" | "mechanic" | "admin";

export function resolveRole(
  appMetadata: Record<string, unknown> | null | undefined,
): AppRole | null {
  const role = appMetadata?.user_role;
  if (role === undefined) {
    return "owner";
  }
  return role === "owner" || role === "mechanic" || role === "admin"
    ? role
    : null;
}
