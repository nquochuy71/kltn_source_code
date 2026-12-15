import { withNotificationTransaction } from "@/modules/notifications/service";
import { LeaveType, Prisma, type LeaveDayPeriod } from "@prisma/client";
import { z } from "zod";
import { type Actor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { hasEffectivePermission } from "@/lib/rbac";
import {
  hasOrganizationWideLeaveScope,
} from "./leave-policy";
import { DEFAULT_LEAVE_TYPES, effectiveLeaveApprovalMode, getDefaultLeaveType, type LeaveApprovalMode, type LeaveTypeDefinition } from "./leave-type-defaults";
import { getDatabaseWorkingDates } from "@/modules/timekeeping/calendar-service";
import { ensureLeaveHistory, getAnnualBalances, lockLeaveOwner, splitLeaveYears, syncLegacyLeaveUsed } from "./leave-balances";
import { checkReservedLeave, planAllocatedLeave, reserveAllocatedLeave } from "./leave-allocation-ledger";
import { assertLeaveReviewer, canReviewLeaveRequest, getLeaveScopeUserIds, isAssignedLeaveReviewer, resolveLeaveReviewer, resolveTimeOffOfficer } from "./leave-routing";
import { reconcileLeaveAttendance } from "@/modules/timekeeping/leave-attendance";
import { DEFAULT_ATTENDANCE_WORK_SCHEDULE } from "@/modules/timekeeping/attendance-work-time";
import { pushConfiguration } from "@/modules/notifications/push-devices";
import { leaveNotificationSummary } from "./leave-display";

const LeaveTypeSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,50}$/, "Loại ngày nghỉ không hợp lệ.");
const LeaveStatusFilterSchema = z.enum(["ALL", "PENDING", "APPROVED", "REJECTED", "WITHDRAWN", "CANCEL_REQUESTED", "CANCELLED"]);

export const CreateLeaveRequestSchema = z.object({
  draftId: z.string().regex(/^[a-zA-Z0-9_-]{1,191}$/).optional(),
  draftRevision: z.number().int().min(0).optional(),
  period: z.enum(["FULL_DAY", "MORNING", "AFTERNOON"]).default("FULL_DAY"),
  leaveType: LeaveTypeSchema,
  startDate: z.string().date("Ngày bắt đầu không hợp lệ."),
  endDate: z.string().date("Ngày kết thúc không hợp lệ."),
  reason: z.string().trim().min(5, "Lý do cần có ít nhất 5 ký tự.").max(1000, "Lý do không được vượt quá 1.000 ký tự."),
});

const DecideLeaveRequestSchema = z
  .object({
    requestId: z.string().trim().min(1, "Không tìm thấy mã đơn."),
    status: z.enum(["APPROVED", "REJECTED"]),
    rejectReason: z.string().trim().max(1000, "Lý do từ chối không được vượt quá 1.000 ký tự.").optional(),
    expectedUpdatedAt: z.string().datetime().optional(),
  })
  .superRefine((input, context) => {
    if (input.status === "REJECTED" && (!input.rejectReason || input.rejectReason.length < 3)) {
      context.addIssue({
        code: "custom",
        path: ["rejectReason"],
        message: "Vui lòng nhập lý do từ chối có ít nhất 3 ký tự.",
      });
    }
  });

export type CreateLeaveRequestInput = z.input<typeof CreateLeaveRequestSchema>;

const ApproveLeaveOnBehalfSchema = z.object({
  requestId: z.string().trim().min(1).max(191),
  reason: z.string().trim().min(3, "Vui lòng nhập lý do duyệt thay có ít nhất 3 ký tự.").max(1000),
  expectedUpdatedAt: z.string().datetime(),
}).strict();
export type ApproveLeaveOnBehalfInput = z.input<typeof ApproveLeaveOnBehalfSchema>;

export const leaveAttachmentSelect = { id: true, originalName: true, contentType: true, size: true } satisfies Prisma.LeaveAttachmentSelect;

const leaveRequestInclude = Prisma.validator<Prisma.LeaveRequestInclude>()({
  firstApprovedBy: { select: { name: true } },
  assignedApprover: { select: { id: true, name: true } },
  escalatedApprover: { select: { name: true } },
  yearCharges: { select: { year: true, days: true } },
  attachments: { select: leaveAttachmentSelect, orderBy: { createdAt: "asc" } },
  approver: {
    select: {
      id: true,
      name: true,
    },
  },
  user: {
    select: {
      id: true,
      name: true,
      email: true,
      department: { select: { id: true, name: true } },
      position: { select: { id: true, name: true } },
      employeeProfile: { select: { code: true, annualLeave: true, leaveUsed: true } },
    },
  },
});

type LeaveRequestWithUser = Prisma.LeaveRequestGetPayload<{ include: typeof leaveRequestInclude }>;

export type LeaveRequestListItem = {
  id: string;
  userId: string;
  leaveType: string;
  leaveTypeLabel: string;
  workCredit: number;
  startDate: string;
  endDate: string;
  totalDays: number;
  period: LeaveDayPeriod;
  attachments: Array<{ id: string; originalName: string; contentType: string; size: number }>;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "WITHDRAWN" | "CANCEL_REQUESTED" | "CANCELLED";
  assignedApproverId: string | null;
  assignedApproverName: string | null;
  escalatedApproverId: string | null;
  escalatedApproverName: string | null;
  escalatedAt: string | null;
  approvalMode: LeaveApprovalMode | null;
  firstApprovedAt: string | null;
  firstApprovedById: string | null;
  firstApprovedByName: string | null;
  cancellationReason: string | null;
  cancellationRejectReason: string | null;
  cancelledAt: string | null;
  yearCharges: { year: number; days: number }[];
  approverId: string | null;
  approverName: string | null;
  approvedAt: string | null;
  rejectReason: string | null;
  userName: string;
  userEmail: string;
  userCode: string;
  departmentName: string;
  positionName: string;
  annualLeave: number;
  leaveUsed: number;
  createdAt: string;
};

type LeaveStatusCounts = {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  withdrawn: number;
  cancel_requested: number;
  cancelled: number;
};

function normalizeStatusFilter(filterStatus?: string) {
  const parsed = LeaveStatusFilterSchema.safeParse(filterStatus || "ALL");
  return parsed.success ? parsed.data : "ALL";
}

