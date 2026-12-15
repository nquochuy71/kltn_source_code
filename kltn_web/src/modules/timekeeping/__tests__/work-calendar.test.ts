import { describe, expect, it } from "vitest";
import { enumerateIsoDates, getMonthBounds, getWorkingDates, resolveWorkDate } from "../work-calendar";

const settings = [{ effectiveDate: "2026-01-01", workingDays: ["T2", "T3", "T4", "T5", "T6"], isActive: true }];

describe("work calendar policy", () => {
  it("enumerates an inclusive ISO date range", () => {
    expect(enumerateIsoDates("2026-09-11", "2026-09-13")).toEqual([
      "2026-09-11",
      "2026-09-12",
      "2026-09-13",
    ]);
  });

  it("applies weekly schedule and holiday overrides", () => {
    const exceptions = [{ date: "2026-09-14", name: "Nghỉ công ty", type: "COMPANY_OFF" as const }];
    expect(resolveWorkDate("2026-09-13", settings, exceptions).isWorkingDay).toBe(false);
    expect(resolveWorkDate("2026-09-14", settings, exceptions).isWorkingDay).toBe(false);
  });

  it("allows a makeup working day to override the weekend", () => {
    const exceptions = [{ date: "2026-09-13", name: "Làm bù", type: "WORKING_DAY" as const }];
    expect(resolveWorkDate("2026-09-13", settings, exceptions).isWorkingDay).toBe(true);
  });

  it("applies a full-day exception across the end of a month", () => {
    const exceptions = [{ date: "2026-09-30", endDate: "2026-10-02", name: "Nghỉ công ty", type: "COMPANY_OFF" as const }];
    expect(resolveWorkDate("2026-09-29", settings, exceptions).isWorkingDay).toBe(true);
    expect(resolveWorkDate("2026-10-01", settings, exceptions).isWorkingDay).toBe(false);
    expect(resolveWorkDate("2026-10-02", settings, exceptions).isWorkingDay).toBe(false);
    expect(resolveWorkDate("2026-10-05", settings, exceptions).isWorkingDay).toBe(true);
  });

  it("counts only scheduled work dates", () => {
    const exceptions = [
      { date: "2026-09-14", name: "Ngày nghỉ", type: "HOLIDAY" as const },
      { date: "2026-09-19", name: "Làm bù", type: "WORKING_DAY" as const },
    ];
    expect(getWorkingDates("2026-09-14", "2026-09-20", settings, exceptions)).toEqual([
      "2026-09-15",
      "2026-09-16",
      "2026-09-17",
      "2026-09-18",
      "2026-09-19",
    ]);
  });

  it("returns calendar month bounds", () => {
    expect(getMonthBounds("2028-02")).toEqual({ startDate: "2028-02-01", endDate: "2028-02-29" });
    expect(getMonthBounds("2028-13")).toBeNull();
  });
});
