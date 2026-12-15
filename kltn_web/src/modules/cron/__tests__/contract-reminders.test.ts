import { expect, it } from "vitest";
import { contractReminderMilestone } from "../constants";

it("uses the earliest end in Vietnam and only sends at configured milestones", () => {
  const contract = { expireAt: new Date("2026-12-31"), serviceEndAt: new Date("2026-11-12"), terminationDate: null };
  expect(contractReminderMilestone(contract, new Date("2026-11-12T16:59:59Z"))).toEqual({ daysDiff: 0, endDay: "2026-11-12" });
  expect(contractReminderMilestone(contract, new Date("2026-11-18T17:00:00Z"))?.daysDiff).toBe(-7);
  expect(contractReminderMilestone(contract, new Date("2026-11-22"))).toBeNull();
  expect(contractReminderMilestone(contract, new Date("2026-11-23"))).toBeNull();
});
