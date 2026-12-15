"use server";

import { requireActor } from "@/lib/actor";
import { toUserMessage, ValidationError } from "@/lib/errors";
import { CalendarEventIdSchema, CalendarEventInputSchema, CalendarFeedInputSchema, type CalendarEventInput, type CalendarFeedInput } from "./schema";
import { getCalendarEventDetail, getCalendarFeed } from "./service";
import { createCalendarEvent, deleteCalendarEvent, updateCalendarEvent } from "./event-service";

export async function getCalendarFeedAction(rawInput: CalendarFeedInput) {
  try {
    const actor = await requireActor();
    return { success: true as const, data: await getCalendarFeed(actor, CalendarFeedInputSchema.parse(rawInput)) };
  } catch (error) { return { success: false as const, error: toUserMessage(error) }; }
}

export async function getCalendarEventAction(eventId: string) {
  try {
    const actor = await requireActor();
    const id = CalendarEventIdSchema.safeParse(eventId);
    if (!id.success) throw new ValidationError("Mã sự kiện không hợp lệ.");
    return { success: true as const, data: await getCalendarEventDetail(actor, id.data) };
  } catch (error) { return { success: false as const, error: toUserMessage(error) }; }
}

export async function createCalendarEventAction(rawInput: CalendarEventInput) {
  try {
    const actor = await requireActor();
    const data = await createCalendarEvent(actor, CalendarEventInputSchema.parse(rawInput));
    return { success: true as const, data, message: "Đã tạo sự kiện." };
  } catch (error) { return { success: false as const, error: toUserMessage(error) }; }
}

export async function updateCalendarEventAction(rawInput: CalendarEventInput) {
  try {
    const actor = await requireActor();
    const input = CalendarEventInputSchema.parse(rawInput);
    if (!input.id) return { success: false as const, error: "Thiếu mã sự kiện." };
    const data = await updateCalendarEvent(actor, input.id, input);
    return { success: true as const, data, message: "Đã cập nhật sự kiện." };
  } catch (error) { return { success: false as const, error: toUserMessage(error) }; }
}

export async function deleteCalendarEventAction(eventId: string) {
  try {
    const actor = await requireActor();
    await deleteCalendarEvent(actor, eventId);
    return { success: true as const, message: "Đã xóa sự kiện." };
  } catch (error) { return { success: false as const, error: toUserMessage(error) }; }
}
