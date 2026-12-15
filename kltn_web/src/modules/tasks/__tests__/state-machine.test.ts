import { describe, it, expect } from "vitest";
import {
  isValidTaskStatusTransition,
  filterManualTaskStatuses,
  getManualTaskStatusOptions,
  getNextValidStatuses,
  validateChecklistCompletion,
} from "../state-machine";
import { isTaskWorker } from "@/lib/rbac";
import type { Role, TaskStatus } from "@prisma/client";

describe("Task State Machine Engine & RBAC Tests", () => {
  describe("isValidTaskStatusTransition", () => {
    it("cho phép giữ nguyên trạng thái hiện tại (no-op)", () => {
      const statuses: TaskStatus[] = ["TODO", "IN_PROGRESS", "WAITING_DOCS", "STUCK", "REVIEW", "DONE", "SUBMITTED"];
      for (const s of statuses) {
        expect(isValidTaskStatusTransition(s, s)).toBe(true);
      }
    });

    it("cho phép các bước chuyển trạng thái hợp lệ theo SOP", () => {
      expect(isValidTaskStatusTransition("TODO", "IN_PROGRESS")).toBe(true);
      expect(isValidTaskStatusTransition("IN_PROGRESS", "WAITING_DOCS")).toBe(true);
      expect(isValidTaskStatusTransition("IN_PROGRESS", "STUCK")).toBe(true);
      expect(isValidTaskStatusTransition("IN_PROGRESS", "REVIEW")).toBe(true);
      expect(isValidTaskStatusTransition("IN_PROGRESS", "DONE")).toBe(true);
      expect(isValidTaskStatusTransition("WAITING_DOCS", "IN_PROGRESS")).toBe(true);
      expect(isValidTaskStatusTransition("STUCK", "IN_PROGRESS")).toBe(true);
      expect(isValidTaskStatusTransition("REVIEW", "DONE")).toBe(true);
      expect(isValidTaskStatusTransition("REVIEW", "SUBMITTED")).toBe(true);
      expect(isValidTaskStatusTransition("DONE", "SUBMITTED")).toBe(true);
      expect(isValidTaskStatusTransition("SUBMITTED", "IN_PROGRESS")).toBe(true); // Reopen
    });

    it("chặn các bước nhảy cóc trạng thái bất hợp lệ", () => {
      // Không được nhảy từ TODO thẳng sang DONE hoặc SUBMITTED
      expect(isValidTaskStatusTransition("TODO", "DONE")).toBe(false);
      expect(isValidTaskStatusTransition("TODO", "SUBMITTED")).toBe(false);
      expect(isValidTaskStatusTransition("TODO", "WAITING_DOCS")).toBe(false);

      // Đã SUBMITTED không được chuyển lùi về DONE hoặc TODO trực tiếp (chỉ được mở lại IN_PROGRESS)
      expect(isValidTaskStatusTransition("SUBMITTED", "DONE")).toBe(false);
      expect(isValidTaskStatusTransition("SUBMITTED", "TODO")).toBe(false);

      // WAITING_DOCS không được nhảy thẳng lên DONE hoặc SUBMITTED
      expect(isValidTaskStatusTransition("WAITING_DOCS", "DONE")).toBe(false);
      expect(isValidTaskStatusTransition("WAITING_DOCS", "SUBMITTED")).toBe(false);

      // STUCK không được nhảy thẳng lên SUBMITTED
      expect(isValidTaskStatusTransition("STUCK", "SUBMITTED")).toBe(false);
    });
  });

  describe("getNextValidStatuses", () => {
    it("chỉ trả về SUBMITTED khi canApprove = true", () => {
      const optionsWithoutApprove = getNextValidStatuses("DONE", false);
      expect(optionsWithoutApprove).not.toContain("SUBMITTED");
      expect(optionsWithoutApprove).toContain("DONE");
      expect(optionsWithoutApprove).toContain("IN_PROGRESS");

      const optionsWithApprove = getNextValidStatuses("DONE", true);
      expect(optionsWithApprove).toContain("SUBMITTED");
      expect(optionsWithApprove).toContain("DONE");
    });

    it("luôn chứa trạng thái hiện tại", () => {
      expect(getNextValidStatuses("TODO", false)).toContain("TODO");
      expect(getNextValidStatuses("IN_PROGRESS", false)).toContain("IN_PROGRESS");
    });
  });

  describe("filterManualTaskStatuses", () => {
    it("giữ thao tác xử lý và dành luồng hoàn tất bước sự vụ có QC cho nút nộp hồ sơ", () => {
      const options = getNextValidStatuses("IN_PROGRESS");
      expect(filterManualTaskStatuses(options, "IN_PROGRESS", "ADHOC_STEP", true))
        .toEqual(["IN_PROGRESS", "WAITING_DOCS", "STUCK"]);
    });

    it("giữ lựa chọn hoàn thành cho bước SOP và bước sự vụ không cần QC", () => {
      const options = getNextValidStatuses("IN_PROGRESS");
      expect(filterManualTaskStatuses(options, "IN_PROGRESS", "TASK", true)).toContain("DONE");
      expect(filterManualTaskStatuses(options, "IN_PROGRESS", "ADHOC_STEP", false)).toContain("DONE");
      expect(filterManualTaskStatuses(["DONE"], "DONE", "ADHOC_STEP", true)).toEqual(["DONE"]);
    });
  });

  describe("getManualTaskStatusOptions", () => {
    it("cho phép bắt đầu rồi hoàn thành việc giao tay qua các thao tác tương ứng", () => {
      expect(getManualTaskStatusOptions("TODO", "ADHOC_JOB")).toEqual(["TODO", "IN_PROGRESS"]);
      expect(getManualTaskStatusOptions("IN_PROGRESS", "ADHOC_JOB"))
        .toEqual(["IN_PROGRESS", "WAITING_DOCS", "STUCK", "DONE"]);
    });

    it("chỉ cho phép gỡ vướng từ trạng thái vướng mắc", () => {
      expect(getManualTaskStatusOptions("STUCK", "ADHOC_JOB")).toEqual(["STUCK", "IN_PROGRESS"]);
    });

    it.each(["REVIEW", "DONE", "SUBMITTED", "DELIVERED"] as const)(
      "dành thao tác từ trạng thái %s cho nghiệp vụ chuyên dụng",
      (status) => {
        expect(getManualTaskStatusOptions(status, "ADHOC_JOB")).toEqual([status]);
      },
    );
  });

  describe("isTaskWorker RBAC Guard", () => {
    const mockTask = {
      managerId: "mgr-1",
      assigneeId: "asg-1",
      executorId: "exec-1",
    };

    it("cho phép CEO và Quản lý phụ trách thao tác, chặn Quản lý lạ", () => {
      expect(isTaskWorker({ userId: "stranger-1", role: "CEO" as Role }, mockTask)).toBe(true);
      expect(isTaskWorker({ userId: "mgr-1", role: "MANAGER" as Role }, mockTask)).toBe(true);
      expect(isTaskWorker({ userId: "stranger-2", role: "MANAGER" as Role }, mockTask)).toBe(false);
      expect(isTaskWorker({ userId: "stranger-2", role: "MANAGER" as Role }, mockTask, ["asg-1"])).toBe(true);
    });

    it("cho phép nhân sự trong phân công (Manager/Assignee/Executor/Reviewer) thao tác", () => {
      expect(isTaskWorker({ userId: "mgr-1", role: "ACCOUNTANT" as Role }, mockTask)).toBe(true);
      expect(isTaskWorker({ userId: "asg-1", role: "ACCOUNTANT" as Role }, mockTask)).toBe(true);
      expect(isTaskWorker({ userId: "exec-1", role: "ACCOUNTANT" as Role }, mockTask)).toBe(true);
      expect(isTaskWorker({ userId: "rev-1", role: "ACCOUNTANT" as Role }, mockTask)).toBe(true);
    });

    it("chặn người lạ không thuộc phân công thao tác", () => {
      expect(isTaskWorker({ userId: "stranger-accountant", role: "ACCOUNTANT" as Role }, mockTask)).toBe(false);
      expect(isTaskWorker({ userId: "sales-person", role: "SALES" as Role }, mockTask)).toBe(false);
    });
  });

  describe("Ràng buộc lý do ghi nhận Task 1.2", () => {
    function validateStatusNote(status: TaskStatus, note?: string): string | null {
      const trimmed = note?.trim();
      if (status === "WAITING_DOCS" && !trimmed) {
        return "Vui lòng nhập danh sách chứng từ còn thiếu từ khách hàng";
      }
      if (status === "STUCK" && !trimmed) {
        return "Vui lòng nhập mô tả chi tiết vướng mắc";
      }
      return null;
    }

    it("bắt buộc nhập lý do khi chuyển sang WAITING_DOCS", () => {
      expect(validateStatusNote("WAITING_DOCS", "")).toBe("Vui lòng nhập danh sách chứng từ còn thiếu từ khách hàng");
      expect(validateStatusNote("WAITING_DOCS", "   ")).toBe("Vui lòng nhập danh sách chứng từ còn thiếu từ khách hàng");
      expect(validateStatusNote("WAITING_DOCS", undefined)).toBe("Vui lòng nhập danh sách chứng từ còn thiếu từ khách hàng");
      expect(validateStatusNote("WAITING_DOCS", "Thiếu hóa đơn đầu ra T6/2026")).toBeNull();
    });

    it("bắt buộc nhập lý do khi chuyển sang STUCK", () => {
      expect(validateStatusNote("STUCK", "")).toBe("Vui lòng nhập mô tả chi tiết vướng mắc");
      expect(validateStatusNote("STUCK", "   ")).toBe("Vui lòng nhập mô tả chi tiết vướng mắc");
      expect(validateStatusNote("STUCK", undefined)).toBe("Vui lòng nhập mô tả chi tiết vướng mắc");
      expect(validateStatusNote("STUCK", "Lỗi chứng thư số khi ký nộp")).toBeNull();
    });

    it("không bắt buộc lý do khi chuyển các trạng thái khác", () => {
      expect(validateStatusNote("IN_PROGRESS", "")).toBeNull();
      expect(validateStatusNote("DONE", "")).toBeNull();
      expect(validateStatusNote("TODO", "")).toBeNull();
    });
  });

  describe("Ràng buộc hoàn thành Checklist bắt buộc trước khi đóng việc (Task 1.4)", () => {
    it("cho phép đóng việc khi không có mục checklist nào (empty checklist)", () => {
      const res = validateChecklistCompletion([]);
      expect(res.valid).toBe(true);
      expect(res.incompleteItems).toHaveLength(0);
      expect(res.error).toBeUndefined();
    });

    it("cho phép đóng việc khi 100% mục bắt buộc đã hoàn thành", () => {
      const items = [
        { isRequired: true, done: true, title: "Thu thập sao kê ngân hàng" },
        { isRequired: true, done: true, title: "Đối chiếu tờ khai GTGT" },
        { isRequired: false, done: false, title: "Gửi email cảm ơn KH (tùy chọn)" },
      ];
      const res = validateChecklistCompletion(items);
      expect(res.valid).toBe(true);
      expect(res.incompleteItems).toHaveLength(0);
      expect(res.error).toBeUndefined();
    });

    it("chặn đóng việc khi có mục bắt buộc chưa hoàn thành", () => {
      const items = [
        { isRequired: true, done: true, title: "Thu thập sao kê ngân hàng" },
        { isRequired: true, done: false, title: "Đối chiếu tờ khai GTGT" },
      ];
      const res = validateChecklistCompletion(items);
      expect(res.valid).toBe(false);
      expect(res.incompleteItems).toHaveLength(1);
      expect(res.error).toContain("Còn 1 mục checklist bắt buộc chưa hoàn thành");
      expect(res.error).toContain('"Đối chiếu tờ khai GTGT"');
    });

    it("định dạng đúng thông báo lỗi khi có nhiều hơn 3 mục bắt buộc chưa hoàn thành", () => {
      const items = [
        { isRequired: true, done: false, title: "Mục 1" },
        { isRequired: true, done: false, title: "Mục 2" },
        { isRequired: true, done: false, title: "Mục 3" },
        { isRequired: true, done: false, title: "Mục 4" },
        { isRequired: true, done: false, title: "Mục 5" },
      ];
      const res = validateChecklistCompletion(items);
      expect(res.valid).toBe(false);
      expect(res.incompleteItems).toHaveLength(5);
      expect(res.error).toContain("Còn 5 mục checklist bắt buộc chưa hoàn thành");
      expect(res.error).toContain('"Mục 1", "Mục 2", "Mục 3" và 2 mục khác');
    });

    it("không chặn đóng việc nếu chỉ có mục không bắt buộc (isRequired = false) chưa hoàn thành", () => {
      const items = [
        { isRequired: false, done: false, title: "Khảo sát mức độ hài lòng" },
        { isRequired: false, done: false, title: "Lưu trữ tài liệu dự phòng" },
      ];
      const res = validateChecklistCompletion(items);
      expect(res.valid).toBe(true);
      expect(res.incompleteItems).toHaveLength(0);
    });
  });
});

