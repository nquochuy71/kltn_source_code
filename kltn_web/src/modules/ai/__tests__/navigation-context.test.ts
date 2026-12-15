import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: { systemSetting: { findUnique: vi.fn() } } }));
import { prisma } from "@/lib/db";
import { loadAiNavigationConfig } from "../navigation-context";
import { DEFAULT_MENU_CONFIG } from "@/lib/menu-config";

beforeEach(() => vi.resetAllMocks());
describe("live menu config for guidance", () => {
  it("loads only menu settings, without employees or business records", async () => {
    vi.mocked(prisma.systemSetting.findUnique).mockResolvedValue(null);
    expect(await loadAiNavigationConfig()).toEqual(DEFAULT_MENU_CONFIG);
    expect(prisma.systemSetting.findUnique).toHaveBeenCalledWith({ where: { key: "menu_config" }, select: { value: true } });
  });
  it("parses partial existing settings with defaults", async () => {
    vi.mocked(prisma.systemSetting.findUnique).mockResolvedValue({ value: '{"globalHiddenIds":["assistant-knowledge"]}' } as never);
    expect(await loadAiNavigationConfig()).toEqual({ ...DEFAULT_MENU_CONFIG, globalHiddenIds: ["assistant-knowledge"] });
  });
  it("does not silently present defaults as live visibility when settings fail", async () => {
    vi.mocked(prisma.systemSetting.findUnique).mockRejectedValue(new Error("database unavailable"));
    await expect(loadAiNavigationConfig()).rejects.toThrow();
    vi.mocked(prisma.systemSetting.findUnique).mockResolvedValue({ value: '{"userMenuConfigs":{"demo":{"assistant": "true"}}}' } as never);
    await expect(loadAiNavigationConfig()).rejects.toThrow();
  });
});
