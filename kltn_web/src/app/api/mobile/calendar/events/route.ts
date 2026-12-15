import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { createCalendarEvent } from "@/modules/calendar/event-service";
import { withMobileCalendar } from "@/modules/calendar/mobile-calendar";
import { CalendarEventInputSchema } from "@/modules/calendar/schema";

export const OPTIONS = mobileOptions;

export async function POST(request: Request) {
  return withMobileCalendar(request, async actor => {
    const input = CalendarEventInputSchema.parse(await request.json());
    return mobileSuccess(await createCalendarEvent(actor, input), "Đã tạo sự kiện.", 201);
  });
}
