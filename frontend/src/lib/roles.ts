export type AppRole = "owner" | "mechanic";

export function resolveRole(
  appMetadata: Record<string, unknown> | null | undefined,
): AppRole | null {
  const role = appMetadata?.user_role;
  if (role === undefined) {
    return "owner";
  }
  return role === "owner" || role === "mechanic" ? role : null;
}
