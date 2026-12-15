import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteWorkCalendarExceptionAction,
  getWorkCalendarConfigurationAction,
  saveWorkCalendarExceptionAction,
  type SaveCalendarExceptionInput,
} from "../configuration-actions";

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  permission: vi.fn(),
  activeUser: vi.fn(),
  freezeHistory: vi.fn(),
  revalidate: vi.fn(),
  lock: vi.fn(),
  audit: vi.fn(),
  transaction: vi.fn(),
  calendar: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/actor", () => ({ requireActor: mocks.actor }));
vi.mock("@/lib/rbac", () => ({ hasEffectivePermission: mocks.permission }));
vi.mock("@/modules/hr/leave-balances", () => ({ freezeLegacyLeaveHistory: mocks.freezeHistory }));
vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findFirst: mocks.activeUser },
    workCalendarException: mocks.calendar,
    $transaction: mocks.transaction,
  },
}));

const input = (patch: Partial<SaveCalendarExceptionInput> = {}): SaveCalendarExceptionInput => ({
  date: "2026-12-04", endDate: "2026-12-04", name: "Ngày nghỉ công ty",
  type: "HOLIDAY", isPaid: true, workCredit: 1, ...patch,
});

function stored(date: string, endDate: string | null = date) {
  return { ...input({ date }), id: "holiday", endDate };
}

function expectNoCalendarWrites() {
  expect(mocks.calendar.create).not.toHaveBeenCalled();
  expect(mocks.calendar.update).not.toHaveBeenCalled();
  expect(mocks.calendar.delete).not.toHaveBeenCalled();
  expect(mocks.audit).not.toHaveBeenCalled();
  expect(mocks.revalidate).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-04T03:00:00.000Z"));
  mocks.actor.mockResolvedValue({ userId: "ceo", role: "CEO", roles: ["CEO"] });
  mocks.activeUser.mockResolvedValue({ id: "ceo" });
  mocks.permission.mockResolvedValue(true);
  mocks.freezeHistory.mockResolvedValue(undefined);
  mocks.lock.mockResolvedValue(1);
  mocks.calendar.findUnique.mockResolvedValue(stored("2026-12-04"));
  mocks.calendar.findFirst.mockResolvedValue(null);
  mocks.calendar.findMany.mockResolvedValue([]);
  mocks.calendar.create.mockImplementation(async ({ data }) => ({ id: "holiday", ...data }));
  mocks.calendar.update.mockImplementation(async ({ where, data }) => ({ ...where, ...data }));
  mocks.calendar.delete.mockResolvedValue(stored("2026-12-04"));
  mocks.audit.mockResolvedValue({});
  mocks.transaction.mockImplementation(async (run) => run({
    $executeRaw: mocks.lock, workCalendarException: mocks.calendar, auditLog: { create: mocks.audit },
  }));
});

afterEach(() => vi.useRealTimers());