function serializeLeaveRequest(
  request: LeaveRequestWithUser,
  leaveTypeMap: Map<string, LeaveTypeDefinition>,
): LeaveRequestListItem {
  const leaveType = request.leaveTypeCode || request.leaveType;
  const leaveTypeSetting = leaveTypeMap.get(leaveType) ?? getDefaultLeaveType(leaveType);
  return {
    id: request.id,
    userId: request.userId,
    leaveType,
    leaveTypeLabel: request.policyLabel ?? leaveTypeSetting.label,
    workCredit: request.policyWorkCredit ?? leaveTypeSetting.workCredit,
    assignedApproverId: request.assignedApproverId,
    assignedApproverName: request.assignedApprover?.name ?? null,
    escalatedApproverId: request.escalatedApproverId,
    escalatedApproverName: request.escalatedApprover?.name ?? null,
    escalatedAt: request.escalatedAt?.toISOString() ?? null,
    approvalMode: request.approvalMode,
    firstApprovedAt: request.firstApprovedAt?.toISOString() ?? null,
    firstApprovedById: request.firstApprovedById,
    firstApprovedByName: request.firstApprovedBy?.name ?? null,
    cancellationReason: request.cancellationReason,
    cancellationRejectReason: request.cancellationRejectReason,
    cancelledAt: request.cancelledAt?.toISOString() ?? null,
    yearCharges: request.yearCharges,
    startDate: request.startDate.toISOString().slice(0, 10),
    endDate: request.endDate.toISOString().slice(0, 10),
    totalDays: request.daysCount,
    period: request.period,
    attachments: request.attachments,
    reason: request.reason,
    status: request.status,
    approverId: request.approverId,
    approverName: request.approver?.name ?? null,
    approvedAt: request.approvedAt?.toISOString() ?? null,
    rejectReason: request.rejectReason,
    userName: request.user.name,
    userEmail: request.user.email,
    userCode: request.user.employeeProfile?.code || `NV-${request.user.id.slice(-6).toUpperCase()}`,
    departmentName: request.user.department?.name || "Chưa gán",
    positionName: request.user.position?.name || "",
    annualLeave: request.user.employeeProfile?.annualLeave ?? 0,
    leaveUsed: request.user.employeeProfile?.leaveUsed ?? 0,
    createdAt: request.createdAt.toISOString(),
  };
}

async function loadLeaveTypeMap(): Promise<Map<string, LeaveTypeDefinition>> {
  const rows = await prisma.leaveTypeSetting.findMany();
  return new Map(rows.map((row) => [row.code, { ...row, approvalMode: effectiveLeaveApprovalMode(row) }]));
}

function toLegacyLeaveType(code: string): LeaveType {
  return Object.values(LeaveType).includes(code as LeaveType) ? code as LeaveType : LeaveType.OTHER;
}

function toStatusCounts(groups: Array<{ status: string; _count: { _all: number } }>): LeaveStatusCounts {
  const countByStatus = new Map(groups.map((group) => [group.status, group._count._all]));
  const pending = countByStatus.get("PENDING") ?? 0;
  const approved = countByStatus.get("APPROVED") ?? 0;
  const rejected = countByStatus.get("REJECTED") ?? 0;
  const withdrawn = countByStatus.get("WITHDRAWN") ?? 0;
  const cancel_requested = countByStatus.get("CANCEL_REQUESTED") ?? 0;
  const cancelled = countByStatus.get("CANCELLED") ?? 0;
  return { total: pending + approved + rejected + withdrawn + cancel_requested + cancelled, pending, approved, rejected, withdrawn, cancel_requested, cancelled };
}

export async function requireActiveLeaveActor(actor: Actor | null): Promise<Actor & { name: string }> {
  if (!actor) throw new ForbiddenError("Vui lòng đăng nhập để sử dụng chức năng nghỉ phép.");
  const activeUser = await prisma.user.findFirst({
    where: { id: actor.userId, active: true, deletedAt: null },
    select: { id: true, name: true },
  });
  if (!activeUser) throw new ForbiddenError("Tài khoản không còn hoạt động.");
  return { ...actor, name: activeUser.name };
}

export async function requireLeaveApprover(currentActor: Actor | null): Promise<Actor & { name: string }> {
  const actor = await requireActiveLeaveActor(currentActor);
  const canApprove =
    actor.roles.includes("CEO") ||
    (await hasEffectivePermission(actor.userId, "hr.leave.approve", actor.role));
  if (!canApprove) throw new ForbiddenError("Bạn không có quyền phê duyệt đơn nghỉ phép.");
  return actor;
}

async function getApprovalUserIds(actor: Actor): Promise<string[] | null> {
  if (hasOrganizationWideLeaveScope(actor.roles)) return null;
  return getLeaveScopeUserIds(actor.userId);
}

function activeCeoWhere(userId: string): Prisma.UserWhereInput {
  return {
    id: userId, active: true, deletedAt: null,
    OR: [{ role: "CEO" }, { userRoles: { some: { roleCode: "CEO" } } }],
  };
}

async function canRecordCeoLeaveDirectly(actor: Actor, client: Prisma.TransactionClient) {
  if (!actor.roles.includes("CEO")) return false;
  return Boolean(await client.user.findFirst({
    where: { ...activeCeoWhere(actor.userId), supervisorId: null },
    select: { id: true },
  }));
}

export type LeaveApprovalQueue = "MINE" | "ALL";

function assignedPendingScope(actor: Actor): Prisma.LeaveRequestWhereInput {
  return {
    userId: { not: actor.userId },
    status: { in: ["PENDING", "CANCEL_REQUESTED"] },
    OR: [{ assignedApproverId: actor.userId }, { escalatedApproverId: actor.userId }],
  };
}

function approvalScope(actor: Actor, naturalUserIds: string[] | null): Prisma.LeaveRequestWhereInput {
  const naturalScope = naturalUserIds === null ? {} : { userId: { in: naturalUserIds } };
  const legacyPendingScope = naturalUserIds === null
    ? { approvalMode: null }
    : { approvalMode: null, assignedApproverId: null, ...naturalScope };
  return { AND: [
    { userId: { not: actor.userId } },
    { OR: [
      { status: { notIn: ["PENDING", "CANCEL_REQUESTED"] }, OR: [naturalScope, { assignedApproverId: actor.userId }, { escalatedApproverId: actor.userId }, { firstApprovedById: actor.userId }, { approverId: actor.userId }] },
      { status: { in: ["PENDING", "CANCEL_REQUESTED"] }, OR: [{ assignedApproverId: actor.userId }, { escalatedApproverId: actor.userId }] },
      { status: { in: ["PENDING", "CANCEL_REQUESTED"] }, ...legacyPendingScope },
    ] },
  ] };
}

