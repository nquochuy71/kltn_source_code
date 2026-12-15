import type { Prisma } from "@prisma/client";
import { ConflictError, ValidationError } from "@/lib/errors";
import { roundLeave } from "./leave-numbers";

export const liveLeaveStatuses = ["PENDING", "APPROVED", "CANCEL_REQUESTED"] as const;
export const allocationInclude = {
  credits: { include: { debits: { where: { request: { status: { in: [...liveLeaveStatuses] } } }, select: { days: true, date: true, request: { select: { status: true } } } } } },
} satisfies Prisma.LeaveAllocationInclude;

type ReallocationCredit = { id: string; days: number; effectiveDate: string; expiresAt: string | null;
  allocation: { id: string; legacyOpeningUsed: number } };
type ReallocationDebit = { creditId: string; requestId: string; date: string; days: number };

/** Re-evaluate the employee/type balance after editing an approved grant.
 * Preserve each request's dates and amount; another eligible grant may fund it. */
export function planLeaveReallocation(credits: ReallocationCredit[], debits: ReallocationDebit[]): ReallocationDebit[] {
  const ordered = [...credits].sort((a, b) => (a.expiresAt ?? "9999-12-31").localeCompare(b.expiresAt ?? "9999-12-31")
    || a.effectiveDate.localeCompare(b.effectiveDate) || a.id.localeCompare(b.id));
  const opening = new Map(ordered.map(credit => [credit.allocation.id, credit.allocation.legacyOpeningUsed]));
  const capacity = new Map(ordered.map(credit => {
    const used = Math.min(credit.days, opening.get(credit.allocation.id) ?? 0);
    opening.set(credit.allocation.id, roundLeave((opening.get(credit.allocation.id) ?? 0) - used));
    return [credit.id, roundLeave(credit.days - used)];
  }));
  if ([...opening.values()].some(value => value > 0)) throw new ConflictError("Số ngày cấp không đủ bù phần phép đã sử dụng từ dữ liệu cũ.");
  const needs = new Map<string, { requestId: string; date: string; days: number }>();
  for (const debit of debits) {
    const key = JSON.stringify([debit.requestId, debit.date]);
    const previous = needs.get(key);
    needs.set(key, { requestId: debit.requestId, date: debit.date, days: roundLeave((previous?.days ?? 0) + debit.days) });
  }
  const planned: ReallocationDebit[] = [];
  for (const need of [...needs.values()].sort((a, b) => a.date.localeCompare(b.date) || a.requestId.localeCompare(b.requestId))) {
    let remaining = need.days;
    for (const credit of ordered) {
      if (credit.effectiveDate > need.date || credit.expiresAt && credit.expiresAt < need.date) continue;
      const days = roundLeave(Math.min(capacity.get(credit.id) ?? 0, remaining));
      if (days <= 0) continue;
      planned.push({ creditId: credit.id, requestId: need.requestId, date: need.date, days });
      capacity.set(credit.id, roundLeave((capacity.get(credit.id) ?? 0) - days));
      remaining = roundLeave(remaining - days);
      if (remaining <= 0) break;
    }
    if (remaining > 0) throw new ConflictError(`Thay đổi này làm thiếu phép có hiệu lực ngày ${need.date} cho đơn đã duyệt hoặc đang chờ. Hãy giữ đủ số ngày và thời hạn, hoặc cấp bổ sung đúng loại ngày nghỉ.`);
  }
  return planned;
}

// The caller holds lockLeaveOwner. Planning completes before writing any debit;
// transaction rollback restores the grant and credits if funding is insufficient.
export async function reconcileAllocatedLeave(tx: Prisma.TransactionClient, userId: string, code: string) {
  const [credits, debits] = await Promise.all([
    tx.leaveAllocationCredit.findMany({ where: { allocation: { userId, leaveTypeCode: code, status: "APPROVED" } },
      include: { allocation: { select: { id: true, legacyOpeningUsed: true } } } }),
    tx.leaveAllocationDebit.findMany({ where: { credit: { allocation: { userId, leaveTypeCode: code } }, request: { status: { in: [...liveLeaveStatuses] } } },
      select: { id: true, creditId: true, requestId: true, date: true, days: true } }),
  ]);
  const key = (item: ReallocationDebit) => JSON.stringify([item.requestId, item.creditId, item.date]);
  const planned = planLeaveReallocation(credits, debits);
  const previous = new Map(debits.map(debit => [key(debit), debit]));
  const retained = new Set(planned.map(key));
  const removed = debits.filter(debit => !retained.has(key(debit))).map(debit => debit.id);
  if (removed.length) await tx.leaveAllocationDebit.deleteMany({ where: { id: { in: removed } } });
  const created: ReallocationDebit[] = [];
  for (const debit of planned) {
    const old = previous.get(key(debit));
    if (!old) created.push(debit);
    else if (Math.abs(old.days - debit.days) > 0.000001) await tx.leaveAllocationDebit.update({ where: { id: old.id }, data: { days: debit.days } });
  }
  for (let offset = 0; offset < created.length; offset += 1000) await tx.leaveAllocationDebit.createMany({ data: created.slice(offset, offset + 1000) });
  return { checkedRequests: new Set(debits.map(debit => debit.requestId)).size, reassignedEntries: removed.length + created.length };
}

