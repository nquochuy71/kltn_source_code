/** Preserve the RBAC-001 legacy service-key alias when displaying/editing exceptions. */
export function normalizeOverrideEntries(
  entries: { permission: string; effect: "ALLOW" | "DENY" }[],
): Record<string, "ALLOW" | "DENY"> {
  const result: Record<string, "ALLOW" | "DENY"> = {};
  for (const entry of entries) {
    const key =
      entry.permission === "sales.configure"
        ? "services.manage"
        : entry.permission;
    if (key === "services.manage" && result[key] === "DENY") continue;
    result[key] = entry.effect;
  }
  return result;
}
