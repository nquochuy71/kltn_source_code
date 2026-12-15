import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  task: vi.fn(), update: vi.fn(), checklist: vi.fn(), deliverables: vi.fn(), lock: vi.fn(),
  submission: vi.fn(), transaction: vi.fn(), notify: vi.fn(), audit: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {
  task: { findFirst: mocks.task, update: mocks.update },
  taskChecklistItem: { findFirst: mocks.checklist },
  taskDeliverable: { findMany: mocks.deliverables, updateMany: mocks.lock },
  taskReviewSubmission: { create: mocks.submission }, $transaction: mocks.transaction,
} }));
vi.mock("@/lib/push", () => ({ notify: mocks.notify }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/lib/rbac", () => ({ canEditCustomer: vi.fn(), hasEffectivePermission: vi.fn(), getSubordinateUserIds: vi.fn(async () => []) }));

import { prisma } from "@/lib/db";
import { submitTaskForReview } from "../service";

const actor = { userId: "executor", role: "CEO" as const, roles: ["CEO"] };
const task = () => ({ id: "task-1", status: "IN_PROGRESS", requiresReview: true,
  executorId: actor.userId, assigneeId: "reviewer", reviewerId: "reviewer", parentTaskId: null, customerId: null });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.task.mockResolvedValue(task());
  mocks.checklist.mockResolvedValue(null);
  mocks.deliverables.mockResolvedValue([{ id: "file-1" }]);
  mocks.lock.mockResolvedValue({ count: 1 });
  mocks.submission.mockResolvedValue({ submittedBy: { name: "Đỗ Thu Trang" }, task: { title: "Đối soát bảng công tháng 11" } });
  mocks.transaction.mockImplementation(async callback => callback(prisma));
});

describe("task submission notification", () => {
  it("identifies the actual sender, task and mobile-compatible detail link", async () => {
    await submitTaskForReview(actor, "task-1", ["file-1"]);
    expect(mocks.notify).toHaveBeenCalledWith("reviewer", {
      title: "Đỗ Thu Trang nộp công việc cần bạn duyệt", body: "Đối soát bảng công tháng 11",
      link: "/tasks/task-1", type: "TASK_SUBMITTED_FOR_REVIEW",
    });
    expect(mocks.submission).toHaveBeenCalledWith(expect.objectContaining({ select: {
      submittedBy: { select: { name: true } }, task: { select: { title: true } },
    } }));
  });
  it("does not notify when the submission transaction fails", async () => {
    mocks.submission.mockRejectedValue(new Error("Database unavailable"));
    await expect(submitTaskForReview(actor, "task-1", ["file-1"])).rejects.toThrow("Database unavailable");
    expect(mocks.notify).not.toHaveBeenCalled();
  });
  it("does not create a submission or notify when a deliverable changed", async () => {
    mocks.lock.mockResolvedValue({ count: 0 });
    await expect(submitTaskForReview(actor, "task-1", ["file-1"])).rejects.toThrow("Sản phẩm đã thay đổi");
    expect(mocks.submission).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
  });
  it("does not notify when the transactional audit fails", async () => {
    mocks.audit.mockRejectedValue(new Error("Audit unavailable"));
    await expect(submitTaskForReview(actor, "task-1", ["file-1"])).rejects.toThrow("Audit unavailable");
    expect(mocks.notify).not.toHaveBeenCalled();
  });
  it("does not bypass executor authorization to produce a notification", async () => {
    mocks.task.mockResolvedValue({ ...task(), executorId: "another-employee" });
    await expect(submitTaskForReview(actor, "task-1", ["file-1"])).rejects.toThrow("Chỉ người thực hiện");
    expect(mocks.notify).not.toHaveBeenCalled();
  });
});
