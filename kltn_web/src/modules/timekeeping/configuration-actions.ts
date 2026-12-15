"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { requireActor } from "@/lib/actor";
import { homNayIso } from "@/lib/date-vn";
import { prisma } from "@/lib/db";
import { AppError, ConflictError, ForbiddenError, NotFoundError, toUserMessage, ValidationError } from "@/lib/errors";
import { hasEffectivePermission } from "@/lib/rbac";
import { DEFAULT_LEAVE_TYPES, effectiveLeaveApprovalMode, LEAVE_APPROVAL_MODES, type LeaveTypeDefinition } from "@/modules/hr/leave-type-defaults";
import { freezeLegacyLeaveHistory } from "@/modules/hr/leave-balances";
import { hasLeaveApprovalPermission, resolveTimeOffOfficer } from "@/modules/hr/leave-routing";
import { hoursToMinutes, MAX_DURATION_MINUTES, MIN_DURATION_MINUTES } from "@/lib/duration";

const YearSchema = z.number().int().min(2020).max(2100);
const CalendarExceptionSchema = z.object({
  id: z.string().min(1).optional(),
  date: z.string().date("Ngày áp dụng không hợp lệ."),
  endDate: z.string().date("Ngày kết thúc không hợp lệ."),
  name: z.string().trim().min(2, "Tên ngày nghỉ/làm bù cần ít nhất 2 ký tự.").max(150),
  type: z.enum(["HOLIDAY", "COMPANY_OFF", "WORKING_DAY"]),
  isPaid: z.boolean(),
  workCredit: z.union([z.literal(0), z.literal(0.5), z.literal(1)]).optional(),
  note: z.string().trim().max(1000).optional(),
}).refine((input) => input.endDate >= input.date, { path: ["endDate"], message: "Ngày kết thúc phải từ ngày bắt đầu trở đi." })
  .refine((input) => input.type !== "WORKING_DAY" || !input.workCredit, { path: ["workCredit"], message: "Ngày làm bù tính công theo chấm công, không cấp công nghỉ." });
const LeaveTypeCodeSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,50}$/, "Mã loại ngày nghỉ chỉ gồm chữ in hoa, số và dấu gạch dưới.");
const LeaveTypeSettingSchema = z.object({
  code: LeaveTypeCodeSchema,
  label: z.string().trim().min(2, "Tên loại ngày nghỉ cần ít nhất 2 ký tự.").max(100),
  description: z.string().trim().max(1000).optional(),
  deductAnnualLeave: z.boolean(),
  allocationApprovalRequired: z.boolean().default(true),
  employeeAllocationRequests: z.boolean().default(false),
  workCredit: z.number().min(0).max(1),
  approvalMode: z.enum(Object.keys(LEAVE_APPROVAL_MODES) as (keyof typeof LEAVE_APPROVAL_MODES)[]),
  escalationAfterHours: z.number().finite()
    .min(MIN_DURATION_MINUTES / 60, "Thời gian chờ phải từ 1 phút.")
    .max(MAX_DURATION_MINUTES / 60, "Thời gian chờ tối đa 99 giờ 59 phút.")
    .refine(hours => Math.abs(hours * 60 - hoursToMinutes(hours)) < 1e-7, "Thời gian chờ phải là số phút nguyên.")
    .default(2),
  timeOffOfficerId: z.string().trim().min(1).max(191).nullish(),
  isActive: z.boolean(),
  displayOrder: z.number().int().min(0).max(9999),
}).refine(input => input.approvalMode !== "TIME_OFF_OFFICER" || Boolean(input.timeOffOfficerId), {
  path: ["timeOffOfficerId"], message: "Vui lòng chọn người duyệt cho loại ngày nghỉ này.",
});

export type SaveCalendarExceptionInput = z.infer<typeof CalendarExceptionSchema>;
export type SaveLeaveTypeInput = z.input<typeof LeaveTypeSettingSchema>;
const LeaveTypeMutationSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("CREATE") }).strict(),
  z.object({ mode: z.literal("UPDATE"), code: LeaveTypeCodeSchema, version: z.string().datetime().nullable() }).strict(),
]);
export type LeaveTypeMutation = z.input<typeof LeaveTypeMutationSchema>;

