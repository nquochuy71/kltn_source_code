import { describe, expect, it } from "vitest";
import { CalendarEventInputSchema, CalendarFeedInputSchema } from "../schema";

describe("calendar schemas", () => {
  const baseEvent = {
    title: "Họp rà soát hồ sơ", startDate: "2026-10-31", startTime: "09:00",
    endDate: "2026-10-31", endTime: "10:00", allDay: false,
    kind: "EVENT" as const, scope: "PERSONAL" as const, remindDaysBefore: 1,
  };

  it("requires a department for department-scoped events", () => {
    expect(CalendarEventInputSchema.safeParse({ ...baseEvent, scope: "DEPARTMENT" }).success).toBe(false);
    expect(CalendarEventInputSchema.safeParse({ ...baseEvent, scope: "DEPARTMENT", departmentId: "ckabc12345678901234567890" }).success).toBe(true);
  });

  it("rejects an inverted or excessive feed range", () => {
    expect(CalendarFeedInputSchema.safeParse({ from: "2026-11-01", to: "2026-10-31", scope: "MINE" }).success).toBe(false);
    expect(CalendarFeedInputSchema.safeParse({ from: "2026-01-01", to: "2027-03-10", scope: "MINE" }).success).toBe(false);
  });
});
