import { outstandingInvoiceWhere } from "@/modules/finance/invoice-query";
import "server-only";

import type { CalendarEvent, CalendarScope, Prisma } from "@prisma/client";
import { LeaveStatus, TaskStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getCustomerScopeWhere, getSubordinateUserIds, hasEffectivePermission } from "@/lib/rbac";
import type { Actor } from "@/lib/actor";
import type { CalendarFeedInput } from "./schema";
import { NotFoundError } from "@/lib/errors";

export type CalCategory = "event" | "task" | "contract" | "invoice" | "leave" | "holiday";
export type CalendarScopeOption = "MINE" | "DEPARTMENT" | "COMPANY";

export type CalItem = {
  key: string;
  category: CalCategory;
  date: string;
  endDate: string | null;
  allDay: boolean;
  title: string;
  sub: string | null;
  link: string;
  canEdit?: boolean;
  priority?: "HIGH" | "NORMAL" | "LOW";
  status?: string;
  badgeColor?: string;
  eventId?: string;
  eventKind?: CalendarEvent["kind"];
  leaveRequestId?: string;
};

export type CalendarFeed = {
  items: CalItem[];
  allowedScopes: CalendarScopeOption[];
  departments: Array<{ id: string; name: string }>;
};

const VN_TIME_ZONE = "Asia/Ho_Chi_Minh";

function dateKey(value: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: VN_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
}

function rangeBounds(from: string, to: string) {
  return {
    from: new Date(`${from}T00:00:00+07:00`),
    toExclusive: new Date(Date.parse(`${to}T00:00:00+07:00`) + 86_400_000),
  };
}

async function calendarAccess(actor: Actor) {
  const user = await prisma.user.findFirst({
    where: { id: actor.userId, active: true, deletedAt: null },
    select: { departmentId: true },
  });
  if (!user) throw new NotFoundError("Tài khoản không còn hoạt động.");

  const canCompany = actor.role === "CEO";
  const subordinates = canCompany ? [] : await getSubordinateUserIds(actor.userId);
  const canDepartment = canCompany || actor.role === "MANAGER" || subordinates.length > 0;
  const allowedScopes: CalendarScopeOption[] = ["MINE", ...(canDepartment ? ["DEPARTMENT" as const] : []), ...(canCompany ? ["COMPANY" as const] : [])];
  return { user, canCompany, subordinates, allowedScopes };
}

function canEditEvent(actor: Actor, event: Pick<CalendarEvent, "ownerId" | "scope">) {
  return event.ownerId === actor.userId || (actor.role === "CEO" && event.scope !== "PERSONAL");
}

export function calendarEventDetails(event: CalendarEvent, canEdit: boolean) {
  return {
    id: event.id, title: event.title, kind: event.kind, scope: event.scope, departmentId: event.departmentId,
    note: event.note, location: event.location, remindDaysBefore: event.remindDaysBefore,
    startDate: dateKey(event.startAt), endDate: event.endAt ? dateKey(event.endAt) : null, canEdit,
  };
}

function eventWhere(userId: string, departmentId: string | null, scope: CalendarScopeOption, canCompany: boolean): Prisma.CalendarEventWhereInput {
  const visibleToActor: Prisma.CalendarEventWhereInput = {
    OR: [
      { scope: "PERSONAL", ownerId: userId },
      ...(departmentId ? [{ scope: "DEPARTMENT" as CalendarScope, departmentId }] : []),
      { scope: "COMPANY" },
    ],
  };
  return scope === "COMPANY" && canCompany
    ? { OR: [{ scope: "PERSONAL", ownerId: userId }, { scope: { in: ["COMPANY", "DEPARTMENT"] } }] }
    : visibleToActor;
}

