import { describe, expect, it } from "vitest";
import { leaveRequestDetailActions } from "../leave-request-detail";
import { leaveNotificationSummary, leaveRequestDetailHref } from "../leave-display";
import { canPreviewLeaveEvidence } from "../leave-evidence-display";
import type { LeaveRequestListItem } from "../leave-service";

const detail = (status: LeaveRequestListItem["status"], isOwner = false, canApprove = false, canReviewCancellation = false) => ({
  request: { status } as LeaveRequestListItem, isOwner, canApprove, canReviewCancellation,
});

describe("request detail navigation and action visibility", () => {
  it("keeps each list's detail URL and escapes the request identifier", () => {
    expect(leaveRequestDetailHref("request-1", true)).toBe("/hr/nghi-phep/phe-duyet/request-1");
    expect(leaveRequestDetailHref("request/a")).toBe("/hr/nghi-phep/request%2Fa");
  });
  it("offers approval only when the server grants the capability", () => {
    expect(leaveRequestDetailActions(detail("PENDING", false, true))).toEqual(["APPROVED", "REJECTED"]);
    expect(leaveRequestDetailActions(detail("PENDING"))).toEqual([]);
    expect(leaveRequestDetailActions(detail("APPROVED", false, true))).toEqual([]);
  });
  it("limits withdrawal and cancellation requests to the owner", () => {
    expect(leaveRequestDetailActions(detail("PENDING", true))).toEqual(["WITHDRAW"]);
    expect(leaveRequestDetailActions(detail("APPROVED", true))).toEqual(["REQUEST_CANCEL"]);
    expect(leaveRequestDetailActions(detail("APPROVED"))).toEqual([]);
  });
  it("handles cancellation review separately from ordinary approval", () => {
    expect(leaveRequestDetailActions(detail("CANCEL_REQUESTED", false, false, true))).toEqual(["APPROVE_CANCEL", "REJECT_CANCEL"]);
    expect(leaveRequestDetailActions(detail("CANCEL_REQUESTED", true))).toEqual([]);
    expect(leaveRequestDetailActions(detail("CANCELLED", true, true, true))).toEqual([]);
  });
  it("offers completion of a pending cancellation to an owner with direct cancellation permission", () => {
    expect(leaveRequestDetailActions({ ...detail("CANCEL_REQUESTED", true), canCancelDirectly: true })).toEqual(["REQUEST_CANCEL"]);
    expect(leaveRequestDetailActions({ ...detail("CANCEL_REQUESTED"), canCancelDirectly: true })).toEqual([]);
  });
  it("never offers active content or unsupported file types for inline preview", () => {
    for (const mime of ["application/pdf", "image/png", "image/jpeg"]) expect(canPreviewLeaveEvidence(mime)).toBe(true);
    for (const mime of ["text/html", "image/svg+xml", "application/javascript", "application/octet-stream", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"]) expect(canPreviewLeaveEvidence(mime)).toBe(false);
  });
});

describe("leave notification summaries", () => {
  it.each([["MORNING", "Buổi sáng"], ["AFTERNOON", "Buổi chiều"]] as const)("identifies a half-day %s request", (period, label) => {
    expect(leaveNotificationSummary({ label: "Nghỉ phép năm", daysCount: 0.5, period, startDate: "2026-11-09", endDate: "2026-11-09" }))
      .toBe(`Nghỉ phép năm · 0,5 ngày · ${label} · 09/11/2026`);
  });
  it("formats stored date-only values and custom leave types across a year boundary", () => {
    expect(leaveNotificationSummary({ label: "Nghỉ bù", daysCount: 2, period: "FULL_DAY", startDate: new Date("2026-12-31T00:00:00Z"), endDate: new Date("2027-01-01T00:00:00Z") }))
      .toBe("Nghỉ bù · 2 ngày · Cả ngày · 31/12/2026 – 01/01/2027");
  });
});