describe("calendar history protection", () => {
  it("rejects deleting the 24 November holiday ten days later, even for the CEO", async () => {
    mocks.calendar.findUnique.mockResolvedValue(stored("2026-11-24"));
    const result = await deleteWorkCalendarExceptionAction("holiday");
    expect(result.success).toBe(false);
    expect(result).toHaveProperty("error", expect.stringContaining("lịch sử chấm công"));
    expectNoCalendarWrites();
  });

  it.each(["HOLIDAY", "COMPANY_OFF", "WORKING_DAY"] as const)(
    "rejects retroactively creating a %s, even without attendance logs",
    async (type) => {
      const result = await saveWorkCalendarExceptionAction(input({
        date: "2026-12-03", endDate: "2026-12-03", type, workCredit: type === "WORKING_DAY" ? 0 : 1,
      }));
      expect(result.success).toBe(false);
      expectNoCalendarWrites();
      expect(mocks.freezeHistory).not.toHaveBeenCalled();
    },
  );

  it.each([
    { name: "Đổi tên ngày lễ" },
    { workCredit: 0 as const, isPaid: false },
    { type: "WORKING_DAY" as const, workCredit: 0 as const },
    { date: "2026-12-05", endDate: "2026-12-05" },
  ])("rejects editing or moving a historical row: %j", async (patch) => {
    mocks.calendar.findUnique.mockResolvedValue(stored("2026-11-24"));
    const result = await saveWorkCalendarExceptionAction(input({ id: "holiday", ...patch }));
    expect(result.success).toBe(false);
    expectNoCalendarWrites();
    expect(mocks.freezeHistory).not.toHaveBeenCalled();
  });

  it("rejects moving an editable holiday into the past", async () => {
    const result = await saveWorkCalendarExceptionAction(input({ id: "holiday", date: "2026-12-03" }));
    expect(result.success).toBe(false);
    expectNoCalendarWrites();
  });

  it.each([
    ["2026-12-03", "2026-12-10"],
    ["2025-12-31", "2027-01-02"],
    ["2026-11-24", null],
  ])("locks the full existing range %s through %s", async (date, endDate) => {
    mocks.calendar.findUnique.mockResolvedValue(stored(date!, endDate));
    expect((await deleteWorkCalendarExceptionAction("holiday")).success).toBe(false);
    expect((await saveWorkCalendarExceptionAction(input({ id: "holiday" }))).success).toBe(false);
    expectNoCalendarWrites();
  });

  it.each(["2026-12-04", "2026-12-05"])("still allows creating, editing and deleting %s with an audit trail", async (date) => {
    mocks.calendar.findUnique.mockResolvedValue(stored(date));
    const created = await saveWorkCalendarExceptionAction(input({ date, endDate: date }));
    const updated = await saveWorkCalendarExceptionAction(input({ id: "holiday", date, endDate: date, name: "Tên mới" }));
    const deleted = await deleteWorkCalendarExceptionAction("holiday");
    expect([created.success, updated.success, deleted.success]).toEqual([true, true, true]);
    expect(mocks.calendar.create).toHaveBeenCalledOnce();
    expect(mocks.calendar.update).toHaveBeenCalledOnce();
    expect(mocks.calendar.delete).toHaveBeenCalledOnce();
    expect(mocks.audit).toHaveBeenCalledTimes(3);
  });

  it("uses the Vietnam date when UTC is still the previous day", async () => {
    vi.setSystemTime(new Date("2026-12-03T17:01:00.000Z"));
    expect((await saveWorkCalendarExceptionAction(input({ date: "2026-12-03", endDate: "2026-12-03" }))).success).toBe(false);
    expect((await saveWorkCalendarExceptionAction(input())).success).toBe(true);
  });

  it("rechecks creation after midnight while waiting for the calendar lock", async () => {
    vi.setSystemTime(new Date("2026-12-04T16:59:59.000Z"));
    mocks.lock.mockImplementation(async () => {
      vi.setSystemTime(new Date("2026-12-04T17:00:00.000Z"));
      return 1;
    });
    expect((await saveWorkCalendarExceptionAction(input())).success).toBe(false);
    expectNoCalendarWrites();
  });

  it("rechecks deletion after midnight while waiting for the calendar lock", async () => {
    vi.setSystemTime(new Date("2026-12-04T16:59:59.000Z"));
    mocks.lock.mockImplementation(async () => {
      vi.setSystemTime(new Date("2026-12-04T17:00:00.000Z"));
      return 1;
    });
    expect((await deleteWorkCalendarExceptionAction("holiday")).success).toBe(false);
    expectNoCalendarWrites();
  });

  it("rechecks the persisted date inside the transaction instead of trusting the initial read", async () => {
    mocks.calendar.findUnique.mockResolvedValueOnce(stored("2026-12-04"))
      .mockResolvedValueOnce(stored("2026-11-24"));
    expect((await saveWorkCalendarExceptionAction(input({ id: "holiday" }))).success).toBe(false);
    expectNoCalendarWrites();
  });

  it("preserves overlap validation for an editable date range", async () => {
    mocks.calendar.findFirst.mockResolvedValue({ name: "Lịch đã có" });
    const result = await saveWorkCalendarExceptionAction(input());
    expect(result.success).toBe(false);
    expect(result).toHaveProperty("error", expect.stringContaining("trùng"));
    expectNoCalendarWrites();
  });

  it("returns a clear error when the row no longer exists", async () => {
    mocks.calendar.findUnique.mockResolvedValue(null);
    const result = await deleteWorkCalendarExceptionAction("missing");
    expect(result).toMatchObject({ success: false, error: "Không tìm thấy ngày ngoại lệ." });
    expectNoCalendarWrites();
  });

  it("still enforces configuration permissions for today's date", async () => {
    mocks.actor.mockResolvedValue({ userId: "staff", role: "ACCOUNTANT", roles: ["ACCOUNTANT"] });
    mocks.permission.mockResolvedValue(false);
    expect((await saveWorkCalendarExceptionAction(input())).success).toBe(false);
    expect((await deleteWorkCalendarExceptionAction("holiday")).success).toBe(false);
    expectNoCalendarWrites();
  });

  it("keeps historical rows readable and provides the server's Vietnam date to the editor", async () => {
    vi.setSystemTime(new Date("2026-12-03T17:01:00.000Z"));
    const row = stored("2026-11-24");
    mocks.calendar.findMany.mockResolvedValue([row]);
    expect(await getWorkCalendarConfigurationAction(2026)).toMatchObject({
      success: true, today: "2026-12-04", data: [row],
    });
    expectNoCalendarWrites();
  });
});
