import "server-only";
import { Prisma } from "@prisma/client";
import type { Actor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { ForbiddenError } from "@/lib/errors";
import { customerScopeFromIds, taskScopeWhere } from "@/lib/scope";
import { buildMonthlyTimesheet } from "@/modules/timekeeping/monthly-timesheet-service";
import { loadCalendarContext } from "@/modules/timekeeping/calendar-service";
import { getMonthBounds, getWorkingDates } from "@/modules/timekeeping/work-calendar";
import { attendanceWorkMinutes, DEFAULT_ATTENDANCE_WORK_SCHEDULE } from "@/modules/timekeeping/attendance-work-time";
import { ADHOC_GROUP, ADHOC_JOB, ADHOC_STEP, CATEGORY_JOB, MONTHLY_JOB } from "@/modules/tasks/kind";
import { isStepComplete } from "../parent-status";
import { assertTaskAccess, getDesignatedApproverId } from "../service";
import { managerDashboardAccess, type ManagerDashboardAccess } from "./access";
import { dateWindow, monthWindow, parseDashboardFilters, previousPeriod, vietnamDay, type DashboardFilters } from "./filters";
import { calculateKpis, isExecutionUnit, percent, taskBucket, workloadLabel, type Adhoc, type Source, type Unit } from "./kpi-calculator";
import { dashboardServiceScope, findMissingSop, periodLockKey } from "./missing-sop";
import { calculateAging, detectOmissions, reviewerMetrics, type Job } from "./omission-detector";

const owners = { assigneeId: true, managerId: true, executorId: true } as const;
const detailSelect = {
  ...owners, id: true, title: true, parentTaskId: true, type: true, status: true, period: true,
  phase: true, categoryId: true, customerId: true, customerServiceId: true, templateId: true, stageId: true,
  customer: { select: { ...owners, id: true, name: true } },
  stage: { select: { name: true } },
  dueAt: true, completedAt: true, createdAt: true, updatedAt: true, requiresReview: true,
  startedAt: true, pausedAt: true, pausedSeconds: true, actualHours: true, benchmarkHours: true, hoursCapped: true,
  waitStartedAt: true, stuckAt: true, stuckLevel: true,
} satisfies Prisma.TaskSelect;
const activeChildren = { deletedAt: null, OR: [{ type: null }, { type: { not: "XUAT_HOA_DON" } }] } satisfies Prisma.TaskWhereInput;
const jobSelect = {
  ...detailSelect, adHocAssignmentBatchId: true, meetingInviteId: true,
  children: { where: activeChildren, select: detailSelect },
  handovers: { where: { invalidatedAt: null }, select: { id: true }, take: 1 },
} satisfies Prisma.TaskSelect;
type TaskRow = Prisma.TaskGetPayload<{ select: typeof detailSelect }>;
type JobRow = Prisma.TaskGetPayload<{ select: typeof jobSelect }>;

const staffSelect = {
  id: true, name: true, role: true, active: true, deletedAt: true, departmentId: true,
  department: { select: { id: true, name: true, code: true } },
  employeeProfile: { select: { code: true } },
} satisfies Prisma.UserSelect;
type Staff = Prisma.UserGetPayload<{ select: typeof staffSelect }>;
const operationsDepartments = new Set(["DEPT_ACC", "DEPT_OPS"]);

const leaveSelect = { userId: true, startDate: true, endDate: true, workingDates: true, period: true } satisfies Prisma.LeaveRequestSelect;
type Leave = Prisma.LeaveRequestGetPayload<{ select: typeof leaveSelect }>;
const leaveCovers = (leave: Leave, date: string) => leave.workingDates.length
  ? leave.workingDates.includes(date)
  : leave.startDate.toISOString().slice(0, 10) <= date && date <= leave.endDate.toISOString().slice(0, 10);

function sourceOf(root: JobRow): Source {
  if (root.type === "ANNUAL_FILING") return "annual";
  if (root.type && [ADHOC_JOB, ADHOC_STEP, ADHOC_GROUP].includes(root.type)) return "adhoc";
  if (root.type === CATEGORY_JOB || root.type === MONTHLY_JOB || root.templateId || root.customerServiceId && root.categoryId) return "sop";
  return "other";
}

function asUnit(row: TaskRow, root: JobRow, source: Source, adhoc: Adhoc | null): Unit {
  const task = { ...row, parentTask: row.parentTaskId ? root : null };
  const assignee = root.assigneeId ?? row.assigneeId;
  const manager = root.managerId ?? row.managerId;
  const workerId = row.executorId ?? row.assigneeId;
  const stuckOwnerId = row.stuckLevel === "MANAGER" ? manager : assignee ?? manager;
  const designatedApprover = getDesignatedApproverId(task);
  return {
    ...row, jobId: root.id, source, adhoc, workerId,
    supervisorId: row.status === "STUCK" ? stuckOwnerId : designatedApprover ?? (row.requiresReview ? null : manager ?? assignee),
    stuckOwnerId,
    phase: row.phase, stageLabel: row.stage?.name ?? null, period: row.period ?? root.period,
    categoryId: row.categoryId ?? root.categoryId,
    customerId: row.customerId ?? root.customerId, customerName: row.customer?.name ?? root.customer?.name ?? null,
    lastActivityAt: null, events: [], submissions: [], reverts: [],
  };
}

function jobQuery(access: ManagerDashboardAccess, filters: DashboardFilters, periods: string[]): Prisma.TaskWhereInput {
  const scope = taskScopeWhere(access.ids, true);
  const customerScope = customerScopeFromIds(access.ids);
  const times = filters.mode === "month"
    ? { period: { in: periods } }
    : filters.mode === "due" ? { dueAt: dateWindow(filters.from!, filters.to!) } : null;
  return { deletedAt: null, parentTaskId: null, AND: [
    { OR: [{ type: null }, { type: { not: "XUAT_HOA_DON" } }] },
    { OR: [{ customerId: null }, { customer: { deletedAt: null } }] },
    ...(access.ids ? [{ OR: [scope, { customer: customerScope }, { children: { some: { ...activeChildren, AND: [taskScopeWhere(access.ids)] } } }] }] : []),
    ...(times ? [{ OR: [times, { children: { some: { ...activeChildren, ...times } } }] }] : []),
    ...(filters.mode === "open" ? [{ OR: [
      { status: { notIn: ["DONE", "SUBMITTED", "DELIVERED"] as const } },
      { status: "DONE" as const, requiresReview: true },
      { customerId: { not: null }, handovers: { none: { invalidatedAt: null } } },
      { children: { some: { ...activeChildren, status: { notIn: ["DONE", "SUBMITTED", "DELIVERED"] as const } } } },
      { children: { some: { ...activeChildren, status: "DONE" as const, requiresReview: true } } },
    ] } satisfies Prisma.TaskWhereInput] : []),
    ...(filters.customerId ? [{ OR: [{ customerId: filters.customerId }, { children: { some: { ...activeChildren, customerId: filters.customerId } } }] }] : []),
  ] };
}

function scopedJobs(roots: JobRow[], actor: Actor, access: ManagerDashboardAccess, locks: Set<string>) {
  const subordinates = access.ids?.filter(id => id !== actor.userId) ?? [];
  const canRead = (row: JobRow | TaskRow, parentTask: JobRow | null) => {
    try {
      assertTaskAccess(actor, { ...row, parentTask }, "read", subordinates);
      return true;
    } catch (error) {
      if (error instanceof ForbiddenError) return false;
      throw error;
    }
  };
  const jobs: (Job & { root: JobRow; adhoc: Adhoc | null })[] = [];
  for (const root of roots) {
    const children = root.children;
    if (!canRead(root, null)) continue;
    const source = sourceOf(root);
    const isSopContainer = root.type === CATEGORY_JOB || root.type === MONTHLY_JOB || source === "sop" && !root.templateId;
    const adhoc = source === "adhoc" ? root.meetingInviteId ? "meeting" : root.customerId ? "customer" : "internal" : null;
    const units = children.length
      ? children.filter(child => canRead(child, root)).map(child => asUnit(child, root, source, adhoc))
      : isExecutionUnit(false, isSopContainer) ? [asUnit(root, root, source, adhoc)] : [];
    const complete = children.length ? units.length === children.length && units.every(isStepComplete)
      : units.length > 0 && isStepComplete(root);
    jobs.push({
      id: root.id, title: root.title, source, adhoc, root, units, workerId: root.executorId ?? root.assigneeId,
      managerId: root.managerId, assigneeId: root.assigneeId, customerId: root.customerId, period: root.period,
      categoryId: root.categoryId, batchId: root.adHocAssignmentBatchId, hasChildren: children.length > 0, isSopContainer,
      complete, delivered: root.handovers.length > 0,
      locked: Boolean(root.customerId && root.categoryId && root.period && locks.has(periodLockKey(root.customerId, root.categoryId, root.period))),
    });
  }
  return jobs;
}

function filterJobs(jobs: ReturnType<typeof scopedJobs>, filters: DashboardFilters, staff: Map<string, Staff>) {
  const range = filters.mode === "due" ? dateWindow(filters.from!, filters.to!) : null;
  const query = filters.q?.toLocaleLowerCase("vi");
  const matches = (item: { customerId: string | null; customerName: string | null; categoryId: string | null; title: string;
    workerId: string | null; supervisorId: string | null; period: string | null; dueAt: Date | null }) => {
    if (filters.mode === "month" && item.period !== filters.period) return false;
    if (range && (!item.dueAt || item.dueAt < range.gte || item.dueAt >= range.lt)) return false;
    if (filters.customerId && item.customerId !== filters.customerId) return false;
    if (filters.categoryId && filters.categoryId !== "adhoc" && item.categoryId !== filters.categoryId) return false;
    const person = filters.perspective === "supervisor" ? item.supervisorId : item.workerId;
    if (filters.workerId && person !== filters.workerId) return false;
    if (filters.departmentId && (!person || staff.get(person)?.departmentId !== filters.departmentId)) return false;
    return !query || (item.title + " " + (item.customerName ?? "")).toLocaleLowerCase("vi").includes(query);
  };

  return jobs.flatMap(job => {
    if (filters.source && job.source !== filters.source || filters.categoryId === "adhoc" && job.source !== "adhoc" ||
      filters.adhoc && filters.adhoc !== job.adhoc) return [];
    if (filters.mode === "open" && (job.locked || job.complete && (!job.customerId || job.delivered))) return [];
    const jobMatches = matches({
      ...job, customerName: job.root.customer?.name ?? null, dueAt: job.root.dueAt,
      supervisorId: getDesignatedApproverId(job.root) ?? job.managerId ?? job.assigneeId,
    });
    const units = job.units.filter(unit => matches({ ...unit, title: unit.title + " " + job.title }));
    return jobMatches || units.length ? [{ ...job, units }] : [];
  });
}

const detailEvents = [
  "ops.startTask", "ops.waitForDocs", "ops.docsReceived", "ops.markStuck", "ops.resolveStuck",
  "ops.completeTask", "ops.completeTask.redo", "ops.submitTaskForReview", "ops.revertTask",
];

async function loadUnitHistory(db: Prisma.TransactionClient, units: Unit[]) {
  if (!units.length) return;
  const taskIds = units.map(unit => unit.id);
  const batchSize = 1500;
  const unitsById = new Map(units.map(unit => [unit.id, unit]));
  for (let index = 0; index < taskIds.length; index += batchSize) {
    const where = { taskId: { in: taskIds.slice(index, index + batchSize) } };
    const [last, events, submissions, reverts] = await Promise.all([
      db.taskActivityLog.groupBy({ by: ["taskId"], where, _max: { createdAt: true } }),
      db.taskActivityLog.findMany({ where: { ...where, actionType: { in: detailEvents } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { taskId: true, actionType: true, createdAt: true, actorId: true } }),
      db.taskReviewSubmission.findMany({ where, orderBy: [{ submittedAt: "asc" }, { id: "asc" }],
        select: { taskId: true, submittedAt: true, approvedAt: true, approvedById: true } }),
      db.taskRevert.findMany({ where, orderBy: [{ revertedAt: "asc" }, { id: "asc" }],
        select: { taskId: true, revertedAt: true, revertedById: true } }),
    ]);
    for (const row of last) unitsById.get(row.taskId)!.lastActivityAt = row._max.createdAt;
    for (const row of events) unitsById.get(row.taskId)!.events.push(row);
    for (const row of submissions) unitsById.get(row.taskId)!.submissions.push(row);
    for (const row of reverts) unitsById.get(row.taskId)!.reverts.push(row);
  }
}

async function loadLeaves(db: Prisma.TransactionClient, ids: string[], from: string[], to: string[]) {
  if (!ids.length || !from.length || !to.length) return new Map<string, Leave[]>();
  const start = from.sort()[0];
  const end = to.sort().at(-1)!;
  const leaves = await db.leaveRequest.findMany({
    where: { userId: { in: ids }, status: { in: ["APPROVED", "CANCEL_REQUESTED"] },
      startDate: { lte: new Date(end + "T23:59:59.999Z") }, endDate: { gte: new Date(start + "T00:00:00Z") },
      OR: [{ leaveTypeCode: { not: "WFH" } }, { leaveTypeCode: null, leaveType: { not: "WFH" } }],
    }, select: leaveSelect,
  });
  return Map.groupBy(leaves, leave => leave.userId);
}

async function remainingSchedule(db: Prisma.TransactionClient, start: string, end: string, now: Date) {
  const [calendar, schedules] = await Promise.all([
    loadCalendarContext(start, end, db),
    db.timekeepingSetting.findMany({ where: { isActive: true, effectiveDate: { lte: new Date(end + "T23:59:59.999Z") } },
      orderBy: { effectiveDate: "desc" }, select: { effectiveDate: true, standardCheckIn: true,
        standardCheckOut: true, lunchBreakStart: true, lunchBreakEnd: true, lunchBreakDuration: true, maxWorkHoursPerDay: true } }),
  ]);
  return getWorkingDates(start, end, calendar.settings, calendar.exceptions).map(date => {
    const schedule = schedules.find(item => item.effectiveDate.toISOString().slice(0, 10) <= date) ?? DEFAULT_ATTENDANCE_WORK_SCHEDULE;
    const at = (time: string) => new Date(`${date}T${time}:00+07:00`);
    const shiftStart = at(schedule.standardCheckIn);
    const shiftEnd = at(schedule.standardCheckOut);
    const split = at(schedule.lunchBreakStart);
    const startAt = shiftStart < now ? now : shiftStart;
    const morningEnd = split < shiftEnd ? split : shiftEnd;
    const afternoonStart = split > startAt ? split : startAt;
    return {
      date,
      morning: attendanceWorkMinutes(date, startAt, morningEnd, schedule) / 60,
      afternoon: attendanceWorkMinutes(date, afternoonStart, shiftEnd, schedule) / 60,
    };
  });
}

function capacityFor(schedule: Awaited<ReturnType<typeof remainingSchedule>> | null, leaves: Leave[]) {
  if (!schedule) return null;
  return schedule.reduce((sum, { date, morning, afternoon }) => {
    const periods = new Set(leaves.filter(leave => leaveCovers(leave, date)).map(leave => leave.period));
    if (periods.has("FULL_DAY")) return sum;
    return sum + (periods.has("MORNING") ? 0 : morning) + (periods.has("AFTERNOON") ? 0 : afternoon);
  }, 0);
}

async function dashboardRequest(actor: Actor, input: Record<string, unknown>) {
  const now = new Date();
  const access = await managerDashboardAccess(actor);
  const filters = parseDashboardFilters(input, now);
  if (filters.departmentId && access.ids) throw new ForbiddenError("Bộ lọc phòng ban dành cho Ban Giám đốc.");
  if (filters.workerId && access.ids && !access.ids.includes(filters.workerId)) throw new ForbiddenError("Nhân sự ngoài phạm vi quản lý.");
  return { access, filters, now };
}

const includesSop = (filters: DashboardFilters) =>
  !filters.adhoc && filters.categoryId !== "adhoc" && (!filters.source || filters.source === "sop");

function missingSopFilters(filters: DashboardFilters, departmentWorkerIds: string[] | undefined) {
  return {
    customerId: filters.customerId, categoryId: filters.categoryId, perspective: filters.perspective, q: filters.q,
    workerIds: filters.workerId ? departmentWorkerIds?.filter(id => id === filters.workerId) ?? [filters.workerId] : departmentWorkerIds,
  };
}

export async function loadDashboardGenerationCandidates(actor: Actor, input: Record<string, unknown>, serviceId?: string) {
  const { access, filters, now } = await dashboardRequest(actor, input);
  if (!includesSop(filters) || filters.mode !== "month") return { filters, services: [] };
  const people = filters.departmentId ? await prisma.user.findMany({ where: { departmentId: filters.departmentId },
    select: { id: true } }) : null;
  const services = await findMissingSop(prisma, access.ids, filters.period, now, {
    ...missingSopFilters(filters, people?.map(person => person.id)), serviceIds: serviceId ? [serviceId] : undefined,
  });
  return { filters, services: services.filter(item => item.serviceId) };
}

export async function loadManagerDashboard(actor: Actor, input: Record<string, unknown>) {
  const { access, filters, now } = await dashboardRequest(actor, input);
  const previous = filters.mode === "month" ? previousPeriod(filters.period) : null;
  const periods = previous ? [filters.period, previous] : [filters.period];
  const today = vietnamDay(now);

  return prisma.$transaction(async db => {
    const [roots, people, categories, departments, scopedCustomers] = await Promise.all([
      db.task.findMany({ where: jobQuery(access, filters, periods), select: jobSelect, orderBy: [{ createdAt: "desc" }, { id: "asc" }] }),
      db.user.findMany({ where: access.ids ? { id: { in: access.ids } } : {}, select: staffSelect, orderBy: [{ name: "asc" }, { id: "asc" }] }),
      db.taskCategory.findMany({ select: { id: true, name: true, active: true }, orderBy: [{ order: "asc" }, { name: "asc" }] }),
      access.ids ? [] : db.department.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
      db.customer.findMany({
        where: { deletedAt: null, ...(access.ids ? { OR: [
          customerScopeFromIds(access.ids)!, { recurringServices: { some: dashboardServiceScope(access.ids) } },
        ] } : {}) },
        select: { id: true, name: true },
      }),
    ]);
    const staff = new Map(people.map(person => [person.id, { ...person, active: person.active && !person.deletedAt }]));
    const lockKeys = [...new Set(roots.flatMap(root => root.customerId && root.categoryId && root.period ? [periodLockKey(root.customerId, root.categoryId, root.period)] : []))];
    const locks = lockKeys.length ? await db.systemSetting.findMany({ where: { key: { in: lockKeys } }, select: { key: true } }) : [];
    const allJobs = scopedJobs(roots, actor, access, new Set(locks.map(lock => lock.key)));
    const jobs = filterJobs(allJobs, filters, staff);
    const units = jobs.flatMap(job => job.units);
    const previousJobs = previous ? filterJobs(allJobs, { ...filters, period: previous }, staff) : [];
    const previousUnits = previousJobs.flatMap(job => job.units);
    const bounds = filters.mode === "month" ? getMonthBounds(filters.period)! : null;
    const month = bounds ? monthWindow(filters.period) : undefined;
    const groupKey = (unit: Unit) => filters.perspective === "supervisor" ? unit.supervisorId : unit.workerId;
    const byPerson = Map.groupBy(units, groupKey);
    const relevantPeople = new Set(allJobs.flatMap(job => job.units.flatMap(unit =>
      [unit.workerId, unit.supervisorId, unit.stuckOwnerId].filter((id): id is string => Boolean(id)))));
    const roster = [...staff.values()].filter(person =>
      (person.active || relevantPeople.has(person.id)) &&
      (access.ids || relevantPeople.has(person.id) || operationsDepartments.has(person.department?.code ?? "")));
    const filteredRoster = roster.filter(person => (!filters.departmentId || person.departmentId === filters.departmentId) &&
      (!filters.workerId || person.id === filters.workerId));
    const userIds = filteredRoster.map(person => person.id);
    const dueDates = units.flatMap(unit => unit.workerId && staff.has(unit.workerId) && unit.dueAt ? [vietnamDay(unit.dueAt)] : []);
    const capacityStart = bounds ? (today > bounds.startDate ? today : bounds.startDate) : null;
    const scheduleInputs = capacityStart && bounds && capacityStart <= bounds.endDate ? [capacityStart, bounds.endDate] as const : null;
    const canCompareHours = access.canViewAttendance && filters.perspective === "worker";
    const hasSopScope = includesSop(filters);
    const missingScope = missingSopFilters(filters, filters.departmentId ? people.filter(person => person.departmentId === filters.departmentId).map(person => person.id) : undefined);
    const [leaves, timesheet, schedule, missing] = await Promise.all([
      loadLeaves(db, [...new Set([...userIds, ...units.flatMap(unit => unit.workerId && staff.has(unit.workerId) ? [unit.workerId] : [])])],
        [...dueDates, ...(scheduleInputs ? [scheduleInputs[0]] : [])], [...dueDates, ...(scheduleInputs ? [scheduleInputs[1]] : [])]),
      canCompareHours && bounds && userIds.length ? buildMonthlyTimesheet(filters.period, userIds, db, now) : null,
      scheduleInputs && filters.perspective === "worker" ? remainingSchedule(db, ...scheduleInputs, now) : null,
      hasSopScope && filters.mode === "month" ? findMissingSop(db, access.ids, filters.period, now, missingScope) : [],
      loadUnitHistory(db, units),
    ]);
    const attendanceByUser = new Map(timesheet?.data.rows.map(row => [row.userId, row.totalHours]));
    const kpis = calculateKpis(units, now, month);
    const attendance = timesheet?.data.rows.length ? timesheet.data.rows.reduce((sum, row) => sum + row.totalHours, 0) : null;
    const comparableEarned = units.filter(unit => unit.workerId && (attendanceByUser.get(unit.workerId) ?? 0) > 0);
    const earnedForAttendance = calculateKpis(comparableEarned, now, month).earnedInMonth;
    const bySource = Map.groupBy(units, unit => unit.source);
    const byCategory = Map.groupBy(units, unit => unit.source === "adhoc" ? "adhoc" : unit.categoryId ?? "other");
    const byStage = Map.groupBy(units.filter(unit => unit.source === "sop" && unit.phase !== null), unit => unit.phase!);
    const radar = [...missing, ...detectOmissions(units, jobs, now, staff, unit => {
      if (!unit.workerId || !unit.dueAt) return false;
      const date = vietnamDay(unit.dueAt);
      return (leaves.get(unit.workerId) ?? []).some(leave => {
        if (!leaveCovers(leave, date)) return false;
        const afternoon = unit.dueAt! >= new Date(date + "T12:00:00+07:00");
        return leave.period === "FULL_DAY" || (afternoon ? leave.period === "AFTERNOON" : leave.period === "MORNING");
      });
    })];
    const staffRows = filteredRoster.filter(person => filters.includeIdle || byPerson.has(person.id) || person.id === filters.workerId).map(person => {
      const assigned = byPerson.get(person.id) ?? [];
      const stats = calculateKpis(assigned, now, month);
      const hours = attendanceByUser.get(person.id) ?? null;
      const remainingCapacity = capacityFor(schedule, leaves.get(person.id) ?? []);
      return {
        id: person.id, name: person.name, code: person.employeeProfile?.code ?? null,
        department: person.department?.name ?? null, role: person.role, active: person.active,
        ...stats, attendance: hours, remainingCapacity,
        workload: person.active && stats.total && (stats.remaining > 0 || stats.unestimatedOpen === 0)
          ? workloadLabel(stats.remaining, remainingCapacity) : null,
        utilization: hours === null || !hasSopScope ? null : percent(stats.earnedInMonth, hours),
        sources: { sop: assigned.filter(unit => unit.source === "sop").length, adhoc: assigned.filter(unit => unit.source === "adhoc").length },
        details: assigned.map(unit => ({
          id: unit.id, title: unit.title, category: unit.categoryId ?? null, customer: unit.customerName, status: taskBucket(unit),
          due: unit.dueAt?.toISOString() ?? null, overdue: !isStepComplete(unit) && !!unit.dueAt && unit.dueAt < now,
          reverts: unit.reverts.length, source: unit.source,
        })),
      };
    }).sort((a, b) => (filters.perspective === "worker" ? (b.score ?? -1) - (a.score ?? -1) :
      (b.total - b.buckets.done) - (a.total - a.buckets.done)) || a.name.localeCompare(b.name, "vi"));
    const customerRisk = [...Map.groupBy(units.filter(unit => unit.customerId), unit => unit.customerId!).entries()].map(([id, tasks]) => ({
      id, name: tasks[0].customerName ?? "Khách hàng", ...calculateKpis(tasks, now),
    })).filter(row => row.deadlines.overdue || row.deadlines.late || row.waitHours || row.rework || (row.actualToStandard ?? 0) > 100)
      .sort((a, b) => b.deadlines.overdue - a.deadlines.overdue || b.waitHours - a.waitHours || b.rework - a.rework ||
        (b.actualToStandard ?? 0) - (a.actualToStandard ?? 0));
    const previousStats = previous ? calculateKpis(previousUnits, now, monthWindow(previous)) : null;
    const customers = new Map<string, string>([...scopedCustomers.map(customer => [customer.id, customer.name] as const), ...allJobs.flatMap(job => [
      ...(job.root.customer ? [[job.root.customer.id, job.root.customer.name] as const] : []),
      ...job.units.flatMap(unit => unit.customerId && unit.customerName ? [[unit.customerId, unit.customerName] as const] : []),
    ])]);
    return {
      filters, now: now.toISOString(), previous, canViewAttendance: canCompareHours,
      options: {
        people: roster.map(person => ({ id: person.id, name: person.name })),
        customers: [...customers].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "vi")),
        categories: categories.filter(category => category.active || allJobs.some(job => job.categoryId === category.id)),
        departments,
      },
      jobs: { total: jobs.length, sop: jobs.filter(job => job.source === "sop").length, adhoc: jobs.filter(job => job.source === "adhoc").length },
      kpis, attendance, utilization: attendance === null || !hasSopScope ? null : percent(earnedForAttendance, attendance),
      deltas: previousStats ? {
        jobs: jobs.length - previousJobs.length, units: units.length - previousUnits.length,
        earnedInMonth: kpis.earnedInMonth - previousStats.earnedInMonth,
      } : null,
      radar, staffRows, customerRisk, aging: calculateAging(units, now),
      reviewers: reviewerMetrics(units, now, staff),
      sourceRows: [...bySource].map(([source, tasks]) => ({ source, ...calculateKpis(tasks, now) })),
      adhocRows: [...Map.groupBy(bySource.get("adhoc") ?? [], unit => unit.adhoc!).entries()]
        .map(([source, tasks]) => ({ source, ...calculateKpis(tasks, now) })),
      categoryRows: [...byCategory].map(([id, tasks]) => ({
        id, name: id === "adhoc" ? "Giao tay / Sự vụ" : categories.find(category => category.id === id)?.name ?? "Chưa có danh mục",
        ...calculateKpis(tasks, now),
      })),
      stages: [...byStage].sort(([a], [b]) => a - b).map(([phase, tasks]) => ({
        phase, labels: [...new Set(tasks.flatMap(unit => unit.stageLabel ? [unit.stageLabel] : []))], ...calculateKpis(tasks, now),
      })),
      funnel: {
        generated: jobs.length, started: jobs.filter(job => job.complete || job.units.some(unit => unit.status !== "TODO" || unit.startedAt)).length,
        complete: jobs.filter(job => job.complete).length,
        approved: jobs.filter(job => job.complete && job.units.some(unit => unit.requiresReview) &&
          job.units.filter(unit => unit.requiresReview).every(isStepComplete)).length,
        delivered: jobs.filter(job => job.delivered).length, locked: jobs.filter(job => job.locked).length,
      },
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000 });
}

export type ManagerDashboard = Awaited<ReturnType<typeof loadManagerDashboard>>;
