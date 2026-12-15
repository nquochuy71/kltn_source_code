import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ transaction: vi.fn(), notifications: vi.fn(), item: vi.fn(), update: vi.fn(), devices: vi.fn(), subscriptions: vi.fn(), mobileCreate: vi.fn(), webCreate: vi.fn(), jobs: vi.fn(), webDispatch: vi.fn(), allowed: vi.fn(), flush: vi.fn(), chatRead: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: {
  $transaction: m.transaction, $queryRaw: vi.fn(),
  notification: { findMany: m.notifications, findFirst: m.item, update: m.update },
  mobilePushDevice: { findMany: m.devices }, webPushSubscription: { findMany: m.subscriptions },
  mobilePushDelivery: { createMany: m.mobileCreate, findMany: m.jobs }, webPushDelivery: { createMany: m.webCreate },
} }));
vi.mock("../web-push-service", () => ({ webPushConfig: () => ({ enabled: true }), dispatchWebPushes: m.webDispatch }));
vi.mock("../preferences", () => ({ pushAllowed: m.allowed }));
vi.mock("../aggregation-service", () => ({ flushNotificationAggregates: m.flush }));
vi.mock("../read-state", () => ({ chatMessageAlreadyRead: m.chatRead }));
import { prisma } from "@/lib/db";
import { dispatchPushes } from "../push-delivery";
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("MOBILE_PUSH_ENABLED", "true"); vi.stubEnv("EXPO_PUSH_PROJECT_ID", "b0d0b5be-a111-4111-8111-c0fa11111111");
  m.transaction.mockImplementation(async callback => callback(prisma));
  m.notifications.mockResolvedValue([{ id: "n" }]); m.item.mockResolvedValue({ id: "n", userId: "u", type: "TASK_ASSIGNED", read: false, createdAt: new Date() });
  m.devices.mockResolvedValue([{ id: "mobile" }]); m.subscriptions.mockResolvedValue([{ id: "web" }]);
  m.jobs.mockResolvedValue([]); m.allowed.mockResolvedValue(true); m.webDispatch.mockResolvedValue({ processed: 0 });
});
it("materializes both channels once within the same transaction", async () => {
  expect(await dispatchPushes()).toMatchObject({ enqueueFailures: 0, failedChannels: 0 });
  expect(m.transaction).toHaveBeenCalledTimes(1);
  expect(m.mobileCreate).toHaveBeenCalledWith({ data: [{ notificationId: "n", deviceId: "mobile" }], skipDuplicates: true });
  expect(m.webCreate).toHaveBeenCalledWith({ data: [{ notificationId: "n", subscriptionId: "web" }], skipDuplicates: true });
  expect(m.update).toHaveBeenCalledWith({ where: { id: "n" }, data: { pushPending: false } });
});
it("respects independent channel preferences while retaining the inbox", async () => {
  m.allowed.mockImplementation(async (_user, _type, channel) => channel !== "webPush");
  await dispatchPushes(); expect(m.webCreate).not.toHaveBeenCalled(); expect(m.mobileCreate).toHaveBeenCalledTimes(1);
});
it("cancels both channels if the item was already read", async () => {
  m.item.mockResolvedValue({ id: "n", userId: "u", read: true, createdAt: new Date() });
  await dispatchPushes(); expect(m.webCreate).not.toHaveBeenCalled(); expect(m.mobileCreate).not.toHaveBeenCalled();
});
it("keeps the outbox flag for retry when either enqueue fails", async () => {
  m.webCreate.mockRejectedValue(new Error("db error"));
  expect(await dispatchPushes()).toMatchObject({ enqueueFailures: 1 });
  expect(m.update).not.toHaveBeenCalled();
});
it("an adapter outage does not stop processing the other channel", async () => {
  m.webDispatch.mockRejectedValue(new Error("web unavailable"));
  expect(await dispatchPushes()).toMatchObject({ failedChannels: 1 });
  expect(m.jobs).toHaveBeenCalled();
});
it("honors chat read cursors before materializing either channel", async () => {
  m.item.mockResolvedValue({ id: "n", userId: "u", type: "CHAT_MESSAGE", entityId: "message", read: false, createdAt: new Date() });
  m.chatRead.mockResolvedValue(true);
  await dispatchPushes(); expect(m.webCreate).not.toHaveBeenCalled(); expect(m.mobileCreate).not.toHaveBeenCalled();
});
