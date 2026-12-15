// ─── Canonical application navigation & 3-tier visibility engine ────────────
// Sidebar modules, secondary navigation and menu customization all derive from
// this file so labels, routes and permissions cannot drift between components.

export type MenuItemDefinition = {
  id: string;
  moduleId: string;
  href: string;
  label: string;
  iconName: string;
  exact?: boolean;
  defaultQueryMatch?: boolean;
  visibilityParentId?: string;
  navigationGroupId?: string;
  requiredPermission: string;
  requiredAnyPermissions?: string[];
  defaultVisible: boolean;
};

export type MenuModuleDefinition = {
  id: string;
  label: string;
  iconName: string;
  groups?: MenuGroupDefinition[];
  items: MenuItemDefinition[];
};

export type MenuGroupDefinition = {
  id: string;
  label: string;
  iconName: string;
};

function menuItem(
  moduleId: string,
  item: Omit<MenuItemDefinition, "moduleId" | "defaultVisible"> & {
    defaultVisible?: boolean;
  }
): MenuItemDefinition {
  return { ...item, moduleId, defaultVisible: item.defaultVisible ?? true };
}

export const NAVIGATION_MODULES: MenuModuleDefinition[] = [
  {
    id: "overview",
    label: "Bảng điều khiển động",
    iconName: "BarChart3",
    items: [
      menuItem("overview", {
        id: "dashboards",
        href: "/dashboards",
        label: "Bảng điều khiển động",
        iconName: "BarChart3",
        requiredPermission: "",
      }),
    ],
  },
  {
    id: "calendar",
    label: "Lịch",
    iconName: "CalendarDays",
    items: [
      menuItem("calendar", {
        id: "calendar",
        href: "/calendar",
        label: "Lịch",
        iconName: "CalendarDays",
        requiredPermission: "",
      }),
    ],
  },
  {
    id: "messages",
    label: "Thảo luận",
    iconName: "MessageCircle",
    items: [
      menuItem("messages", {
        id: "messages",
        href: "/messages",
        label: "Thảo luận",
        iconName: "MessageCircle",
        requiredPermission: "",
      }),
    ],
  },
  {
    id: "business",
    label: "Bán hàng",
    iconName: "TrendingUp",
    groups: [
      { id: "business-configuration", label: "Cấu hình", iconName: "Settings" },
    ],
    items: [
      menuItem("business", {
        id: "sales",
        href: "/sales",
        label: "Cơ hội",
        iconName: "TrendingUp",
        requiredPermission: "sales.view",
      }),
      menuItem("business", {
        id: "customers",
        href: "/customers",
        label: "Khách hàng",
        iconName: "Users",
        requiredPermission: "crm.view",
      }),
      menuItem("business", {
        id: "contracts",
        href: "/contracts",
        label: "Hợp đồng",
        iconName: "FileText",
        requiredPermission: "contracts.view",
      }),
      menuItem("business", {
        id: "settings-services",
        href: "/settings/services",
        label: "Danh mục",
        iconName: "Package",
        navigationGroupId: "business-configuration",
        requiredPermission: "services.manage",
      }),
    ],
  },
  {
    id: "operations",
    label: "Vận hành dịch vụ",
    iconName: "CheckSquare",
    groups: [
      { id: "operations-configuration", label: "Cấu hình", iconName: "Settings" },
    ],
    items: [
      menuItem("operations", {
        id: "tasks",
        href: "/work",
        label: "Việc của tôi",
        iconName: "UserCheck",
        exact: true,
        requiredPermission: "tasks.view",
      }),
      menuItem("operations", {
        id: "tasks-supervision",
        href: "/tasks",
        label: "Bảng công việc",
        iconName: "LayoutGrid",
        visibilityParentId: "tasks",
        requiredPermission: "tasks.view",
      }),
      menuItem("operations", {
        id: "tasks-review",
        href: "/work/review",
        label: "Chờ duyệt",
        iconName: "CheckSquare",
        visibilityParentId: "tasks",
        requiredPermission: "tasks.view",
      }),
      menuItem("operations", {
        id: "tasks-stuck",
        href: "/work/stuck",
        label: "Vướng mắc",
        iconName: "AlertTriangle",
        visibilityParentId: "tasks",
        requiredPermission: "tasks.stuck",
      }),
      menuItem("operations", {
        id: "tasks-manager",
        href: "/work/manager",
        label: "Giám sát",
        iconName: "BarChart3",
        visibilityParentId: "tasks",
        requiredPermission: "tasks.assign",
      }),
      menuItem("operations", {
        id: "settings-sop",
        href: "/settings/sop",
        label: "Quy trình mẫu",
        iconName: "Settings",
        navigationGroupId: "operations-configuration",
        requiredPermission: "tasks.configure",
      }),
    ],
  },
  {
    id: "finance",
    label: "Tài chính",
    iconName: "DollarSign",
    items: [
      menuItem("finance", {
        id: "finance",
        href: "/finance",
        label: "Tài chính",
        iconName: "DollarSign",
        requiredPermission: "finance.view",
      }),
    ],
  },
  {
    id: "hr",
    label: "Nhân sự & Chấm công",
    iconName: "UserCheck",
    groups: [
      { id: "hr-configuration", label: "Cấu hình", iconName: "Settings" },
    ],
    items: [
      menuItem("hr", {
        id: "hr",
        href: "/hr/nhan-vien",
        label: "Nhân sự",
        iconName: "Users",
        requiredPermission: "hr.view",
      }),
      menuItem("hr", {
        id: "hr-timesheet",
        href: "/hr/bang-cong",
        label: "Quản lý chấm công",
        iconName: "BarChart3",
        visibilityParentId: "hr",
        requiredPermission: "hr.view",
      }),
      menuItem("hr", {
        id: "hr-my-timesheet",
        href: "/hr/bang-cong-cua-toi",
        label: "Bảng công của tôi",
        iconName: "CalendarCheck2",
        visibilityParentId: "hr",
        requiredPermission: "",
      }),
      menuItem("hr", {
        id: "settings-org",
        href: "/settings/org",
        label: "Cơ cấu tổ chức",
        iconName: "Building2",
        navigationGroupId: "hr-configuration",
        requiredPermission: "hr.configure",
      }),
      menuItem("hr", {
        id: "settings-timekeeping",
        href: "/settings/timekeeping",
        label: "Quy tắc chấm công",
        iconName: "Clock",
        navigationGroupId: "hr-configuration",
        requiredPermission: "hr.configure",
      }),
    ],
  },
  {
    id: "leave",
    label: "Nghỉ phép",
    iconName: "CalendarDays",
    groups: [
      { id: "leave-configuration", label: "Cấu hình", iconName: "Settings" },
    ],
    items: [
      menuItem("leave", {
        id: "hr-leave",
        href: "/hr/nghi-phep",
        label: "Đơn của tôi",
        iconName: "Calendar",
        requiredPermission: "",
      }),
      menuItem("leave", {
        id: "hr-leave-approval",
        href: "/hr/nghi-phep/phe-duyet",
        label: "Phê duyệt đơn",
        iconName: "CalendarCheck2",
        requiredPermission: "hr.leave.approve",
      }),
      menuItem("leave", {
        id: "leave-allocations", href: "/nghi-phep/cap-phep", label: "Cấp phép", iconName: "CalendarPlus", requiredPermission: "",
      }),
      menuItem("leave", {
        id: "settings-work-calendar",
        href: "/nghi-phep/lich-lam-viec",
        label: "Nghỉ lễ",
        iconName: "Calendar",
        navigationGroupId: "leave-configuration",
        requiredPermission: "hr.configure",
      }),
      menuItem("leave", {
        id: "settings-leave-types",
        href: "/nghi-phep/cau-hinh",
        label: "Loại ngày nghỉ",
        iconName: "FileText",
        navigationGroupId: "leave-configuration",
        requiredPermission: "hr.configure",
      }),
    ],
  },
  {
    id: "assistant",
    label: "Trợ lý AI",
    iconName: "Bot",
    groups: [
      { id: "assistant-configuration", label: "Cấu hình", iconName: "Settings" },
    ],
    items: [
      menuItem("assistant", {
        id: "assistant",
        href: "/assistant",
        label: "Hỏi đáp",
        iconName: "Bot",
        requiredPermission: "ai.chat",
      }),
      menuItem("assistant", {
        id: "assistant-knowledge",
        href: "/assistant/knowledge",
        label: "Kho tri thức",
        iconName: "BookOpen",
        requiredPermission: "ai.configure",
      }),
      menuItem("assistant", {
        id: "assistant-settings",
        href: "/assistant/settings",
        label: "Nhà cung cấp & API Key",
        iconName: "Settings",
        navigationGroupId: "assistant-configuration",
        requiredPermission: "ai.configure",
      }),
    ],
  },
  {
    id: "system",
    label: "Quản trị hệ thống",
    iconName: "ShieldCheck",
    groups: [
      { id: "system-configuration", label: "Cấu hình", iconName: "Settings" },
    ],
    items: [
      menuItem("system", {
        id: "admin",
        href: "/admin?tab=users",
        label: "Tài khoản người dùng",
        iconName: "ShieldCheck",
        defaultQueryMatch: true,
        requiredPermission: "",
        requiredAnyPermissions: ["admin.view", "hr.view"],
      }),
      menuItem("system", {
        id: "admin-audit",
        href: "/admin?tab=audit",
        label: "Nhật ký truy vết",
        iconName: "History",
        requiredPermission: "admin.audit.view",
      }),
      menuItem("system", {
        id: "admin-access",
        href: "/admin?tab=access",
        label: "Phân quyền",
        iconName: "ShieldCheck",
        navigationGroupId: "system-configuration",
        requiredPermission: "",
        requiredAnyPermissions: ["settings.roles", "admin.permissions"],
      }),
      menuItem("system", {
        id: "admin-menu",
        href: "/admin?tab=menu",
        label: "Kiểm soát menu đa cấp",
        iconName: "Menu",
        navigationGroupId: "system-configuration",
        requiredPermission: "settings.menu",
      }),
      menuItem("system", {
        id: "settings-company",
        href: "/settings/company",
        label: "Thông tin công ty",
        iconName: "Building2",
        navigationGroupId: "system-configuration",
        requiredPermission: "settings.view",
      }),
      menuItem("system", {
        id: "settings-google",
        href: "/settings/google",
        label: "Tích hợp Google",
        iconName: "KeyRound",
        navigationGroupId: "system-configuration",
        requiredPermission: "settings.integrations",
      }),
      menuItem("system", {
        id: "settings-email",
        href: "/settings/email",
        label: "Cấu hình gửi mail",
        iconName: "Mail",
        navigationGroupId: "system-configuration",
        requiredPermission: "settings.integrations",
      }),
    ],
  },
];

