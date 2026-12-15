import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { getMobileAttendanceToday, withMobileAttendance } from "@/modules/timekeeping/mobile-attendance";

export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request) {
  return withMobileAttendance(request, async actor => mobileSuccess(await getMobileAttendanceToday(actor)));
}