async function requireActiveActor() {
  const actor = await requireActor();
  const activeUser = await prisma.user.findFirst({
    where: { id: actor.userId, active: true, deletedAt: null },
    select: { id: true },
  });
  if (!activeUser) throw new ForbiddenError("Tài khoản không còn hoạt động.");
  return actor;
}

async function requireConfigurator() {
  const actor = await requireActiveActor();
  const allowed = actor.roles.includes("CEO") || await hasEffectivePermission(actor.userId, "hr.configure", actor.role);
  if (!allowed) throw new ForbiddenError("Bạn không có quyền cấu hình lịch làm việc.");
  return actor;
}

function serializeError(error: unknown, fallback: string) {
  if (error instanceof z.ZodError) return error.issues[0]?.message ?? fallback;
  if (error instanceof AppError) return error.userMessage;
  return toUserMessage(error) || fallback;
}

function assertCalendarDateEditable(date: string) {
  if (date < homNayIso()) {
    throw new ValidationError("Không thể thêm, sửa hoặc xóa ngày trong quá khứ vì ảnh hưởng đến lịch sử chấm công.");
  }
}

async function getEditableCalendarException(db: Pick<Prisma.TransactionClient, "workCalendarException">, id: string) {
  const existing = await db.workCalendarException.findUnique({
    where: { id },
    select: { id: true, date: true, name: true },
  });
  if (!existing) throw new NotFoundError("Không tìm thấy ngày ngoại lệ.");
  // Lock the whole range once any date has passed, even if its end is still in the future.
  assertCalendarDateEditable(existing.date);
  return existing;
}

export async function getWorkCalendarConfigurationAction(year: number) {
  try {
    await requireConfigurator();
    const parsedYear = YearSchema.safeParse(year);
    if (!parsedYear.success) throw new ValidationError("Năm lịch làm việc không hợp lệ.");
    const exceptions = await prisma.workCalendarException.findMany({
      where: {
        date: { lte: `${parsedYear.data}-12-31` },
        OR: [
          { endDate: { gte: `${parsedYear.data}-01-01` } },
          { endDate: null, date: { gte: `${parsedYear.data}-01-01` } },
        ],
      },
      orderBy: { date: "asc" },
    });
    return { success: true as const, data: exceptions, today: homNayIso() };
  } catch (error) {
    return { success: false as const, error: serializeError(error, "Không thể tải lịch làm việc.") };
  }
}

export async function saveWorkCalendarExceptionAction(rawInput: SaveCalendarExceptionInput) {
  try {
    const actor = await requireConfigurator();
    const parsed = CalendarExceptionSchema.safeParse(rawInput);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message);
    const input = parsed.data;
    assertCalendarDateEditable(input.date);
    if (input.id) await getEditableCalendarException(prisma, input.id);
    // Freeze requests that predate policy snapshots before editing the catalog.
    await freezeLegacyLeaveHistory();
    const saved = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'work-calendar-exceptions'})::bigint)`;
      // Recheck after waiting for the lock: the date or stored row may have changed.
      assertCalendarDateEditable(input.date);
      if (input.id) await getEditableCalendarException(tx, input.id);
      const overlapping = await tx.workCalendarException.findFirst({
        where: {
          date: { lte: input.endDate },
          OR: [{ endDate: { gte: input.date } }, { endDate: null, date: { gte: input.date } }],
          ...(input.id ? { id: { not: input.id } } : {}),
        },
        select: { name: true },
      });
      if (overlapping) throw new ValidationError(`Khoảng ngày này trùng với “${overlapping.name}”. Hãy sửa dòng hiện có hoặc chọn khoảng khác.`);
      const workCredit = input.type === "WORKING_DAY" ? 0 : input.workCredit ?? (input.isPaid ? 1 : 0);
      const data = { date: input.date, endDate: input.endDate, name: input.name, type: input.type, isPaid: workCredit > 0, workCredit, note: input.note || null };
      const exception = input.id
        ? await tx.workCalendarException.update({ where: { id: input.id }, data })
        : await tx.workCalendarException.create({ data: { ...data, createdById: actor.userId } });
      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          action: "timekeeping.calendar.upsert",
          entityType: "WorkCalendarException",
          entityId: exception.id,
          detail: `${input.date}–${input.endDate}: ${input.name} (${input.type}); ${workCredit} công/ngày`,
        },
      });
      return exception;
    });
    revalidatePath("/nghi-phep/lich-lam-viec");
    revalidatePath("/hr/bang-cong");
    revalidatePath("/hr/bang-cong-cua-toi");
    return { success: true as const, data: saved, message: "Đã lưu ngày ngoại lệ vào lịch làm việc." };
  } catch (error) {
    return { success: false as const, error: serializeError(error, "Không thể lưu ngày ngoại lệ.") };
  }
}

export async function deleteWorkCalendarExceptionAction(id: string) {
  try {
    const actor = await requireConfigurator();
    const parsedId = z.string().min(1).safeParse(id);
    if (!parsedId.success) throw new ValidationError("Không tìm thấy ngày cần xóa.");
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'work-calendar-exceptions'})::bigint)`;
      const existing = await getEditableCalendarException(tx, parsedId.data);
      await tx.workCalendarException.delete({ where: { id: existing.id } });
      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          action: "timekeeping.calendar.delete",
          entityType: "WorkCalendarException",
          entityId: existing.id,
          detail: `${existing.date}: ${existing.name}`,
        },
      });
    });
    revalidatePath("/nghi-phep/lich-lam-viec");
    revalidatePath("/hr/bang-cong");
    revalidatePath("/hr/bang-cong-cua-toi");
    return { success: true as const, message: "Đã xóa ngày ngoại lệ khỏi lịch làm việc." };
  } catch (error) {
    return { success: false as const, error: serializeError(error, "Không thể xóa ngày ngoại lệ.") };
  }
}

