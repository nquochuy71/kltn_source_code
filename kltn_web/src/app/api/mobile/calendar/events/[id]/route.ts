import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { deleteCalendarEvent, updateCalendarEvent } from "@/modules/calendar/event-service";
import { calendarEventId, calendarRevision, withMobileCalendar } from "@/modules/calendar/mobile-calendar";
import { CalendarEventInputSchema } from "@/modules/calendar/schema";
import { getCalendarEventDetail } from "@/modules/calendar/service";

export const OPTIONS = mobileOptions;
type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  return withMobileCalendar(request, async actor => mobileSuccess(
    await getCalendarEventDetail(actor, calendarEventId.parse((await params).id)), "Đã tải sự kiện.",
  ));
}

export async function PATCH(request: Request, { params }: Context) {
  return withMobileCalendar(request, async actor => {
    const id = calendarEventId.parse((await params).id);
    const raw = await request.json();
    const input = CalendarEventInputSchema.parse(raw);
    return mobileSuccess(await updateCalendarEvent(actor, id, input, calendarRevision.parse(raw.revision)), "Đã cập nhật sự kiện.");
  });
}

export async function DELETE(request: Request, { params }: Context) {
  return withMobileCalendar(request, async actor => {
    const id = calendarEventId.parse((await params).id);
    const revision = calendarRevision.parse(new URL(request.url).searchParams.get("revision"));
    return mobileSuccess(await deleteCalendarEvent(actor, id, revision), "Đã xóa sự kiện.");
  });
}
