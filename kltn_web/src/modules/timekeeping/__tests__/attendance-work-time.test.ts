import { describe, expect, it } from "vitest";
import {
  attendanceWorkFraction,
  attendanceWorkHours,
  attendanceWorkMinutes,
  attendanceWfhCoverage,
  DEFAULT_ATTENDANCE_WORK_SCHEDULE,
  scheduledWorkMinutes,
} from "../attendance-work-time";

const date = "2026-10-27";
const at = (time: string) => new Date(`${date}T${time}:00+07:00`);
const schedule = DEFAULT_ATTENDANCE_WORK_SCHEDULE;

describe("attendance time to workday fraction", () => {
  it("deducts the configured lunch overlap before dividing by the net eight-hour shift", () => {
    expect(scheduledWorkMinutes(date, schedule)).toBe(480);
    expect(attendanceWorkMinutes(date, at("08:00"), at("16:00"), schedule)).toBe(420);
    expect(attendanceWorkFraction(date, at("08:00"), at("16:00"), schedule)).toBe(7 / 8);
    expect(attendanceWorkFraction(date, at("08:00"), at("14:00"), schedule)).toBe(5 / 8);
    expect(attendanceWorkFraction(date, at("08:00"), at("15:00"), schedule)).toBe(6 / 8);
    expect(attendanceWorkFraction(date, at("08:00"), at("17:00"), schedule)).toBe(1);
  });

  it("subtracts only the lunch minutes actually crossed and preserves small fractions", () => {
    expect(attendanceWorkFraction(date, at("11:45"), at("12:15"), schedule)).toBe(15 / 480);
    expect(attendanceWorkFraction(date, at("08:00"), at("08:15"), schedule)).toBe(15 / 480);
    expect(attendanceWorkHours(date, at("08:00"), at("08:15"), schedule)).toBe(0.25);
  });

  it("caps a completed day at one credit without discarding its configured lunch", () => {
    expect(attendanceWorkFraction(date, at("07:00"), at("19:00"), schedule)).toBe(1);
    expect(attendanceWorkHours(date, at("07:00"), at("19:00"), schedule)).toBe(8);
  });

  it("uses the actual elapsed time for late arrival and late departure", () => {
    expect(attendanceWorkFraction(date, at("15:54"), at("20:55"), schedule)).toBe(301 / 480);
  });

  it("uses the active lunch configuration, including a disabled break", () => {
    const withoutLunch = { ...schedule, lunchBreakDuration: 0 };
    expect(scheduledWorkMinutes(date, withoutLunch)).toBe(540);
    expect(attendanceWorkFraction(date, at("08:00"), at("15:00"), withoutLunch)).toBe(7 / 9);
  });

  it.each([
    ["MORNING", "08:00", "17:00", 0.5, false],
    ["AFTERNOON", "08:00", "17:00", 0.5, false],
    ["MORNING", "08:00", "12:00", 0.5, true],
    ["AFTERNOON", "13:00", "17:00", 0.5, true],
    ["MORNING", "13:00", "17:00", 0, false],
    ["AFTERNOON", "08:00", "12:00", 0, false],
    ["MORNING", "10:00", "15:00", 0.25, false],
    ["AFTERNOON", "10:00", "15:00", 0.25, false],
    ["MORNING", "07:00", "12:00", 0.5, true],
    ["MORNING", "11:00", "12:30", 0.125, true],
  ])("limits %s WFH authorization to the actual %s–%s overlap", (period, start, end, fraction, covered) => {
    expect(attendanceWfhCoverage(date, at(start), at(end), schedule, [period]))
      .toEqual({ workedFraction: fraction, coversAttendance: covered });
  });

  it("uses the configured half-day boundary and lunch instead of a fixed noon", () => {
    const custom = { ...schedule, standardCheckIn: "09:00", standardCheckOut: "18:00", lunchBreakStart: "13:00", lunchBreakEnd: "14:00" };
    expect(attendanceWfhCoverage(date, at("12:00"), at("16:00"), custom, ["MORNING"]))
      .toEqual({ workedFraction: 0.125, coversAttendance: false });
    expect(attendanceWfhCoverage(date, at("11:00"), at("13:00"), { ...schedule, lunchBreakDuration: 0 }, ["MORNING"]).workedFraction).toBe(1 / 9);
  });

  it("requires a completed pair for credit and treats two approved halves as a full WFH day", () => {
    expect(attendanceWfhCoverage(date, at("08:00"), null, schedule, ["MORNING"]))
      .toEqual({ workedFraction: 0, coversAttendance: true });
    expect(attendanceWfhCoverage(date, at("13:00"), null, schedule, ["MORNING"]))
      .toEqual({ workedFraction: 0, coversAttendance: false });
    for (const periods of [["FULL_DAY"], ["MORNING", "AFTERNOON"]]) {
      expect(attendanceWfhCoverage(date, at("08:00"), at("17:00"), schedule, periods))
        .toEqual({ workedFraction: 1, coversAttendance: true });
    }
    expect(attendanceWfhCoverage(date, at("08:00"), at("17:00"), schedule, []))
      .toEqual({ workedFraction: 0, coversAttendance: false });
  });
});
