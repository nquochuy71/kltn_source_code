import { describe, expect, it } from "vitest";
import { formatDurationMinutes, hoursToMinutes } from "../duration";

describe("waiting durations", () => {
  it.each([[1, "1 phút"], [30, "30 phút"], [60, "1 giờ"], [90, "1 giờ 30 phút"], [121, "2 giờ 1 phút"], [1440, "24 giờ"], [5999, "99 giờ 59 phút"]] as const)("formats %i minutes without a time-of-day limit", (minutes, label) => {
    expect(formatDurationMinutes(minutes)).toBe(label);
    expect(hoursToMinutes(minutes / 60)).toBe(minutes);
  });
});
