export type ForestNode = { id: string; parentContractId: string | null; createdAt: Date };

export function buildContractForest<T extends ForestNode>(
  rows: T[],
  opts: { rootCode?: (node: T) => string | null | undefined } = {},
): { node: T; depth: number }[] {
  const present = new Set(rows.map((r) => r.id));
  const byParent = new Map<string, T[]>();
  const roots: T[] = [];
  for (const r of rows) {
    const isRoot = r.parentContractId == null || !present.has(r.parentContractId);
    if (isRoot) roots.push(r);
    else {
      const arr = byParent.get(r.parentContractId!) ?? [];
      arr.push(r);
      byParent.set(r.parentContractId!, arr);
    }
  }
  for (const arr of byParent.values()) {
    arr.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  const latestMemo = new Map<string, number>();
  function familyLatest(id: string, seen: Set<string>): number {
    if (latestMemo.has(id)) return latestMemo.get(id)!;
    if (seen.has(id)) return 0;
    seen.add(id);
    const self = rows.find((r) => r.id === id);
    let max = self ? self.createdAt.getTime() : 0;
    for (const c of byParent.get(id) ?? []) max = Math.max(max, familyLatest(c.id, seen));
    latestMemo.set(id, max);
    return max;
  }
  
  const byLatest = (a: T, b: T) => familyLatest(b.id, new Set()) - familyLatest(a.id, new Set());
  
  if (opts.rootCode) {
    const code = (n: T) => (opts.rootCode!(n) ?? "").trim();
    roots.sort((a, b) => {
      const ca = code(a), cb = code(b);
      if (!ca && !cb) return byLatest(a, b);
      if (!ca) return 1;
      if (!cb) return -1;
      const cmp = cb.localeCompare(ca, "vi", { numeric: true, sensitivity: "base" });
      return cmp !== 0 ? cmp : byLatest(a, b);
    });
  } else {
    roots.sort(byLatest);
  }

  const out: { node: T; depth: number }[] = [];
  const visited = new Set<string>();
  function walk(node: T, depth: number) {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    out.push({ node, depth });
    for (const c of byParent.get(node.id) ?? []) walk(c, depth + 1);
  }
  for (const r of roots) walk(r, 0);
  for (const r of rows) if (!visited.has(r.id)) walk(r, 0);
  return out;
}

export function contractLineageLabel(docType: string, parentContractId: string | null, isRoot: boolean): string {
  if (docType === "PHU_LUC") return "Phụ lục";
  if (!isRoot && parentContractId) return "Tái ký";
  return "HĐ";
}
