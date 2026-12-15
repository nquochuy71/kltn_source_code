import { beforeEach, describe, expect, it, vi } from "vitest";

const transaction = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({
  prisma: {
    customer: { findFirst: vi.fn() },
    task: { findFirst: vi.fn() },
    aiDynamicDashboard: { findFirst: vi.fn() },
    aiMutationConfirmation: { create: vi.fn(), findFirst: vi.fn() },
    aiConversation: { updateMany: vi.fn() },
    $transaction: transaction,
  },
}));
vi.mock("../permissions", async (importOriginal) => ({ ...await importOriginal<typeof import("../permissions")>(), buildAiAccessContext: vi.fn() }));
vi.mock("../query-plan", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../query-plan")>();
  return { ...actual, executeReadQueryPlan: vi.fn() };
});

import { prisma } from "@/lib/db";
import type { AiAccessContext } from "../permissions";
import { executeReadQueryPlan } from "../query-plan";
import { buildAiAccessContext } from "../permissions";
import { prepareAiMutation, resolveAiMutation } from "../mutations";

const access: AiAccessContext = {
  userId: "haha-user",
  role: "SALES",
  permissions: new Set(["crm.create", "crm.edit", "tasks.create", "tasks.edit"]),
  allowedDomains: new Set(["system", "crm", "tasks"]),
};

const ceoAccess: AiAccessContext = {
  userId: "ceo-user",
  role: "CEO",
  permissions: new Set(["ai.configure"]),
  allowedDomains: new Set(["system", "crm", "tasks"]),
};

