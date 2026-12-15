import { beforeEach, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/notifications/badge/route";

const m = vi.hoisted(() => ({ actor: vi.fn(), binding: vi.fn(), find: vi.fn(), count: vi.fn(), counts: vi.fn(), read: vi.fn() }));
vi.mock("@/lib/actor", () => ({ getActor: m.actor }));
vi.mock("@/lib/db", () => ({ prisma: { webPushSubscription: { findFirst: m.binding }, notification: { findFirst: m.find } } }));
vi.mock("../badge", () => ({ getNotificationBadgeCount: m.count, getNotificationCounts: m.counts }));
vi.mock("../service", () => ({ NotificationService: { markNotificationAsRead: m.read } }));

const url = "https://erp.test/api/notifications/badge";
function click(origin = "https://erp.test") {
  return new Request(url, {
    method: "POST", headers: { origin, "Content-Type": "application/json" },
    body: JSON.stringify({ notificationId: "old-notification", subscriptionId: "old-subscription" }),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  m.actor.mockResolvedValue({ userId: "current-user" });
});

it("refuses a push binding from another account for both background refresh and click", async () => {
  m.binding.mockResolvedValue(null);
  const push = await GET(new Request(url + "?notificationId=old-notification&subscriptionId=old-subscription"));
  expect(push.status).toBe(404);
  expect((await POST(click())).status).toBe(404);
  expect(m.binding).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ id: "old-subscription", userId: "current-user", revokedAt: null }),
  }));
  expect(m.read).not.toHaveBeenCalled();
  expect(m.count).not.toHaveBeenCalled();
});

it("does not accept a cross-origin mutation", async () => {
  expect((await POST(click("https://other.test"))).status).toBe(403);
  expect(m.read).not.toHaveBeenCalled();
});

it("reads exactly one recipient-owned notification and returns authoritative counts on repeated clicks", async () => {
  m.binding.mockResolvedValue({ id: "old-subscription" });
  m.read.mockResolvedValue({ link: "/tasks/task-1" });
  m.counts.mockResolvedValue({ badgeCount: 2, unreadCount: 3 });
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await POST(click());
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ account: "current-user", badgeCount: 2, unreadCount: 3, link: "/tasks/task-1" });
  }
  expect(m.read).toHaveBeenCalledWith("current-user", "old-notification");
});
