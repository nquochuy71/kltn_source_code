import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ send: vi.fn(), findMany: vi.fn(), claim: vi.fn(), findUnique: vi.fn(), revoke: vi.fn() }));
vi.mock("web-push", () => ({ default: { sendNotification: mocks.send } }));
vi.mock("../preferences", () => ({ pushAllowed: vi.fn().mockResolvedValue(true) }));
import { pushAllowed } from "../preferences";
vi.mock("@/lib/db", () => ({ prisma: { webPushDelivery: { findMany: mocks.findMany, updateMany: mocks.claim, findUnique: mocks.findUnique }, webPushSubscription: { updateMany: mocks.revoke } } }));
import { dispatchWebPushes, subscriptionSchema } from "../web-push-service";
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(pushAllowed).mockResolvedValue(true);
  vi.stubEnv("WEB_PUSH_ENABLED", "true"); vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", "public"); vi.stubEnv("VAPID_PRIVATE_KEY", "private"); vi.stubEnv("VAPID_SUBJECT", "mailto:test@example.com");
  mocks.findMany.mockResolvedValue([{ id: "delivery" }]); mocks.claim.mockResolvedValue({ count: 1 });
  mocks.findUnique.mockResolvedValue({ id: "delivery", attempts: 1, subscriptionId: "sub", notificationId: "n", notification: { userId: "u", read: false, createdAt: new Date(), title: "Test", link: "/tasks" }, subscription: { userId: "u", endpoint: "https://fcm.googleapis.com/test", p256dh: "key", auth: "auth", revokedAt: null, user: { active: true, deletedAt: null } } });
});
describe("Web Push delivery", () => {
  it("keeps event text and destination instead of replacing the body with generic instructions", async () => {
    const row = await mocks.findUnique();
    row.notification.body = "Trang gửi tin nhắn: Anh kiểm tra hồ sơ giúp em.";
    await dispatchWebPushes();
    expect(JSON.parse(mocks.send.mock.calls[0][1])).toEqual({
      title: "Test", body: row.notification.body, data: { id: "n", subscriptionId: "sub" },
    });
  });
  it("cancels queued work after the user disables the channel", async () => {
    vi.mocked(pushAllowed).mockResolvedValue(false);
    await dispatchWebPushes();
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.claim).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "CANCELLED", lastErrorCode: "PREFERENCE_DISABLED" }) }));
  });
  it.each([404, 410])("revokes a permanently gone endpoint (%s) without retry", async statusCode => {
    mocks.send.mockRejectedValue({ statusCode });
    await dispatchWebPushes();
    expect(mocks.revoke).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "sub", endpoint: "https://fcm.googleapis.com/test" } }));
    expect(mocks.claim).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "FAILED" }) }));
  });
  it("provides the subscription binding for verifying the count on receipt", async () => {
    await dispatchWebPushes();
    const payload = JSON.parse(mocks.send.mock.calls[0][1]);
    expect(payload.data).toEqual({ id: "n", subscriptionId: "sub" });
  });
  it("cancels already-read messages", async () => {
    const row = await mocks.findUnique(); row.notification.read = true;
    await dispatchWebPushes(); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("retries rate limiting", async () => {
    mocks.send.mockRejectedValue({ statusCode: 429 }); await dispatchWebPushes();
    expect(mocks.revoke).not.toHaveBeenCalled();
    expect(mocks.claim).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "PENDING", nextAttemptAt: expect.any(Date) }) }));
  });
  it("rejects private or arbitrary endpoints before HTTP calls", () => {
    expect(subscriptionSchema.safeParse({ endpoint: "https://127.0.0.1/push", keys: { p256dh: "a".repeat(87), auth: "b".repeat(22) } }).success).toBe(false);
  });
});
