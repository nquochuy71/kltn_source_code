import { withNotificationTransaction } from "@/modules/notifications/service";
import { createHash } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/db";
import type { Actor } from "@/lib/actor";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { hasEffectivePermission } from "@/lib/rbac";
import { vietnamDateTime } from "@/modules/timekeeping/attendance-service";
import { DEFAULT_LEAVE_TYPES, getDefaultLeaveType } from "./leave-type-defaults";
import { lockLeaveOwner, syncLegacyLeaveUsed } from "./leave-balances";
import { allocationInclude, liveLeaveStatuses, reconcileAllocatedLeave } from "./leave-allocation-ledger";
import { roundLeave } from "./leave-numbers";
import { pushConfiguration } from "@/modules/notifications/push-devices";

export const AllocationInputSchema = z.object({
  allocationId: z.string().min(1).optional(),
  revision: z.number().int().positive().optional(),
  requestId: z.string().min(8).max(100),
  userIds: z.array(z.string().min(1).max(191)).min(1).max(200),
  leaveTypeCode: z.string().regex(/^[A-Z0-9_]{2,50}$/),
  name: z.string().trim().min(2).max(150),
  type: z.literal("REGULAR").default("REGULAR"),
  days: z.number().finite().min(0).max(10000),
  startDate: z.string().date(),
  endDate: z.string().date().nullable(),
  // Accept a null field from older clients; plans can no longer be submitted.
  planId: z.null().optional(),
  note: z.string().trim().max(2000).default(""),
}).superRefine((value, ctx) => {
  if (value.endDate && value.endDate < value.startDate) ctx.addIssue({ code: "custom", path: ["endDate"], message: "Ngày hết hạn phải từ ngày bắt đầu trở đi." });
  if (value.startDate < "2000-01-01" || value.startDate > "2100-12-31") ctx.addIssue({ code: "custom", message: "Ngày bắt đầu nằm ngoài khoảng hỗ trợ 2000–2100." });
  if (value.days <= 0) ctx.addIssue({ code: "custom", path: ["days"], message: "Số ngày cấp phải lớn hơn 0." });
});
export type AllocationInput = z.input<typeof AllocationInputSchema>;

export const ApprovedAllocationUpdateSchema = z.object({
  id: z.string().min(1).max(191), revision: z.number().int().positive(),
  name: z.string().trim().min(2, "Mô tả cần ít nhất 2 ký tự.").max(150),
  days: z.number().finite().min(0.00001, "Số ngày cấp phải lớn hơn 0.").max(10000),
  startDate: z.string().date(), endDate: z.string().date().nullable(),
}).strict().superRefine((value, ctx) => {
  if (value.endDate && value.endDate < value.startDate) ctx.addIssue({ code: "custom", path: ["endDate"], message: "Ngày hết hạn phải từ ngày bắt đầu trở đi." });
  if (value.startDate < "2000-01-01" || value.startDate > "2100-12-31") ctx.addIssue({ code: "custom", path: ["startDate"], message: "Ngày bắt đầu nằm ngoài khoảng hỗ trợ 2000–2100." });
});
export type ApprovedAllocationUpdate = z.input<typeof ApprovedAllocationUpdateSchema>;

export async function allocationAccess(actor: Actor) {
  const user = await prisma.user.findFirst({ where: { id: actor.userId, active: true, deletedAt: null }, select: { id: true } });
  if (!user) throw new ForbiddenError("Tài khoản không còn hoạt động.");
  const [configure, allocate, approve] = await Promise.all([
    hasEffectivePermission(actor.userId, "hr.configure", actor.role),
    hasEffectivePermission(actor.userId, "hr.leave.allocate", actor.role),
    hasEffectivePermission(actor.userId, "hr.leave.approve", actor.role),
  ]);
  return { manage: configure || allocate, approve, selfApprove: configure };
}

