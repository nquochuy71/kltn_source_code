import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { ValidationError } from "@/lib/errors";
import { vietnamDateTime } from "@/modules/timekeeping/attendance-service";
import { buildMonthlyTimesheet } from "@/modules/timekeeping/monthly-timesheet-service";
import { withMobileAttendance } from "@/modules/timekeeping/mobile-attendance";

export async function OPTIONS() { return mobileOptions(); }
export async function GET(request: Request) {
  return withMobileAttendance(request, async actor => {
    const month = new URL(request.url).searchParams.get("month") ?? vietnamDateTime().date.slice(0, 7);
    const result = await buildMonthlyTimesheet(month, actor.userId);
    const row = result.data.rows[0];
    if (!row) throw new ValidationError("Không tìm thấy hồ sơ nhân sự đang hoạt động.");
    return mobileSuccess({
      month: result.data.month,
      summary: {
        scheduledDays: row.scheduledDays, elapsedScheduledDays: row.elapsedScheduledDays,
        presentDays: row.presentDays, remoteDays: row.remoteDays,
        paidLeaveDays: row.paidLeaveDays, otherLeaveDays: row.otherLeaveDays,
        absentDays: row.absentDays, creditedDays: row.creditedDays,
        calendarCreditDays: row.calendarCreditDays, missingDays: row.missingDays,
        lateCount: row.lateCount, earlyLeaveCount: row.earlyLeaveCount, totalHours: row.totalHours,
      },
      days: row.days,
    });
  });
}
