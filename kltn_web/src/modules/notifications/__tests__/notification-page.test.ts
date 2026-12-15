import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ findMany: vi.fn(), count: vi.fn(), findFirst: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: { notification: db } }));
vi.mock("@/lib/rbac", () => ({}));
vi.mock("@/modules/hr/leave-policy", () => ({}));
import { NotificationService } from "../service";

beforeEach(() => {
  vi.resetAllMocks();
  db.findMany.mockResolvedValue([]);
  db.count.mockResolvedValue(0);
});

describe("notification category pagination", () => {
  it("combines search, category, date and cursor without losing recipient scope", async () => {
    const createdAt = new Date("2026-11-02T03:00:00Z");
    db.findFirst.mockResolvedValue({ id: "anchor", createdAt });
    await NotificationService.getUserNotificationPage("recipient", { category: "finance", search: "thu tiền", since: "2026-11-01T00:00:00Z", cursor: "anchor" });
    const where = db.findMany.mock.calls[0][0].where;
    expect(where.userId).toBe("recipient");
    expect(where.createdAt).toEqual({ gte: new Date("2026-11-01T00:00:00Z") });
    expect(where.OR).toContainEqual({ type: { startsWith: "PAYMENT" } });
    expect(where.AND).toHaveLength(2);
    expect(where.AND[0].OR).toContainEqual({ title: { contains: "thu tiền", mode: "insensitive" } });
    expect(where.AND[1].OR).toContainEqual({ createdAt: { lt: createdAt } });
  });
  it("keeps category and cursor predicates together and restricts both queries to the recipient", async () => {
    const createdAt = new Date("2026-10-28T03:00:00Z");
    db.findFirst.mockResolvedValue({ id: "anchor", createdAt });
    db.findMany.mockResolvedValue([{ id: "older" }, { id: "next" }]);
    const page = await NotificationService.getUserNotificationPage("recipient", { category: "attendance", cursor: "anchor", limit: 1 });
    const category = { OR: ["ATTENDANCE", "TIMEKEEPING", "SHIFT"].map(prefix => ({ type: { startsWith: prefix } })) };
    expect(db.count).toHaveBeenCalledWith({ where: { userId: "recipient", ...category } });
    expect(db.findFirst).toHaveBeenCalledWith({ where: { id: "anchor", userId: "recipient" }, select: { id: true, createdAt: true } });
    expect(db.findMany).toHaveBeenCalledWith({
      where: { userId: "recipient", ...category, AND: [{ OR: [
        { createdAt: { lt: createdAt } }, { createdAt, id: { lt: "anchor" } },
      ] }] },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: 0, take: 2,
    });
    expect(page.notifications).toEqual([{ id: "older" }]);
    expect(page.pagination).toMatchObject({ hasMore: true, nextCursor: "older" });
  });

  it.each([ ["tasks", "TASK"] ])("filters %s before pagination, retaining the global unread badge", async (category, prefix) => {
    db.count.mockResolvedValueOnce(4).mockResolvedValueOnce(9);
    const page = await NotificationService.getUserNotificationPage("recipient", { category, filter: "unread", page: 2, limit: 2 });
    expect(db.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: "recipient", read: false, OR: [{ type: { startsWith: prefix } }] }, skip: 2,
    }));
    expect(db.count).toHaveBeenNthCalledWith(2, { where: { userId: "recipient", read: false } });
    expect(page).toMatchObject({ unreadCount: 9, pagination: { totalItems: 4 } });
  });

  it("preserves the unfiltered default for existing clients", async () => {
    await NotificationService.getUserNotificationPage("recipient", {});
    expect(db.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "recipient" }, skip: 0, take: 21 }));
  });

  it("opens the event directly from existing calendar notifications", async () => {
    const calendarEvent = { id: "calendar", link: "/calendar", entityType: "CalendarEvent", entityId: "event-1" };
    const unrelatedNotice = { id: "other", link: "/calendar", entityType: null, entityId: null };
    db.findMany.mockResolvedValue([calendarEvent, unrelatedNotice]);
    const expected = [{ ...calendarEvent, link: "/calendar?eventId=event-1" }, unrelatedNotice];
    expect((await NotificationService.getUserNotificationPage("recipient", {})).notifications).toEqual(expected);
    expect((await NotificationService.getUserNotifications("recipient")).notifications).toEqual(expected);
  });

  it("rejects unsupported categories before querying the database", async () => {
    await expect(NotificationService.getUserNotificationPage("recipient", { category: "invalid" })).rejects.toThrow();
    expect(db.findMany).not.toHaveBeenCalled();
    expect(db.count).not.toHaveBeenCalled();
  });

  it("rejects a cursor outside the user's inbox", async () => {
    db.findFirst.mockResolvedValue(null);
    await expect(NotificationService.getUserNotificationPage("recipient", { category: "leave", cursor: "foreign" })).rejects.toThrow();
    expect(db.findMany).not.toHaveBeenCalled();
  });
});
