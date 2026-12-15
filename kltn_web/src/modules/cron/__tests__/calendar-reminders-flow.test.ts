import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runCalendarRemindersCronJob } from "../cron-service";
import { getCronScheduleKey } from "../constants";

const fixture = vi.hoisted(() => ({
  findEvents: vi.fn(), findUsers: vi.fn(), claimEvent: vi.fn(), createNotice: vi.fn(),
  transaction: vi.fn(), publish: vi.fn(), acquire: vi.fn(), release: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/cron/cron-lock", () => ({
  acquireCronLock: fixture.acquire, releaseCronLock: fixture.release,
}));
vi.mock("@/lib/db", () => ({
  prisma: { $transaction: fixture.transaction, calendarEvent: { findMany: fixture.findEvents }, user: { findMany: fixture.findUsers } },
}));
vi.mock("@/lib/notification-realtime", () => ({ publishNotification: fixture.publish }));

const now = new Date("2026-11-25T08:00:00+07:00");
const event = {
  id: "event-1", title: "Đối chiếu hồ sơ", remindDaysBefore: 3, remindedOn: null,
  startAt: new Date("2026-11-26T09:00:00+07:00"), updatedAt: new Date("2026-11-19T02:00:00Z"),
  scope: "PERSONAL", ownerId: "owner", departmentId: null,
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  fixture.findEvents.mockResolvedValue([event]);
  fixture.findUsers.mockResolvedValue([{ id: "owner" }]);
  fixture.acquire.mockResolvedValue({ acquired: true, cronRunId: "run" });
  fixture.claimEvent.mockResolvedValue({ count: 1 });
  fixture.createNotice.mockImplementation(async ({ data }) => ({ ...data, id: "notification" }));
  fixture.transaction.mockImplementation(async work => work({
    user: { findMany: fixture.findUsers },
    calendarEvent: { updateMany: fixture.claimEvent },
    notification: { create: fixture.createNotice },
  }));
});
afterEach(() => vi.useRealTimers());

it("catches up a missed reminder using the event's current revision", async () => {
  const result = await runCalendarRemindersCronJob({});
  expect(result).toMatchObject({ status: "SUCCESS", createdCount: 1, updatedCount: 1 });
  expect(fixture.claimEvent).toHaveBeenCalledWith({
    where: { id: event.id, deletedAt: null, remindedOn: null, updatedAt: event.updatedAt },
    data: { remindedOn: "2026-11-25" },
  });
  expect(fixture.createNotice).toHaveBeenCalledWith({ data: expect.objectContaining({ userId: "owner", entityId: event.id, link: "/calendar?eventId=event-1" }) });
  expect(fixture.publish).toHaveBeenCalledWith("owner", expect.objectContaining({ id: "notification" }));
  expect(fixture.findEvents).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ OR: [{ allDay: true, startAt: { gte: new Date("2026-11-25T00:00:00+07:00") } }, { allDay: false, startAt: { gte: now } }] }),
  }));
});

it("propagates a notification write failure through the claim transaction so the event can be retried", async () => {
  const writeError = new Error("insert failed");
  fixture.createNotice.mockRejectedValueOnce(writeError);
  const transaction = fixture.transaction.getMockImplementation()!;
  fixture.transaction.mockImplementationOnce(async (work) => {
    await expect(transaction(work)).rejects.toBe(writeError);
    throw writeError;
  });

  expect(await runCalendarRemindersCronJob({})).toMatchObject({ status: "FAILED", createdCount: 0, updatedCount: 0 });
  expect(fixture.publish).not.toHaveBeenCalled();
  expect(fixture.release).toHaveBeenLastCalledWith(expect.objectContaining({ status: "FAILED" }));
  expect(await runCalendarRemindersCronJob({})).toMatchObject({ status: "SUCCESS", createdCount: 1 });
});

it("skips the notification if the event has already been claimed or changed", async () => {
  fixture.claimEvent.mockResolvedValueOnce({ count: 0 });
  expect(await runCalendarRemindersCronJob({})).toMatchObject({ createdCount: 0, skippedCount: 1 });
  expect(fixture.createNotice).not.toHaveBeenCalled();
});

it("uses a separate schedule key and performs no calendar writes during dry-run", async () => {
  expect(await runCalendarRemindersCronJob({ dryRun: true })).toMatchObject({ status: "SUCCESS", scheduleKey: "2026-11-25:dry-run", createdCount: 1 });
  expect(fixture.transaction).not.toHaveBeenCalled();
  expect(await runCalendarRemindersCronJob({})).toMatchObject({ status: "SUCCESS", scheduleKey: "2026-11-25" });
  expect(fixture.acquire).toHaveBeenNthCalledWith(1, expect.objectContaining({ scheduleKey: getCronScheduleKey("2026-11-25", true), dryRun: true }));
  expect(fixture.acquire).toHaveBeenNthCalledWith(2, expect.objectContaining({ scheduleKey: "2026-11-25", dryRun: false }));
});