// Read-only funding plan shared by previews and submission. Credits are consumed
// by earliest expiry and must be effective on each selected leave date.
export async function planAllocatedLeave(client: Prisma.TransactionClient, userId: string, code: string, dates: string[], days: number): Promise<Array<{ creditId: string; date: string; days: number }>> {
  const credits = await client.leaveAllocationCredit.findMany({
    where: { allocation: { userId, leaveTypeCode: code, status: "APPROVED" } },
    include: { allocation: { select: { legacyOpeningUsed: true } }, debits: { where: { request: { status: { in: [...liveLeaveStatuses] } } }, select: { days: true } } },
    orderBy: [{ expiresAt: { sort: "asc", nulls: "last" } }, { effectiveDate: "asc" }, { id: "asc" }],
  });
  const capacity = new Map(credits.map(credit => [credit.id, roundLeave(credit.days - credit.allocation.legacyOpeningUsed - credit.debits.reduce((sum, debit) => sum + debit.days, 0))]));
  const planned: Array<{ creditId: string; date: string; days: number }> = [];
  for (const date of [...dates].sort()) {
    let needed = roundLeave(days / dates.length);
    for (const credit of credits) {
      if (credit.effectiveDate > date || (credit.expiresAt && credit.expiresAt < date)) continue;
      const debit = roundLeave(Math.min(Math.max(0, capacity.get(credit.id) ?? 0), needed));
      if (debit <= 0) continue;
      planned.push({ creditId: credit.id, date, days: debit });
      capacity.set(credit.id, roundLeave((capacity.get(credit.id) ?? 0) - debit));
      needed = roundLeave(needed - debit);
      if (needed <= 0) break;
    }
    if (needed > 0.00001) throw new ValidationError(`Loại ngày nghỉ ${code} chưa có đủ phép được cấp có hiệu lực vào ngày ${date.split("-").reverse().join("/")}. Vui lòng liên hệ người phụ trách nghỉ phép.`);
  }
  return planned;
}

// Caller holds the employee lock. Reservations stay linked to the request;
// rejection/withdrawal releases them through its status, preserving history.
export async function reserveAllocatedLeave(tx: Prisma.TransactionClient, userId: string, requestId: string, code: string, dates: string[], days: number) {
  const planned = await planAllocatedLeave(tx, userId, code, dates, days);
  for (const debit of planned) {
    await tx.leaveAllocationDebit.create({ data: { ...debit, requestId } });
  }
}

export async function checkReservedLeave(tx: Prisma.TransactionClient, requestId: string) {
  const request = await tx.leaveRequest.findUniqueOrThrow({ where: { id: requestId }, select: { policyDeductAnnualLeave: true, daysCount: true } });
  const debits = await tx.leaveAllocationDebit.findMany({ where: { requestId }, include: { credit: { include: { allocation: true } } } });
  if (request.policyDeductAnnualLeave && Math.abs(debits.reduce((sum, debit) => sum + debit.days, 0) - request.daysCount) > 0.0001) {
    throw new ConflictError("Đơn chưa có đủ phép được giữ từ khoản cấp. Vui lòng liên hệ nhân sự để đối chiếu.");
  }
  for (const debit of debits) {
    if (debit.credit.allocation.status !== "APPROVED" || debit.credit.effectiveDate > debit.date || (debit.credit.expiresAt && debit.credit.expiresAt < debit.date)) {
      throw new ConflictError("Khoản cấp phép cho đơn không còn hợp lệ. Vui lòng liên hệ nhân sự.");
    }
  }
}