export async function getMyLeaveRequests(actorInput: Actor | null, filterStatus?: string, pagination?: LeavePagination) {
  const actor = await requireActiveLeaveActor(actorInput);
  const yearly = await getAnnualBalances(actor.userId, pagination?.year);
  const status = normalizeStatusFilter(filterStatus);
  const baseWhere: Prisma.LeaveRequestWhereInput = { userId: actor.userId };
  if (pagination?.search) baseWhere.OR = [{ reason: { contains: pagination.search, mode: "insensitive" } }, { leaveTypeCode: { contains: pagination.search, mode: "insensitive" } }];
  const listWhere: Prisma.LeaveRequestWhereInput = {
    ...baseWhere,
    ...(status === "ALL" ? {} : { status }),
  };

  const [requests, statusGroups, leaveTypeMap] = await Promise.all([
    prisma.leaveRequest.findMany({
      ...(pagination ? { skip: (pagination.page - 1) * pagination.limit, take: pagination.limit } : {}),
      where: listWhere,
      include: leaveRequestInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }),
    prisma.leaveRequest.groupBy({
      by: ["status"],
      where: baseWhere,
      _count: { _all: true },
    }),
    loadLeaveTypeMap(),
  ]);

  return {
    success: true as const,
    data: {
      requests: requests.map((request) => serializeLeaveRequest(request, leaveTypeMap)),
      counts: toStatusCounts(statusGroups),
      balance: yearly.balance,
      balances: yearly.balances,
      typeBalances: yearly.typeBalances,
    },
  };
}

export type LeaveRequestDetail = {
  request: LeaveRequestListItem; updatedAt: string; canApprove: boolean; canReviewCancellation: boolean;
  canWithdraw: boolean; canRequestCancellation: boolean; canApproveOnBehalf?: boolean; canCancelDirectly?: boolean;
};

type LeaveReviewPermissions = Pick<LeaveRequestDetail, "canApprove" | "canReviewCancellation" | "canApproveOnBehalf">;
export type LeaveApprovalListItem = LeaveRequestListItem & Partial<LeaveReviewPermissions>;

function leaveReviewPermissions(actor: Actor, request: LeaveRequestWithUser, managedUserIds: string[], canReview: boolean, ceoOversight: boolean): LeaveReviewPermissions {
  const reviewer = canReview && canReviewLeaveRequest(actor, request, managedUserIds);
  const pending = request.status === "PENDING";
  const ceo = actor.roles.includes("CEO");
  const canApprove = reviewer && pending && (!ceo || isAssignedLeaveReviewer(actor.userId, request));
  return {
    canApprove,
    canReviewCancellation: reviewer && request.status === "CANCEL_REQUESTED",
    ...(ceoOversight ? { canApproveOnBehalf: pending && !canApprove && request.userId !== actor.userId } : {}),
  };
}

export async function getAccessibleLeaveRequestDetails(actorInput: Actor | null, requestIds: string[], includeCeoOversight = false): Promise<LeaveRequestDetail[]> {
  const actor = await requireActiveLeaveActor(actorInput);
  if (!requestIds.length) return [];
  const canReview = actor.roles.includes("CEO") || await hasEffectivePermission(actor.userId, "hr.leave.approve", actor.role);
  const userIds = canReview ? await getApprovalUserIds(actor) : [];
  const ceoOversight = includeCeoOversight && actor.roles.includes("CEO");
  const visibleToActor = ceoOversight ? {} : {
    OR: [{ userId: actor.userId }, ...(canReview ? [approvalScope(actor, userIds)] : [])],
  };
  const [requests, types] = await Promise.all([
    prisma.leaveRequest.findMany({ where: { id: { in: requestIds }, ...visibleToActor }, include: leaveRequestInclude }),
    loadLeaveTypeMap(),
  ]);
  const canCancelOwnLeaveDirectly = ceoOversight && requests.some(request => request.userId === actor.userId)
    && await canRecordCeoLeaveDirectly(actor, prisma);
  return requests.map(request => ({
    request: serializeLeaveRequest(request, types), updatedAt: request.updatedAt.toISOString(),
    canWithdraw: request.userId === actor.userId && request.status === "PENDING",
    canRequestCancellation: request.userId === actor.userId && request.status === "APPROVED",
    ...(canCancelOwnLeaveDirectly && request.userId === actor.userId && ["APPROVED", "CANCEL_REQUESTED"].includes(request.status) ? { canCancelDirectly: true } : {}),
    ...leaveReviewPermissions(actor, request, userIds ?? [], canReview, ceoOversight),
  }));
}

export async function getLeaveRequestDetail(actor: Actor, requestId: string, includeCeoOversight = false) {
  const detail = (await getAccessibleLeaveRequestDetails(actor, [requestId], includeCeoOversight))[0];
  if (!detail) throw new NotFoundError("Đơn không tồn tại hoặc bạn không còn quyền xem đơn này.");
  return detail;
}

