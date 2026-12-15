import { describe, expect, it } from "vitest";
import {
  changedPermissions,
  nextOverride,
  normalizeSearch,
  overrideGranted,
} from "../matrix-model";

describe("permission matrix draft semantics", () => {
  it("counts changed cells instead of clicks, array order or duplicate keys", () => {
    expect(changedPermissions(["view", "edit"], ["edit", "view", "view"])).toBe(
      0,
    );
    expect(changedPermissions(["view", "edit"], ["view", "delete"])).toBe(2);
  });
  it("cycles all three override states and returns to the original state", () => {
    expect(nextOverride("INHERIT")).toBe("ALLOW");
    expect(nextOverride("ALLOW")).toBe("DENY");
    expect(nextOverride("DENY")).toBe("INHERIT");
  });
  it("keeps inheritance distinct from explicit exceptions", () => {
    expect(overrideGranted(true, "INHERIT")).toBe(true);
    expect(overrideGranted(false, "INHERIT")).toBe(false);
    expect(overrideGranted(true, "DENY")).toBe(false);
    expect(overrideGranted(false, "ALLOW")).toBe(true);
  });
  it("matches Vietnamese permission and employee names without accents", () => {
    expect(normalizeSearch("  Điều chuyển Hợp đồng  ")).toBe(
      "dieu chuyen hop dong",
    );
  });
});