const leaveTypeOfficerInclude = { timeOffOfficer: { select: { name: true } } } satisfies Prisma.LeaveTypeSettingInclude;

function leaveTypeDefinition({ timeOffOfficer, ...row }: Prisma.LeaveTypeSettingGetPayload<{ include: typeof leaveTypeOfficerInclude }>): LeaveTypeDefinition {
  const approvalMode = effectiveLeaveApprovalMode(row);
  const fixed = approvalMode === "TIME_OFF_OFFICER";
  return { ...row, approvalMode, timeOffOfficerId: fixed ? row.timeOffOfficerId : null, timeOffOfficerName: fixed ? timeOffOfficer?.name ?? null : null };
}

export async function getLeaveTypeOfficerOptionsAction() {
  try {
    await requireConfigurator();
    const users = await prisma.user.findMany({ where: { active: true, deletedAt: null }, select: { id: true, name: true, role: true }, orderBy: { name: "asc" } });
    const eligible = await Promise.all(users.map(hasLeaveApprovalPermission));
    return { success: true as const, data: users.flatMap(({ id, name }, index) => eligible[index] ? [{ id, name }] : []) };
  } catch (error) {
    return { success: false as const, error: serializeError(error, "Không thể tải danh sách người duyệt."), code: error instanceof AppError ? error.code : "INTERNAL" };
  }
}

export async function getLeaveTypeSettingsAction(includeInactive = true) {
  try {
    if (includeInactive) await requireConfigurator();
    else await requireActiveActor();
    const rows = await prisma.leaveTypeSetting.findMany({
      include: leaveTypeOfficerInclude,
      orderBy: [{ displayOrder: "asc" }, { label: "asc" }],
    });
    const data = rows.length ? rows.map(leaveTypeDefinition) : DEFAULT_LEAVE_TYPES;
    return { success: true as const, data: data.filter(item => includeInactive || item.isActive) };
  } catch (error) {
    return { success: false as const, error: serializeError(error, "Không thể tải danh mục loại ngày nghỉ.") };
  }
}

export async function getLeaveTypeSettingDetailAction(rawCode: string) {
  try {
    await requireConfigurator();
    const code = LeaveTypeCodeSchema.parse(rawCode);
    const row = await prisma.leaveTypeSetting.findUnique({ where: { code }, include: leaveTypeOfficerInclude });
    const fallback = !row && await prisma.leaveTypeSetting.count() === 0 ? DEFAULT_LEAVE_TYPES.find(type => type.code === code) : undefined;
    if (!row && !fallback) throw new NotFoundError("Không tìm thấy loại ngày nghỉ.");
    const definition = row ? leaveTypeDefinition(row) : fallback!;
    return { success: true as const, data: { ...definition, version: row?.updatedAt.toISOString() ?? null } };
  } catch (error) {
    return { success: false as const, error: serializeError(error, "Không thể tải loại ngày nghỉ."), code: error instanceof AppError ? error.code : "INTERNAL" };
  }
}

