export type OverrideState = "INHERIT" | "ALLOW" | "DENY";

export function changedPermissions(before: string[], after: string[]): number {
  const a = new Set(before);
  const b = new Set(after);
  return [...new Set([...a, ...b])].filter((key) => a.has(key) !== b.has(key))
    .length;
}

export function nextOverride(state: OverrideState): OverrideState {
  return state === "INHERIT" ? "ALLOW" : state === "ALLOW" ? "DENY" : "INHERIT";
}

export function overrideGranted(
  inherited: boolean,
  state: OverrideState,
): boolean {
  return state === "INHERIT" ? inherited : state === "ALLOW";
}

export function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .trim();
}