export async function getAllocationContext(actor: Actor) {
  const access = await allocationAccess(actor);
  const [storedTypes, employees, departments] = await Promise.all([
    prisma.leaveTypeSetting.findMany({ orderBy: [{ displayOrder: "asc" }, { label: "asc" }] }),
    prisma.user.findMany({ where: { active: true, deletedAt: null, ...(access.manage ? { employeeProfile: { isNot: null } } : { id: actor.userId }) }, select: { id: true, name: true, department: { select: { name: true } } }, orderBy: { name: "asc" } }),
    access.manage ? prisma.department.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }) : Promise.resolve([]),
  ]);
  const types = (storedTypes.length ? storedTypes : DEFAULT_LEAVE_TYPES).filter(type => type.isActive && type.deductAnnualLeave);
  return { ...access, types: types.map(type => ({ code: type.code, label: type.label,
    employeeRequests: type.employeeAllocationRequests ?? false, approvalRequired: type.allocationApprovalRequired ?? true })),
    employees: employees.map(user => ({ id: user.id, name: user.name, department: user.department?.name ?? null })), departments };
}

export async function createLeaveAllocations(actor: Actor, raw: AllocationInput) {
  const access = await allocationAccess(actor);
  const input = AllocationInputSchema.parse(raw);
  const userIds = [...new Set(input.userIds)].sort();
  if (input.allocationId && (userIds.length !== 1 || !input.revision)) throw new ValidationError("Chỉ sửa từng khoản cấp phép và cần phiên bản hiện tại.");
  if (!access.manage && (userIds.length !== 1 || userIds[0] !== actor.userId)) throw new ForbiddenError("Bạn chỉ được đề nghị cấp phép cố định cho chính mình.");
  return prisma.$transaction(async tx => {
    for (const userId of userIds) await lockLeaveOwner(tx, userId);
    const storedType = await tx.leaveTypeSetting.findUnique({ where: { code: input.leaveTypeCode } });
    const type = storedType ?? getDefaultLeaveType(input.leaveTypeCode);
    if (!type.isActive || !type.deductAnnualLeave) throw new ValidationError("Loại ngày nghỉ này không yêu cầu cấp phép.");
    if (!access.manage && !type.employeeAllocationRequests) throw new ForbiddenError("Loại ngày nghỉ này không cho phép nhân viên đề nghị cấp thêm.");
    const active = await tx.user.count({ where: { id: { in: userIds }, active: true, deletedAt: null, employeeProfile: { isNot: null } } });
    if (active !== userIds.length) throw new ValidationError("Nhân viên đã ngừng hoạt động hoặc chưa có hồ sơ nhân sự.");
    const ids: string[] = [];
    for (const userId of userIds) {
      if (input.allocationId) {
        const previous = await tx.leaveAllocation.findUnique({ where: { id: input.allocationId } });
        if (!previous || previous.userId !== userId || previous.status !== "PENDING" || previous.type !== "REGULAR" || previous.revision !== input.revision) throw new ConflictError("Khoản cấp phép đã thay đổi hoặc không còn chờ duyệt.");
        if (!access.manage && previous.createdById !== actor.userId) throw new ForbiddenError("Bạn chỉ sửa được đề nghị của chính mình.");
        const approved = !(type.allocationApprovalRequired ?? true);
        await tx.leaveAllocation.update({ where: { id: previous.id }, data: {
          name: input.name, leaveTypeCode: input.leaveTypeCode, type: input.type, days: input.days,
          startDate: input.startDate, endDate: input.endDate, planId: null, note: input.note, revision: { increment: 1 },
          status: approved ? "APPROVED" : "PENDING", reviewedById: approved ? actor.userId : null, reviewedAt: approved ? new Date() : null,
        } });
        if (approved) await tx.leaveAllocationCredit.create({ data: { allocationId: previous.id, key: "regular", days: input.days, effectiveDate: input.startDate, expiresAt: input.endDate } });
        await tx.auditLog.create({ data: { userId: actor.userId, action: "leave.allocation.update", entityType: "LeaveAllocation", entityId: previous.id, detail: input.name } });
        ids.push(previous.id); continue;
      }
      const id = `allocation-${createHash("sha256").update(JSON.stringify([actor.userId, input.requestId, userId])).digest("hex")}`;
      const previous = await tx.leaveAllocation.findUnique({ where: { id } });
      if (previous) {
        if (previous.name !== input.name || previous.leaveTypeCode !== input.leaveTypeCode || previous.type !== input.type || previous.startDate !== input.startDate || previous.endDate !== input.endDate || previous.planId !== null || previous.days !== input.days) {
          throw new ConflictError("Lần gửi trước đã được lưu với nội dung khác. Hãy tải lại danh sách hoặc mở biểu mẫu tạo mới.");
        }
        ids.push(previous.id); continue;
      }
      const approved = !(type.allocationApprovalRequired ?? true);
      const allocation = await tx.leaveAllocation.create({ data: {
        id, userId, leaveTypeCode: input.leaveTypeCode, name: input.name, type: input.type,
        days: input.days, startDate: input.startDate, endDate: input.endDate,
        planId: null, note: input.note, createdById: actor.userId,
        status: approved ? "APPROVED" : "PENDING", reviewedById: approved ? actor.userId : null, reviewedAt: approved ? new Date() : null,
      } });
      if (approved) await tx.leaveAllocationCredit.create({ data: { allocationId: id, key: "regular", days: input.days, effectiveDate: input.startDate, expiresAt: input.endDate } });
      await tx.auditLog.create({ data: { userId: actor.userId, action: "leave.allocation.create", entityType: "LeaveAllocation", entityId: id, detail: JSON.stringify({ employee: userId, type: input.type, days: input.days, status: allocation.status }) } });
      ids.push(id);
    }
    return { ids };
  }, { timeout: 30000 });
}

