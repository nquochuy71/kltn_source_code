import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { captureNotificationSnapshot, getNotificationCounts, markNotificationSnapshotSeen } from "../badge";

const db = vi.hoisted(() => ({ findMany: vi.fn(), updateMany: vi.fn(), count: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { notification: db } }));
beforeEach(() => { vi.resetAllMocks(); vi.stubEnv("AUTH_SECRET", "test-signing-key"); });
afterEach(() => vi.unstubAllEnvs());

it("acknowledges exact IDs from the snapshot, even if a notification arrives before the action", async () => {
  db.findMany.mockResolvedValueOnce([{ id: "first" }]).mockResolvedValueOnce([{ id: "first" }, { id: "second" }]);
  const old = await captureNotificationSnapshot("a", prisma);
  const latest = await captureNotificationSnapshot("a", prisma);
  expect(old.badgeCount).toBe(1);
  await markNotificationSnapshotSeen("a", latest.seenTokens[0]);
  await markNotificationSnapshotSeen("a", old.seenTokens[0]);
  expect(db.updateMany).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: { userId: "a", read: false, seenAt: null, id: { in: ["first", "second"] } } }));
  expect(db.updateMany).toHaveBeenNthCalledWith(2, { where: { userId: "a", read: false, seenAt: null, id: { in: ["first"] } }, data: { seenAt: expect.any(Date) } });
});

it("rejects cross-account and modified snapshot tokens", async () => {
  db.findMany.mockResolvedValue([{ id: "one" }]);
  const { seenTokens: [token] } = await captureNotificationSnapshot("a", prisma);
  await expect(markNotificationSnapshotSeen("b", token)).rejects.toThrow();
  await expect(markNotificationSnapshotSeen("a", "A" + token)).rejects.toThrow();
  expect(db.updateMany).not.toHaveBeenCalled();
});

it("counts seen notifications as unread until they are individually read", async () => {
  db.count.mockResolvedValueOnce(3).mockResolvedValueOnce(2);
  await expect(getNotificationCounts("a")).resolves.toEqual({ unreadCount: 3, badgeCount: 2 });
  expect(db.count).toHaveBeenCalledWith({ where: { userId: "a", read: false, seenAt: null } });
});
