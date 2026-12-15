import { describe, expect, it } from "vitest";
import { pageCount, parsePage } from "@/lib/pagination";

describe("table pagination parameters", () => {
  it("uses ten rows by default and accepts each shared page size", () => {
    expect(parsePage({})).toEqual({ page: 1, size: 10, skip: 0 });
    for (const size of [10, 25, 50, 100]) {
      expect(parsePage({ page: "3", size: String(size) })).toEqual({ page: 3, size, skip: size * 2 });
    }
  });
  it("normalizes invalid, negative and fractional pages and unsupported sizes", () => {
    for (const page of ["no", "0", "-2"]) expect(parsePage({ page, size: "12" })).toEqual({ page: 1, size: 10, skip: 0 });
    expect(parsePage({ page: "2.8" }).page).toBe(2);
    expect(parsePage({ page: "Infinity" }).page).toBe(1000000);
    expect(parsePage({ size: "12" }, 25).size).toBe(25);
  });
  it("retains one page for empty results and rounds up partial pages", () => {
    expect(pageCount(0, 10)).toBe(1);
    expect(pageCount(10, 10)).toBe(1);
    expect(pageCount(11, 10)).toBe(2);
  });
});