export async function decideLeaveAllocation(actor: Actor, raw: unknown) {
  const input = z.object({ id: z.string().min(1), revision: z.number().int().positive(), status: z.enum(["APPROVED", "REFUSED"]), reason: z.string().trim().max(2000).optional() }).parse(raw);
  if (input.status === "REFUSED" && (input.reason?.length ?? 0) < 3) throw new ValidationError("Nhập lý do từ chối ít nhất 3 ký tự.");
  const access = await allocationAccess(actor);
  const operator = await prisma.user.findUniqueOrThrow({ where: { id: actor.userId }, select: { name: true } });
  const target = await prisma.leaveAllocation.findUnique({ where: { id: input.id }, select: { userId: true } });
  if (!target) throw new NotFoundError("Không tìm thấy khoản cấp phép.");
  return withNotificationTransaction(async (tx, enqueue) => {
    await lockLeaveOwner(tx, target.userId);
    const row = await tx.leaveAllocation.findUniqueOrThrow({ where: { id: input.id } });
    if (row.userId === actor.userId && !access.selfApprove) throw new ForbiddenError("Khoản cấp phép của chính bạn cần quản trị nghỉ phép xử lý; bạn không được tự duyệt hoặc thu hồi.");
    if (!access.manage) throw new ForbiddenError("Bạn không có quyền quản lý cấp phép.");
    if (row.revision !== input.revision || (input.status === "APPROVED" ? row.status !== "PENDING" : row.status === "REFUSED")) throw new ConflictError("Khoản cấp phép đã thay đổi. Vui lòng tải lại.");
    if (input.status === "APPROVED" && row.type !== "REGULAR") throw new ValidationError("Chỉ hỗ trợ cấp phép cố định theo từng loại ngày nghỉ.");
    if (input.status === "REFUSED") {
      const used = await tx.leaveAllocationDebit.count({ where: { credit: { allocationId: row.id }, request: { status: { in: [...liveLeaveStatuses] } } } });
      if (used || row.legacyOpeningUsed > 0) throw new ConflictError("Khoản cấp đã được sử dụng hoặc đang giữ cho đơn nghỉ; không thể thu hồi.");
    }
    await tx.leaveAllocation.update({ where: { id: row.id }, data: { status: input.status, reviewedById: actor.userId, reviewedAt: new Date(), refusalReason: input.reason ?? null, revision: { increment: 1 } } });
    if (input.status === "APPROVED") {
      await tx.leaveAllocationCredit.upsert({ where: { allocationId_key: { allocationId: row.id, key: "regular" } }, update: {}, create: { allocationId: row.id, key: "regular", days: row.days, effectiveDate: row.startDate, expiresAt: row.endDate } });
    }
    await tx.auditLog.create({ data: { userId: actor.userId, action: `leave.allocation.${input.status.toLowerCase()}`, entityType: "LeaveAllocation", entityId: row.id, detail: input.reason ?? row.name } });
    await enqueue({ data: { userId: row.userId, title: `${operator.name} đã ${input.status === "APPROVED" ? "duyệt" : "từ chối/thu hồi"} khoản cấp phép của bạn`, body: row.name, type: "LEAVE_ALLOCATION", entityType: "LeaveAllocation", entityId: row.id, link: "/nghi-phep/cap-phep", pushPending: pushConfiguration().enabled } });
  }, { timeout: 30000 });
}

