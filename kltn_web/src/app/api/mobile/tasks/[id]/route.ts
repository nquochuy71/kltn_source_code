import { NextRequest } from "next/server";
import { getMobileAuthUser, mobileError, mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { getUserRoles, hasEffectivePermission } from "@/lib/rbac";
import { AppError } from "@/lib/errors";
import { getTaskDetailFull } from "@/modules/ops/service";
import { assertMobileTaskPermission } from "@/modules/ops/mobile-task-access";
import { isStepComplete } from "@/modules/ops/parent-status";

export async function OPTIONS() { return mobileOptions(); }

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getMobileAuthUser(req);
    if (!user) return mobileError("UNAUTHORIZED", "Vui lòng đăng nhập để tiếp tục", 401);
    const mayWork = await assertMobileTaskPermission(user, "read");
    const { id } = await params;
    if (!id) return mobileError("INVALID_INPUT", "Mã công việc không hợp lệ", 400);
    const actor = { userId: user.id, role: user.role, roles: await getUserRoles(user.id, user.role) };
    const task = await getTaskDetailFull(actor, id);
    const isParentJob = task.steps.length > 0 || ["CATEGORY_JOB", "MONTHLY_JOB"].includes(task.type ?? "");
    const [mayReview, mayAssign] = await Promise.all([
      hasEffectivePermission(user.id, "tasks.review", user.role), hasEffectivePermission(user.id, "tasks.assign", user.role),
    ]);
    const canWork = mayWork && !task.isLocked && !isParentJob && (
      task.executorId === user.id ||
      (!task.executorId && (task.assigneeId === user.id || task.managerId === user.id || user.role === "CEO"))
    );
    return mobileSuccess({
      id: task.id, title: task.title, type: task.type, period: task.period,
      status: task.status, dueAt: task.dueAt, note: task.note,
      stuckNote: task.stuckNote, stuckAt: task.stuckAt,
      customer: task.customerId ? { id: task.customerId, name: task.customerName, fileCode: task.customerCode } : null,
      parentTaskId: task.parentTaskId, isParentJob, requiresReview: task.requiresReview,
      serverNow: new Date().toISOString(), startedAt: task.startedAt, pausedSeconds: task.pausedSeconds,
      waitStartedAt: task.waitStartedAt, autoPaused: task.autoPaused, actualHours: task.actualHours,
      benchmarkHours: task.benchmarkHours, hoursCapped: task.hoursCapped, revertReason: task.revertReason,
      managerName: task.managerName, assigneeName: task.assigneeName, executorName: task.executorName,
      manager: task.managerId ? { id: task.managerId, name: task.managerName } : null,
      assignee: task.assigneeId ? { id: task.assigneeId, name: task.assigneeName } : null,
      executor: task.executorId ? { id: task.executorId, name: task.executorName } : null,
      commentsCount: task.comments.length, deliverablesCount: task.deliverables.length,
      canComment: mayWork && task.canComment,
      canReassign: mayAssign && Boolean(task.parentTaskId) && task.status === "TODO" && !task.isLocked,
      checklist: task.checklist,
      steps: task.steps.map(step => ({
        id: step.id, title: step.title, status: step.status, isLocked: step.isLocked,
        isGate: step.isGate, requiresReview: step.requiresReview, phase: step.phase, blockedByGate: step.blockedByGate,
        executorName: step.executorName, complete: isStepComplete(step),
      })).sort((a, b) => (a.phase ?? 0) - (b.phase ?? 0)),
      activity: task.activity,
      canSubmitQc: canWork && task.requiresReview && !!task.approverId && (task.status === "DONE" || task.type === "ADHOC_STEP" && task.status === "IN_PROGRESS"),
      canApproveQc: !task.isLocked && task.canApproveQc && mayReview,
      canRevert: !task.isLocked && task.canApproveQc && mayReview,
      canStart: canWork && task.status === "TODO",
      canComplete: canWork && task.status === "IN_PROGRESS" && !(task.type === "ADHOC_STEP" && task.requiresReview),
      canCompleteDirectly: canWork && task.status === "IN_PROGRESS" && !task.requiresReview,
      canFinishSopWork: canWork && task.status === "IN_PROGRESS" && task.requiresReview && task.type !== "ADHOC_STEP",
      canReportStuck: canWork && task.status === "IN_PROGRESS" && !task.pausedAt,
      canEditChecklist: canWork && ["TODO", "IN_PROGRESS"].includes(task.status),
      pausedAt: task.pausedAt,
      waitNote: task.waitNote,
      canPause: canWork && task.status === "IN_PROGRESS" && !task.pausedAt,
      canResume: canWork && task.status === "IN_PROGRESS" && Boolean(task.pausedAt),
      canWaitForDocs: canWork && ["TODO", "IN_PROGRESS"].includes(task.status),
      canReceiveDocs: canWork && task.status === "WAITING_DOCS",
      isLocked: task.isLocked,
    });
  } catch (error) {
    if (error instanceof AppError) return mobileError(error.code, error.userMessage, error.httpStatus);
    return mobileError("INTERNAL_SERVER_ERROR", "Không thể tải chi tiết công việc. Vui lòng thử lại.", 500);
  }
}