/** Every route displayed by the application navigation. */
export const ALL_MENU_ITEMS: MenuItemDefinition[] = NAVIGATION_MODULES.flatMap(
  (module) => module.items
);

/**
 * Stable customization entries. Secondary items inherit their parent entry so
 * existing saved ids (tasks, hr, settings...) keep their original meaning.
 */
export const BASE_MENU_ITEMS: MenuItemDefinition[] = ALL_MENU_ITEMS.filter(
  (item) => !item.visibilityParentId
);

export type SystemMenuConfig = {
  globalHiddenIds: string[];
  roleMenuConfigs: Record<string, Record<string, boolean>>;
  userMenuConfigs: Record<string, Record<string, boolean>>;
};

export const DEFAULT_MENU_CONFIG: SystemMenuConfig = {
  globalHiddenIds: [],
  roleMenuConfigs: {},
  userMenuConfigs: {},
};

export type ResolvedMenuModule = Omit<MenuModuleDefinition, "items" | "groups"> & {
  items: MenuItemDefinition[];
  groups: MenuGroupDefinition[];
};

/**
 * Resolve visible leaf items by RBAC, then Global → Role → User menu settings.
 * Permission remains the hard security boundary: a display override cannot grant
 * access to a feature for which the user has no effective permission.
 */
