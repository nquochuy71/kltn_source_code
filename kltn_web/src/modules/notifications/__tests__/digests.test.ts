import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ tasks: vi.fn(), invoices: vi.fn(), users: vi.fn(), customerScope: vi.fn(), permission: vi.fn(), emit: vi.fn(),
  transaction: vi.fn(), lock: vi.fn(), aggregates: vi.fn(), aggregate: vi.fn(), remove: vi.fn(), activeUser: vi.fn(), create: vi.fn(), publish: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { task: { findMany: m.tasks }, invoice: { aggregate: m.invoices, fields: { amount: "invoice.amount" } }, user: { findMany: m.users, findFirst: m.activeUser },
  $transaction: m.transaction, $executeRaw: m.lock, notificationAggregate: { findMany: m.aggregates, findUnique: m.aggregate, delete: m.remove }, notification: { create: m.create } } }));
vi.mock("../service", () => ({ NotificationService: { emit: m.emit } }));
vi.mock("@/lib/rbac", () => ({ hasEffectivePermission: m.permission, getCustomerScopeWhere: m.customerScope }));
vi.mock("@/lib/notification-realtime", () => ({ publishNotification: m.publish }));
import { prisma } from "@/lib/db";
import { flushNotificationAggregates, invoiceOverdueDigestJob, morningTaskDigestJob } from "../aggregation-service";
beforeEach(() => { vi.resetAllMocks(); m.permission.mockResolvedValue(true); m.transaction.mockImplementation(async callback => callback(prisma)); });
it("groups 20 tasks into a single notification linked across periods", async () => {
  m.tasks.mockResolvedValue(Array.from({ length: 20 }, (_, i) => ({ id: `${i}`, title: `Task ${i}`, assigneeId: "u" })));
  await morningTaskDigestJob(); expect(m.emit).toHaveBeenCalledTimes(1);
  expect(m.emit).toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringContaining("20"), link: "/notifications/digest?kind=tasks", dedupeKey: expect.stringContaining("digest:task_due:") }));
});
it("applies each recipient's invoice scope before counting overdue invoices and debt", async () => {
  m.users.mockResolvedValue([
    { id: "finance", role: "FINANCE" },
    { id: "accountant", role: "ACCOUNTANT" },
    { id: "unassigned", role: "ACCOUNTANT" },
    { id: "staff", role: "SALES" },
  ]);
  m.permission.mockImplementation(async (id) => id !== "staff");
  m.customerScope.mockImplementation(async ({ userId }) => ({ deletedAt: null, assigneeId: userId }));
  m.invoices
    .mockResolvedValueOnce({ _count: { _all: 50 }, _sum: { amount: 200000000n, paidAmount: 50000000n } })
    .mockResolvedValueOnce({ _count: { _all: 2 }, _sum: { amount: 6000000n, paidAmount: 1000000n } })
    .mockResolvedValueOnce({ _count: { _all: 0 }, _sum: { amount: null, paidAmount: null } });

  await invoiceOverdueDigestJob();

  const overdue = { AND: [expect.objectContaining({ status: "POSTED", paidAmount: { lt: "invoice.amount" } })] };
  expect(m.invoices).toHaveBeenCalledTimes(3);
  expect(m.invoices).toHaveBeenNthCalledWith(1, expect.objectContaining({
    where: { AND: [{ deletedAt: null }, overdue, { customer: { deletedAt: null } }] },
  }));
  expect(m.invoices).toHaveBeenNthCalledWith(2, expect.objectContaining({
    where: { AND: [{ customer: { deletedAt: null, assigneeId: "accountant" }, deletedAt: null }, overdue, { customer: { deletedAt: null } }] },
  }));
  expect(m.emit).toHaveBeenCalledTimes(2);
  expect(m.emit).toHaveBeenNthCalledWith(1, expect.objectContaining({ recipientIds: ["finance"], title: "Có 50 hóa đơn quá hạn", body: "Tổng dư nợ: 150.000.000 đ" }));
  expect(m.emit).toHaveBeenNthCalledWith(2, expect.objectContaining({ recipientIds: ["accountant"], title: "Có 2 hóa đơn quá hạn", body: "Tổng dư nợ: 5.000.000 đ" }));
});

it("dry run does not notify", async () => { m.tasks.mockResolvedValue([{ id: "1", title: "Task", assigneeId: "u" }]); await morningTaskDigestJob(true); expect(m.emit).not.toHaveBeenCalled(); });

it.each([1, 15])("retains the actual assignment preview when flushing %s task assignments", async count => {
  const group = { id: "buffer", recipientId: "u", groupKey: "sender:u:TASK_ASSIGNED", type: "TASK_ASSIGNED",
    title: "Trang giao: Đối soát bảng công", count, link: "/work?taskId=task-1", dueAt: new Date(0) };
  m.aggregates.mockResolvedValue([group]); m.aggregate.mockResolvedValue(group);
  m.activeUser.mockResolvedValue({ id: "u" }); m.create.mockImplementation(async ({ data }) => ({ ...data, id: "notice" }));
  await flushNotificationAggregates();
  expect(m.create).toHaveBeenCalledWith({ data: expect.objectContaining({
    userId: "u", title: count === 1 ? "Bạn được giao công việc mới" : "Bạn được giao 15 công việc mới",
    body: count === 1 ? group.title : `${group.title} · Và 14 công việc khác.`,
    link: count === 1 ? group.link : "/notifications/digest?kind=assigned", dedupeKey: "aggregate:buffer",
  }) });
  expect(m.remove).toHaveBeenCalledWith({ where: { id: "buffer" } });
  expect(m.publish).toHaveBeenCalledWith("u", expect.objectContaining({ id: "notice" }));
});
it("preserves the existing aggregation presentation for CRM assignments", async () => {
  const group = { id: "buffer", recipientId: "u", groupKey: "crm", type: "CRM_LEAD_ASSIGNED", title: "Phân công khách hàng", count: 15, link: "/sales", dueAt: new Date(0) };
  m.aggregates.mockResolvedValue([group]); m.aggregate.mockResolvedValue(group); m.activeUser.mockResolvedValue({ id: "u" });
  await flushNotificationAggregates();
  expect(m.create).toHaveBeenCalledWith({ data: expect.objectContaining({ title: group.title, body: "Bạn có 15 phân công mới cần xem.", link: "/sales" }) });
});
