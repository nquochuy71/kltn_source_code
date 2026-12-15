import { describe, expect, it } from "vitest";
import {
  ALL_MENU_ITEMS,
  findActiveMenuItem,
  resolveVisibleMenuModules,
} from "../menu-config";
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSIONS_REGISTRY,
  normalizeStoredRolePermissions,
} from "../permissions-registry";

describe("Canonical menu configuration", () => {
  it("places knowledge immediately before AI configuration and hides management from ordinary chat users", () => {
    const modules = resolveVisibleMenuModules({ id: "curator", role: "MANAGER", permissions: ["ai.configure"] });
    const items = modules.find((module) => module.id === "assistant")?.items ?? [];
    const knowledgeIndex = items.findIndex((item) => item.id === "assistant-knowledge");
    expect(knowledgeIndex).toBeGreaterThanOrEqual(0);
    expect(items[knowledgeIndex + 1]?.id).toBe("assistant-settings");
    expect(findActiveMenuItem("/assistant/knowledge")?.id).toBe("assistant-knowledge");
    const ordinary = resolveVisibleMenuModules({ id: "staff", role: "ACCOUNTANT", permissions: ["ai.chat"] });
    expect(ordinary.find((module) => module.id === "assistant")?.items.some((item) => item.id === "assistant-knowledge")).toBe(false);
  });
  it("keeps every menu id and route unique", () => {
    const ids = ALL_MENU_ITEMS.map((item) => item.id);
    const routes = ALL_MENU_ITEMS.map((item) => item.href);

    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(routes).size).toBe(routes.length);
  });

  it("does not expose the retired internal payroll route", () => {
    expect(ALL_MENU_ITEMS.some((item) => item.href === "/hr/luong")).toBe(false);
  });

  it("keeps the retired trash feature unavailable with legacy permissions and menu settings", () => {
    const modules = resolveVisibleMenuModules(
      { id: "admin-user", role: "CEO", permissions: ["trash.view", "admin.view"] },
      { globalHiddenIds: [], roleMenuConfigs: { CEO: { trash: true } }, userMenuConfigs: { "admin-user": { trash: true } } },
    );
    expect(modules.flatMap(module => module.items).some(item => item.id === "trash" || item.href === "/trash")).toBe(false);
    expect(PERMISSIONS_REGISTRY.some(permission => permission.key === "trash.view")).toBe(false);
    for (const permissions of Object.values(DEFAULT_ROLE_PERMISSIONS)) {
      expect(permissions).not.toContain("trash.view");
    }
    expect(normalizeStoredRolePermissions("MANAGER", ["trash.view", "admin.view"])).toEqual(["admin.view"]);
  });

  it("groups business screens under one sidebar module", () => {
    const modules = resolveVisibleMenuModules({
      id: "sales-user",
      role: "SALES",
      permissions: ["sales.view", "crm.view", "contracts.view", "ai.chat"],
    });

    const business = modules.find((module) => module.id === "business");

    expect(business?.items.map((item) => item.id)).toEqual([
      "sales",
      "customers",
      "contracts",
    ]);
    expect(modules.some((module) => module.id === "operations")).toBe(false);
  });

  it("filters secondary navigation with effective permissions", () => {
    const modules = resolveVisibleMenuModules({
      id: "accountant-user",
      role: "ACCOUNTANT",
      permissions: ["tasks.view", "tasks.review"],
    });

    const operations = modules.find((module) => module.id === "operations");

    expect(operations?.items.map((item) => item.id)).toEqual(["tasks", "tasks-supervision", "tasks-review"]);
  });

  it("uses the most specific route as the active secondary item", () => {
    expect(findActiveMenuItem("/tasks")?.id).toBe("tasks-supervision");
    expect(findActiveMenuItem("/customers/customer-id/edit")?.id).toBe("customers");
    expect(findActiveMenuItem("/hr/nghi-phep/phe-duyet")?.id).toBe("hr-leave-approval");
    expect(findActiveMenuItem("/hr/bang-cong")?.id).toBe("hr-timesheet");
    expect(findActiveMenuItem("/hr/bang-cong-cua-toi")?.id).toBe("hr-my-timesheet");
    expect(findActiveMenuItem("/hr/nhan-vien/employee-id")?.id).toBe("hr");
    expect(findActiveMenuItem("/nghi-phep/lich-lam-viec")?.id).toBe("settings-work-calendar");
    expect(findActiveMenuItem("/nghi-phep/cau-hinh")?.id).toBe("settings-leave-types");
    expect(findActiveMenuItem("/messages")?.id).toBe("messages");
    expect(findActiveMenuItem("/settings/google")?.id).toBe("settings-google");
  });

  it("opens HR on employee records and keeps personal attendance available without HR access", () => {
    const hr = resolveVisibleMenuModules({ id: "hr-staff", role: "HR", permissions: ["hr.view"] }).find(module => module.id === "hr");
    expect(hr?.items[0].href).toBe("/hr/nhan-vien");
    expect(hr?.items.some(item => item.href === "/hr")).toBe(false);
    const selfService = resolveVisibleMenuModules({ id: "employee", role: "SALES", permissions: [] }).find(module => module.id === "hr");
    expect(selfService?.items[0].href).toBe("/hr/bang-cong-cua-toi");
  });

  it("preserves the HR visibility setting and old employee-only overrides", () => {
    const user = { id: "hr-user", role: "HR", permissions: ["hr.view"] };
    const hidden = resolveVisibleMenuModules(user, { globalHiddenIds: [], roleMenuConfigs: { HR: { hr: false } }, userMenuConfigs: {} });
    expect(hidden.some(module => module.id === "hr")).toBe(false);
    const employeeHidden = resolveVisibleMenuModules(user, { globalHiddenIds: [], roleMenuConfigs: { HR: { "hr-employees": false } }, userMenuConfigs: {} }).find(module => module.id === "hr");
    expect(employeeHidden?.items.some(item => item.href === "/hr/nhan-vien")).toBe(false);
    expect(employeeHidden?.items[0].href).toBe("/hr/bang-cong");
  });

  it("uses the admin query tab as the active secondary item", () => {
    expect(findActiveMenuItem("/admin")?.id).toBe("admin");
    expect(findActiveMenuItem("/admin", ALL_MENU_ITEMS, "tab=audit")?.id).toBe("admin-audit");
    expect(findActiveMenuItem("/admin", ALL_MENU_ITEMS, "tab=permissions")?.id).toBe("admin-access");
    expect(findActiveMenuItem("/admin", ALL_MENU_ITEMS, "tab=roles")?.id).toBe("admin-access");
    expect(findActiveMenuItem("/admin", ALL_MENU_ITEMS, "tab=access&view=permissions")?.id).toBe("admin-access");
    expect(findActiveMenuItem("/admin", ALL_MENU_ITEMS, "tab=menu")?.id).toBe("admin-menu");
  });

  it("requires the dedicated audit permission even when a manager can open admin", () => {
    const menu = (permissions: string[]) => resolveVisibleMenuModules({ id: "manager", role: "MANAGER", permissions })
      .flatMap((module) => module.items.map((item) => item.id));
    expect(menu(["admin.view"])).not.toContain("admin-audit");
    expect(menu(["admin.audit.view"])).toContain("admin-audit");
  });

  it("has a single permission entry instead of separate group and exception menus", () => {
    const items = ALL_MENU_ITEMS.filter(item => ["admin-access", "admin-roles", "admin-permissions"].includes(item.id));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: "admin-access", label: "Phân quyền", href: "/admin?tab=access" });
  });

  it.each(["settings.roles", "admin.permissions"])("keeps the combined entry reachable with only %s", permission => {
    const items = resolveVisibleMenuModules({ id: "staff", role: "ACCOUNTANT", permissions: [permission] }).flatMap(module => module.items);
    expect(items.some(item => item.id === "admin-access")).toBe(true);
  });

  it("does not grant permission administration through general admin access", () => {
    const items = resolveVisibleMenuModules({ id: "staff", role: "ACCOUNTANT", permissions: ["admin.view"] }).flatMap(module => module.items);
    expect(items.some(item => item.id === "admin-access")).toBe(false);
  });

  it("shows personal HR self-service to every signed-in role", () => {
    const modules = resolveVisibleMenuModules({
      id: "ordinary-user",
      role: "SALES",
      permissions: [],
    });
    const hrItems = modules.find((module) => module.id === "hr")?.items.map((item) => item.id);

    expect(hrItems).toContain("hr-my-timesheet");
    expect(hrItems).not.toContain("hr-leave");
    expect(modules.find((module) => module.id === "leave")?.items.map((item) => item.id))
      .toEqual(["hr-leave", "leave-allocations"]);
  });

  it("shows internal messaging to every signed-in role", () => {
    const modules = resolveVisibleMenuModules({
      id: "ordinary-user",
      role: "SALES",
      permissions: [],
    });

    expect(modules.find((module) => module.id === "messages")?.items.map((item) => item.id))
      .toEqual(["messages"]);
  });

  it("separates personal leave from leave approval permission", () => {
    const modules = resolveVisibleMenuModules({
      id: "leave-approver",
      role: "MANAGER",
      permissions: ["hr.leave.approve"],
    });
    const leaveItems = modules.find((module) => module.id === "leave")?.items.map((item) => item.id);

    expect(leaveItems).toEqual(["hr-leave", "hr-leave-approval", "leave-allocations"]);
    expect(DEFAULT_ROLE_PERMISSIONS.ACCOUNTANT).not.toContain("hr.leave.approve");
    expect(DEFAULT_ROLE_PERMISSIONS.HR).toContain("hr.leave.approve");
  });

  it("keeps leave approval available to HR without granting leave configuration", () => {
    const modules = resolveVisibleMenuModules({
      id: "hr-user",
      role: "HR",
      permissions: DEFAULT_ROLE_PERMISSIONS.HR,
    });

    expect(modules.find((module) => module.id === "leave")?.items.map((item) => item.id))
      .toEqual(["hr-leave", "hr-leave-approval", "leave-allocations"]);
    expect(DEFAULT_ROLE_PERMISSIONS.HR).not.toContain("hr.configure");
  });

  it("keeps leave accessible when the HR menu is hidden", () => {
    const modules = resolveVisibleMenuModules(
      { id: "staff", role: "SALES", permissions: [] },
      { globalHiddenIds: ["hr"], roleMenuConfigs: {}, userMenuConfigs: {} }
    );

    expect(modules.some((module) => module.id === "hr")).toBe(false);
    expect(modules.find((module) => module.id === "leave")?.items.map((item) => item.id))
      .toEqual(["hr-leave", "leave-allocations"]);
  });

  it("maps the legacy leave permission only for expected approver groups", () => {
    expect(normalizeStoredRolePermissions("HR", ["hr.leave"])).toContain("hr.leave.approve");
    expect(normalizeStoredRolePermissions("MANAGER", ["hr.leave"])).toContain("hr.leave.approve");
    expect(normalizeStoredRolePermissions("ACCOUNTANT", ["hr.leave"])).not.toContain("hr.leave.approve");
  });

  it("keeps group and menu administration inside the admin hub", () => {
    const modules = resolveVisibleMenuModules({
      id: "ceo-user",
      role: "CEO",
      permissions: [],
    });
    const system = modules.find((module) => module.id === "system");

    expect(system?.items.find((item) => item.id === "admin")?.href).toBe("/admin?tab=users");
    expect(system?.items.some((item) => item.id === "settings-roles")).toBe(false);
    expect(system?.items.some((item) => item.id === "settings-menu")).toBe(false);
  });

  it("places existing business configurations in their owning modules", () => {
    const modules = resolveVisibleMenuModules({
      id: "ceo-user",
      role: "CEO",
      permissions: [],
    });

    expect(modules.find((module) => module.id === "business")?.items.map((item) => item.id))
      .toContain("settings-services");
    expect(modules.find((module) => module.id === "operations")?.items.map((item) => item.id))
      .toContain("settings-sop");
    expect(modules.find((module) => module.id === "hr")?.items.map((item) => item.id))
      .toEqual(expect.arrayContaining([
        "settings-org",
        "settings-timekeeping",
      ]));
    expect(modules.find((module) => module.id === "leave")?.items.map((item) => item.id))
      .toEqual(expect.arrayContaining(["hr-leave", "hr-leave-approval", "settings-work-calendar", "settings-leave-types"]));

    const systemItemIds = modules.find((module) => module.id === "system")?.items.map((item) => item.id);
    expect(systemItemIds).not.toEqual(expect.arrayContaining([
      "settings-services",
      "settings-sop",
      "settings-org",
      "settings-work-calendar",
      "settings-timekeeping",
      "settings-leave-types",
    ]));

    expect(modules.find((module) => module.id === "business")?.groups.map((group) => group.id))
      .toEqual(["business-configuration"]);
    expect(modules.find((module) => module.id === "operations")?.groups.map((group) => group.id))
      .toEqual(["operations-configuration"]);
    expect(modules.find((module) => module.id === "hr")?.groups.map((group) => group.id))
      .toEqual(["hr-configuration"]);
    expect(modules.find((module) => module.id === "leave")?.groups.map((group) => group.id))
      .toEqual(["leave-configuration"]);
  });

  it("does not expose module configuration from legacy broad settings permissions", () => {
    const modules = resolveVisibleMenuModules({
      id: "manager-user",
      role: "MANAGER",
      permissions: ["sales.view", "tasks.view", "hr.view", "settings.view", "settings.sop"],
    });

    expect(modules.find((module) => module.id === "business")?.items.map((item) => item.id))
      .not.toContain("settings-services");
    expect(modules.find((module) => module.id === "operations")?.items.map((item) => item.id))
      .not.toContain("settings-sop");
    expect(modules.find((module) => module.id === "hr")?.items.map((item) => item.id))
      .not.toEqual(expect.arrayContaining([
        "settings-org",
        "settings-work-calendar",
        "settings-timekeeping",
      ]));
    expect(modules.find((module) => module.id === "leave")?.items.map((item) => item.id))
      .toEqual(["hr-leave", "leave-allocations"]);
    expect(modules.find((module) => module.id === "business")?.groups).toEqual([]);
    expect(modules.find((module) => module.id === "operations")?.groups).toEqual([]);
    expect(modules.find((module) => module.id === "hr")?.groups).toEqual([]);
  });

  it("reserves module configuration permissions for the CEO group by default", () => {
    const configurationPermissions = [
      "services.manage",
      "tasks.configure",
      "hr.configure",
      "settings.integrations",
    ];

    expect(DEFAULT_ROLE_PERMISSIONS.CEO).toEqual(expect.arrayContaining(configurationPermissions));
    for (const [role, permissions] of Object.entries(DEFAULT_ROLE_PERMISSIONS)) {
      if (role === "CEO") continue;
      for (const permission of configurationPermissions) {
        expect(permissions).not.toContain(permission);
      }
    }
  });

  it("shows module configuration when the dedicated permission is granted", () => {
    const modules = resolveVisibleMenuModules({
      id: "configuration-admin",
      role: "MANAGER",
      permissions: ["services.manage", "tasks.configure", "hr.configure"],
    });

    expect(modules.find((module) => module.id === "business")?.items.map((item) => item.id))
      .toEqual(["settings-services"]);
    expect(modules.find((module) => module.id === "operations")?.items.map((item) => item.id))
      .toEqual(["settings-sop"]);
    expect(modules.find((module) => module.id === "hr")?.items.map((item) => item.id))
      .toEqual([
        "hr-my-timesheet",
        "settings-org",
        "settings-timekeeping",
      ]);
    expect(modules.find((module) => module.id === "leave")?.items.map((item) => item.id))
      .toEqual(["hr-leave", "leave-allocations", "settings-work-calendar", "settings-leave-types"]);
    expect(modules.find((module) => module.id === "business")?.groups.map((group) => group.label))
      .toEqual(["Cấu hình"]);
    expect(modules.find((module) => module.id === "operations")?.groups.map((group) => group.label))
      .toEqual(["Cấu hình"]);
    expect(modules.find((module) => module.id === "hr")?.groups.map((group) => group.label))
      .toEqual(["Cấu hình"]);
    expect(modules.find((module) => module.id === "leave")?.groups.map((group) => group.label))
      .toEqual(["Cấu hình"]);
  });

  it("shows only the permitted admin configuration entry", () => {
    const modules = resolveVisibleMenuModules({
      id: "role-admin",
      role: "MANAGER",
      permissions: ["settings.roles"],
    });

    const systemItems = modules.find((module) => module.id === "system")?.items.map((item) => item.id);
    expect(systemItems).toContain("admin-access");
    expect(systemItems).not.toContain("admin");
  });

  it("keeps existing menu customization ids effective", () => {
    const modules = resolveVisibleMenuModules(
      {
        id: "sales-user",
        role: "SALES",
        permissions: ["sales.view", "crm.view", "contracts.view"],
      },
      {
        globalHiddenIds: [],
        roleMenuConfigs: { SALES: { customers: false } },
        userMenuConfigs: {},
      }
    );

    const business = modules.find((module) => module.id === "business");
    expect(business?.items.map((item) => item.id)).toEqual(["sales", "contracts"]);
  });

  it("applies an existing parent override to new secondary items", () => {
    const modules = resolveVisibleMenuModules(
      {
        id: "manager-user",
        role: "MANAGER",
        permissions: ["tasks.view", "tasks.assign", "tasks.review", "tasks.stuck"],
      },
      {
        globalHiddenIds: [],
        roleMenuConfigs: { MANAGER: { tasks: false } },
        userMenuConfigs: {},
      }
    );

    expect(modules.some((module) => module.id === "operations")).toBe(false);
  });
});
