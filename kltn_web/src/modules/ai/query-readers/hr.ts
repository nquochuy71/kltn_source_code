import { LeaveStatus, LeaveType, type Prisma } from "@prisma/client";
import { z } from "zod";
import { getEmployeeScopeWhere } from "@/lib/access-scope";
import { homNayIso } from "@/lib/date-vn";
import { prisma } from "@/lib/db";
import { ValidationError } from "@/lib/errors";
import {
  DEFAULT_LEAVE_TYPES,
  getDefaultLeaveType,
} from "@/modules/hr/leave-type-defaults";
import { loadCalendarContext } from "@/modules/timekeeping/calendar-service";
import { collectAttendanceIssues } from "@/modules/timekeeping/attendance-adjustment";
import {
  resolveDailyAttendance,
  type DailyAttendanceStatus,
} from "@/modules/timekeeping/daily-attendance";
import { enumerateIsoDates, getMonthBounds, isIsoDate, resolveWorkDate } from "@/modules/timekeeping/work-calendar";
import { ATTENDANCE_EXPORT_ROW_LIMIT } from "../attendance-request-filters";
import type { AiAccessContext } from "../permissions";
import { normalizeAiText } from "../scope-policy";
import {
  AI_AGGREGATE_FIELDS,
  assertAggregateField,
  countAggregateResult,
  groupAggregateResult,
  optionalText,
  readBaseFields,
  queryPageArgs,
  scalarAggregateResult,
  type QueryPlanResult,
} from "./shared";

const ATTENDANCE_STATUSES = [
  "ON_TIME",
  "LATE",
  "NEEDS_REVIEW",
  "REJECTED",
  "WFH_APPROVED",
  "PAID_LEAVE",
  "OTHER_LEAVE",
  "DAY_OFF",
  "ABSENT",
  "NOT_CHECKED_IN",
  "NOT_DUE",
] as const satisfies readonly DailyAttendanceStatus[];

const optionalIsoDate = z.preprocess(
  (value) => value === null || value === "" ? undefined : value,
  z.string().refine(isIsoDate, "Ngày truy vấn không hợp lệ, cần dùng YYYY-MM-DD.").optional(),
);

function validateDateRange(
  value: { dateFrom?: string; dateTo?: string },
  context: z.RefinementCtx,
) {
  if (value.dateFrom && value.dateTo && value.dateFrom > value.dateTo) {
    context.addIssue({
      code: "custom",
      path: ["dateTo"],
      message: "Ngày kết thúc không được nhỏ hơn ngày bắt đầu.",
    });
  }
}

export const AttendanceReadQueryPlanSchema = z.object({
  ...readBaseFields,
  resource: z.literal("attendance"),
  date: optionalIsoDate,
  dateFrom: optionalIsoDate,
  dateTo: optionalIsoDate,
  period: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
  ),
  attendanceStatus: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.enum(ATTENDANCE_STATUSES).optional(),
  ),
  departmentId: optionalText,
  department: optionalText,
  workMode: z.enum(["OFFICE", "OUTSIDE_GEOFENCE", "WFH", "LEAVE", "NONE"]).optional(),
  employeeReferences: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.array(z.string().trim().min(1).max(200)).max(20).optional(),
  ),
  orderBy: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.enum(["employeeName", "checkInTime", "status", "date"]).default("employeeName"),
  ),
  limit: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.coerce.number().int().min(1).max(ATTENDANCE_EXPORT_ROW_LIMIT).default(25),
  ),
});

export const LeaveRequestReadQueryPlanSchema = z.object({
  ...readBaseFields,
  resource: z.literal("leave_request"),
  leaveStatus: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.nativeEnum(LeaveStatus).optional(),
  ),
  leaveType: optionalText,
  departmentId: optionalText,
  date: optionalIsoDate,
  dateFrom: optionalIsoDate,
  dateTo: optionalIsoDate,
  orderBy: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.enum(["startDate", "endDate", "daysCount", "createdAt"]).default("createdAt"),
  ),
}).superRefine(validateDateRange);

