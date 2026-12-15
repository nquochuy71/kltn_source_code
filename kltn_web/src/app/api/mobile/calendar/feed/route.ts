import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { mobileCalendarFeedQuery, withMobileCalendar } from "@/modules/calendar/mobile-calendar";
import { getCalendarFeed } from "@/modules/calendar/service";

export const OPTIONS = mobileOptions;

export async function GET(request: Request) {
  return withMobileCalendar(request, async actor => {
    const input = mobileCalendarFeedQuery.parse(Object.fromEntries(new URL(request.url).searchParams));
    return mobileSuccess(await getCalendarFeed(actor, input), "Đã tải lịch trình.");
  });
}
