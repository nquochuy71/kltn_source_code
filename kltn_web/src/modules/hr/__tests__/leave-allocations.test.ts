import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";
import { checkReservedLeave, reserveAllocatedLeave, planLeaveReallocation } from "../leave-allocation-ledger";

const credit = (id: string, days: number, effectiveDate = "2026-01-01", expiresAt: string | null = "2026-12-31", used = 0) => ({
  id, days, effectiveDate, expiresAt, allocation: { legacyOpeningUsed: 0 }, debits: used ? [{ days: used }] : [],
});

describe("re-evaluating approved allocation capacity", () => {
  const grant = (id: string, days: number, start = "2031-01-01", end: string | null = "2031-12-31", opening = 0) => ({
    id, days, effectiveDate: start, expiresAt: end, allocation: { id: `grant-${id}`, legacyOpeningUsed: opening },
  });
  const used = (requestId: string, days: number, date = "2031-05-13") => ({ requestId, days, date, creditId: "old" });
  it("can move a reservation to another grant of the same eligible type", () => {
    expect(planLeaveReallocation([grant("edited", 1), grant("other", 2)], [used("request", 2)]))
      .toEqual([{ ...used("request", 1), creditId: "edited" }, { ...used("request", 1), creditId: "other" }]);
  });
  it("will not fund an existing leave date using a future or expired grant", () => {
    expect(() => planLeaveReallocation([grant("future", 12, "2031-06-01"), grant("expired", 12, undefined, "2031-04-01")], [used("request", 1)]))
      .toThrow(/thiếu phép có hiệu lực/);
  });
  it("handles fractional amounts and rejects even a single ledger precision unit of shortfall", () => {
    expect(planLeaveReallocation([grant("half", 0.5)], [used("half-day", 0.5)])[0].days).toBe(0.5);
    expect(() => planLeaveReallocation([grant("short", 0.49999)], [used("half-day", 0.5)])).toThrow(/thiếu phép/);
  });
  it("subtracts the legacy opening debit once when a historical allocation has multiple posted credits", () => {
    const first = grant("first", 1, undefined, undefined, 1);
    const second = { ...grant("second", 2, undefined, undefined, 1), allocation: first.allocation };
    expect(planLeaveReallocation([first, second], [used("request", 2)])).toEqual([{ ...used("request", 2), creditId: "second" }]);
  });
  it("uses expiring credits first while preserving totals for every request and date", () => {
    const result = planLeaveReallocation([grant("no-expiry", 2, undefined, null), grant("early", 1, undefined, "2031-05-13")], [used("later", 1, "2031-05-14"), used("early", 1)]);
    expect(result).toEqual([{ ...used("early", 1), creditId: "early" }, { ...used("later", 1, "2031-05-14"), creditId: "no-expiry" }]);
  });
});
function ledger(credits: ReturnType<typeof credit>[]) {
  const create = vi.fn().mockResolvedValue({});
  const tx = { leaveAllocationCredit: { findMany: vi.fn().mockResolvedValue(credits) }, leaveAllocationDebit: { create } } as unknown as Prisma.TransactionClient;
  return { tx, create };
}
describe("allocation reservations", () => {
  it("does not use a credit outside its dates", async () => {
    const { tx, create } = ledger([credit("late", 12, "2026-07-01"), credit("expired", 12, "2026-01-01", "2026-03-31")]);
    await expect(reserveAllocatedLeave(tx, "u", "r", "ANNUAL", ["2026-04-01"], 1)).rejects.toThrow(/không|chưa có đủ/);
    expect(create).not.toHaveBeenCalled();
  });
  it("subtracts existing reservations and uses a second credit for the remainder", async () => {
    const { tx, create } = ledger([credit("first", 1, undefined, undefined, 0.5), credit("second", 2)]);
    await reserveAllocatedLeave(tx, "u", "r", "ANNUAL", ["2026-04-01"], 1);
    expect(create.mock.calls.map(call => call[0].data.days)).toEqual([0.5, 0.5]);
  });
  it("reserves half-day leave as half a day", async () => {
    const { tx, create } = ledger([credit("first", 1)]);
    await reserveAllocatedLeave(tx, "u", "r", "ANNUAL", ["2026-04-01"], 0.5);
    expect(create.mock.calls[0][0].data.days).toBe(0.5);
  });
  it("fails if the old opening debit consumes the grant", async () => {
    const item = credit("first", 12); item.allocation.legacyOpeningUsed = 12;
    const { tx } = ledger([item]);
    await expect(reserveAllocatedLeave(tx, "u", "r", "ANNUAL", ["2026-04-01"], 1)).rejects.toThrow(/chưa có đủ/);
  });
  it("blocks approval when the grant has been withdrawn", async () => {
    const tx = {
      leaveRequest: { findUniqueOrThrow: vi.fn().mockResolvedValue({ policyDeductAnnualLeave: true, daysCount: 1 }) },
      leaveAllocationDebit: { findMany: vi.fn().mockResolvedValue([{ days: 1, date: "2026-04-01", credit: { effectiveDate: "2026-01-01", expiresAt: null, allocation: { status: "REFUSED" } } }]) },
    } as unknown as Prisma.TransactionClient;
    await expect(checkReservedLeave(tx, "r")).rejects.toThrow(/không còn hợp lệ/);
  });
});