export const RemoteWorkRequestReadQueryPlanSchema = z.object({
  ...readBaseFields,
  resource: z.literal("remote_work_request"),
  leaveStatus: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.nativeEnum(LeaveStatus).optional(),
  ),
  departmentId: optionalText,
  date: optionalIsoDate,
  dateFrom: optionalIsoDate,
  dateTo: optionalIsoDate,
  orderBy: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.enum(["workDate", "createdAt"]).default("createdAt"),
  ),
}).superRefine(validateDateRange);

export type AttendanceReadQueryPlan = z.infer<typeof AttendanceReadQueryPlanSchema>;
export type LeaveRequestReadQueryPlan = z.infer<typeof LeaveRequestReadQueryPlanSchema>;
export type RemoteWorkRequestReadQueryPlan = z.infer<typeof RemoteWorkRequestReadQueryPlanSchema>;

function utcDayBounds(date: string) {
  return {
    start: new Date(`${date}T00:00:00.000Z`),
    end: new Date(`${date}T23:59:59.999Z`),
  };
}

function requestDateFilters(input: {
  date?: string;
  dateFrom?: string;
  dateTo?: string;
}): Prisma.LeaveRequestWhereInput[] {
  if (input.date) {
    const bounds = utcDayBounds(input.date);
    return [{ startDate: { lte: bounds.end }, endDate: { gte: bounds.start } }];
  }
  const filters: Prisma.LeaveRequestWhereInput[] = [];
  if (input.dateFrom) filters.push({ endDate: { gte: utcDayBounds(input.dateFrom).start } });
  if (input.dateTo) filters.push({ startDate: { lte: utcDayBounds(input.dateTo).end } });
  return filters;
}

function remoteDateFilters(input: {
  date?: string;
  dateFrom?: string;
  dateTo?: string;
}): Prisma.RemoteWorkRequestWhereInput[] {
  if (input.date) {
    const bounds = utcDayBounds(input.date);
    return [{ workDate: { gte: bounds.start, lte: bounds.end } }];
  }
  const filters: Prisma.RemoteWorkRequestWhereInput[] = [];
  if (input.dateFrom) filters.push({ workDate: { gte: utcDayBounds(input.dateFrom).start } });
  if (input.dateTo) filters.push({ workDate: { lte: utcDayBounds(input.dateTo).end } });
  return filters;
}

function groupRows(
  rows: Array<Record<string, unknown>>,
  field: string,
): Array<{ key: string | boolean | null; value: number }> {
  const counts = new Map<string | boolean | null, number>();
  for (const row of rows) {
    const rawKey = row[field];
    const key = typeof rawKey === "string" || typeof rawKey === "boolean" ? rawKey : null;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()].map(([key, value]) => ({ key, value }));
}

async function resolveAttendanceDepartment(reference: string, scope: Prisma.UserWhereInput) {
  const departments = await prisma.department.findMany({
    where: { users: { some: scope } },
    select: { id: true, name: true, code: true },
  });
  const key = normalizeAiText(reference);
  const exact = departments.filter(({ id, name, code }) => id === reference || normalizeAiText(name) === key || normalizeAiText(code) === key);
  const matches = exact.length ? exact : departments.filter(({ name, code }) =>
    [normalizeAiText(name).replace(/^(phong(?: ban)?|bo phan) /u, ""), normalizeAiText(code).replace(/^dept /u, "")].includes(key));
  if (!matches.length) throw new ValidationError(`Không tìm thấy phòng ban “${reference}” trong phạm vi chấm công bạn được xem.`);
  if (matches.length > 1) throw new ValidationError(`Có nhiều phòng ban khớp với “${reference}”. Hãy ghi rõ tên đầy đủ hoặc mã phòng ban.`);
  return matches[0].id;
}

