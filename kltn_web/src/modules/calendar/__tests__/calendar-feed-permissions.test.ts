import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@prisma/client";
import { getCalendarEventAction } from "../actions";
import { getCalendarEventDetail, getCalendarEventForEdit, getCalendarFeed } from "../service";
import { CalendarEventInputSchema } from "../schema";
import { isCalendarReminderDue } from "../reminder-date";

const mock = vi.hoisted(() => ({
  requireActor: vi.fn(), user: vi.fn(), departments: vi.fn(), subordinates: vi.fn(), permission: vi.fn(), customers: vi.fn(),
  tasks: vi.fn(), leaves: vi.fn(), events: vi.fn(), event: vi.fn(), contracts: vi.fn(), invoices: vi.fn(), holidays: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/actor", () => ({ requireActor: mock.requireActor }));
vi.mock("../event-service", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {
  user: { findFirst: mock.user }, department: { findMany: mock.departments },
  task: { findMany: mock.tasks }, leaveRequest: { findMany: mock.leaves }, calendarEvent: { findMany: mock.events, findFirst: mock.event },
  contract: { findMany: mock.contracts }, invoice: { findMany: mock.invoices }, workCalendarException: { findMany: mock.holidays },
} }));
vi.mock("@/lib/rbac", () => ({
  getSubordinateUserIds: mock.subordinates, getCustomerScopeWhere: mock.customers, hasEffectivePermission: mock.permission,
}));

const actor = (role: Role) => ({ userId: "me", role, roles: [role] });
const range = { from: "2026-11-01", to: "2026-11-15" };
const dailyDue = new Date("2026-11-15T16:59:59.999Z");

beforeEach(() => {
  vi.resetAllMocks();
  mock.user.mockResolvedValue({ id: "me", departmentId: "dept" });
  mock.subordinates.mockResolvedValue([]);
  mock.permission.mockResolvedValue(false);
  mock.customers.mockResolvedValue({ assigneeId: "me", deletedAt: null });
  for (const query of [mock.departments, mock.tasks, mock.leaves, mock.events, mock.contracts, mock.invoices, mock.holidays]) {
    query.mockResolvedValue([]);
  }
});

describe("calendar feed permissions", () => {
  it("hiện đúng hạn của nhân viên, gồm việc nội bộ và việc của khách hàng được giao", async () => {
    mock.tasks.mockResolvedValue([
      { id: "internal", title: "Việc nội bộ", status: "TODO", dueAt: dailyDue, customerId: null },
      { id: "test1", title: "Test1", status: "TODO", dueAt: dailyDue, customerId: "other-customer" },
    ]);
    const feed = await getCalendarFeed(actor("ACCOUNTANT"), { ...range, scope: "COMPANY" });
    const taskWhere = mock.tasks.mock.calls[0][0].where;
    expect(taskWhere).not.toHaveProperty("customer");
    expect(taskWhere.OR).toEqual([{ assigneeId: { in: ["me"] } }, { executorId: { in: ["me"] } }]);
    expect(taskWhere.dueAt.lt).toEqual(new Date("2026-11-15T17:00:00Z"));
    expect(feed.items.map(item => [item.key, item.date])).toEqual([["task:test1", "2026-11-15"], ["task:internal", "2026-11-15"]]);
    expect(mock.leaves.mock.calls[0][0].where).toMatchObject({ userId: { in: ["me"] }, status: "APPROVED" });
    expect(mock.contracts).not.toHaveBeenCalled();
    expect(mock.invoices).not.toHaveBeenCalled();
  });

  it("quản lý thấy mình và cấp dưới theo tuyến, chế độ cá nhân chỉ lấy dữ liệu của mình", async () => {
    mock.subordinates.mockResolvedValue(["staff", "indirect"]);
    await getCalendarFeed(actor("MANAGER"), range);
    const ids = { in: ["me", "staff", "indirect"] };
    expect(mock.tasks.mock.calls[0][0].where.OR).toEqual([{ assigneeId: ids }, { executorId: ids }, { managerId: ids }]);
    expect(mock.leaves.mock.calls[0][0].where.userId).toEqual(ids);
    mock.permission.mockResolvedValue(true);
    await getCalendarFeed(actor("MANAGER"), { ...range, scope: "DEPARTMENT", personalOnly: true });
    expect(mock.leaves.mock.calls[1][0].where.userId).toEqual({ in: ["me"] });
    expect(mock.tasks.mock.calls[1][0].where.OR).toHaveLength(2);
    expect(mock.contracts).not.toHaveBeenCalled();
    expect(mock.invoices).not.toHaveBeenCalled();
  });

  it("CEO thấy hạn và phép toàn công ty, sự kiện cá nhân vẫn chỉ thuộc CEO", async () => {
    await getCalendarFeed(actor("CEO"), range);
    expect(mock.tasks.mock.calls[0][0].where).not.toHaveProperty("OR");
    expect(mock.leaves.mock.calls[0][0].where).not.toHaveProperty("userId");
    expect(mock.events.mock.calls[0][0].where.AND[1].OR).toEqual([
      { scope: "PERSONAL", ownerId: "me" }, { scope: { in: ["COMPANY", "DEPARTMENT"] } },
    ]);
  });

  it("giữ điều kiện phạm vi sự kiện khi truy vấn khoảng vắt tháng và kiểm tra quyền hợp đồng, công nợ riêng", async () => {
    mock.permission.mockImplementation(async (_user, permission) => permission === "contracts.view");
    await getCalendarFeed(actor("ACCOUNTANT"), range);
    expect(mock.events.mock.calls[0][0].where.AND).toEqual([
      { OR: [{ endAt: null, startAt: { gte: new Date("2026-10-31T17:00:00Z") } }, { endAt: { gte: new Date("2026-10-31T17:00:00Z") } }] },
      { OR: [{ scope: "PERSONAL", ownerId: "me" }, { scope: "DEPARTMENT", departmentId: "dept" }, { scope: "COMPANY" }] },
    ]);
    expect(mock.contracts.mock.calls[0][0].where.customer).toEqual({ assigneeId: "me", deletedAt: null });
    expect(mock.invoices).not.toHaveBeenCalled();
  });

  it("cho phép sự kiện một ngày và từ chối ngày kết thúc trước ngày bắt đầu", () => {
    const event = { title: "Họp", startDate: "2026-11-20" };
    expect(CalendarEventInputSchema.safeParse(event).success).toBe(true);
    expect(CalendarEventInputSchema.safeParse({ ...event, endDate: "2026-11-19" }).success).toBe(false);
  });

  it("giữ sự kiện đang diễn ra, kể cả bắt đầu trước khoảng đang xem", async () => {
    mock.events.mockResolvedValue([{
      id: "e1", title: "Công tác", kind: "EVENT", scope: "PERSONAL", ownerId: "me", allDay: true,
      startAt: new Date("2026-10-30T17:00:00Z"), endAt: new Date("2026-11-02T16:59:59Z"),
    }]);
    const feed = await getCalendarFeed(actor("ACCOUNTANT"), range);
    expect(feed.items).toMatchObject([{ date: "2026-10-31", endDate: "2026-11-02", canEdit: true, eventKind: "EVENT" }]);
  });

  it("người nhận lịch phòng ban chỉ được đọc và truy vấn chi tiết có lọc phạm vi", async () => {
    mock.event.mockResolvedValue({
      id: "e1", title: "Họp", scope: "DEPARTMENT", ownerId: "manager",
      startAt: dailyDue, endAt: null, updatedAt: dailyDue,
      department: { name: "Kế toán" }, owner: { name: "Trưởng phòng" },
    });
    expect(await getCalendarEventDetail(actor("ACCOUNTANT"), "e1")).toMatchObject({
      canEdit: false, startDate: "2026-11-15", revision: dailyDue.toISOString(),
    });
    expect(mock.event).toHaveBeenCalledWith(expect.objectContaining({ where: {
      id: "e1", deletedAt: null, OR: [{ ownerId: "me" }, { OR: [
        { scope: "PERSONAL", ownerId: "me" }, { scope: "DEPARTMENT", departmentId: "dept" }, { scope: "COMPANY" },
      ] }],
    } }));
  });

  it.each(["DEPARTMENT", "COMPANY"] as const)("mở sự kiện %s trên Web cho người nhận và giữ quyền sửa cho người tạo", async (scope) => {
    const id = "cm4abc1230000000000000000";
    const event = {
      id, scope, title: "Họp giao ban", ownerId: "manager", note: "Chuẩn bị báo cáo",
      location: "Phòng họp A", startAt: dailyDue, endAt: null, updatedAt: dailyDue,
      department: scope === "DEPARTMENT" ? { name: "Kế toán" } : null,
      owner: { name: "Trưởng phòng" },
    };
    mock.requireActor.mockResolvedValue(actor("ACCOUNTANT"));
    mock.event.mockResolvedValue(event);
    expect(await getCalendarEventAction(id)).toMatchObject({
      success: true, data: { title: event.title, note: event.note, ownerName: "Trưởng phòng", canEdit: false },
    });
    expect(await getCalendarEventForEdit(actor("ACCOUNTANT"), id)).toBeNull();

    mock.requireActor.mockResolvedValue({ ...actor("MANAGER"), userId: event.ownerId });
    expect(await getCalendarEventAction(id)).toMatchObject({ success: true, data: { canEdit: true } });
  });

  it("trả lỗi an toàn khi sự kiện nằm ngoài phạm vi, đã xóa hoặc mã không hợp lệ", async () => {
    mock.requireActor.mockResolvedValue(actor("ACCOUNTANT"));
    expect(await getCalendarEventAction("invalid")).toEqual({ success: false, error: "Mã sự kiện không hợp lệ." });
    expect(mock.event).not.toHaveBeenCalled();

    mock.event.mockResolvedValue(null);
    expect(await getCalendarEventAction("cm4abc1230000000000000000")).toEqual({
      success: false, error: "Không tìm thấy sự kiện hoặc bạn không có quyền xem.",
    });
  });

  it("bù mốc nhắc đã lỡ, kể cả qua năm mới, và bỏ qua sự kiện đã qua", () => {
    expect(isCalendarReminderDue("2027-01-02", 3, "2026-12-30", null)).toBe(true);
    expect(isCalendarReminderDue("2027-01-02", 3, "2026-12-31", null)).toBe(true);
    expect(isCalendarReminderDue("2027-01-02", 3, "2026-12-29", null)).toBe(false);
    expect(isCalendarReminderDue("2027-01-02", 3, "2027-01-03", null)).toBe(false);
    expect(isCalendarReminderDue("2027-01-02", 3, "2026-12-30", "2026-12-30")).toBe(false);
    expect(isCalendarReminderDue("2027-01-02", 0, "2027-01-02", null)).toBe(true);
    expect(isCalendarReminderDue("2027-01-02", -1, "2027-01-02", null)).toBe(false);
  });
});
