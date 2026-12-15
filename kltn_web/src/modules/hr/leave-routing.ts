import type { Actor } from "@/lib/actor";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ForbiddenError, ValidationError } from "@/lib/errors";
import { getSubordinateUserIds, getUserRoles, hasEffectivePermission } from "@/lib/rbac";
import { hasOrganizationWideLeaveScope } from "./leave-policy";
import type { LeaveApprovalMode } from "./leave-type-defaults";

// A department manager remains responsible for members of their department even
// when an employee reports day to day to somebody in a different department.
export async function getLeaveScopeUserIds(reviewerId: string): Promise<string[]> {
  const [descendants, departments] = await Promise.all([
    getSubordinateUserIds(reviewerId),
    prisma.department.findMany({ where: { managerId: reviewerId }, select: { id: true } }),
  ]);
  if (!departments.length) return descendants;
  const members = await prisma.user.findMany({
    where: { departmentId: { in: departments.map(row => row.id) }, deletedAt: null },
    select: { id: true },
  });
  return [...new Set([...descendants, ...members.map(row => row.id)])];
}

type LeaveReviewTarget = {
  userId: string;
  assignedApproverId: string | null;
  escalatedApproverId?: string | null;
  approvalMode?: LeaveApprovalMode | null;
};

export function isAssignedLeaveReviewer(actorId: string, target: Pick<LeaveReviewTarget, "assignedApproverId" | "escalatedApproverId">) {
  return target.assignedApproverId === actorId || target.escalatedApproverId === actorId;
}

export function canReviewLeaveRequest(actor: Actor, target: LeaveReviewTarget, managedUserIds: string[]) {
  if (actor.userId === target.userId) return false;
  if (isAssignedLeaveReviewer(actor.userId, target)) return true;
  if (target.approvalMode) return false;
  return hasOrganizationWideLeaveScope(actor.roles) || (!target.assignedApproverId && managedUserIds.includes(target.userId));
}

export async function assertLeaveReviewer(actor: Actor, ownerId: string, assignedApproverId: string | null, mode?: LeaveApprovalMode | null, escalatedApproverId?: string | null) {
  if (actor.userId === ownerId) throw new ForbiddenError("Bạn không được tự duyệt đơn của mình.");
  const target = { userId: ownerId, assignedApproverId, escalatedApproverId, approvalMode: mode };
  if (canReviewLeaveRequest(actor, target, [])) return;
  if (mode) throw new ForbiddenError("Đơn này đang chờ người duyệt được chỉ định ở bước hiện tại.");
  if (!assignedApproverId && canReviewLeaveRequest(actor, target, await getLeaveScopeUserIds(actor.userId))) return;
  throw new ForbiddenError("Bạn không phải người nhận duyệt hoặc không còn trong phạm vi quản lý đơn này.");
}

export async function hasLeaveApprovalPermission(user: { id: string; role: string }) {
  const roles = await getUserRoles(user.id, user.role);
  return roles.includes("CEO") || await hasEffectivePermission(user.id, "hr.leave.approve", user.role);
}

export async function resolveTimeOffOfficer(officerId: string | null | undefined, ownerId?: string, client: Prisma.TransactionClient = prisma) {
  if (!officerId) throw new ValidationError("Chưa chọn người duyệt cho loại ngày nghỉ này. Vui lòng liên hệ nhân sự.");
  if (officerId === ownerId) throw new ValidationError("Người duyệt không được tự duyệt đơn nghỉ phép của mình.");
  const officer = await client.user.findFirst({ where: { id: officerId, active: true, deletedAt: null }, select: { id: true, name: true, role: true } });
  if (!officer) throw new ValidationError("Người duyệt của loại ngày nghỉ này không còn hoạt động. Vui lòng chọn người khác.");
  if (!await hasLeaveApprovalPermission(officer)) throw new ValidationError("Người được chọn không có quyền duyệt đơn nghỉ phép.");
  return { id: officer.id, name: officer.name };
}

export async function resolveLeaveReviewer(userId: string) {
  const users = await prisma.user.findMany({ where: { active: true, deletedAt: null }, select: {
    id: true, name: true, role: true, supervisorId: true, leaveApproverId: true,
    department: { select: { managerId: true } }, userRoles: { select: { roleCode: true } },
  }, orderBy: { id: "asc" } });
  const byId = new Map(users.map(row => [row.id, row]));
  const owner = byId.get(userId);
  if (!owner) throw new ForbiddenError("Tài khoản không còn hoạt động.");
  const ordered: string[] = [];
  const add = (id: string | null | undefined) => { if (id && id !== userId && !ordered.includes(id)) ordered.push(id); };
  add(owner.leaveApproverId);
  add(owner.supervisorId);
  add(owner.department?.managerId);
  const seen = new Set([userId, owner.supervisorId]);
  let ancestorId = owner.supervisorId ? byId.get(owner.supervisorId)?.supervisorId : null;
  while (ancestorId && !seen.has(ancestorId)) {
    seen.add(ancestorId); add(ancestorId); ancestorId = byId.get(ancestorId)?.supervisorId;
  }
  // HR is the operational fallback; CEO is the final escalation.
  for (const role of ["HR", "CEO"]) {
    for (const user of users) {
      if ([user.role, ...user.userRoles.map(item => item.roleCode)].includes(role)) add(user.id);
    }
  }
  for (const id of ordered) {
    const user = byId.get(id); if (!user) continue;
    const roles = await getUserRoles(id, user.role);
    const allowed = roles.includes("CEO") || await hasEffectivePermission(id, "hr.leave.approve", user.role);
    if (!allowed) continue;
    if (id === owner.leaveApproverId || hasOrganizationWideLeaveScope(roles) ||
      (await getLeaveScopeUserIds(id)).includes(userId)) return { id, name: user.name };
  }
  throw new ValidationError("Chưa có người duyệt hợp lệ. Vui lòng liên hệ nhân sự thiết lập người duyệt hoặc trưởng phòng có quyền; hệ thống không cho tự duyệt.");
}
