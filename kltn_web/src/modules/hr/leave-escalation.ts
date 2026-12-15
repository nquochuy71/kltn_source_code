import { withNotificationTransaction } from "@/modules/notifications/service";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getUserRoles, hasEffectivePermission } from "@/lib/rbac";
import { pushConfiguration } from "@/modules/notifications/push-devices";
import { lockLeaveOwner } from "./leave-balances";
import { formatDurationMinutes, hoursToMinutes, MINUTE_MS } from "@/lib/duration";
import { leaveNotificationSummary } from "./leave-display";
import { getDefaultLeaveType } from "./leave-type-defaults";

// Escalate along the assigned reviewer's reporting line, never to a peer,
// an arbitrary HR user, or the employee who submitted the request.
async function findSeniorReviewer(tx: Prisma.TransactionClient, reviewerId: string, ownerId: string) {
  const reviewer = await tx.user.findUnique({ where: { id: reviewerId }, select: { supervisorId: true } });
  const seen = new Set([reviewerId, ownerId]);
  let supervisorId = reviewer?.supervisorId;
  while (supervisorId && !seen.has(supervisorId)) {
    seen.add(supervisorId);
    const user = await tx.user.findUnique({ where: { id: supervisorId },
      select: { id: true, name: true, role: true, active: true, deletedAt: true, supervisorId: true } });
    if (!user) break;
    if (user.active && !user.deletedAt) {
      const roles = await getUserRoles(user.id, user.role);
      if (roles.includes("CEO") || await hasEffectivePermission(user.id, "hr.leave.approve", user.role)) return user;
    }
    supervisorId = user.supervisorId;
  }
  return null;
}

export async function runLeaveApprovalEscalations(now = new Date()) {
  const result = { scanned: 0, escalated: 0, skipped: 0, failed: 0 };
  let cursor: string | undefined;
  for (;;) {
    const candidates = await prisma.leaveRequest.findMany({
      where: { status: "PENDING", OR: [{ approvalMode: null }, { approvalMode: { not: "NO_VALIDATION" } }], assignedApproverId: { not: null },
        escalatedAt: null, createdAt: { lte: new Date(now.getTime() - MINUTE_MS) },
        user: { active: true, deletedAt: null } },
      select: { id: true, userId: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 500,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    result.scanned += candidates.length;
    for (const candidate of candidates) {
      try {
        const escalated = await withNotificationTransaction(async (tx, enqueue) => {
          // Use the same employee lock as approve/reject/withdraw. Re-read after
          // acquiring it so a decision and the scheduler cannot race each other.
          await lockLeaveOwner(tx, candidate.userId);
          const request = await tx.leaveRequest.findUnique({ where: { id: candidate.id },
            include: { user: { select: { name: true, active: true, deletedAt: true } }, assignedApprover: { select: { name: true } } } });
          if (!request || request.status !== "PENDING" || request.approvalMode === "NO_VALIDATION" || !request.assignedApproverId
            || request.escalatedAt || !request.user.active || request.user.deletedAt) return false;
          const waitingSince = request.firstApprovedAt ?? request.createdAt;
          const waitingMinutes = hoursToMinutes(request.escalationAfterHours);
          if (now.getTime() - waitingSince.getTime() < waitingMinutes * MINUTE_MS) return false;
          const senior = await findSeniorReviewer(tx, request.assignedApproverId, request.userId);
          if (!senior) return false;
          const updated = await tx.leaveRequest.updateMany({
            where: { id: request.id, status: "PENDING", escalatedAt: null, assignedApproverId: request.assignedApproverId,
              firstApprovedAt: request.firstApprovedAt },
            data: { escalatedApproverId: senior.id, escalatedAt: now },
          });
          if (updated.count !== 1) return false;
          const stage = request.firstApprovedAt ? "second" : "first";
          await enqueue({ data: {
            userId: senior.id, title: `Đơn nghỉ phép của ${request.user.name} đang chờ duyệt quá hạn`,
            body: `${leaveNotificationSummary({ ...request, label: request.policyLabel ?? getDefaultLeaveType(request.leaveTypeCode ?? request.leaveType).label })}. Chưa được duyệt sau ${formatDurationMinutes(waitingMinutes)}; bạn và ${request.assignedApprover?.name ?? "người duyệt ban đầu"} có thể xử lý bước này.`,
            link: "/hr/nghi-phep/phe-duyet", type: "LEAVE_REQUEST", entityType: "LeaveRequest", entityId: request.id,
            pushPending: pushConfiguration().enabled,
            dedupeKey: `leave-escalation:${request.id}:${stage}:${waitingSince.getTime()}:${senior.id}`,
          } });
          await tx.auditLog.create({ data: {
            action: "leave.request.escalated", entityType: "LeaveRequest", entityId: request.id,
            detail: JSON.stringify({ stage, assignedApproverId: request.assignedApproverId, escalatedApproverId: senior.id,
              waitingSince: waitingSince.toISOString(), escalatedAt: now.toISOString(), escalationAfterHours: request.escalationAfterHours }),
          } });
          return true;
        }, { timeout: 20000 });
        if (escalated) result.escalated += 1;
        else result.skipped += 1;
      } catch { result.failed += 1; }
    }
    if (candidates.length < 500) break;
    cursor = candidates[candidates.length - 1].id;
  }
  return result;
}
