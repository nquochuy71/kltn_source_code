import type { ChangeLeaveRequestInput } from "./leave-service";

export class WebLeaveError extends Error {
  constructor(message: string, public readonly code: string) { super(message); }
}
export function leaveActionData<T>(result: { success: true; data: T } | { success: false; error: string; code?: string }): T {
  if (!result.success) throw new WebLeaveError(result.error, result.code ?? "INTERNAL");
  return result.data;
}
export function leaveErrorMessage(error: unknown) {
  return error instanceof WebLeaveError ? error.message : "Chưa thể kết nối máy chủ. Vui lòng thử lại.";
}
export function uncertainLeaveResult(error: unknown) {
  return !(error instanceof WebLeaveError) || error.code === "INTERNAL" || error.code === "CONFLICT";
}
export type LeaveDecisionAction = "APPROVED" | "REJECTED" | "APPROVE_ON_BEHALF" | ChangeLeaveRequestInput["action"];
export const LEAVE_DECISION_LABELS: Record<LeaveDecisionAction, string> = {
  APPROVED: "Duyệt đơn", REJECTED: "Từ chối", APPROVE_ON_BEHALF: "Duyệt thay", WITHDRAW: "Rút đơn", REQUEST_CANCEL: "Yêu cầu hủy", APPROVE_CANCEL: "Chấp thuận hủy", REJECT_CANCEL: "Từ chối hủy",
};
export const needsLeaveReason = (action: LeaveDecisionAction) => !["APPROVED", "APPROVE_CANCEL"].includes(action);