export async function getCalendarFeed(actor: Actor, input: CalendarFeedInput): Promise<CalendarFeed> {
  const access = await calendarAccess(actor);
  const defaultScope = access.allowedScopes.at(-1) ?? "MINE";
  const scope = input.personalOnly ? "MINE" : input.scope && access.allowedScopes.includes(input.scope) ? input.scope : defaultScope;
  const { from, toExclusive } = rangeBounds(input.from, input.to);
  const company = scope === "COMPANY";
  const userIds = [actor.userId, ...(scope === "DEPARTMENT" ? access.subordinates : [])];
  const userFilter = { in: userIds };
  const taskAssignment: Prisma.TaskWhereInput = company ? {} : {
    OR: [
      { assigneeId: userFilter }, { executorId: userFilter },
      ...(scope !== "MINE" ? [{ managerId: userFilter }] : []),
    ],
  };
  const [canViewContracts, canViewFinance] = input.personalOnly ? [false, false] : await Promise.all([
    hasEffectivePermission(actor.userId, "contracts.view", actor.role),
    hasEffectivePermission(actor.userId, "finance.view", actor.role),
  ]);
  const customerWhere = canViewContracts || canViewFinance
    ? await getCustomerScopeWhere(actor, scope === "MINE" ? "MINE" : undefined)
    : undefined;

  const [events, tasks, contracts, invoices, leaves, holidays] = await Promise.all([
    prisma.calendarEvent.findMany({
      where: {
        deletedAt: null, startAt: { lt: toExclusive },
        AND: [
          { OR: [{ endAt: null, startAt: { gte: from } }, { endAt: { gte: from } }] },
          eventWhere(actor.userId, access.user.departmentId, scope, access.canCompany),
        ],
      },
      orderBy: { startAt: "asc" },
    }),
    prisma.task.findMany({
      where: {
        deletedAt: null, parentTaskId: null, dueAt: { gte: from, lt: toExclusive }, status: { notIn: [TaskStatus.DONE, TaskStatus.SUBMITTED, TaskStatus.DELIVERED] },
        ...taskAssignment,
      }, select: { id: true, title: true, dueAt: true, status: true },
    }),
    canViewContracts ? prisma.contract.findMany({
      where: { deletedAt: null, customer: customerWhere, OR: [
        { nextReviewDate: { gte: from, lt: toExclusive } },
        { serviceEndAt: { gte: from, lt: toExclusive } },
        { serviceEndAt: null, expireAt: { gte: from, lt: toExclusive } },
      ] },
      select: { id: true, contractCode: true, nextReviewDate: true, serviceEndAt: true, expireAt: true, customer: { select: { name: true } } },
    }) : [],
    canViewFinance ? prisma.invoice.findMany({
      where: { deletedAt: null, customer: customerWhere, dueDate: { gte: from, lt: toExclusive }, ...outstandingInvoiceWhere() },
      select: { id: true, number: true, dueDate: true, status: true, customer: { select: { name: true } } },
    }) : Promise.resolve([]),
    prisma.leaveRequest.findMany({
      where: { status: LeaveStatus.APPROVED, ...(company ? {} : { userId: userFilter }), startDate: { lt: toExclusive }, endDate: { gte: from } },
      select: { id: true, userId: true, startDate: true, endDate: true, user: { select: { name: true } } },
    }),
    prisma.workCalendarException.findMany({ where: { date: { lte: input.to }, OR: [{ endDate: null, date: { gte: input.from } }, { endDate: { gte: input.from } }] }, select: { id: true, date: true, endDate: true, name: true, type: true } }),
  ]);

  const items: CalItem[] = [
    ...events.map((event) => ({ key: `event:${event.id}`, eventId: event.id, eventKind: event.kind, category: "event" as const, date: dateKey(event.startAt), endDate: event.endAt ? dateKey(event.endAt) : null, allDay: event.allDay, title: event.title, sub: event.location ?? event.note, link: "#", canEdit: canEditEvent(actor, event), badgeColor: "brand" })),
    ...tasks.filter((task) => task.dueAt).map((task) => ({ key: `task:${task.id}`, category: "task" as const, date: dateKey(task.dueAt!), endDate: null, allDay: true, title: task.title, sub: "Hạn công việc", link: `/tasks/${task.id}`, status: task.status, priority: "NORMAL" as const, badgeColor: "orange" })),
    ...contracts.flatMap((contract) => [
      ...(contract.nextReviewDate ? [{ key: `contract-review:${contract.id}`, category: "contract" as const, date: dateKey(contract.nextReviewDate), endDate: null, allDay: true, title: `Rà soát ${contract.contractCode ?? "hợp đồng"}`, sub: contract.customer.name, link: `/contracts/${contract.id}`, badgeColor: "violet" }] : []),
      ...[contract.serviceEndAt ?? contract.expireAt].filter((date): date is Date => Boolean(date)).map((date) => ({ key: `contract-expiry:${contract.id}`, category: "contract" as const, date: dateKey(date), endDate: null, allDay: true, title: `Hết hạn ${contract.contractCode ?? "hợp đồng"}`, sub: contract.customer.name, link: `/contracts/${contract.id}`, priority: "HIGH" as const, badgeColor: "violet" })),
    ]),
    ...invoices.filter((invoice) => invoice.dueDate).map((invoice) => ({ key: `invoice:${invoice.id}`, category: "invoice" as const, date: dateKey(invoice.dueDate!), endDate: null, allDay: true, title: `Thu tiền ${invoice.number ?? "hóa đơn"}`, sub: invoice.customer.name, link: `/finance/cong-no?invoiceId=${invoice.id}`, status: invoice.status, priority: "HIGH" as const, badgeColor: "green" })),
    ...leaves.map((leave) => ({ key: `leave:${leave.id}`, leaveRequestId: leave.userId === actor.userId ? leave.id : undefined,
      category: "leave" as const, date: dateKey(leave.startDate), endDate: dateKey(leave.endDate), allDay: true, title: `Nghỉ phép: ${leave.user.name}`, sub: null, link: "/hr/nghi-phep", badgeColor: "sky" })),
    ...holidays.map((holiday) => ({ key: `holiday:${holiday.id}`, category: "holiday" as const, date: holiday.date, endDate: holiday.endDate, allDay: true, title: holiday.name, sub: holiday.type === "WORKING_DAY" ? "Ngày làm bù" : "Lịch nghỉ", link: "/nghi-phep/lich-lam-viec", badgeColor: "red" })),
  ];

  const departments = await prisma.department.findMany({
    where: access.canCompany ? {} : { managerId: actor.userId },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return { items: items.filter(item => item.date <= input.to && (item.endDate ?? item.date) >= input.from)
    .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, "vi")), allowedScopes: access.allowedScopes, departments };
}

export async function getCalendarEventForEdit(actor: Actor, eventId: string) {
  const event = await prisma.calendarEvent.findFirst({ where: { id: eventId, deletedAt: null } });
  if (!event) return null;
  if (!canEditEvent(actor, event)) return null;
  return event;
}

export async function getCalendarEventDetail(actor: Actor, id: string) {
  const access = await calendarAccess(actor);
  const event = await prisma.calendarEvent.findFirst({
    where: { id, deletedAt: null, OR: [
      { ownerId: actor.userId },
      eventWhere(actor.userId, access.user.departmentId, access.canCompany ? "COMPANY" : "MINE", access.canCompany),
    ] },
    include: { owner: { select: { name: true } }, department: { select: { name: true } } },
  });
  if (!event) throw new NotFoundError("Không tìm thấy sự kiện hoặc bạn không có quyền xem.");
  return {
    ...calendarEventDetails(event, canEditEvent(actor, event)),
    ownerName: event.owner.name, departmentName: event.department?.name ?? null, revision: event.updatedAt.toISOString(),
  };
}
