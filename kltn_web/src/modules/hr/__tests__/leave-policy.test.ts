import { describe, expect, it } from "vitest";
import {
  calculateCalendarLeaveDays,
  canApproveLeaveTarget,
  hasOrganizationWideLeaveScope,
} from "../leave-policy";

describe("leave policy", () => {
  it("counts an inclusive leave period", () => {
    expect(calculateCalendarLeaveDays("2026-09-14", "2026-09-14")).toBe(1);
    expect(calculateCalendarLeaveDays("2026-09-14", "2026-09-16")).toBe(3);
  });

  it("rejects an invalid or reversed period", () => {
    expect(calculateCalendarLeaveDays("2026-09-16", "2026-09-14")).toBe(0);
    expect(calculateCalendarLeaveDays("invalid", "2026-09-14")).toBe(0);
  });

  it("gives CEO and HR organization-wide approval scope", () => {
    expect(hasOrganizationWideLeaveScope(["CEO"])).toBe(true);
    expect(hasOrganizationWideLeaveScope(["ACCOUNTANT", "HR"])).toBe(true);
    expect(hasOrganizationWideLeaveScope(["MANAGER"])).toBe(false);
  });

  it("allows a scoped approver to process only subordinate requests", () => {
    const common = {
      actorId: "manager-1",
      actorRoles: ["MANAGER"],
      subordinateUserIds: ["staff-1", "staff-2"],
    };

    expect(canApproveLeaveTarget({ ...common, targetUserId: "staff-1" })).toBe(true);
    expect(canApproveLeaveTarget({ ...common, targetUserId: "staff-3" })).toBe(false);
    expect(canApproveLeaveTarget({ ...common, targetUserId: "manager-1" })).toBe(false);
  });

  it("never allows self-approval, including CEO and HR", () => {
    expect(
      canApproveLeaveTarget({
        actorId: "hr-1",
        targetUserId: "hr-1",
        actorRoles: ["HR"],
        subordinateUserIds: [],
      })
    ).toBe(false);
  });
});
