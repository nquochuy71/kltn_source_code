import type { getLeaveRequestDetailAction } from "./leave-actions";
import type { LeaveDecisionAction } from "./leave-web-client";

export type WebLeaveRequestDetail = Extract<Awaited<ReturnType<typeof getLeaveRequestDetailAction>>, { success: true }>["data"];

// These are presentation capabilities, never a substitute for backend checks.
export function leaveRequestDetailActions(detail: Pick<WebLeaveRequestDetail, "request" | "isOwner" | "canApprove" | "canReviewCancellation" | "canApproveOnBehalf" | "canCancelDirectly">): LeaveDecisionAction[] {
  if (detail.request.status === "PENDING") return [
    ...(detail.canApprove ? ["APPROVED", "REJECTED"] as const : []),
    ...(detail.canApproveOnBehalf ? ["APPROVE_ON_BEHALF"] as const : []),
    ...(detail.isOwner ? ["WITHDRAW"] as const : []),
  ];
  if (detail.request.status === "CANCEL_REQUESTED" && detail.canReviewCancellation) return ["APPROVE_CANCEL", "REJECT_CANCEL"];
  if (detail.request.status === "CANCEL_REQUESTED" && detail.isOwner && detail.canCancelDirectly) return ["REQUEST_CANCEL"];
  if (detail.request.status === "APPROVED" && detail.isOwner) return ["REQUEST_CANCEL"];
  return [];
}