export function resolveVisibleMenuItems(
  user: { id: string; role: string; permissions?: string[] },
  config: SystemMenuConfig = DEFAULT_MENU_CONFIG
): MenuItemDefinition[] {
  const userPermissions = new Set(user.permissions ?? []);
  const isCEO = user.role === "CEO";

  return ALL_MENU_ITEMS.filter((item) => {
    if (!isCEO) {
      if (item.requiredPermission && !userPermissions.has(item.requiredPermission)) return false;
      if (
        item.requiredAnyPermissions?.length &&
        !item.requiredAnyPermissions.some((permission) => userPermissions.has(permission))
      ) return false;
    }

    const visibilityIds = item.visibilityParentId
      ? [item.visibilityParentId, item.id]
      : [item.id];
    // Preserve the existing HR group toggle and older employee-only overrides.
    if (item.id === "hr") visibilityIds.push("hr-employees");
    const userConfig = config.userMenuConfigs[user.id];
    const roleConfig = config.roleMenuConfigs[user.role];
    const userOverride = visibilityIds
      .map((id) => userConfig?.[id])
      .find((value) => value !== undefined);
    if (userOverride !== undefined) return userOverride;

    const roleOverride = visibilityIds
      .map((id) => roleConfig?.[id])
      .find((value) => value !== undefined);
    if (roleOverride !== undefined) return roleOverride;

    if (visibilityIds.some((id) => config.globalHiddenIds.includes(id))) {
      const canManageAdmin =
        isCEO ||
        ["admin.audit.view", "admin.view", "admin.permissions", "settings.roles", "settings.menu", "hr.view"]
          .some((permission) => userPermissions.has(permission));
      const canManageSettings =
        isCEO || userPermissions.has("settings.view") || userPermissions.has("settings.menu");

      if (item.id === "admin" && canManageAdmin) {
        // Keep the admin entry reachable for administrators.
      } else if (visibilityIds.includes("settings") && canManageSettings) {
        // Keep the settings entry reachable for settings administrators.
      } else if (!isCEO) {
        return false;
      }
    }

    return item.defaultVisible;
  });
}

