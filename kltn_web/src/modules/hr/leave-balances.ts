import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getDatabaseWorkingDates } from "@/modules/timekeeping/calendar-service";
import { vietnamDateTime } from "@/modules/timekeeping/attendance-service";
import { DEFAULT_LEAVE_TYPES, getDefaultLeaveType } from "./leave-type-defaults";
import { allocationInclude } from "./leave-allocation-ledger";
import { roundLeave } from "./leave-numbers";

export const currentLeaveYear = () => Number(vietnamDateTime().date.slice(0, 4));
export const approvedLeaveStatuses = ["APPROVED", "CANCEL_REQUESTED"] as const;
export const lockLeaveOwner = (tx: Prisma.TransactionClient, userId: string) =>
  tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR NO KEY UPDATE`;

export function splitLeaveYears(dates: string[], days: number) {
  if (!dates.length) return [];
  const years = new Map<number, number>();
  for (const date of dates) { const year = Number(date.slice(0, 4)); years.set(year, (years.get(year) ?? 0) + 1); }
  let allocated = 0;
  return [...years].map(([year, count], index, entries) => {
    const value = index === entries.length - 1 ? days - allocated : Math.round(days * count / dates.length * 10000) / 10000;
    allocated += value;
    return { year, days: value };
  });
}

// Called under the owner's lock. Freeze legacy requests once and retain any
// manually recorded used balance as an explicit opening balance in this year.
export async function ensureLeaveHistory(tx: Prisma.TransactionClient, userId: string) {
  const legacy = await tx.leaveRequest.findMany({ where: { userId, policyLabel: null } });
  if (legacy.length) {
    const types = await tx.leaveTypeSetting.findMany();
    const policies = new Map([...DEFAULT_LEAVE_TYPES, ...types].map(row => [row.code, row]));
    for (const request of legacy) {
      const code = request.leaveTypeCode || request.leaveType;
      const policy = policies.get(code) ?? getDefaultLeaveType(code);
      let dates = await getDatabaseWorkingDates(request.startDate.toISOString().slice(0, 10), request.endDate.toISOString().slice(0, 10), tx);
      // A historical calendar may have been edited. Never discard an old debit.
      if (!dates.length) dates = [request.startDate.toISOString().slice(0, 10)];
      await tx.leaveRequest.update({ where: { id: request.id }, data: {
        policyLabel: policy.label, policyWorkCredit: policy.workCredit, policyDeductAnnualLeave: policy.deductAnnualLeave, workingDates: dates,
        yearCharges: policy.deductAnnualLeave ? { create: splitLeaveYears(dates, request.daysCount) } : undefined,
      } });
    }
    await tx.auditLog.create({ data: { userId, action: "leave.history.snapshot_backfill", entityType: "User", entityId: userId,
      detail: `Khóa chính sách hiện có cho ${legacy.length} đơn cũ; dữ liệu trước đây chưa lưu chính sách lịch sử.` } });
  }
}

export async function freezeLegacyLeaveHistory() {
  const owners = await prisma.leaveRequest.findMany({ where: { policyLabel: null }, distinct: ["userId"], select: { userId: true } });
  for (const owner of owners) await prisma.$transaction(async tx => {
    await lockLeaveOwner(tx, owner.userId); await ensureLeaveHistory(tx, owner.userId);
  }, { timeout: 20000 });
}

export async function readAnnualBalance(tx: Prisma.TransactionClient, userId: string, year: number) {
  const today = vietnamDateTime().date;
  const at = year === Number(today.slice(0, 4)) ? today : `${year}-12-31`;
  const types = await readTypeBalances(tx, userId, at);
  const annual = types.find(type => type.code === "ANNUAL");
  return { year, allocated: annual?.allocated ?? 0, carried: 0, adjustment: 0, openingUsed: annual?.openingUsed ?? 0,
    annualLeave: annual?.allocated ?? 0, leaveUsed: annual?.used ?? 0, pendingDays: annual?.pending ?? 0, transferredOut: 0,
    remaining: annual?.remaining ?? 0, available: annual?.available ?? 0, revision: 1 };
}

export async function readTypeBalances(tx: Prisma.TransactionClient, userId: string, at = vietnamDateTime().date) {
  const [allocations, types] = await Promise.all([
    tx.leaveAllocation.findMany({ where: { userId, status: "APPROVED" }, include: allocationInclude }),
    tx.leaveTypeSetting.findMany(),
  ]);
  const labels = new Map([...DEFAULT_LEAVE_TYPES, ...types].map(type => [type.code, type.label]));
  const year = at.slice(0, 4);
  const grouped = new Map<string, { code: string; label: string; allocated: number; used: number; pending: number; openingUsed: number; remaining: number; available: number }>();
  for (const allocation of allocations) {
    const credits = allocation.credits.filter(credit => credit.effectiveDate <= at);
    if (!credits.length) continue;
    const row = grouped.get(allocation.leaveTypeCode) ?? { code: allocation.leaveTypeCode, label: labels.get(allocation.leaveTypeCode) ?? allocation.leaveTypeCode, allocated: 0, used: 0, pending: 0, openingUsed: 0, remaining: 0, available: 0 };
    // Usage belongs to the leave date's year, even after its grant expires.
    const openingUsed = allocation.startDate.startsWith(year) ? allocation.legacyOpeningUsed : 0;
    row.openingUsed += openingUsed;
    row.used += openingUsed;
    let activeDays = 0, activeUsed = 0, activePending = 0;
    let hasActiveCredit = false;
    for (const credit of credits) {
      const active = !credit.expiresAt || credit.expiresAt >= at;
      if (active) { activeDays += credit.days; hasActiveCredit = true; }
      for (const debit of credit.debits) {
        const pending = debit.request.status === "PENDING";
        if (debit.date.startsWith(year)) {
          if (pending) row.pending += debit.days;
          else row.used += debit.days;
        }
        // All live debits against an active credit still consume its capacity,
        // including other years. Expired grants do not reduce a new grant.
        if (active) {
          if (pending) activePending += debit.days;
          else activeUsed += debit.days;
        }
      }
    }
    const remaining = Math.max(0, activeDays - activeUsed - (hasActiveCredit ? allocation.legacyOpeningUsed : 0));
    row.allocated += activeDays;
    row.remaining += remaining;
    row.available += Math.max(0, remaining - activePending);
    grouped.set(row.code, row);
  }
  return [...grouped.values()].map(row => ({ ...row, allocated: roundLeave(row.allocated), used: roundLeave(row.used), pending: roundLeave(row.pending),
    openingUsed: roundLeave(row.openingUsed), remaining: roundLeave(row.remaining), available: roundLeave(row.available) }));
}

export async function syncLegacyLeaveUsed(tx: Prisma.TransactionClient, userId: string) {
  const balance = await readAnnualBalance(tx, userId, currentLeaveYear());
  await tx.employeeProfile.upsert({ where: { userId }, create: { userId, leaveUsed: balance.leaveUsed }, update: { leaveUsed: balance.leaveUsed } });
}

export async function getAnnualBalances(userId: string, year = currentLeaveYear()) {
  return prisma.$transaction(async tx => {
    const allocations = await tx.leaveAllocation.findMany({ where: { userId }, select: { startDate: true, endDate: true } });
    const requestedYears = [...new Set([year, ...allocations.map(row => Number(row.startDate.slice(0, 4)))])].sort();
    const balances = [];
    for (const item of requestedYears) balances.push(await readAnnualBalance(tx, userId, item));
    return { balance: balances.find(item => item.year === year)!, balances, typeBalances: await readTypeBalances(tx, userId) };
  }, { timeout: 20000 });
}