export async function getLeaveApprovalRequests(actorInput: Actor | null, filterStatus?: string, pagination?: LeavePagination & { queue?: LeaveApprovalQueue }) {
  const actor = await requireLeaveApprover(actorInput);
  const queue = pagination?.queue;
  if (queue && !actor.roles.includes("CEO")) throw new ForbiddenError("Bộ lọc này chỉ dành cho Ban Giám Đốc.");
  const approvalUserIds = await getApprovalUserIds(actor);
  const status = normalizeStatusFilter(filterStatus);
  const queueScope = queue === "ALL" ? {} : queue === "MINE" ? assignedPendingScope(actor) : approvalScope(actor, approvalUserIds);
  const baseWhere: Prisma.LeaveRequestWhereInput = {
    ...queueScope,
    ...(pagination?.search ? { user: { OR: [
      { name: { contains: pagination.search, mode: "insensitive" } },
      { employeeProfile: { code: { contains: pagination.search, mode: "insensitive" } } },
    ] } } : {}),
    ...(pagination?.departmentId ? { user: { departmentId: pagination.departmentId, ...(pagination.search ? { OR: [
      { name: { contains: pagination.search, mode: "insensitive" } }, { employeeProfile: { code: { contains: pagination.search, mode: "insensitive" } } },
    ] } : {}) } } : {}),
  };
  const listWhere = status === "ALL" ? baseWhere : { AND: [baseWhere, { status }] };

  const [requests, statusGroups, leaveTypeMap] = await Promise.all([
    prisma.leaveRequest.findMany({
      ...(pagination ? { skip: (pagination.page - 1) * pagination.limit, take: pagination.limit } : {}),
      where: listWhere,
      include: leaveRequestInclude,
      orderBy: [{ status: "asc" }, { createdAt: "desc" }, { id: "desc" }],
    }),
    prisma.leaveRequest.groupBy({
      by: ["status"],
      where: baseWhere,
      _count: { _all: true },
    }),
    loadLeaveTypeMap(),
  ]);

  return {
    success: true as const,
    data: {
      requests: requests.map((request): LeaveApprovalListItem => ({
        ...serializeLeaveRequest(request, leaveTypeMap),
        ...(queue ? leaveReviewPermissions(actor, request, approvalUserIds ?? [], true, true) : {}),
      })),
      counts: toStatusCounts(statusGroups),
      scope: approvalUserIds === null ? "ORGANIZATION" as const : "SUBORDINATES" as const,
    },
  };
}

export async function createMyLeaveRequest(actorInput: Actor | null, rawInput: CreateLeaveRequestInput) {
  const actor = await requireActiveLeaveActor(actorInput);
  const parsed = CreateLeaveRequestSchema.safeParse(rawInput);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message);
  const input = parsed.data;
  // A retry of a previously submitted draft returns its original result even
  // if a calendar/policy changed since that successful submission.
  if (input.draftId) {
    const previous = await prisma.leaveDraft.findFirst({ where: { id: input.draftId, userId: actor.userId }, select: { submittedRequestId: true } });
    if (previous?.submittedRequestId) return { success: true as const, message: "Đơn đã được gửi trước đó.", data: { id: previous.submittedRequestId } };
  }
  const leave = await withNotificationTransaction(async (tx, enqueue) => {
    await lockLeaveOwner(tx, actor.userId);
    await ensureLeaveHistory(tx, actor.userId);
    let existingDraft = false;
    if (input.draftId) {
      const draft = await tx.leaveDraft.findUnique({ where: { id: input.draftId } });
      if ((draft && draft.userId !== actor.userId) || (!draft && input.draftRevision !== 0)) throw new ForbiddenError("Không tìm thấy bản nháp của bạn.");
      if (draft?.submittedRequestId) return { id: draft.submittedRequestId, status: "PENDING" };
      if (draft && draft.revision !== input.draftRevision) throw new ConflictError("Bản nháp đã thay đổi. Vui lòng mở lại trước khi gửi.");
      existingDraft = Boolean(draft);
    }
    const daysCount = await calculateLeaveDays(input.startDate, input.endDate, input.period, tx);
    const workingDates = await getDatabaseWorkingDates(input.startDate, input.endDate, tx);
    const row = await tx.leaveTypeSetting.findUnique({ where: { code: input.leaveType } });
    const fallback = DEFAULT_LEAVE_TYPES.find(item => item.code === input.leaveType);
    if (!row && !fallback) throw new ValidationError("Loại ngày nghỉ không tồn tại trong danh mục.");
    const policy = row ?? fallback!;
    if (!policy.isActive) throw new ValidationError("Loại ngày nghỉ này hiện đã ngừng sử dụng.");
    const ceoWithoutSupervisor = await canRecordCeoLeaveDirectly(actor, tx);
    const approvalMode = ceoWithoutSupervisor ? "NO_VALIDATION" : effectiveLeaveApprovalMode(policy, actor.userId);
    const officer = approvalMode === "TIME_OFF_OFFICER" ? await resolveTimeOffOfficer(policy.timeOffOfficerId, actor.userId, tx) : null;
    const reviewer = officer ?? (approvalMode === "EMPLOYEE_APPROVER" ? await resolveLeaveReviewer(actor.userId) : null);
    const startDate = new Date(`${input.startDate}T00:00:00.000Z`), endDate = new Date(`${input.endDate}T00:00:00.000Z`);
    const overlapping = await tx.leaveRequest.findFirst({ where: {
      userId: actor.userId, status: { in: ["PENDING", "APPROVED", "CANCEL_REQUESTED"] },
      startDate: { lte: endDate }, endDate: { gte: startDate },
      ...(input.period !== "FULL_DAY" ? { period: { in: ["FULL_DAY", input.period] } } : {}),
    }, select: { id: true } });
    if (overlapping) throw new ConflictError("Bạn đã có đơn chờ duyệt, đã duyệt hoặc chờ hủy trùng khoảng thời gian này.");
    await assertLeaveSubmissionTime(workingDates, input.period, tx);
    const charges = policy.deductAnnualLeave ? splitLeaveYears(workingDates, daysCount) : [];
    const created = await tx.leaveRequest.create({ data: {
      userId: actor.userId, leaveType: toLegacyLeaveType(input.leaveType), leaveTypeCode: input.leaveType,
      startDate, endDate, daysCount, workingDates, period: input.period, reason: input.reason,
      policyLabel: policy.label, policyWorkCredit: policy.workCredit, policyDeductAnnualLeave: policy.deductAnnualLeave,
      balanceTypeCode: policy.deductAnnualLeave ? input.leaveType : null,
      approvalMode, timeOffOfficerId: officer?.id, assignedApproverId: reviewer?.id,
      escalationAfterHours: policy.escalationAfterHours ?? 2,
      status: approvalMode === "NO_VALIDATION" ? "APPROVED" : "PENDING",
      approvedAt: approvalMode === "NO_VALIDATION" ? new Date() : null, yearCharges: { create: charges },
    } });
    if (policy.deductAnnualLeave) {
      await reserveAllocatedLeave(tx, actor.userId, created.id, input.leaveType, workingDates, daysCount);
    }
    if (input.draftId) {
      const data = { leaveTypeCode: input.leaveType, startDate: input.startDate, endDate: input.endDate, period: input.period,
        reason: input.reason, submittedRequestId: created.id };
      if (existingDraft) await tx.leaveDraft.update({ where: { id: input.draftId }, data });
      // Retain the form's retry identity only after submission succeeds; failures
      // must not leave a new unsent draft behind.
      else await tx.leaveDraft.create({ data: { ...data, id: input.draftId, userId: actor.userId } });
      await tx.leaveAttachment.updateMany({ where: { draftId: input.draftId }, data: { requestId: created.id } });
    }
    if (reviewer) await enqueue({ data: {
      pushPending: pushConfiguration().enabled,
      userId: reviewer.id, title: `${actor.name} gửi đơn nghỉ phép cần duyệt`, body: leaveNotificationSummary({ ...input, label: policy.label, daysCount }),
      link: "/hr/nghi-phep/phe-duyet", type: "LEAVE_REQUEST", entityType: "LeaveRequest", entityId: created.id, dedupeKey: `leave-submit:${created.id}:${reviewer.id}`,
    } });
    if (approvalMode === "NO_VALIDATION") {
      await syncLegacyLeaveUsed(tx, actor.userId);
      await reconcileLeaveAttendance(tx, actor.userId, startDate, endDate);
    }
    await tx.auditLog.create({ data: { userId: actor.userId, action: "leave.request.create", entityType: "LeaveRequest", entityId: created.id,
      detail: JSON.stringify({ leaveType: input.leaveType, startDate: input.startDate, endDate: input.endDate, daysCount, approvalMode,
        ...(ceoWithoutSupervisor ? { automaticApprovalReason: "CEO_WITHOUT_SUPERVISOR" } : {}),
        assignedApproverId: reviewer?.id, policy, charges }) } });
    return created;
  }, { timeout: 20000 });
  return { success: true as const, message: leave.status === "APPROVED" ? "Đã ghi nhận đơn theo chính sách không yêu cầu phê duyệt." : "Đã nộp đơn và thông báo cho người nhận duyệt.", data: { id: leave.id } };
}

