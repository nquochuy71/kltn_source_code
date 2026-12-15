import { ALL_MENU_ITEMS } from "@/lib/menu-config";
import { describe, expect, it } from "vitest";
import { resolveShellPermissions } from "../resolve-shell-permissions";

describe("resolveShellPermissions", () => {
  it("keeps an explicitly empty effective permission list", () => {
    expect(
      resolveShellPermissions({
        effectivePermissions: [],
        roles: ["SALES"],
        rolePermissionsMap: { SALES: ["sales.view"] },
      })
    ).toEqual([]);
  });

  it("uses role permissions only for legacy callers without effective permissions", () => {
    expect(
      resolveShellPermissions({
        roles: ["SALES"],
        rolePermissionsMap: { SALES: ["sales.view", "sales.create"] },
      })
    ).toEqual(["sales.view", "sales.create"]);
  });
});


it("removes retired settings from navigation and keeps company/integrations independent", () => {
  expect(ALL_MENU_ITEMS.some(item => ["/settings/theme", "/settings/custom-fields"].includes(item.href))).toBe(false);
  for (const id of ["settings-company", "settings-google", "settings-email"]) {
    const item = ALL_MENU_ITEMS.find(item => item.id === id);
    expect(item).toBeDefined();
    expect(item?.visibilityParentId).toBeUndefined();
  }
});
