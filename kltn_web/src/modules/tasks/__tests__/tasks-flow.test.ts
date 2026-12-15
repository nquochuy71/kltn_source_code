import { describe, it, expect } from "vitest";
import {
  isValidTaskStatusTransition,
  getNextValidStatuses,
  validateChecklistCompletion,
} from "../state-machine";
import { isTaskWorker } from "@/lib/rbac";
import { deriveParentStatus, computeGateDone, phaseGateLocked } from "@/modules/ops/parent-status";
import {
  taskUpdateSchema,
  taskCreateSchema,
  taskStatusUpdateSchema,
  bulkAssignTasksSchema,
  bulkUpdateDueAtSchema,
  addChecklistItemSchema,
} from "../validations";
import type { Role } from "@prisma/client";

describe("Tasks Flow & Validation Integration Tests (Stage 5)", () => {
  describe("1. Zod Validation Schemas", () => {
    it("taskCreateSchema: hợp lệ khi tạo mới công việc với catalogItemIds", () => {
      const valid = taskCreateSchema.safeParse({
        title: "Kê khai báo cáo quý 2",
        customerId: "cust-1",
        catalogItemIds: ["tmpl-1", "tmpl-2"],
      });
      expect(valid.success).toBe(true);
      if (valid.success) {
        expect(valid.data.catalogItemIds).toEqual(["tmpl-1", "tmpl-2"]);
      }
    });

    it("taskUpdateSchema: hợp lệ khi có đủ tiêu đề và các trường tùy chọn", () => {
      const valid = taskUpdateSchema.safeParse({
        title: "Kê khai thuế GTGT Q2/2026",
        period: "2026-Q2",
        dueAt: "2026-07-30",
        customerId: "cust-1",
        managerId: "mgr-1",
        assigneeId: "asg-1",
        note: "Ghi chú công việc",
      });
      expect(valid.success).toBe(true);
      if (valid.success) {
        expect(valid.data.title).toBe("Kê khai thuế GTGT Q2/2026");
        expect(valid.data.dueAt).toBeInstanceOf(Date);
      }
    });

    it("taskUpdateSchema: từ chối khi thiếu tiêu đề hoặc chỉ toàn khoảng trắng", () => {
      const invalid = taskUpdateSchema.safeParse({
        title: "   ",
      });
      expect(invalid.success).toBe(false);
    });

    it("taskStatusUpdateSchema: xác thực đúng enum trạng thái", () => {
      expect(taskStatusUpdateSchema.safeParse({ status: "IN_PROGRESS", note: "" }).success).toBe(true);
      expect(taskStatusUpdateSchema.safeParse({ status: "STUCK", note: "Kẹt chứng từ" }).success).toBe(true);
      expect(taskStatusUpdateSchema.safeParse({ status: "INVALID_STATUS", note: "" }).success).toBe(false);
    });

    it("bulkAssignTasksSchema: kiểm tra danh sách taskIds và assigneeId", () => {
      expect(bulkAssignTasksSchema.safeParse({ taskIds: ["t1", "t2"], assigneeId: "u1" }).success).toBe(true);
      expect(bulkAssignTasksSchema.safeParse({ taskIds: [], assigneeId: "u1" }).success).toBe(false);
      expect(bulkAssignTasksSchema.safeParse({ taskIds: ["t1"], assigneeId: "" }).success).toBe(false);
    });

    it("bulkUpdateDueAtSchema: kiểm tra ngày hạn chót hợp lệ", () => {
      expect(bulkUpdateDueAtSchema.safeParse({ taskIds: ["t1"], dueAt: "2026-10-31" }).success).toBe(true);
      expect(bulkUpdateDueAtSchema.safeParse({ taskIds: ["t1"], dueAt: "invalid-date" }).success).toBe(false);
      expect(bulkUpdateDueAtSchema.safeParse({ taskIds: [], dueAt: "2026-10-31" }).success).toBe(false);
    });

    it("addChecklistItemSchema: kiểm tra nội dung mục checklist", () => {
      expect(addChecklistItemSchema.safeParse({ taskId: "t1", title: "Rà soát hóa đơn đầu vào", isRequired: true }).success).toBe(true);
      expect(addChecklistItemSchema.safeParse({ taskId: "t1", title: "   " }).success).toBe(false);
      expect(addChecklistItemSchema.safeParse({ taskId: "", title: "Hóa đơn" }).success).toBe(false);
    });
  });

  describe("2. State Machine & Transition Rules", () => {
    it("chặn chuyển trạng thái đóng việc (DONE/SUBMITTED) khi chưa hoàn thành checklist bắt buộc", () => {
      const checklistWithPendingRequired = [
        { id: "c1", title: "Báo cáo VAT", isRequired: true, done: false },
        { id: "c2", title: "Ghi chú thêm", isRequired: false, done: true },
      ];

      const validation = validateChecklistCompletion(checklistWithPendingRequired);
      expect(validation.valid).toBe(false);
      expect(validation.error).toContain("Còn 1 mục checklist bắt buộc chưa hoàn thành");
    });

    it("cho phép đóng việc khi 100% checklist bắt buộc đã hoàn thành", () => {
      const checklistComplete = [
        { id: "c1", title: "Báo cáo VAT", isRequired: true, done: true },
        { id: "c2", title: "Ghi chú thêm", isRequired: false, done: false }, // mục tùy chọn không chặn
      ];

      const validation = validateChecklistCompletion(checklistComplete);
      expect(validation.valid).toBe(true);
    });

    it("ngăn chặn các bước chuyển trạng thái nhảy cóc", () => {
      expect(isValidTaskStatusTransition("TODO", "SUBMITTED")).toBe(false);
      expect(isValidTaskStatusTransition("TODO", "DONE")).toBe(false);
      expect(isValidTaskStatusTransition("WAITING_DOCS", "SUBMITTED")).toBe(false);
    });
  });

  describe("3. Phân quyền RBAC & Quản lý vai trò", () => {
    const taskContext = {
      managerId: "mgr-100",
      assigneeId: "asg-200",
      executorId: "exec-300",
    };

    it("Người phụ trách (assigneeId) hoặc người làm (executorId) có quyền cập nhật trạng thái", () => {
      expect(isTaskWorker({ userId: "asg-200", role: "ACCOUNTANT" as Role }, taskContext)).toBe(true);
      expect(isTaskWorker({ userId: "exec-300", role: "ACCOUNTANT" as Role }, taskContext)).toBe(true);
    });

    it("Nhân sự không liên quan không được phép thao tác trạng thái", () => {
      expect(isTaskWorker({ userId: "stranger-999", role: "ACCOUNTANT" as Role }, taskContext)).toBe(false);
      expect(isTaskWorker({ userId: "stranger-888", role: "LEGAL_OFFICER" as Role }, taskContext)).toBe(false);
    });

    it("Lãnh đạo và Quản lý phụ trách có quyền can thiệp, Quản lý lạ bị chặn", () => {
      expect(isTaskWorker({ userId: "ceo-1", role: "CEO" as Role }, taskContext)).toBe(true);
      expect(isTaskWorker({ userId: "mgr-100", role: "MANAGER" as Role }, taskContext)).toBe(true);
      expect(isTaskWorker({ userId: "mgr-999", role: "MANAGER" as Role }, taskContext)).toBe(false);
      expect(isTaskWorker({ userId: "mgr-999", role: "MANAGER" as Role }, taskContext, ["asg-200"])).toBe(true);
    });

    it("Chỉ người có canApprove mới được chọn SUBMITTED", () => {
      const statusesForWorker = getNextValidStatuses("REVIEW", false);
      expect(statusesForWorker).not.toContain("SUBMITTED");

      const statusesForApprover = getNextValidStatuses("REVIEW", true);
      expect(statusesForApprover).toContain("SUBMITTED");
    });
  });

  describe("4. Rollup Parent Status & SOP Gate Locks", () => {
    it("suy diễn trạng thái Parent chính xác từ các bước con theo SOP", () => {
      // Đang có bước kẹt -> Parent STUCK
      expect(
        deriveParentStatus([
          { phase: 1, status: "DONE" },
          { phase: 2, status: "STUCK" },
          { phase: 3, status: "TODO" },
        ])
      ).toBe("STUCK");

      // Đang có bước chờ chứng từ -> Parent WAITING_DOCS
      expect(
        deriveParentStatus([
          { phase: 1, status: "DONE" },
          { phase: 2, status: "WAITING_DOCS" },
          { phase: 3, status: "TODO" },
        ])
      ).toBe("WAITING_DOCS");

      // Tất cả hoàn thành -> Parent DONE; bàn giao là nghiệp vụ riêng
      expect(
        deriveParentStatus([
          { phase: 1, status: "DONE" },
          { phase: 2, status: "DONE" },
          { phase: 3, status: "SUBMITTED" },
        ])
      ).toBe("DONE");
    });

    it("kiểm soát Gate Task giữa các giai đoạn", () => {
      const steps = [
        { phase: 1, templateId: "gate-1", isGate: true, status: "DONE" },
        { phase: 2, templateId: "step-2", isGate: false, status: "TODO" },
      ];

      // Giai đoạn 1 đã xong Gate -> Giai đoạn 2 mở khóa
      const gateDone = computeGateDone(steps, new Set(["gate-1"]));
      expect(gateDone[1]).toBe(true);
      expect(phaseGateLocked(2, gateDone)).toBe(false);

      // Nếu Gate giai đoạn 1 chưa xong -> Giai đoạn 2 bị khóa
      const stepsWithPendingGate = [
        { phase: 1, templateId: "gate-1", isGate: true, status: "IN_PROGRESS" },
        { phase: 2, templateId: "step-2", isGate: false, status: "TODO" },
      ];
      const gateDonePending = computeGateDone(stepsWithPendingGate, new Set(["gate-1"]));
      expect(gateDonePending[1]).toBe(false);
      expect(phaseGateLocked(2, gateDonePending)).toBe(true);
    });

    it("Task 2.2: Phân loại chuẩn xác Parent Job để khóa đổi trạng thái thủ công", () => {
      // 1. Task định kỳ theo SOP (CATEGORY_JOB)
      expect(deriveParentStatus([
        { phase: 1, status: "IN_PROGRESS" },
        { phase: 1, status: "DONE" },
      ])).toBe("IN_PROGRESS");

      // 2. Khi tất cả con DONE -> Parent hoàn tất
      expect(deriveParentStatus([
        { phase: 1, status: "DONE" },
        { phase: 1, status: "DONE" },
      ])).toBe("DONE");

      // 3. Bước trả lại chưa bắt đầu -> TODO; không tự tạo vướng mắc
      expect(deriveParentStatus([
        { phase: 1, status: "TODO", revertPending: true },
        { phase: 2, status: "TODO" },
      ])).toBe("TODO");
    });
  });
});
