import { beforeEach, describe, expect, it, vi } from "vitest";
import { isAdHocStepLocked } from "@/modules/ops/parent-status";
import { createAdHocTask } from "../adhoc-service";
import { NotificationService } from "@/modules/notifications/service";

const { create, transaction, count, findUnique, createAttachments, saveFile, deleteFile } = vi.hoisted(() => ({
  create: vi.fn(), transaction: vi.fn(), count: vi.fn(), findUnique: vi.fn(),
  createAttachments: vi.fn(), saveFile: vi.fn(), deleteFile: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {
  $transaction: transaction,
  task: { findUnique },
  user: { count, findUnique: vi.fn().mockResolvedValue({ name: "Quản lý" }) },
} }));
vi.mock("@/lib/rbac", () => ({
  requirePermission: vi.fn(),
  getSubordinateUserIds: vi.fn().mockResolvedValue(["worker", "worker2"]),
}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/storage", () => ({ saveFile, deleteFile }));
vi.mock("@/modules/notifications/service", () => ({ NotificationService: { emit: vi.fn() } }));

const actor = { userId: "manager", role: "MANAGER" as const, roles: ["MANAGER"] };
const steps = [
  { title: "Soát chứng từ", isGate: true, requiresReview: true },
  { title: "Lập báo cáo", isGate: false, requiresReview: false },
];

beforeEach(() => {
  vi.clearAllMocks();
  count.mockImplementation(({ where }) => Promise.resolve(where.id.in.length));
  create.mockImplementation(() => Promise.resolve({ id: `task-${create.mock.calls.length}` }));
  transaction.mockImplementation(callback => callback({ task: { create }, attachment: { createMany: createAttachments } }));
  saveFile.mockReset().mockResolvedValue({ storageKey: "task-instructions/sample.pdf", size: 6 });
  deleteFile.mockResolvedValue(undefined);
});

describe("KLTN-OPS-006", () => {
  it("tạo việc cá nhân không có bước, cả ba vai trò thuộc người tạo", async () => {
    const result = await createAdHocTask(actor, { title: "Nộp thuế" });
    expect(result).toEqual({ createdCount: 1, ids: ["task-1"], period: expect.stringMatching(/^\d{4}-\d{2}$/) });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({
      type: "ADHOC_JOB", managerId: "manager", assigneeId: "manager", executorId: "manager", period: result.period,
    }) });
    expect(create.mock.calls[0][0].data.adHocAssignmentBatchId).toBeUndefined();
  });

  it("lưu một cây công việc cho mỗi người nhận, giữ thứ tự và cấu hình từng bước", async () => {
    const result = await createAdHocTask(actor, {
      title: "Rà soát", dueAt: "2026-11-30", isSelfAssigned: false, assigneeIds: ["worker", "worker2", "worker"], steps,
    });
    expect(result.ids).toEqual(["task-1", "task-4"]);
    expect(result.period).toBe("2026-11");
    expect(create.mock.calls.map(([{ data }]) => [data.parentTaskId, data.phase, data.executorId])).toEqual([
      [undefined, undefined, "worker"], ["task-1", 1, "worker"], ["task-1", 2, "worker"],
      [undefined, undefined, "worker2"], ["task-4", 1, "worker2"], ["task-4", 2, "worker2"],
    ]);
    const batchId = create.mock.calls[0][0].data.adHocAssignmentBatchId;
    expect(batchId).toEqual(expect.any(String));
    expect(create.mock.calls.map(([{ data }]) => data.adHocAssignmentBatchId)).toEqual([
      batchId, undefined, undefined, batchId, undefined, undefined,
    ]);
    expect(create.mock.calls[1][0].data).toMatchObject({
      ...steps[0], managerId: "manager", assigneeId: "worker", type: "ADHOC_STEP",
      dueAt: new Date("2026-11-30T16:59:59.999Z"), period: "2026-11",
    });
    expect(NotificationService.emit).toHaveBeenCalledWith(expect.objectContaining({
      recipientIds: ["worker"], title: "Quản lý giao: Rà soát · Hạn 30/11/2026",
      link: "/tasks/task-1", type: "TASK_ASSIGNED",
    }));
    expect(NotificationService.emit).toHaveBeenCalledWith(expect.objectContaining({
      recipientIds: ["worker2"], link: "/tasks/task-4", type: "TASK_ASSIGNED",
    }));
  });

  it("gắn mã riêng cho các lượt giao có cùng tiêu đề và người nhận", async () => {
    const input = { title: "Việc sự vụ", isSelfAssigned: false, assigneeIds: ["worker", "worker2"] };
    await createAdHocTask(actor, input);
    await createAdHocTask(actor, input);
    const [first, second, third, fourth] = create.mock.calls.map(([{ data }]) => data.adHocAssignmentBatchId);
    expect(first).toEqual(expect.any(String));
    expect(first).toBe(second);
    expect(third).toEqual(expect.any(String));
    expect(third).toBe(fourth);
    expect(first).not.toBe(third);
  });

  it("từ chối QC tự giao, người nhận ngoài phạm vi và ngày không tồn tại", async () => {
    await expect(createAdHocTask(actor, { title: "QC", steps })).rejects.toThrow();
    await expect(createAdHocTask(actor, { title: "QC", isSelfAssigned: false, assigneeIds: ["outside"], steps })).rejects.toThrow();
    await expect(createAdHocTask(actor, { title: "QC", dueAt: "2026-02-31" })).rejects.toThrow();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("lưu tệp hướng dẫn một lần và gắn vào tất cả bản việc", async () => {
    const file = new File(["sample"], "Hướng dẫn.pdf", { type: "application/pdf" });
    await createAdHocTask(actor, { title: "Rà soát", isSelfAssigned: false, assigneeIds: ["worker", "worker2"] }, undefined, [file]);
    expect(saveFile).toHaveBeenCalledTimes(1);
    expect(createAttachments.mock.calls.map(([{ data }]) => data)).toEqual(["task-1", "task-2"].map(taskId => [{
      taskId, originalName: "Hướng dẫn.pdf", kind: "DOCUMENT", storageKey: "task-instructions/sample.pdf",
      size: 6, contentType: "application/pdf", uploadedById: "manager", manualUpload: true,
    }]));
    expect(deleteFile).not.toHaveBeenCalled();
  });

  it("từ chối tệp hướng dẫn sai MIME trước khi tạo việc", async () => {
    const file = new File(["sample"], "Hướng dẫn.png", { type: "text/html" });
    await expect(createAdHocTask(actor, { title: "Rà soát" }, undefined, [file])).rejects.toThrow("Định dạng tệp");
    expect(saveFile).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("dọn tệp hướng dẫn khi tải tệp sau đó lỗi hoặc khi giao việc không được lưu", async () => {
    const file = new File(["sample"], "Hướng dẫn.pdf", { type: "application/pdf" });
    const input = { title: "Rà soát" };
    saveFile.mockResolvedValueOnce({ storageKey: "task-instructions/first.pdf", size: 6 })
      .mockRejectedValueOnce(new Error("Storage failed"));
    await expect(createAdHocTask(actor, input, undefined, [file, file])).rejects.toThrow("Storage failed");
    expect(deleteFile).toHaveBeenCalledWith("task-instructions/first.pdf");
    expect(transaction).not.toHaveBeenCalled();

    transaction.mockRejectedValueOnce(new Error("Database failed"));
    await expect(createAdHocTask(actor, input, undefined, [file])).rejects.toThrow("Database failed");
    expect(deleteFile).toHaveBeenCalledWith("task-instructions/sample.pdf");
    expect(NotificationService.emit).not.toHaveBeenCalled();
  });

  it("lưu nguồn việc từ biên bản và dùng lại task khi yêu cầu đồng thời vi phạm khóa duy nhất", async () => {
    const source = { meetingInviteId: "meet-1", meetingActionKey: "action-1" };
    const input = { title: "Giao việc sau họp", dueAt: "2026-11-30", isSelfAssigned: false, assigneeIds: ["worker"] };
    await expect(createAdHocTask(actor, input, source)).resolves.toEqual({ createdCount: 1, ids: ["task-1"], period: "2026-11" });
    expect(create).toHaveBeenCalledWith({ data: expect.objectContaining(source) });
    transaction.mockRejectedValueOnce({ code: "P2002" });
    findUnique.mockResolvedValueOnce({ id: "task-1", period: "2026-10" });
    await expect(createAdHocTask(actor, input, source)).resolves.toEqual({ createdCount: 0, ids: ["task-1"], period: "2026-10" });
    expect(NotificationService.emit).toHaveBeenCalledTimes(1);
  });

  it("giao nhiều người từ một đề xuất và dùng một khóa nguồn cho cả lượt giao", async () => {
    const source = { meetingInviteId: "meet-1", meetingActionKey: "action-1" };
    const input = { title: "Giao việc sau họp", isSelfAssigned: false, assigneeIds: ["manager", "worker"] };
    await expect(createAdHocTask(actor, input, source)).resolves.toEqual({ createdCount: 2, ids: ["task-1", "task-2"], period: expect.any(String) });
    const [first, second] = create.mock.calls.map(([{ data }]) => data);
    expect(first).toMatchObject({ ...source, assigneeId: "manager" });
    expect(second).toMatchObject({ meetingInviteId: source.meetingInviteId, assigneeId: "worker" });
    expect(second.meetingActionKey).toBeUndefined();
    expect(first.adHocAssignmentBatchId).toEqual(expect.any(String));
    expect(second.adHocAssignmentBatchId).toBe(first.adHocAssignmentBatchId);
    expect(NotificationService.emit).toHaveBeenCalledTimes(1);
    await expect(createAdHocTask(actor, { ...input, steps }, source)).rejects.toThrow("người duyệt độc lập");
  });

  it("chỉ chờ bước khóa đứng trước và chờ duyệt nếu bước khóa có QC", () => {
    const gate = { phase: 1, status: "DONE", isGate: true, requiresReview: true };
    const ordinaryStep = { phase: 2, status: "TODO", isGate: false };
    expect(isAdHocStepLocked(1, [gate])).toBe(false);
    expect(isAdHocStepLocked(3, [gate, ordinaryStep])).toBe(true);
    expect(isAdHocStepLocked(3, [{ ...gate, status: "REVIEW" }, ordinaryStep])).toBe(true);
    expect(isAdHocStepLocked(3, [{ ...gate, status: "SUBMITTED" }, ordinaryStep])).toBe(false);
    expect(isAdHocStepLocked(3, [{ ...gate, requiresReview: false }, ordinaryStep])).toBe(false);
  });
});
