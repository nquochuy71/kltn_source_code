export const LEAVE_TYPE_LABELS = {
  ANNUAL: "Nghỉ phép năm",
  SICK: "Nghỉ ốm",
  UNPAID: "Nghỉ không lương",
  MATERNITY: "Nghỉ thai sản",
  WFH: "Làm việc từ xa (WFH)",
  OTHER: "Khác",
} as const;

export type LeaveTypeCode = keyof typeof LEAVE_TYPE_LABELS;

export function calculateCalendarLeaveDays(startDate: string, endDate: string): number {
  const start = Date.parse(`${startDate}T00:00:00.000Z`);
  const end = Date.parse(`${endDate}T00:00:00.000Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return Math.floor((end - start) / 86_400_000) + 1;
}

export function hasOrganizationWideLeaveScope(roles: string[]): boolean {
  return roles.includes("CEO") || roles.includes("HR");
}

export function canApproveLeaveTarget(input: {
  actorId: string;
  targetUserId: string;
  actorRoles: string[];
  subordinateUserIds: string[];
}): boolean {
  if (input.actorId === input.targetUserId) return false;
  if (hasOrganizationWideLeaveScope(input.actorRoles)) return true;
  return input.subordinateUserIds.includes(input.targetUserId);
}