export async function listLeaveAllocations(actor: Actor, raw: unknown) {
  const input = z.object({ mine: z.boolean().default(false), page: z.number().int().min(1).default(1), status: z.enum(["ALL", "PENDING", "APPROVED", "REFUSED"]).default("ALL"), q: z.string().trim().max(100).default(""), departmentId: z.string().min(1).max(191).optional() }).parse(raw);
  const access = await allocationAccess(actor);
  const where = {
    ...(input.mine ? { userId: actor.userId } : access.manage ? {} : { userId: actor.userId }),
    ...(input.status === "ALL" ? {} : { status: input.status }),
    ...(input.departmentId ? { user: { departmentId: input.departmentId } } : {}),
    ...(input.q ? { AND: [{ OR: [{ name: { contains: input.q, mode: "insensitive" as const } }, { user: { name: { contains: input.q, mode: "insensitive" as const } } }] }] } : {}),
  };
  const [total, rows, types] = await Promise.all([
    prisma.leaveAllocation.count({ where }),
    prisma.leaveAllocation.findMany({ where, include: { ...allocationInclude, user: { select: { name: true, department: { select: { name: true } } } } }, skip: (input.page - 1) * 30, take: 30, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
    prisma.leaveTypeSetting.findMany(),
  ]);
  const labels = new Map([...DEFAULT_LEAVE_TYPES, ...types].map(type => [type.code, type.label]));
  // Existing credits remain readable for history. This never generates credits
  // or offers actions for former allocation methods.
  const today = vietnamDateTime().date;
  return { items: rows.map(row => ({ id: row.id, userId: row.userId, name: row.name, userName: row.user.name, department: row.user.department?.name ?? null,
    leaveTypeCode: row.leaveTypeCode, leaveTypeLabel: labels.get(row.leaveTypeCode) ?? row.leaveTypeCode, type: row.type, status: row.status,
    days: row.type === "REGULAR" ? row.days : roundLeave(row.credits.filter(credit => credit.effectiveDate <= today && (!credit.expiresAt || credit.expiresAt >= today)).reduce((sum, credit) => sum + credit.days, 0)),
    startDate: row.startDate, endDate: row.endDate, note: row.note, refusalReason: row.refusalReason,
    canEdit: row.type === "REGULAR" && row.status === "PENDING" && (access.manage || row.createdById === actor.userId),
    revision: row.revision, legacy: Boolean(row.legacyBalanceId) || row.type !== "REGULAR", canReview: row.type === "REGULAR" && (row.userId !== actor.userId || access.selfApprove) && access.manage,
  })), pagination: { page: input.page, totalItems: total, totalPages: Math.ceil(total / 30) }, access };
}

export async function getLeaveAllocationDetail(actor: Actor, rawId: string) {
  const access = await allocationAccess(actor);
  const id = z.string().min(1).max(191).parse(rawId);
  const row = await prisma.leaveAllocation.findFirst({
    where: { id, ...(access.manage ? {} : { userId: actor.userId }) },
    include: { ...allocationInclude,
      user: { select: { name: true, employeeProfile: { select: { code: true } }, department: { select: { name: true } } } },
      createdBy: { select: { name: true } }, reviewedBy: { select: { name: true } },
    },
  });
  if (!row) throw new NotFoundError("Không tìm thấy khoản cấp phép trong phạm vi của bạn.");
  const type = await prisma.leaveTypeSetting.findUnique({ where: { code: row.leaveTypeCode }, select: { label: true } });
  const today = vietnamDateTime().date;
  return { id: row.id, userId: row.userId, userName: row.user.name, userCode: row.user.employeeProfile?.code ?? null,
    department: row.user.department?.name ?? null, name: row.name, leaveTypeCode: row.leaveTypeCode,
    leaveTypeLabel: type?.label ?? getDefaultLeaveType(row.leaveTypeCode).label, status: row.status,
    days: row.type === "REGULAR" ? row.days : roundLeave(row.credits.filter(credit => credit.effectiveDate <= today && (!credit.expiresAt || credit.expiresAt >= today)).reduce((sum, credit) => sum + credit.days, 0)),
    startDate: row.startDate, endDate: row.endDate, note: row.note, refusalReason: row.refusalReason,
    legacy: Boolean(row.legacyBalanceId) || row.type !== "REGULAR", revision: row.revision,
    createdByName: row.createdBy.name, createdAt: row.createdAt.toISOString(),
    reviewedByName: row.reviewedBy?.name ?? null, reviewedAt: row.reviewedAt?.toISOString() ?? null,
    canEdit: row.type === "REGULAR" && row.status === "PENDING" && (access.manage || row.createdById === actor.userId),
    canEditDetails: row.type === "REGULAR" && row.status === "APPROVED" && access.manage,
    canReview: row.type === "REGULAR" && row.status !== "REFUSED" && access.manage && (row.userId !== actor.userId || access.selfApprove),
  };
}

export async function updateLeaveAllocationDetails(actor: Actor, raw: unknown) {
  const input = ApprovedAllocationUpdateSchema.parse(raw);
  if (!(await allocationAccess(actor)).manage) throw new ForbiddenError("Bạn không có quyền quản lý cấp phép.");
  const target = await prisma.leaveAllocation.findUnique({ where: { id: input.id }, select: { userId: true } });
  if (!target) throw new NotFoundError("Không tìm thấy khoản cấp phép.");
  await prisma.$transaction(async tx => {
    await lockLeaveOwner(tx, target.userId);
    if (!(await allocationAccess(actor)).manage) throw new ForbiddenError("Bạn không còn quyền quản lý cấp phép.");
    const row = await tx.leaveAllocation.findUniqueOrThrow({ where: { id: input.id }, include: { credits: true } });
    if (row.revision !== input.revision || row.status !== "APPROVED" || row.type !== "REGULAR") throw new ConflictError("Khoản cấp phép đã thay đổi. Vui lòng tải lại chi tiết trước khi sửa.");
    const next = { name: input.name, days: roundLeave(input.days), startDate: input.startDate, endDate: input.endDate };
    const financialChange = next.days !== row.days || next.startDate !== row.startDate || next.endDate !== row.endDate;
    if (next.days < row.legacyOpeningUsed) throw new ConflictError("Không thể giảm số ngày cấp xuống dưới phần phép đã sử dụng từ dữ liệu cũ.");
    if (row.legacyOpeningUsed > 0 && next.startDate.slice(0, 4) !== row.startDate.slice(0, 4)) throw new ConflictError("Khoản cấp có số phép đã dùng từ dữ liệu cũ; không thể chuyển phần sử dụng này sang năm khác.");
    await tx.leaveAllocation.update({ where: { id: row.id }, data: { ...next, revision: { increment: 1 } } });
    let reconciliation: { checkedRequests: number; reassignedEntries: number } | undefined;
    if (financialChange) {
      const credit = row.credits[0];
      if (row.credits.length !== 1 || credit?.key !== "regular") throw new ConflictError("Dữ liệu khoản cấp cố định chưa có một bút toán cấp hợp lệ. Vui lòng đối chiếu trước khi sửa số ngày hoặc thời hạn.");
      await tx.leaveAllocationCredit.update({ where: { id: credit.id }, data: { days: next.days, effectiveDate: next.startDate, expiresAt: next.endDate } });
      reconciliation = await reconcileAllocatedLeave(tx, row.userId, row.leaveTypeCode);
      if (row.leaveTypeCode === "ANNUAL") await syncLegacyLeaveUsed(tx, row.userId);
    }
    await tx.auditLog.create({ data: { userId: actor.userId, action: "leave.allocation.details.update", entityType: "LeaveAllocation", entityId: row.id,
      detail: JSON.stringify({ previous: { name: row.name, days: row.days, startDate: row.startDate, endDate: row.endDate }, next, reconciliation }) } });
  }, { timeout: 30000 });
}