export async function decideLeaveRequest(actorInput: Actor | null, rawInput: { requestId: string; status: "APPROVED" | "REJECTED"; rejectReason?: string; expectedUpdatedAt?: string }) {
  const actor = await requireLeaveApprover(actorInput);
  const parsed = DecideLeaveRequestSchema.safeParse(rawInput);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message);
  return applyLeaveDecision(actor, parsed.data);
}

export async function approveLeaveOnBehalf(actorInput: Actor | null, rawInput: ApproveLeaveOnBehalfInput) {
  const actor = await requireActiveLeaveActor(actorInput);
  if (!actor.roles.includes("CEO")) throw new ForbiddenError("Chỉ Ban Giám Đốc được duyệt thay đơn nghỉ phép.");
  const parsed = ApproveLeaveOnBehalfSchema.safeParse(rawInput);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message);
  const { requestId, expectedUpdatedAt, reason } = parsed.data;
  return applyLeaveDecision(actor, { requestId, expectedUpdatedAt, status: "APPROVED", overrideReason: reason });
}

async function applyLeaveDecision(actor: Actor & { name: string }, input: z.output<typeof DecideLeaveRequestSchema> & { overrideReason?: string }) {
  const target = await prisma.leaveRequest.findUnique({ where: { id: input.requestId }, select: { userId: true, firstApprovedAt: true } });
  if (!target) throw new ConflictError("Đơn nghỉ phép không còn tồn tại.");
  const decision = await withNotificationTransaction(async (tx, enqueue) => {
    await lockLeaveOwner(tx, target.userId);
    await ensureLeaveHistory(tx, target.userId);
    const existing = await tx.leaveRequest.findUniqueOrThrow({ where: { id: input.requestId }, include: { yearCharges: true } });
    const summary = leaveNotificationSummary({ ...existing, label: existing.policyLabel ?? getDefaultLeaveType(existing.leaveTypeCode ?? existing.leaveType).label });
    if (input.expectedUpdatedAt && existing.updatedAt.toISOString() !== input.expectedUpdatedAt) throw new ConflictError("Đơn đã thay đổi. Vui lòng tải lại thông tin trước khi duyệt.");
    if (existing.status !== "PENDING") throw new ConflictError("Đơn này đã được xử lý trước đó.");
    if (existing.firstApprovedAt?.getTime() !== target.firstApprovedAt?.getTime()) throw new ConflictError("Bước duyệt đã thay đổi. Vui lòng tải lại đơn.");
    if (input.overrideReason) {
      if (existing.userId === actor.userId) throw new ForbiddenError("Bạn không được tự duyệt đơn của mình.");
      const ceo = await tx.user.findFirst({ where: activeCeoWhere(actor.userId), select: { id: true } });
      if (!ceo) throw new ForbiddenError("Chỉ Ban Giám Đốc được duyệt thay đơn nghỉ phép.");
      if (isAssignedLeaveReviewer(actor.userId, existing)) throw new ConflictError("Bạn đã là người nhận duyệt đơn này. Vui lòng dùng thao tác Duyệt.");
    } else {
      await assertLeaveReviewer(actor, existing.userId, existing.assignedApproverId, existing.approvalMode, existing.escalatedApproverId);
      if (actor.roles.includes("CEO") && !isAssignedLeaveReviewer(actor.userId, existing)) {
        throw new ForbiddenError("Đơn chưa được giao cho bạn. Vui lòng dùng thao tác Duyệt thay khi cần xử lý thay người được giao.");
      }
    }
    const overrideAudit = input.overrideReason ? {
      approvalReason: input.overrideReason,
      assignedApproverId: existing.assignedApproverId,
      escalatedApproverId: existing.escalatedApproverId,
    } : null;
    if (existing.approvalMode === "BOTH" && !existing.firstApprovedAt && input.status === "APPROVED") {
      if (!existing.timeOffOfficerId) throw new ConflictError("Đơn chưa có Người phụ trách ngày nghỉ cho bước duyệt thứ hai.");
      const officer = await resolveTimeOffOfficer(existing.timeOffOfficerId, existing.userId);
      const updated = await tx.leaveRequest.updateMany({
        where: { id: existing.id, status: "PENDING", firstApprovedAt: null,
          ...(overrideAudit ? {} : { OR: [{ assignedApproverId: actor.userId }, { escalatedApproverId: actor.userId }] }) },
        data: { firstApprovedAt: new Date(), firstApprovedById: actor.userId, assignedApproverId: officer.id, escalatedApproverId: null, escalatedAt: null },
      });
      if (updated.count !== 1) throw new ConflictError("Đơn này vừa được người khác xử lý.");
      await tx.auditLog.create({ data: { userId: actor.userId,
        action: overrideAudit ? "leave.request.approved_on_behalf" : "leave.request.first_approved",
        entityType: "LeaveRequest", entityId: existing.id,
        detail: JSON.stringify({ nextApproverId: officer.id, ...(overrideAudit ? { ...overrideAudit, stage: "FIRST" } : {}) }) } });
      const owner = await tx.user.findUniqueOrThrow({ where: { id: existing.userId }, select: { name: true } });
      await enqueue({ data: { userId: officer.id, title: `${actor.name} đã duyệt đơn của ${owner.name}; cần duyệt bước hai`, body: summary,
        pushPending: pushConfiguration().enabled,
        link: "/hr/nghi-phep/phe-duyet", type: "LEAVE_REQUEST", entityType: "LeaveRequest", entityId: existing.id, dedupeKey: `leave-second-approval:${existing.id}:${officer.id}` } });
      await enqueue({ data: { userId: existing.userId, title: `${actor.name} đã duyệt bước đầu đơn nghỉ phép`, body: `${summary}. Đang chờ ${officer.name} duyệt bước cuối.`,
        pushPending: pushConfiguration().enabled,
        link: "/hr/nghi-phep", type: "LEAVE_REQUEST", entityType: "LeaveRequest", entityId: existing.id, dedupeKey: `leave-first-approval:${existing.id}` } });
      return "FIRST_APPROVED" as const;
    }
    if (input.status === "APPROVED") {
      await checkReservedLeave(tx, existing.id);
    }
    const updated = await tx.leaveRequest.updateMany({ where: { id: existing.id, status: "PENDING" }, data: {
      status: input.status, rejectReason: input.status === "REJECTED" ? input.rejectReason : null,
      approverId: actor.userId, approvedAt: input.status === "APPROVED" ? new Date() : null,
    } });
    if (updated.count !== 1) throw new ConflictError("Đơn này vừa được người khác xử lý.");
    await syncLegacyLeaveUsed(tx, existing.userId);
    if (input.status === "APPROVED") await reconcileLeaveAttendance(tx, existing.userId, existing.startDate, existing.endDate);
    await tx.auditLog.create({ data: { userId: actor.userId,
      action: overrideAudit ? "leave.request.approved_on_behalf" : `leave.request.${input.status.toLowerCase()}`,
      entityType: "LeaveRequest", entityId: existing.id,
      detail: overrideAudit ? JSON.stringify({ ...overrideAudit, stage: "FINAL" }) : input.rejectReason ?? `Phê duyệt đơn của User ${existing.userId}`,
    } });
    await enqueue({ data: { userId: existing.userId,
      pushPending: pushConfiguration().enabled,
      title: `${actor.name} đã ${input.status === "APPROVED" ? "duyệt" : "từ chối"} đơn nghỉ phép của bạn`, body: `${summary}${input.rejectReason ? `. Lý do: ${input.rejectReason}` : ""}`,
      link: "/hr/nghi-phep", type: "LEAVE_REQUEST", entityType: "LeaveRequest", entityId: existing.id, dedupeKey: `leave-decision:${existing.id}` } });
    return "FINALIZED" as const;
  }, { timeout: 20000 });
  return { success: true as const, message: decision === "FIRST_APPROVED" ? "Đã duyệt bước một; đơn đang chờ Người phụ trách ngày nghỉ."
    : input.overrideReason ? "Đã duyệt thay đơn nghỉ phép." : input.status === "APPROVED" ? "Đã phê duyệt đơn nghỉ phép." : "Đã từ chối đơn nghỉ phép." };
}

