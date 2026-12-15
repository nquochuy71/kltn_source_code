import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", () => ({ prisma: {} }));
import { splitLeaveYears } from "../leave-balances";
import { leaveAttendanceFlags } from "@/modules/timekeeping/leave-attendance";

describe("leave balances and approved attendance periods", () => {
  it("splits exact total days by working dates and keeps half-day fractions", () => {
    expect(splitLeaveYears(["2026-12-31", "2027-01-04"], 2)).toEqual([{ year: 2026, days: 1 }, { year: 2027, days: 1 }]);
    expect(splitLeaveYears(["2026-10-26"], 0.5)).toEqual([{ year: 2026, days: 0.5 }]);
  });
  it("uses the remaining half of the shift, retains grace, and does not exempt WFH from working hours", () => {
    const setting = { standardCheckIn: "08:00", lateThreshold: "08:15", standardCheckOut: "17:00", lunchBreakStart: "12:00", lunchBreakEnd: "13:00" };
    const leave = { leaveType: "ANNUAL", leaveTypeCode: null, period: "MORNING", workingDates: ["2026-10-26"] };
    expect(leaveAttendanceFlags(setting, [leave], "2026-10-26", new Date("2026-10-26T06:15:00Z"), null).isLate).toBe(false);
    expect(leaveAttendanceFlags(setting, [leave], "2026-10-26", new Date("2026-10-26T06:16:00Z"), null).isLate).toBe(true);
    expect(leaveAttendanceFlags(setting, [{ ...leave, period: "AFTERNOON" }], "2026-10-26", null, new Date("2026-10-26T05:00:00Z")).isEarlyLeave).toBe(false);
    expect(leaveAttendanceFlags(setting, [{ ...leave, leaveTypeCode: "WFH" }], "2026-10-26", new Date("2026-10-26T06:15:00Z"), null).isLate).toBe(true);
  });
});
