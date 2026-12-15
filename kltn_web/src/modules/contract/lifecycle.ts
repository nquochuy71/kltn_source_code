import { ValidationError } from "@/lib/errors";

/** Contract dates are inclusive business dates in Vietnam. */
export function contractDate(date: Date): string {
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
}

export function addContractMonths(date: Date, months: number): Date {
  const result = new Date(date);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

export type EffectiveDocument = {
  status: string | null;
  deletedAt: Date | null;
  docType: string;
  effectiveAt: Date | null;
  serviceStartAt: Date | null;
  signedAt: Date | null;
  expireAt: Date | null;
  serviceEndAt: Date | null;
  terminationDate: Date | null;
  accumulateToParent: boolean;
};

export function documentStart(doc: Pick<EffectiveDocument, "effectiveAt" | "serviceStartAt" | "signedAt">): Date | null {
  const dates = [doc.effectiveAt, doc.serviceStartAt].filter((d): d is Date => !!d);
  return dates.length ? new Date(Math.max(...dates.map(Number))) : doc.signedAt;
}

export function documentEnd(doc: Pick<EffectiveDocument, "expireAt" | "serviceEndAt" | "terminationDate">): Date | null {
  const dates = [doc.expireAt, doc.serviceEndAt, doc.terminationDate].filter((d): d is Date => !!d);
  return dates.length ? new Date(Math.min(...dates.map(Number))) : null;
}

export function selectEffectiveAddenda<T extends EffectiveDocument>(docs: T[], at: Date) {
  const day = contractDate(at);
  const applicable = docs.filter((doc) => {
    const start = documentStart(doc);
    const end = documentEnd(doc);
    return !doc.deletedAt && doc.docType === "PHU_LUC" && doc.status === "ACTIVE" &&
      !!start && contractDate(start) <= day && (!end || contractDate(end) >= day);
  });
  const replacements = applicable.filter((d) => !d.accumulateToParent)
    .sort((a, b) => contractDate(documentStart(b)!).localeCompare(contractDate(documentStart(a)!)));
  if (replacements.length > 1 && contractDate(documentStart(replacements[0])!) === contractDate(documentStart(replacements[1])!)) {
    throw new ValidationError("Có nhiều phụ lục thay thế cùng ngày hiệu lực; cần xác định lại bảng phí áp dụng.");
  }
  return { replacement: replacements[0] ?? null, additions: applicable.filter((d) => d.accumulateToParent) };
}

export function renewalTerm(doc: Pick<EffectiveDocument, "expireAt" | "serviceEndAt" | "terminationDate">) {
  const end = documentEnd(doc);
  if (!end) throw new ValidationError("Cần xác định ngày kết thúc hợp đồng trước khi tái ký.");
  const start = new Date(`${contractDate(end)}T00:00:00.000Z`);
  start.setUTCDate(start.getUTCDate() + 1);
  const nextEnd = addContractMonths(start, 12);
  nextEnd.setUTCDate(nextEnd.getUTCDate() - 1);
  return { start, end: nextEnd, reference: end };
}

export function effectiveContractDocuments<T extends EffectiveDocument & { id: string; parentContractId: string | null }>(contracts: T[], at: Date): T[] {
  const day = contractDate(at);
  return contracts.flatMap((parent) => {
    if (parent.deletedAt || parent.status !== "ACTIVE" || parent.docType !== "HOP_DONG") return [];
    const start = documentStart(parent);
    const end = documentEnd(parent);
    if ((start && contractDate(start) > day) || (end && contractDate(end) < day)) return [];
    const { replacement, additions } = selectEffectiveAddenda(contracts.filter((child) => child.parentContractId === parent.id), at);
    return [replacement ?? parent, ...additions];
  });
}

export function isAddendumParentAt(
  contract: Pick<EffectiveDocument, "docType" | "status" | "effectiveAt" | "serviceStartAt" | "signedAt" | "expireAt" | "serviceEndAt" | "terminationDate">,
  at: Date,
) {
  const day = contractDate(at);
  const start = documentStart(contract);
  const end = documentEnd(contract);
  return contract.docType === "HOP_DONG" && contract.status === "ACTIVE" &&
    (!start || contractDate(start) <= day) && (!end || contractDate(end) >= day);
}
