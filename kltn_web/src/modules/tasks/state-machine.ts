import type { TaskStatus } from "@prisma/client";
import { completesByQcSubmission } from "./kind";

/**
 * Ma trận các trạng thái tiếp theo hợp lệ theo chuẩn vòng đời Kế toán - Thuế:
 * [TODO] ──> [IN_PROGRESS] ──> [WAITING_DOCS] ──> [IN_PROGRESS] ──> [REVIEW] ──> [DONE] ──> [SUBMITTED]
 */
export const VALID_STATUS_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  TODO: ["IN_PROGRESS"],
  IN_PROGRESS: ["WAITING_DOCS", "STUCK", "REVIEW", "DONE"],
  WAITING_DOCS: ["IN_PROGRESS", "STUCK"],
  STUCK: ["IN_PROGRESS", "WAITING_DOCS"],
  REVIEW: ["DONE", "IN_PROGRESS", "SUBMITTED"],
  DONE: ["SUBMITTED", "IN_PROGRESS"],
  SUBMITTED: ["IN_PROGRESS"], // Mở lại hồ sơ (chỉ Manager / CEO)
  DELIVERED: [], // Chỉ chuyển qua nghiệp vụ bàn giao; không đổi thủ công.
};

/**
 * Kiểm tra việc chuyển từ `from` sang `to` có hợp lệ theo State Machine hay không.
 */
export function isValidTaskStatusTransition(from: TaskStatus, to: TaskStatus): boolean {
  if (from === to) return true;
  const allowed = VALID_STATUS_TRANSITIONS[from];
  return allowed ? allowed.includes(to) : false;
}

/**
 * Lấy danh sách các trạng thái có thể chọn tiếp theo từ `current`.
 * Luôn bao gồm trạng thái hiện tại (`current`).
 * Nếu `canApprove === false`, loại bỏ `SUBMITTED` nếu có.
 */
export function getNextValidStatuses(current: TaskStatus, canApprove = false): TaskStatus[] {
  const allowed = VALID_STATUS_TRANSITIONS[current] ?? [];
  const filtered = allowed.filter((s) => (s === "SUBMITTED" ? canApprove : true));
  return [current, ...filtered];
}

const workflowStatuses = new Set(["REVIEW", "SUBMITTED", "DELIVERED"]);

export function filterManualTaskStatuses<T extends string>(
  options: T[],
  current: T,
  taskType: string | null | undefined,
  requiresReview?: boolean,
): T[] {
  if (current === "DONE" || workflowStatuses.has(current)) return [current];

  const submitsQcToFinish = completesByQcSubmission(taskType, requiresReview);
  return options.filter(status => (
    !workflowStatuses.has(status) &&
    !(current === "STUCK" && status === "WAITING_DOCS") &&
    !(submitsQcToFinish && status === "DONE")
  ));
}

export function getManualTaskStatusOptions(
  current: TaskStatus,
  taskType: string | null | undefined,
  requiresReview?: boolean,
): TaskStatus[] {
  return filterManualTaskStatuses(getNextValidStatuses(current), current, taskType, requiresReview);
}

export type ChecklistItemValidation = {
  isRequired: boolean;
  done: boolean;
  title?: string;
};

/**
 * Ràng buộc hoàn thành Checklist bắt buộc (Task 1.4):
 * Trước khi đóng việc (DONE hoặc SUBMITTED), tất cả checklist có isRequired = true phải hoàn thành (done = true).
 */
export function validateChecklistCompletion(
  items: ChecklistItemValidation[]
): { valid: boolean; incompleteItems: ChecklistItemValidation[]; error?: string } {
  const incomplete = items.filter((item) => item.isRequired && !item.done);
  if (incomplete.length === 0) {
    return { valid: true, incompleteItems: [] };
  }

  const names = incomplete
    .slice(0, 3)
    .map((item) => (item.title ? `"${item.title}"` : "Mục bắt buộc"))
    .join(", ");
  const more = incomplete.length > 3 ? ` và ${incomplete.length - 3} mục khác` : "";

  return {
    valid: false,
    incompleteItems: incomplete,
    error: `Còn ${incomplete.length} mục checklist bắt buộc chưa hoàn thành (${names}${more}). Vui lòng tích hoàn tất trước khi đóng việc.`,
  };
}