export const ChangeLeaveRequestSchema = z.object({
  requestId: z.string().min(1).max(191),
  action: z.enum(["WITHDRAW", "REQUEST_CANCEL", "APPROVE_CANCEL", "REJECT_CANCEL"]),
  reason: z.string().trim().max(1000).optional(),
}).superRefine((value, ctx) => {
  if (value.action !== "APPROVE_CANCEL" && (value.reason?.length ?? 0) < 3) ctx.addIssue({ code: "custom", path: ["reason"], message: "Vui lòng nhập lý do ít nhất 3 ký tự." });
});
export type ChangeLeaveRequestInput = z.infer<typeof ChangeLeaveRequestSchema>;

export async function changeLeaveRequest(actorInput: Actor | null, raw: ChangeLeaveRequestInput) {
  const actor = await requireActiveLeaveActor(actorInput);
  const input = ChangeLeaveRequestSchema.parse(raw);
  const reviewing = input.action === "APPROVE_CANCEL" || input.action === "REJECT_CANCEL";
  if (reviewing) await requireLeaveApprover(actor);
  const target = await prisma.leaveRequest.findUnique({ where: { id: input.requestId }, select: { userId: true } });
  if (!target) throw new ConflictError("Không tìm thấy đơn nghỉ phép.");
  if (!reviewing && target.userId !== actor.userId) throw new ForbiddenError("Bạn chỉ được rút hoặc yêu cầu hủy đơn của mình.");
  const cancelledDirectly = await withNotificationTransaction(async (tx, enqueue) => {
    await lockLeaveOwner(tx, target.userId); await ensureLeaveHistory(tx, target.userId);
    const existing = await tx.leaveRequest.findUniqueOrThrow({ where: { id: input.requestId } });
    if (reviewing) await assertLeaveReviewer(actor, existing.userId, existing.assignedApproverId, existing.approvalMode, existing.escalatedApproverId);
    const requestCancellation = input.action === "REQUEST_CANCEL";
    const cancelDirectly = requestCancellation && await canRecordCeoLeaveDirectly(actor, tx);
    const completingCancellation = cancelDirectly && existing.status === "CANCEL_REQUESTED";
    const expected = input.action === "WITHDRAW" ? "PENDING" : input.action === "REQUEST_CANCEL" ? "APPROVED" : "CANCEL_REQUESTED";
    if (existing.status !== expected && !completingCancellation) throw new ConflictError("Trạng thái đơn đã thay đổi. Vui lòng tải lại trước khi thao tác.");
    const reviewer = requestCancellation && !cancelDirectly
      ? (existing.timeOffOfficerId && (existing.approvalMode === "TIME_OFF_OFFICER" || existing.approvalMode === "BOTH")
        ? await resolveTimeOffOfficer(existing.timeOffOfficerId, existing.userId)
        : await resolveLeaveReviewer(existing.userId)) : null;
    const now = new Date();
    const cancellationReason = completingCancellation ? existing.cancellationReason || input.reason : input.reason;
    const cancelled = cancelDirectly || input.action === "APPROVE_CANCEL";
    const status = cancelled ? "CANCELLED" : requestCancellation ? "CANCEL_REQUESTED" : input.action === "WITHDRAW" ? "WITHDRAWN" : "APPROVED";
    await tx.leaveRequest.update({ where: { id: existing.id }, data: {
      status,
      ...(input.action === "WITHDRAW" ? { cancellationReason: input.reason, cancelledAt: now, cancelledById: actor.userId } : {}),
      ...(requestCancellation ? { cancellationReason, cancellationRequestedAt: completingCancellation ? existing.cancellationRequestedAt ?? now : now,
        cancellationRejectReason: null, assignedApproverId: reviewer?.id ?? null, escalatedApproverId: null, escalatedAt: null } : {}),
      ...(cancelled ? { cancelledAt: now, cancelledById: actor.userId } : {}),
      ...(input.action === "REJECT_CANCEL" ? { cancellationRejectReason: input.reason } : {}),
    } });
    await syncLegacyLeaveUsed(tx, existing.userId);
    if (cancelled) await reconcileLeaveAttendance(tx, existing.userId, existing.startDate, existing.endDate);
    await tx.auditLog.create({ data: { userId: actor.userId, action: cancelDirectly ? "leave.request.cancelled" : `leave.request.${input.action.toLowerCase()}`,
      entityType: "LeaveRequest", entityId: existing.id, detail: JSON.stringify({ previousStatus: existing.status, status, reason: cancellationReason,
        assignedApproverId: reviewer?.id, ...(cancelDirectly ? { automaticCancellationReason: "CEO_WITHOUT_SUPERVISOR", previousApproverId: existing.assignedApproverId } : {}) }) } });
    const recipient = cancelDirectly ? null : reviewer?.id ?? (reviewing ? existing.userId : existing.assignedApproverId);
    if (recipient) await enqueue({ data: { userId: recipient,
      pushPending: pushConfiguration().enabled,
      title: `${actor.name} ${input.action === "WITHDRAW" ? "đã rút đơn nghỉ phép" : input.action === "REQUEST_CANCEL" ? "yêu cầu hủy đơn nghỉ phép" : input.action === "APPROVE_CANCEL" ? "đã chấp thuận hủy đơn và hoàn phép" : "đã từ chối yêu cầu hủy đơn"}`,
      body: `${leaveNotificationSummary({ ...existing, label: existing.policyLabel ?? getDefaultLeaveType(existing.leaveTypeCode ?? existing.leaveType).label })}${input.reason ? `. Lý do: ${input.reason}` : ""}`,
      link: reviewing ? "/hr/nghi-phep" : "/hr/nghi-phep/phe-duyet", type: "LEAVE_REQUEST", entityType: "LeaveRequest", entityId: existing.id,
      dedupeKey: `leave-change:${existing.id}:${input.action}:${input.action === "REQUEST_CANCEL" ? now.getTime() : existing.cancellationRequestedAt?.getTime() ?? now.getTime()}`,
    } });
    return cancelDirectly;
  }, { timeout: 20000 });
  return { success: true as const, message: cancelledDirectly || input.action === "APPROVE_CANCEL" ? "Đã hủy đơn, hoàn phép và đối chiếu lại chấm công."
    : input.action === "WITHDRAW" ? "Đã rút đơn và giải phóng phép giữ chỗ."
    : input.action === "REQUEST_CANCEL" ? "Đã gửi yêu cầu hủy. Công và quỹ phép được giữ đến khi có kết quả." : "Đã từ chối yêu cầu hủy; đơn nghỉ vẫn có hiệu lực." };
}