describe("AI dashboard mutation confirmation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.aiConversation.updateMany).mockResolvedValue({ count: 1 });
    transaction.mockImplementation((run: (tx: typeof prisma) => Promise<unknown>) => run(prisma));
    vi.mocked(prisma.aiMutationConfirmation.create).mockResolvedValue({
      id: "confirmation-1",
      userId: "haha-user",
      conversationId: "conversation-1",
      resource: "DASHBOARD",
      action: "UPDATE",
      targetId: "dashboard-1",
      payload: { title: "Synthetic dashboard" },
      summary: "Cập nhật Dashboard.",
      status: "PENDING",
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
      updatedAt: new Date(),
      resolvedAt: null,
    } as never);
  });

  it.each([access, ceoAccess].flatMap(subject =>
    ["customer", "task", "dynamic_tool"].flatMap(resource =>
      ["create", "update", "delete"].map(action => ({ subject, resource, action })))))(
    "rejects retired $resource $action even with write permission", async ({ subject, resource, action }) => {
      await expect(prepareAiMutation({ resource, action, targetId: "synthetic-target", title: "Synthetic" }, subject, "conversation-1")).rejects.toThrow(/\[resource\]/);
      expect(prisma.aiMutationConfirmation.create).not.toHaveBeenCalled();
      expect(transaction).not.toHaveBeenCalled();
      expect(prisma.customer.findFirst).not.toHaveBeenCalled();
      expect(prisma.task.findFirst).not.toHaveBeenCalled();
  });

  it.each(["confirm", "cancel"] as const)("blocks %s of a historical dynamic tool confirmation before executing a mutation", async decision => {
    vi.mocked(buildAiAccessContext).mockResolvedValue(ceoAccess);
    vi.mocked(prisma.aiMutationConfirmation.findFirst).mockResolvedValue({ id: "retired-confirmation", userId: ceoAccess.userId,
      conversationId: "conversation-1", resource: "DYNAMIC_TOOL", action: "CREATE", status: "PENDING", expiresAt: new Date(Date.now() + 60_000) } as never);
    await expect(resolveAiMutation({ userId: ceoAccess.userId, role: "CEO", roles: ["CEO"] }, "retired-confirmation", decision)).rejects.toThrow(/đã được gỡ/);
    expect(prisma.aiMutationConfirmation.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ userId: ceoAccess.userId }) }));
    expect(transaction).not.toHaveBeenCalled();
    expect(executeReadQueryPlan).not.toHaveBeenCalled();
  });

  it("chuẩn bị Dashboard từ widgets có cấu trúc theo contract chung", async () => {
    vi.mocked(executeReadQueryPlan).mockResolvedValue({
      resource: "customer",
      action: "read",
      scopeApplied: true,
      total: 1,
      rowCount: 1,
      results: [{ name: "Công ty A" }],
    });
    const result = await prepareAiMutation({
      resource: "dashboard",
      action: "create",
      title: "Tổng quan khách hàng",
      domain: "crm",
      widgets: [{
        id: "customer_count",
        type: "metric",
        title: "Tổng khách hàng",
        gridSpan: { cols: 6, rows: 1 },
        queryPlan: { resource: "customer", action: "read" },
        resultMode: "total",
        displayConfig: {
          valueField: "value",
          format: "number",
          colorScheme: "brand",
        },
      }],
    }, ceoAccess, "conversation-1");

    expect(result.requiresConfirmation).toBe(true);
    expect(prisma.aiMutationConfirmation.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        resource: "DASHBOARD",
        action: "CREATE",
        payload: expect.objectContaining({
          widgets: [expect.objectContaining({ type: "metric", resultMode: "total" })],
        }),
      }),
    });
  });

  it("đọc Dashboard hiện tại và chuẩn bị update đúng bản ghi cũ", async () => {
    vi.mocked(prisma.aiDynamicDashboard.findFirst).mockResolvedValue({
      id: "dashboard-1",
      slug: "tong-quan-khach-hang",
      title: "Tổng quan khách hàng",
      description: null,
      domain: "crm",
      widgets: [{
        id: "customer_count",
        type: "metric",
        title: "Tổng khách hàng",
        gridSpan: { cols: 6, rows: 1 },
        queryPlan: { resource: "customer", action: "read" },
        resultMode: "total",
        displayConfig: { valueField: "value", format: "number", colorScheme: "brand" },
      }],
      filters: [],
      updatedAt: new Date("2026-09-23T01:00:00.000Z"),
    } as never);
    vi.mocked(executeReadQueryPlan).mockResolvedValue({
      resource: "customer",
      action: "read",
      scopeApplied: true,
      total: 1,
      rowCount: 1,
      results: [{ name: "Công ty A" }],
    });

    const result = await prepareAiMutation({
      resource: "dashboard",
      action: "update",
      targetId: "tong-quan-khach-hang",
      description: "Dashboard đã cập nhật",
    }, ceoAccess, "conversation-1");

    expect(result.confirmation.action).toBe("update");
    expect(prisma.aiMutationConfirmation.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        resource: "DASHBOARD",
        action: "UPDATE",
        targetId: "dashboard-1",
        payload: expect.objectContaining({
          slug: "tong-quan-khach-hang",
          description: "Dashboard đã cập nhật",
          expectedUpdatedAt: "2026-09-23T01:00:00.000Z",
        }),
      }),
    });
  });

  it("từ chối cấu hình Dashboard theo alias riêng của model", async () => {
    await expect(prepareAiMutation({
      resource: "dashboard",
      action: "create",
      title: "Dashboard sai contract",
      domain: "crm",
      widgets: [{
        id: "customer_chart",
        title: "Khách hàng",
        gridSpan: { cols: 6, rows: 1 },
        queryPlan: { resource: "customer", action: "read" },
        resultMode: "rows",
        displayConfig: { type: "pie", key: "status", value: "count" },
      }],
    }, ceoAccess, "conversation-1")).rejects.toThrow();
  });

  it("prepares a table and Excel without enabling other optional features", async () => {
    vi.mocked(executeReadQueryPlan).mockResolvedValue({ resource: "customer", action: "read", scopeApplied: true, total: 0, rowCount: 0, results: [] });
    await prepareAiMutation({ resource: "dashboard", action: "create", title: "Bảng và Excel", domain: "crm", widgets: [{
      id: "table", type: "table", title: "Khách hàng", resultMode: "rows", gridSpan: { cols: 12, rows: 1 }, queryPlan: { resource: "customer", action: "read" },
      displayConfig: { columns: [{ key: "name", header: "Tên" }], exportExcel: true },
    }] }, ceoAccess, "conversation-1");
    expect(prisma.aiMutationConfirmation.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      summary: expect.stringContaining("bật xuất Excel"),
      payload: expect.objectContaining({ widgets: [expect.objectContaining({ displayConfig: expect.objectContaining({ pagination: false, sorting: false, filters: [], exportExcel: true }) })] }),
    }) });
  });

  it("an AI request to remove Excel prepares only that change and preserves other features", async () => {
    const current = {
      id: "table", type: "table", title: "Khách hàng", resultMode: "rows", gridSpan: { cols: 12, rows: 1 }, queryPlan: { resource: "customer", action: "read" },
      displayConfig: { columns: [{ key: "name", header: "Tên" }], exportExcel: true, sorting: true, pagination: true, filters: ["search"] },
    };
    vi.mocked(prisma.aiDynamicDashboard.findFirst).mockResolvedValue({ id: "dashboard-1", slug: "crm", title: "CRM", domain: "crm", widgets: [current], filters: [], updatedAt: new Date() } as never);
    vi.mocked(executeReadQueryPlan).mockResolvedValue({ resource: "customer", action: "read", scopeApplied: true, total: 0, rowCount: 0, results: [] });
    await prepareAiMutation({ resource: "dashboard", action: "update", targetId: "dashboard-1", widgets: [{
      ...current, displayConfig: { columns: current.displayConfig.columns, exportExcel: false },
    }] }, ceoAccess, "conversation-1");
    expect(prisma.aiMutationConfirmation.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      summary: expect.stringContaining("tắt xuất Excel"),
      payload: expect.objectContaining({ widgets: [expect.objectContaining({ displayConfig: expect.objectContaining({ ...current.displayConfig, exportExcel: false }) })] }),
    }) });
  });

  it("AI can remove PDF and column controls while preserving Excel and paging and accepting the legacy drill-down option", async () => {
    const current = { id: "table", type: "table", title: "Customers", resultMode: "rows", gridSpan: { cols: 12, rows: 1 }, queryPlan: { resource: "customer", action: "read" }, displayConfig: { columns: [{ key: "name", header: "Name" }], exportExcel: true, exportPdf: true, columnPicker: true, drillDown: true, pagination: true, filters: [] } };
    vi.mocked(prisma.aiDynamicDashboard.findFirst).mockResolvedValue({ id: "dashboard-1", slug: "crm", title: "CRM", domain: "crm", widgets: [current], filters: [], updatedAt: new Date() } as never);
    vi.mocked(executeReadQueryPlan).mockResolvedValue({ resource: "customer", action: "read", scopeApplied: true, total: 0, rowCount: 0, results: [] });
    await prepareAiMutation({ resource: "dashboard", action: "update", targetId: "dashboard-1", widgets: [{ ...current, displayConfig: { columns: current.displayConfig.columns, exportPdf: false, columnPicker: false, drillDown: false } }] }, ceoAccess, "conversation-1");
    const data = vi.mocked(prisma.aiMutationConfirmation.create).mock.calls[0][0].data;
    expect(data.summary).toContain("tắt xuất PDF"); expect(data.summary).toContain("tắt tùy chỉnh cột"); expect(data.summary).not.toContain("tắt xem chi tiết");
    expect(data.payload).toMatchObject({ widgets: [expect.objectContaining({ displayConfig: expect.objectContaining({ exportPdf: false, columnPicker: false, drillDown: false, exportExcel: true, pagination: true }) })] });
  });
});