export async function saveLeaveTypeSettingAction(rawInput: SaveLeaveTypeInput, rawMutation?: LeaveTypeMutation) {
  try {
    const actor = await requireConfigurator();
    const parsed = LeaveTypeSettingSchema.safeParse(rawInput);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message);
    const input = parsed.data;
    const mutation = LeaveTypeMutationSchema.optional().parse(rawMutation);
    if (mutation?.mode === "UPDATE" && mutation.code !== input.code) throw new ValidationError("Không được thay đổi mã loại ngày nghỉ đã tạo.");
    const timeOffOfficerId = input.approvalMode === "TIME_OFF_OFFICER" ? (await resolveTimeOffOfficer(input.timeOffOfficerId)).id : null;
    const saveData = { ...input, timeOffOfficerId, requiresApproval: input.approvalMode !== "NO_VALIDATION" };
    await freezeLegacyLeaveHistory();
    const saved = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'leave-type-settings'})::bigint)`;
      const existing = await tx.leaveTypeSetting.findUnique({ where: { code: input.code } });
      if (mutation?.mode === "CREATE" && (existing || DEFAULT_LEAVE_TYPES.some(type => type.code === input.code))) {
        throw new ValidationError("Mã loại ngày nghỉ đã tồn tại. Hãy mở loại hiện có để chỉnh sửa.");
      }
      if (mutation?.mode === "UPDATE") {
        if (!existing && (mutation.version !== null || !DEFAULT_LEAVE_TYPES.some(type => type.code === input.code) || await tx.leaveTypeSetting.count() !== 0)) {
          throw new NotFoundError("Không tìm thấy loại ngày nghỉ cần sửa. Vui lòng tải lại danh sách.");
        }
        if (existing && existing.updatedAt.toISOString() !== mutation.version) throw new ConflictError("Loại ngày nghỉ đã thay đổi. Vui lòng tải lại trước khi sửa tiếp.");
      }
      // Persist the catalog already visible to the user before its first edit.
      if (mutation && !existing && await tx.leaveTypeSetting.count() === 0) {
        await tx.leaveTypeSetting.createMany({ data: DEFAULT_LEAVE_TYPES.map(type => ({ code: type.code, label: type.label,
          description: type.description, deductAnnualLeave: type.deductAnnualLeave, workCredit: type.workCredit,
          requiresApproval: type.requiresApproval, approvalMode: type.approvalMode, escalationAfterHours: type.escalationAfterHours ?? 2,
          allocationApprovalRequired: type.allocationApprovalRequired ?? true, employeeAllocationRequests: type.employeeAllocationRequests ?? false,
          isActive: type.isActive, displayOrder: type.displayOrder, createdById: actor.userId })) });
      }
      const leaveType = await tx.leaveTypeSetting.upsert({
        where: { code: input.code },
        update: { ...saveData, description: input.description || null, updatedAt: new Date(Math.max(Date.now(), existing ? existing.updatedAt.getTime() + 1 : 0)) },
        create: { ...saveData, description: input.description || null, createdById: actor.userId },
      });
      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          action: "hr.leave-type.upsert",
          entityType: "LeaveTypeSetting",
          entityId: leaveType.code,
          detail: JSON.stringify({ code: leaveType.code, label: leaveType.label, approvalMode: leaveType.approvalMode,
            timeOffOfficerId: leaveType.timeOffOfficerId, previousTimeOffOfficerId: existing?.timeOffOfficerId ?? null,
            escalationAfterHours: leaveType.escalationAfterHours }),
        },
      });
      return leaveType;
    });
    revalidatePath("/nghi-phep/cau-hinh");
    revalidatePath(`/nghi-phep/cau-hinh/${encodeURIComponent(input.code)}`);
    revalidatePath("/nghi-phep/cap-phep");
    revalidatePath("/hr/nghi-phep");
    return { success: true as const, data: saved, message: "Đã lưu loại ngày nghỉ." };
  } catch (error) {
    return { success: false as const, error: serializeError(error, "Không thể lưu loại ngày nghỉ."), code: error instanceof AppError ? error.code : error instanceof z.ZodError ? "VALIDATION" : "INTERNAL" };
  }
}