export type LeavePagination = { page: number; limit: number; search?: string; departmentId?: string; year?: number };

export async function getLeaveContext(actorInput: Actor | null, includeCeoCancellation = false) {
  const actor = await requireActiveLeaveActor(actorInput);
  const [rows, canApprove, ceoWithoutSupervisor] = await Promise.all([
    prisma.leaveTypeSetting.findMany({ orderBy: [{ displayOrder: "asc" }, { label: "asc" }] }),
    actor.roles.includes("CEO") ? Promise.resolve(true) : hasEffectivePermission(actor.userId, "hr.leave.approve", actor.role),
    canRecordCeoLeaveDirectly(actor, prisma),
  ]);
  const scope = canApprove ? await getApprovalUserIds(actor) : [];
  const approvalGroups = canApprove ? await prisma.leaveRequest.groupBy({ by: ["status"], where: {
    ...approvalScope(actor, scope),
  }, _count: { _all: true } }) : [];
  const approvalCounts = toStatusCounts(approvalGroups);
  // The directory is only a filter catalog; the approval scope remains enforced.
  const departments = canApprove ? await prisma.department.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }) : [];
  const [draftCount, yearly] = await Promise.all([
    prisma.leaveDraft.count({ where: { userId: actor.userId, submittedRequestId: null } }),
    getAnnualBalances(actor.userId),
  ]);
  let reviewer: { id: string; name: string } | null = null;
  if (!ceoWithoutSupervisor) {
    try { reviewer = await resolveLeaveReviewer(actor.userId); } catch (error) { if (!(error instanceof ValidationError)) throw error; }
  }
  const leaveTypes = (rows.length ? rows : DEFAULT_LEAVE_TYPES).filter(item => item.isActive).map(row => ({
    ...row, approvalMode: ceoWithoutSupervisor ? "NO_VALIDATION" as const : effectiveLeaveApprovalMode(row, actor.userId),
  }));
  const officerIds = new Set(leaveTypes.flatMap(type => type.approvalMode === "TIME_OFF_OFFICER" && type.timeOffOfficerId ? [type.timeOffOfficerId] : []));
  const officers = new Map(await Promise.all([...officerIds].map(async id => {
    try { return [id, await resolveTimeOffOfficer(id, actor.userId)] as const; }
    catch (error) { if (!(error instanceof ValidationError)) throw error; return [id, null] as const; }
  })));
  return { canApprove, approvalPending: approvalCounts.pending + approvalCounts.cancel_requested, approvalCounts, departments, draftCount,
    pendingDays: yearly.balance.pendingDays, typeBalances: yearly.typeBalances, reviewer,
    ...(includeCeoCancellation ? { canCancelOwnLeaveDirectly: ceoWithoutSupervisor } : {}),
    leaveTypes: leaveTypes.map(type => {
      const officer = type.approvalMode === "TIME_OFF_OFFICER" && type.timeOffOfficerId ? officers.get(type.timeOffOfficerId) : null;
      return { ...type, requiresApproval: type.approvalMode !== "NO_VALIDATION", timeOffOfficerId: officer?.id ?? null, timeOffOfficerName: officer?.name ?? null };
    }) };

}