/** Resolve sidebar modules while preserving the visible secondary items. */
export function resolveVisibleMenuModules(
  user: { id: string; role: string; permissions?: string[] },
  config: SystemMenuConfig = DEFAULT_MENU_CONFIG
): ResolvedMenuModule[] {
  const visibleIds = new Set(resolveVisibleMenuItems(user, config).map((item) => item.id));

  return NAVIGATION_MODULES.map((module) => {
    const items = module.items.filter((item) => visibleIds.has(item.id));
    const visibleGroupIds = new Set(items.map((item) => item.navigationGroupId).filter(Boolean));

    return {
      ...module,
      items,
      groups: (module.groups ?? []).filter((group) => visibleGroupIds.has(group.id)),
    };
  }).filter((module) => module.items.length > 0);
}

export function isMenuItemActive(
  item: MenuItemDefinition,
  pathname: string,
  currentQuery = ""
): boolean {
  const [itemPath, itemQuery = ""] = item.href.split("?");
  const pathMatches = item.exact
    ? pathname === itemPath
    : pathname === itemPath || pathname.startsWith(`${itemPath}/`);

  if (!pathMatches) return false;
  if (!itemQuery) return true;

  const expectedParams = new URLSearchParams(itemQuery);
  const currentParams = new URLSearchParams(currentQuery);
  if (item.id === "admin-access" && ["roles", "permissions"].includes(currentParams.get("tab") ?? "")) currentParams.set("tab", "access");
  if (
    item.defaultQueryMatch &&
    Array.from(expectedParams.keys()).every((key) => !currentParams.has(key))
  ) {
    return true;
  }

  return Array.from(expectedParams.entries()).every(
    ([key, value]) => currentParams.get(key) === value
  );
}

export function findActiveMenuItem(
  pathname: string,
  items: MenuItemDefinition[] = ALL_MENU_ITEMS,
  currentQuery = ""
): MenuItemDefinition | undefined {
  return items
    .filter((item) => isMenuItemActive(item, pathname, currentQuery))
    .sort((a, b) => b.href.length - a.href.length)[0];
}
