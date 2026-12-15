import "server-only";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import type { Actor } from "@/lib/actor";
import { ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import type { CalendarEventInput } from "./schema";
import { calendarEventPath } from "./event-path";
import { getCalendarEventForEdit } from "./service";
import { calendarNotificationRecipientIds } from "./notification-recipients";
import { NotificationService } from "@/modules/notifications/service";

async function assertScopeAuthority(actor: Actor, { scope, departmentId }: CalendarEventInput) {
  if (scope === "COMPANY" && actor.role !== "CEO") {
    throw new ForbiddenError("Chỉ Ban giám đốc mới có thể tạo lịch toàn công ty.");
  }
  if (scope === "DEPARTMENT") {
    const department = departmentId ? await prisma.department.findUnique({ where: { id: departmentId }, select: { managerId: true } }) : null;
    if (!department || (actor.role !== "CEO" && department.managerId !== actor.userId)) {
      throw new ForbiddenError("Bạn chỉ có thể tạo lịch cho phòng ban mình phụ trách.");
    }
  }
}

function eventData(input: CalendarEventInput) {
  return {
    title: input.title, note: input.note || null, location: input.location || null,
    startAt: new Date(`${input.startDate}T00:00:00+07:00`),
    endAt: new Date(`${input.endDate ?? input.startDate}T23:59:59.999+07:00`),
    allDay: true, kind: input.kind, scope: input.scope,
    departmentId: input.scope === "DEPARTMENT" ? input.departmentId : null,
    remindDaysBefore: input.remindDaysBefore,
  };
}

export async function createCalendarEvent(actor: Actor, input: CalendarEventInput) {
  await assertScopeAuthority(actor, input);
  const event = await prisma.$transaction(async tx => {
    const created = await tx.calendarEvent.create({ data: { ...eventData(input), ownerId: actor.userId } });
    await audit({ userId: actor.userId, action: "calendar.event.create", entityType: "CalendarEvent", entityId: created.id, detail: created.title }, tx);
    return created;
  });
  try {
    const recipientIds = await calendarNotificationRecipientIds(event, "created");
    if (recipientIds.length) {
      const date = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }).format(event.startAt);
      await NotificationService.emit({
        recipientIds, type: "CALENDAR_EVENT_CREATED",
        title: event.scope === "COMPANY" ? "Sự kiện mới toàn công ty" : "Sự kiện mới của phòng ban",
        body: `${event.title} — ${date}`, link: calendarEventPath(event.id),
        entityType: "CalendarEvent", entityId: event.id, dedupeKey: `calendar_event_created_${event.id}`,
      });
    }
  } catch (error) {
    console.error("Không thể gửi thông báo sự kiện mới", event.id, error);
  }
  revalidatePath("/calendar");
  return { id: event.id };
}

export async function updateCalendarEvent(actor: Actor, id: string, input: CalendarEventInput, revision?: Date) {
  const existing = await getCalendarEventForEdit(actor, id);
  if (!existing) throw new NotFoundError("Không tìm thấy sự kiện hoặc bạn không có quyền chỉnh sửa.");
  await assertScopeAuthority(actor, input);
  const data = eventData(input);
  const reminderChanged = existing.startAt.getTime() !== data.startAt.getTime() ||
    existing.remindDaysBefore !== data.remindDaysBefore || existing.scope !== data.scope || existing.departmentId !== data.departmentId;
  await prisma.$transaction(async tx => {
    const result = await tx.calendarEvent.updateMany({
      where: { id, deletedAt: null, updatedAt: revision ?? existing.updatedAt },
      data: { ...data, ...(reminderChanged ? { remindedOn: null } : {}) },
    });
    if (!result.count) throw new ConflictError("Sự kiện đã thay đổi. Vui lòng mở lại để cập nhật.");
    await audit({ userId: actor.userId, action: "calendar.event.update", entityType: "CalendarEvent", entityId: id, detail: data.title }, tx);
  });
  revalidatePath("/calendar");
  return { id };
}

export async function deleteCalendarEvent(actor: Actor, id: string, revision?: Date) {
  const event = await getCalendarEventForEdit(actor, id);
  if (!event) throw new NotFoundError("Không tìm thấy sự kiện hoặc bạn không có quyền xóa.");
  await prisma.$transaction(async tx => {
    const result = await tx.calendarEvent.updateMany({
      where: { id, deletedAt: null, updatedAt: revision ?? event.updatedAt }, data: { deletedAt: new Date() },
    });
    if (!result.count) throw new ConflictError("Sự kiện đã thay đổi. Vui lòng mở lại để cập nhật.");
    await audit({ userId: actor.userId, action: "calendar.event.delete", entityType: "CalendarEvent", entityId: id, detail: event.title }, tx);
  });
  revalidatePath("/calendar");
  return { id };
}