export async function calculateLeaveDays(startDate: string, endDate: string, period: LeaveDayPeriod = "FULL_DAY", client: Prisma.TransactionClient | typeof prisma = prisma) {
  z.string().date().parse(startDate); z.string().date().parse(endDate);
  if (endDate < startDate) throw new ValidationError("Ngày kết thúc không được nhỏ hơn ngày bắt đầu.");
  if (period !== "FULL_DAY" && startDate !== endDate) throw new ValidationError("Nghỉ nửa ngày chỉ áp dụng trong một ngày. Khoảng nghỉ nhiều ngày cần chọn Cả ngày.");
  if (Date.parse(endDate) - Date.parse(startDate) >= 370 * 86_400_000) throw new ValidationError("Mỗi đơn được chọn tối đa 370 ngày.");
  const dates = await getDatabaseWorkingDates(startDate, endDate, client);
  if (!dates.length) throw new ValidationError("Khoảng thời gian đã chọn không có ngày làm việc theo lịch doanh nghiệp.");
  return period === "FULL_DAY" ? dates.length : 0.5;
}

async function assertLeaveSubmissionTime(workingDates: string[], period: LeaveDayPeriod, client: Prisma.TransactionClient | typeof prisma) {
  const lastWorkingDate = workingDates.at(-1);
  if (!lastWorkingDate) throw new ValidationError("Khoảng thời gian đã chọn không có ngày làm việc theo lịch doanh nghiệp.");
  const setting = await client.timekeepingSetting.findFirst({
    where: { isActive: true, effectiveDate: { lte: new Date(`${lastWorkingDate}T23:59:59.999Z`) } },
    select: { standardCheckOut: true, lunchBreakStart: true },
    orderBy: { effectiveDate: "desc" },
  });
  const shiftEnd = setting?.standardCheckOut ?? DEFAULT_ATTENDANCE_WORK_SCHEDULE.standardCheckOut;
  const morningEnd = setting?.lunchBreakStart ?? DEFAULT_ATTENDANCE_WORK_SCHEDULE.lunchBreakStart;
  // Half-day boundaries follow the same lunch/shift configuration as attendance.
  // A retained lunch time outside a shorter shift cannot extend that shift.
  const cutoffTime = period === "MORNING" && morningEnd < shiftEnd ? morningEnd : shiftEnd;
  const cutoff = new Date(`${lastWorkingDate}T${cutoffTime}:00+07:00`);
  if (!Number.isFinite(cutoff.getTime())) throw new ValidationError("Cấu hình giờ kết thúc ca chưa hợp lệ. Vui lòng liên hệ nhân sự.");
  if (Date.now() >= cutoff.getTime()) {
    const selectedPeriod = period === "MORNING" ? "Buổi sáng" : period === "AFTERNOON" ? "Buổi chiều" : "Ngày làm việc";
    const displayDate = lastWorkingDate.split("-").reverse().join("/");
    throw new ValidationError(`${selectedPeriod} ngày ${displayDate} đã kết thúc lúc ${cutoffTime}. Không thể nộp đơn mới cho thời gian nghỉ đã kết thúc.`);
  }
}

export async function previewLeaveRequestDays(startDate: string, endDate: string, period: LeaveDayPeriod = "FULL_DAY") {
  const days = await calculateLeaveDays(startDate, endDate, period);
  await assertLeaveSubmissionTime(await getDatabaseWorkingDates(startDate, endDate), period, prisma);
  return days;
}

export const PreviewLeaveRequestSchema = z.object({
  startDate: z.string().date(), endDate: z.string().date(),
  period: z.enum(["FULL_DAY", "MORNING", "AFTERNOON"]).default("FULL_DAY"),
  leaveType: LeaveTypeSchema.optional(),
}).strict();
export type PreviewLeaveRequestInput = z.input<typeof PreviewLeaveRequestSchema>;

export async function previewMyLeaveRequest(actorInput: Actor | null, rawInput: PreviewLeaveRequestInput) {
  const actor = await requireActiveLeaveActor(actorInput);
  const input = PreviewLeaveRequestSchema.parse(rawInput);
  const totalDays = await previewLeaveRequestDays(input.startDate, input.endDate, input.period);
  let submissionError: string | null = null;
  if (input.leaveType) {
    const policy = await prisma.leaveTypeSetting.findUnique({ where: { code: input.leaveType } })
      ?? DEFAULT_LEAVE_TYPES.find(item => item.code === input.leaveType);
    if (!policy) throw new ValidationError("Loại ngày nghỉ không tồn tại trong danh mục.");
    if (!policy.isActive) throw new ValidationError("Loại ngày nghỉ này hiện đã ngừng sử dụng.");
    if (policy.deductAnnualLeave) {
      try {
        await planAllocatedLeave(prisma, actor.userId, input.leaveType,
          await getDatabaseWorkingDates(input.startDate, input.endDate), totalDays);
      } catch (error) {
        if (!(error instanceof ValidationError)) throw error;
        submissionError = error.userMessage.replace(input.leaveType, policy.label);
      }
    }
  }
  return { totalDays, submissionError };
}
