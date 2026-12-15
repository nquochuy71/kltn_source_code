import { describe, expect, it } from "vitest";
import { getCurrentMonthPeriod, getPreviousMonthPeriod } from "../constants";

describe("cron business periods", () => {
  it("uses the current month in the Vietnam timezone for recurring invoices", () => {
    const instant = new Date("2025-12-31T18:00:00.000Z");
    expect(getCurrentMonthPeriod(instant)).toBe("2026-01");
  });

  it("keeps previous-month behavior for monthly task generation", () => {
    const instant = new Date("2025-12-31T18:00:00.000Z");
    expect(getPreviousMonthPeriod(instant)).toBe("2025-12");
  });
});
