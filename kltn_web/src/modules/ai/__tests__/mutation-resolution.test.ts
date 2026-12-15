import { beforeEach, describe, expect, it, vi } from "vitest";

const transaction = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({
  prisma: {
    aiMutationConfirmation: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
      findUniqueOrThrow: vi.fn(),
    },
    aiDynamicDashboard: { findUnique: vi.fn(), updateMany: vi.fn() },
    aiConversation: { updateMany: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: transaction,
  },
}));
vi.mock("../permissions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../permissions")>();
  return { ...actual, buildAiAccessContext: vi.fn() };
});
import { prisma } from "@/lib/db";
import { buildAiAccessContext } from "../permissions";
import { resolveAiMutation } from "../mutations";

const pendingConfirmation = {
  id: "confirmation-1",
  userId: "haha-user",
  conversationId: "conversation-1",
  resource: "DASHBOARD",
  action: "UPDATE",
  targetId: "dashboard-1",
  payload: { title: "Synthetic dashboard", slug: "synthetic-dashboard", description: null, domain: "crm", widgets: [], filters: [] },
  summary: "Cập nhật Dashboard",
  status: "PENDING",
  expiresAt: new Date(Date.now() + 60_000),
  resolvedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
} as const;

describe("AI mutation resolution security", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.aiMutationConfirmation.findFirst).mockResolvedValue(pendingConfirmation as never);
    vi.mocked(prisma.aiConversation.updateMany).mockResolvedValue({ count: 1 });
    vi.mocked(prisma.aiMutationConfirmation.updateMany).mockResolvedValue({ count: 1 });
    vi.mocked(prisma.aiDynamicDashboard.findUnique).mockResolvedValue({ id: "dashboard-1" } as never);
    vi.mocked(prisma.aiDynamicDashboard.updateMany).mockResolvedValue({ count: 1 });
    vi.mocked(prisma.aiMutationConfirmation.findUniqueOrThrow).mockResolvedValue({
      ...pendingConfirmation, status: "CONFIRMED",
    } as never);
    vi.mocked(buildAiAccessContext).mockResolvedValue({
      userId: "haha-user", role: "CEO", permissions: new Set(["ai.configure"]),
      allowedDomains: new Set(["system"]),
    });
    transaction.mockImplementation((run: (tx: typeof prisma) => Promise<unknown>) => run(prisma));
  });

  it("kiểm tra lại quyền tại lúc xác nhận và chặn khi quyền đã bị thu hồi", async () => {
    vi.mocked(buildAiAccessContext).mockResolvedValue({
      userId: "haha-user",
      role: "SALES",
      permissions: new Set(["crm.view"]),
      allowedDomains: new Set(["system"]),
    });

    await expect(resolveAiMutation(
      { userId: "haha-user", role: "SALES", roles: ["CEO"] },
      "confirmation-1",
      "confirm",
    )).rejects.toThrow(/ai\.configure/);

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each(["CUSTOMER", "TASK"].flatMap(resource =>
    ["CREATE", "UPDATE", "DELETE"].flatMap(action =>
      ["confirm", "cancel"].map(decision => ({ resource, action, decision })))))(
    "rejects historical $resource $action $decision before writing data", async ({ resource, action, decision }) => {
      vi.mocked(prisma.aiMutationConfirmation.findFirst).mockResolvedValue({
        ...pendingConfirmation, resource, action,
      } as never);
      await expect(resolveAiMutation(
        { userId: "haha-user", role: "CEO", roles: ["CEO"] }, "confirmation-1", decision as "confirm" | "cancel",
      )).rejects.toThrow(/đã được gỡ/);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.aiMutationConfirmation.updateMany).not.toHaveBeenCalled();
      expect(prisma.auditLog.create).not.toHaveBeenCalled();
    },
  );

  it("không cho phát lại một yêu cầu đã xử lý", async () => {
    vi.mocked(prisma.aiMutationConfirmation.findFirst).mockResolvedValue({
      ...pendingConfirmation,
      status: "CONFIRMED",
    } as never);
    vi.mocked(buildAiAccessContext).mockResolvedValue({
      userId: "haha-user",
      role: "SALES",
      permissions: new Set(["ai.configure"]),
      allowedDomains: new Set(["system"]),
    });

    await expect(resolveAiMutation(
      { userId: "haha-user", role: "SALES", roles: ["SALES"] },
      "confirmation-1",
      "confirm",
    )).rejects.toThrow(/đã được xử lý/);

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("không thực thi confirmation khi hội thoại bị xóa trong lúc kiểm tra quyền", async () => {
    vi.mocked(prisma.aiConversation.updateMany).mockResolvedValue({ count: 0 });

    await expect(resolveAiMutation(
      { userId: "haha-user", role: "SALES", roles: ["SALES"] }, "confirmation-1", "confirm",
    )).rejects.toThrow("Không tìm thấy cuộc hội thoại");
    expect(prisma.aiMutationConfirmation.findFirst).toHaveBeenCalledWith({
      where: { id: "confirmation-1", userId: "haha-user", conversation: { userId: "haha-user", deletedAt: null } },
    });
    expect(prisma.aiMutationConfirmation.updateMany).not.toHaveBeenCalled();
    expect(prisma.aiDynamicDashboard.updateMany).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it("khóa hội thoại trước khi claim confirmation và ghi thay đổi nghiệp vụ", async () => {
    const result = await resolveAiMutation(
      { userId: "haha-user", role: "SALES", roles: ["SALES"] }, "confirmation-1", "confirm",
    );
    expect(result.confirmation.status).toBe("confirmed");
    expect(prisma.aiConversation.updateMany).toHaveBeenCalledWith({
      where: { id: "conversation-1", userId: "haha-user", deletedAt: null },
      data: { updatedAt: expect.any(Date) },
    });
    const lockOrder = vi.mocked(prisma.aiConversation.updateMany).mock.invocationCallOrder[0]!;
    const claimOrder = vi.mocked(prisma.aiMutationConfirmation.updateMany).mock.invocationCallOrder[0]!;
    expect(lockOrder).toBeLessThan(claimOrder);
    expect(claimOrder).toBeLessThan(vi.mocked(prisma.aiDynamicDashboard.updateMany).mock.invocationCallOrder[0]!);
    expect(prisma.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: "ai.dashboard.update", entityId: "dashboard-1" }),
    }));
  });

  it("không cập nhật confirmation khi hội thoại đã xóa trước yêu cầu hủy", async () => {
    vi.mocked(prisma.aiConversation.updateMany).mockResolvedValue({ count: 0 });
    await expect(resolveAiMutation(
      { userId: "haha-user", role: "SALES", roles: ["SALES"] }, "confirmation-1", "cancel",
    )).rejects.toThrow("Không tìm thấy cuộc hội thoại");
    expect(prisma.aiMutationConfirmation.updateMany).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it("hủy confirmation và giữ audit trong transaction mà không ghi thay đổi nghiệp vụ", async () => {
    vi.mocked(prisma.aiMutationConfirmation.findUniqueOrThrow).mockResolvedValue({
      ...pendingConfirmation, status: "CANCELLED",
    } as never);
    const result = await resolveAiMutation(
      { userId: "haha-user", role: "SALES", roles: ["SALES"] }, "confirmation-1", "cancel",
    );
    expect(result.confirmation.status).toBe("cancelled");
    expect(prisma.aiMutationConfirmation.updateMany).toHaveBeenCalledWith({
      where: { id: "confirmation-1", userId: "haha-user", status: "PENDING" },
      data: { status: "CANCELLED", resolvedAt: expect.any(Date) },
    });
    expect(prisma.aiDynamicDashboard.updateMany).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: "ai.mutation.cancel", entityId: "confirmation-1" }),
    }));
    expect(vi.mocked(prisma.aiConversation.updateMany).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(prisma.aiMutationConfirmation.updateMany).mock.invocationCallOrder[0]!);
  });
});