export async function readAttendance(
  plan: AttendanceReadQueryPlan,
  access: AiAccessContext,
): Promise<QueryPlanResult> {
  const today = homNayIso();
  const month = plan.period ? getMonthBounds(plan.period) : null;
  const rangeRequested = Boolean(plan.dateFrom || plan.dateTo);
  if (rangeRequested && (!plan.dateFrom || !plan.dateTo)) {
    throw new ValidationError("Cần có cả ngày bắt đầu và ngày kết thúc để lọc chấm công theo khoảng thời gian.");
  }
  if ((plan.date && (month || rangeRequested)) || (month && rangeRequested)) {
    throw new ValidationError("Hãy chọn một ngày, một tháng hoặc một khoảng ngày cho báo cáo chấm công.");
  }
  const startDate = month?.startDate ?? plan.dateFrom ?? plan.date ?? today;
  const endDate = month?.endDate ?? plan.dateTo ?? startDate;
  if (endDate < startDate) throw new ValidationError("Ngày kết thúc không được nhỏ hơn ngày bắt đầu.");
  const dates = enumerateIsoDates(startDate, endDate, 93);
  if (dates.at(-1) !== endDate) throw new ValidationError("Hãy thu hẹp khoảng ngày chấm công xuống tối đa 93 ngày mỗi lần.");
  const dateFilter = startDate === endDate ? startDate : { gte: startDate, lte: endDate };
  const employeeScope = await getEmployeeScopeWhere(access);
  const userFilters: Prisma.UserWhereInput[] = [
    employeeScope,
    { active: true, deletedAt: null, employeeProfile: { isNot: null } },
  ];
  if (plan.departmentId) userFilters.push({ departmentId: plan.departmentId });
  if (plan.department) {
    const departmentId = await resolveAttendanceDepartment(plan.department, { AND: [...userFilters] });
    userFilters.push({ departmentId });
  }
  if (plan.employeeReferences?.length) {
    userFilters.push({
      OR: plan.employeeReferences.flatMap((reference) => [
        { id: reference },
        { name: { contains: reference, mode: "insensitive" as const } },
        { email: { contains: reference, mode: "insensitive" as const } },
        { employeeProfile: { code: { contains: reference, mode: "insensitive" as const } } },
      ]),
    });
  }
  if (plan.search) {
    userFilters.push({
      OR: [
        { name: { contains: plan.search, mode: "insensitive" } },
        { email: { contains: plan.search, mode: "insensitive" } },
        { employeeProfile: { code: { contains: plan.search, mode: "insensitive" } } },
        { department: { name: { contains: plan.search, mode: "insensitive" } } },
      ],
    });
  }
  const userWhere: Prisma.UserWhereInput = { AND: userFilters };
  assertAggregateField(plan.aggregate, AI_AGGREGATE_FIELDS.attendance);

  if (plan.aggregate?.operation === "count" && dates.length === 1 && !plan.attendanceStatus && !plan.workMode) {
    return countAggregateResult(plan.resource, await prisma.user.count({ where: userWhere }));
  }

  const users = await prisma.user.findMany({
    where: userWhere,
    select: {
      id: true,
      name: true,
      department: { select: { id: true, name: true } },
      employeeProfile: { select: { code: true } },
    },
    orderBy: { name: "asc" },
  });
  const userIds = users.map((user) => user.id);
  const [calendarContext, logs, leaves, leaveTypes, adjustments] = await Promise.all([
    loadCalendarContext(startDate, endDate),
    prisma.timekeepingLog.findMany({
      where: { userId: { in: userIds }, date: dateFilter },
      select: {
        userId: true,
        date: true,
        checkInTime: true,
        checkOutTime: true,
        autoCheckIn: true,
        isLate: true,
        isEarlyLeave: true,
        isFlaggedLocation: true,
        workHours: true,
      },
    }),
    prisma.leaveRequest.findMany({
      where: {
        userId: { in: userIds },
        status: LeaveStatus.APPROVED,
        startDate: { lte: utcDayBounds(endDate).end },
        endDate: { gte: utcDayBounds(startDate).start },
      },
      select: { userId: true, leaveType: true, leaveTypeCode: true, startDate: true, endDate: true },
    }),
    prisma.leaveTypeSetting.findMany({
      select: { code: true, label: true, workCredit: true },
    }),
    prisma.timekeepingAdjustment.findMany({
      where: { userId: { in: userIds }, date: dateFilter },
      select: { userId: true, date: true, decision: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const logByUserDate = new Map(logs.map((log) => [`${log.userId}:${log.date}`, log]));
  const adjustmentByUserDate = new Map<string, (typeof adjustments)[number]>();
  for (const adjustment of adjustments) {
    const key = `${adjustment.userId}:${adjustment.date}`;
    if (!adjustmentByUserDate.has(key)) adjustmentByUserDate.set(key, adjustment);
  }
  const leaveTypeMap = new Map(
    (leaveTypes.length ? leaveTypes : DEFAULT_LEAVE_TYPES).map((type) => [type.code, type]),
  );
  const leaveByUserDate = new Map<string, { code: string; label: string; workCredit: number }>();
  for (const leave of leaves) {
    const leaveStart = leave.startDate.toISOString().slice(0, 10);
    const leaveEnd = leave.endDate.toISOString().slice(0, 10);
    const code = leave.leaveTypeCode || leave.leaveType;
    const definition = leaveTypeMap.get(code) ?? getDefaultLeaveType(code);
    for (const date of dates) {
      const key = `${leave.userId}:${date}`;
      if (date >= leaveStart && date <= leaveEnd && !leaveByUserDate.has(key)) {
        leaveByUserDate.set(key, { code, label: definition.label, workCredit: definition.workCredit });
      }
    }
  }

  let rows = dates.flatMap((date) => {
    const calendarDay = resolveWorkDate(date, calendarContext.settings, calendarContext.exceptions);
    return users.map((user) => {
      const key = `${user.id}:${date}`;
      const log = logByUserDate.get(key);
      const approvedRequest = leaveByUserDate.get(key) ?? null;
      const reviewDecision = adjustmentByUserDate.get(key)?.decision ?? null;
      const issues = collectAttendanceIssues({
        selectedDate: date,
        today,
        isWorkingDay: calendarDay.isWorkingDay,
        hasApprovedRequest: Boolean(approvedRequest),
        approvedRequestCode: approvedRequest?.code,
        log: log ? {
          hasCheckIn: Boolean(log.checkInTime),
          hasCheckOut: Boolean(log.checkOutTime),
          isFlaggedLocation: log.isFlaggedLocation,
          isEarlyLeave: log.isEarlyLeave,
        } : null,
      });
      const resolved = resolveDailyAttendance({
        selectedDate: date,
        today,
        isWorkingDay: calendarDay.isWorkingDay,
        log: log ? {
          hasCheckIn: Boolean(log.checkInTime),
          hasCheckOut: Boolean(log.checkOutTime),
          isLate: log.isLate,
          isEarlyLeave: log.isEarlyLeave,
          isFlaggedLocation: log.isFlaggedLocation,
          autoCheckIn: log.autoCheckIn,
        } : null,
        approvedRequest,
        reviewDecision,
        hasUnresolvedIssue: issues.length > 0 && !reviewDecision,
      });
      return {
        userId: user.id,
        employeeCode: user.employeeProfile?.code ?? null,
        employeeName: user.name,
        departmentId: user.department?.id ?? null,
        departmentName: user.department?.name ?? null,
        date,
        status: resolved.status,
        statusDetail: approvedRequest?.label ?? calendarDay.exception?.name ?? null,
        checkInTime: log?.checkInTime?.toISOString() ?? null,
        checkOutTime: log?.checkOutTime?.toISOString() ?? null,
        workMode: resolved.workMode,
        source: resolved.source,
        isLate: log?.isLate ?? false,
        isEarlyLeave: log?.isEarlyLeave ?? false,
        workHours: log?.workHours ?? 0,
        issues,
      };
    });
  });

  if (plan.attendanceStatus) {
    rows = rows.filter((row) => row.status === plan.attendanceStatus);
  }
  if (plan.workMode) rows = rows.filter((row) => row.workMode === plan.workMode);
  const total = rows.length;
  if (plan.aggregate?.operation === "count") {
    return countAggregateResult(plan.resource, total);
  }
  if (plan.aggregate?.operation === "groupBy") {
    return groupAggregateResult(
      plan.resource,
      total,
      plan.aggregate.field!,
      groupRows(rows, plan.aggregate.field!),
    );
  }

  rows.sort((left, right) => {
    const leftValue = left[plan.orderBy] ?? "";
    const rightValue = right[plan.orderBy] ?? "";
    const compared = String(leftValue).localeCompare(String(rightValue), "vi");
    return (plan.orderDirection === "asc" ? compared : -compared) || left.userId.localeCompare(right.userId) || left.date.localeCompare(right.date);
  });

  return {
    resource: plan.resource,
    action: plan.action,
    scopeApplied: true,
    total,
    rowCount: Math.min(Math.max(0, rows.length - (plan.offset ?? 0)), plan.limit),
    results: rows.slice(plan.offset ?? 0, (plan.offset ?? 0) + plan.limit),
  };
}

export async function readLeaveRequests(
  plan: LeaveRequestReadQueryPlan,
  access: AiAccessContext,
): Promise<QueryPlanResult> {
  const employeeScope = await getEmployeeScopeWhere(access);
  const filters: Prisma.LeaveRequestWhereInput[] = [
    { user: employeeScope },
    ...requestDateFilters(plan),
  ];
  if (plan.leaveStatus) filters.push({ status: plan.leaveStatus });
  if (plan.departmentId) filters.push({ user: { departmentId: plan.departmentId } });
  if (plan.leaveType) {
    const normalizedType = plan.leaveType.toUpperCase();
    const legacyType = Object.values(LeaveType).includes(normalizedType as LeaveType)
      ? normalizedType as LeaveType
      : null;
    filters.push({
      OR: [
        { leaveTypeCode: normalizedType },
        ...(legacyType ? [{ leaveType: legacyType }] : []),
      ],
    });
  }
  if (plan.search) {
    filters.push({
      OR: [
        { user: { name: { contains: plan.search, mode: "insensitive" } } },
        { user: { employeeProfile: { code: { contains: plan.search, mode: "insensitive" } } } },
        { reason: { contains: plan.search, mode: "insensitive" } },
      ],
    });
  }
  const where: Prisma.LeaveRequestWhereInput = { AND: filters };
  assertAggregateField(plan.aggregate, AI_AGGREGATE_FIELDS.leave_request);

  if (plan.aggregate?.operation === "count") {
    return countAggregateResult(plan.resource, await prisma.leaveRequest.count({ where }));
  }
  if (plan.aggregate?.operation === "sum" || plan.aggregate?.operation === "average") {
    const total = await prisma.leaveRequest.count({ where });
    if (plan.aggregate.operation === "sum") {
      const aggregate = await prisma.leaveRequest.aggregate({ where, _sum: { daysCount: true } });
      return scalarAggregateResult(plan.resource, total, "sum", "daysCount", aggregate._sum.daysCount);
    }
    const aggregate = await prisma.leaveRequest.aggregate({ where, _avg: { daysCount: true } });
    return scalarAggregateResult(plan.resource, total, "average", "daysCount", aggregate._avg.daysCount);
  }
  if (plan.aggregate?.operation === "groupBy") {
    const values = await prisma.leaveRequest.findMany({
      where,
      select: { status: true, leaveType: true, leaveTypeCode: true },
    });
    const field = plan.aggregate.field!;
    const rows = values.map((value) => ({
      status: value.status,
      leaveType: value.leaveTypeCode || value.leaveType,
    }));
    return groupAggregateResult(plan.resource, rows.length, field, groupRows(rows, field));
  }

  const [total, requests, configuredLeaveTypes] = await Promise.all([
    prisma.leaveRequest.count({ where }),
    prisma.leaveRequest.findMany({
      where,
      ...queryPageArgs(plan, { [plan.orderBy]: plan.orderDirection }),
      take: plan.limit,
      select: {
        id: true,
        leaveType: true,
        leaveTypeCode: true,
        startDate: true,
        endDate: true,
        daysCount: true,
        reason: true,
        status: true,
        approvedAt: true,
        rejectReason: true,
        createdAt: true,
        user: {
          select: {
            id: true,
            name: true,
            department: { select: { id: true, name: true } },
            employeeProfile: { select: { code: true } },
          },
        },
        approver: { select: { id: true, name: true } },
      },
    }),
    prisma.leaveTypeSetting.findMany({ select: { code: true, label: true } }),
  ]);
  const leaveTypeMap = new Map(
    (configuredLeaveTypes.length ? configuredLeaveTypes : DEFAULT_LEAVE_TYPES)
      .map((type) => [type.code, type.label]),
  );

  return {
    resource: plan.resource,
    action: plan.action,
    scopeApplied: true,
    total,
    rowCount: requests.length,
    results: requests.map((request) => {
      const leaveType = request.leaveTypeCode || request.leaveType;
      return {
        id: request.id,
        userId: request.user.id,
        employeeCode: request.user.employeeProfile?.code ?? null,
        employeeName: request.user.name,
        departmentId: request.user.department?.id ?? null,
        departmentName: request.user.department?.name ?? null,
        leaveType,
        leaveTypeLabel: leaveTypeMap.get(leaveType) ?? getDefaultLeaveType(leaveType).label,
        startDate: request.startDate.toISOString(),
        endDate: request.endDate.toISOString(),
        daysCount: request.daysCount,
        reason: request.reason,
        status: request.status,
        approverId: request.approver?.id ?? null,
        approverName: request.approver?.name ?? null,
        approvedAt: request.approvedAt?.toISOString() ?? null,
        rejectReason: request.rejectReason,
        createdAt: request.createdAt.toISOString(),
      };
    }),
  };
}

export async function readRemoteWorkRequests(
  plan: RemoteWorkRequestReadQueryPlan,
  access: AiAccessContext,
): Promise<QueryPlanResult> {
  const employeeScope = await getEmployeeScopeWhere(access);
  const filters: Prisma.RemoteWorkRequestWhereInput[] = [
    { user: employeeScope },
    ...remoteDateFilters(plan),
  ];
  if (plan.leaveStatus) filters.push({ status: plan.leaveStatus });
  if (plan.departmentId) filters.push({ user: { departmentId: plan.departmentId } });
  if (plan.search) {
    filters.push({
      OR: [
        { user: { name: { contains: plan.search, mode: "insensitive" } } },
        { user: { employeeProfile: { code: { contains: plan.search, mode: "insensitive" } } } },
        { reason: { contains: plan.search, mode: "insensitive" } },
      ],
    });
  }
  const where: Prisma.RemoteWorkRequestWhereInput = { AND: filters };
  assertAggregateField(plan.aggregate, AI_AGGREGATE_FIELDS.remote_work_request);

  if (plan.aggregate?.operation === "count") {
    return countAggregateResult(plan.resource, await prisma.remoteWorkRequest.count({ where }));
  }
  if (plan.aggregate?.operation === "groupBy") {
    const groups = await prisma.remoteWorkRequest.groupBy({
      by: ["status"],
      where,
      orderBy: { status: "asc" },
      _count: { _all: true },
    });
    const total = groups.reduce((sum, group) => sum + group._count._all, 0);
    return groupAggregateResult(plan.resource, total, "status", groups.map((group) => ({
      key: group.status,
      value: group._count._all,
    })));
  }

  const [total, requests] = await prisma.$transaction([
    prisma.remoteWorkRequest.count({ where }),
    prisma.remoteWorkRequest.findMany({
      where,
      ...queryPageArgs(plan, { [plan.orderBy]: plan.orderDirection }),
      take: plan.limit,
      select: {
        id: true,
        workDate: true,
        reason: true,
        status: true,
        approvedAt: true,
        rejectReason: true,
        createdAt: true,
        user: {
          select: {
            id: true,
            name: true,
            department: { select: { id: true, name: true } },
            employeeProfile: { select: { code: true } },
          },
        },
        approver: { select: { id: true, name: true } },
      },
    }),
  ]);

  return {
    resource: plan.resource,
    action: plan.action,
    scopeApplied: true,
    total,
    rowCount: requests.length,
    results: requests.map((request) => ({
      id: request.id,
      userId: request.user.id,
      employeeCode: request.user.employeeProfile?.code ?? null,
      employeeName: request.user.name,
      departmentId: request.user.department?.id ?? null,
      departmentName: request.user.department?.name ?? null,
      workDate: request.workDate.toISOString(),
      reason: request.reason,
      status: request.status,
      approverId: request.approver?.id ?? null,
      approverName: request.approver?.name ?? null,
      approvedAt: request.approvedAt?.toISOString() ?? null,
      rejectReason: request.rejectReason,
      createdAt: request.createdAt.toISOString(),
    })),
  };
}
