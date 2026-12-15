import type { Prisma } from "@prisma/client";

const FILECODE_LOCK_KEY = 4837201;

export function computeNextFileCode(codes: (string | null | undefined)[]): string {
  let max = 0;
  for (const c of codes) {
    const m = /^KH0*(\d+)/.exec(c ?? "");
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `KH${String(max + 1).padStart(4, "0")}`;
}

export async function nextFileCode(tx: Prisma.TransactionClient): Promise<string> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${FILECODE_LOCK_KEY})`;
  const rows = await tx.customer.findMany({ where: { fileCode: { startsWith: "KH" } }, select: { fileCode: true } });
  return computeNextFileCode(rows.map((r) => r.fileCode));
}
