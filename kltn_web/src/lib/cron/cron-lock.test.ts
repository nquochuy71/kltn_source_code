import { beforeEach, expect, it, vi } from "vitest";
import { acquireCronLock } from "./cron-lock";

const fixture = vi.hoisted(() => ({ lock: vi.fn(), find: vi.fn(), upsert: vi.fn() }));
vi.mock("@/lib/db", () => ({
  prisma: { $transaction: async (work: (tx: unknown) => unknown) => work({
    $executeRaw: fixture.lock,
    cronRun: { findUnique: fixture.find, upsert: fixture.upsert },
  }) },
}));
const input = { jobName: "calendar-reminders", scheduleKey: "2026-11-25" };

beforeEach(() => {
  vi.resetAllMocks();
  fixture.upsert.mockResolvedValue({ id: "run" });
});

it("allows a live retry after a legacy dry-run recorded success under the live key", async () => {
  fixture.find.mockResolvedValue({ id: "run", status: "SUCCESS", dryRun: true });
  expect(await acquireCronLock(input)).toEqual({ acquired: true, cronRunId: "run" });
  expect(fixture.lock.mock.invocationCallOrder[0]).toBeLessThan(fixture.find.mock.invocationCallOrder[0]);
  expect(fixture.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: expect.objectContaining({ dryRun: false }) }));
});

it("still skips a completed live run", async () => {
  fixture.find.mockResolvedValue({ id: "run", status: "SUCCESS", dryRun: false });
  expect(await acquireCronLock(input)).toMatchObject({ acquired: false, reason: "ALREADY_COMPLETED" });
  expect(fixture.upsert).not.toHaveBeenCalled();
});
