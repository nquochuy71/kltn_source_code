import { describe, expect, it } from "vitest";
import { getMonthPickerPlacement } from "../month-picker-placement";

describe("month picker horizontal placement", () => {
  it("keeps the preferred left alignment when it fits", () => {
    expect(getMonthPickerPlacement({ left: 300, right: 440 }, { left: 0, right: 1280 }, "left"))
      .toEqual({ left: 0, width: 264 });
  });

  it("opens inward from a right-aligned manager or timesheet filter", () => {
    expect(getMonthPickerPlacement({ left: 1100, right: 1240 }, { left: 0, right: 1280 }, "right"))
      .toEqual({ left: -124, width: 264 });
  });

  it.each(["left", "right"] as const)("constrains %s alignment at the right edge", (align) => {
    const placement = getMonthPickerPlacement({ left: 1150, right: 1290 }, { left: 0, right: 1280 }, align);
    expect(1150 + placement.left + placement.width).toBe(1272);
  });

  it("does not overflow left when a right-aligned filter wraps on mobile", () => {
    expect(getMonthPickerPlacement({ left: 20, right: 160 }, { left: 0, right: 390 }, "right"))
      .toEqual({ left: -12, width: 264 });
  });

  it("respects the inner boundary of a clipped dashboard scroll container", () => {
    const anchor = { left: 1100, right: 1240 };
    const placement = getMonthPickerPlacement(anchor, { left: 240, right: 1200 }, "right");
    expect(anchor.left + placement.left + placement.width).toBe(1192);
  });

  it("reduces width when the visible container is narrower than the picker", () => {
    expect(getMonthPickerPlacement({ left: 30, right: 170 }, { left: 20, right: 260 }, "left"))
      .toEqual({ left: -2, width: 224 });
  });
});
