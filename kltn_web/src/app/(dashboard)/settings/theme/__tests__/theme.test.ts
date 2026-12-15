import { describe, it, expect, vi, beforeEach } from "vitest";
import { applyThemeVariables, applyThemeModeClass, getEffectiveThemeMode } from "@/lib/theme-presets";
import { saveThemeSettingAction } from "../actions";

vi.mock("server-only", () => ({}));

// Mock NextAuth
const mockUser = {
  id: "user-123",
  name: "Admin User",
  role: "CEO",
};

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(async () => ({
    user: mockUser,
  })),
}));

// Mock Prisma
vi.mock("@/lib/db", () => ({
  prisma: {
    systemSetting: {
      upsert: vi.fn(async () => ({ key: "theme_config", value: "{}" })),
    },
  },
}));

// Mock Audit
vi.mock("@/lib/audit", () => ({
  audit: vi.fn(async () => {}),
}));

// Mock revalidatePath
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

describe("Theme Configuration Unit Tests", () => {
  beforeEach(() => {
    mockUser.role = "CEO";
  });

  describe("getEffectiveThemeMode Helper", () => {
    it("should return light when mode is light", () => {
      expect(getEffectiveThemeMode("light")).toBe("light");
    });

    it("should keep light when legacy mode is dark", () => {
      expect(getEffectiveThemeMode("dark")).toBe("light");
    });

    it("should default to light if window.matchMedia is undefined in node environment", () => {
      expect(getEffectiveThemeMode("system")).toBe("light");
    });
  });

  describe("saveThemeSettingAction Server Action & RBAC", () => {
    const validPayload = JSON.stringify({
      id: "emerald",
      name: "Xanh Ngọc DHP",
      type: "standard",
      mode: "dark",
      primary: "#06923E",
      primaryHover: "#057a34",
      primaryLight: "#f0fdf4",
      accent: "#4ade80",
      badgeText: "#046229",
      darkBg: "#01230f",
    });

    it("should allow CEO role to save theme settings successfully", async () => {
      mockUser.role = "CEO";
      const result = await saveThemeSettingAction(validPayload);
      expect(result.success).toBe(true);
      expect(result.message).toContain("thành công");
    });

    it("should allow MANAGER role to save theme settings successfully", async () => {
      mockUser.role = "MANAGER";
      const result = await saveThemeSettingAction(validPayload);
      expect(result.success).toBe(true);
    });

    it("should reject SALES role with permission error", async () => {
      mockUser.role = "SALES";
      const result = await saveThemeSettingAction(validPayload);
      expect(result.success).toBe(false);
      expect(result.error).toContain("Bạn không có quyền");
    });

    it("should reject invalid mode values not in enum (e.g. 'custom_mode')", async () => {
      mockUser.role = "CEO";
      const invalidModePayload = JSON.stringify({
        id: "emerald",
        name: "Xanh Ngọc DHP",
        type: "standard",
        mode: "custom_mode",
        primary: "#06923E",
        primaryHover: "#057a34",
        primaryLight: "#f0fdf4",
        accent: "#4ade80",
        badgeText: "#046229",
      });

      const result = await saveThemeSettingAction(invalidModePayload);
      expect(result.success).toBe(false);
      expect(result.error).toContain("không hợp lệ");
    });

    it("should handle legacy theme JSON without mode and assign default system mode", async () => {
      mockUser.role = "CEO";
      const legacyPayload = JSON.stringify({
        id: "emerald",
        name: "Xanh Ngọc DHP",
        type: "standard",
        primary: "#06923E",
        primaryHover: "#057a34",
        primaryLight: "#f0fdf4",
        accent: "#4ade80",
        badgeText: "#046229",
      });

      const result = await saveThemeSettingAction(legacyPayload);
      expect(result.success).toBe(true);
    });
  });
});


describe("Fixed brand policy", () => {
  it("ignores old colors and removes dark class even with dark OS preference", () => {
    const setProperty = vi.fn();
    const remove = vi.fn();
    const matchMedia = vi.fn(() => ({ matches: true }));
    vi.stubGlobal("document", { documentElement: { style: { setProperty }, classList: { remove } } });
    vi.stubGlobal("window", { matchMedia });
    try {
      applyThemeVariables({ primary: "#ff0000", mode: "dark" });
      applyThemeModeClass("dark", "dark");
      expect(getEffectiveThemeMode("system", "dark")).toBe("light");
      expect(setProperty).toHaveBeenCalledWith("--color-brand-500", "#6F4E37");
      expect(remove).toHaveBeenCalledWith("dark");
      expect(matchMedia).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
