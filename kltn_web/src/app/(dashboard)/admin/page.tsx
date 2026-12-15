import { AuditLogsTab } from "@/modules/admin/components/AuditLogsTab";
import { auditKinds, parseAuditFilters, readAuditPage } from "@/modules/admin/audit-log-query";
import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { hasEffectivePermission } from "@/lib/rbac";
import { getAdminPermissionsMatrixData } from "@/modules/admin/permissions-actions";
import { getRolesPermissionsData } from "@/modules/settings/roles-actions";
import { getMenuConfigData } from "@/modules/settings/menu-actions";
import { getUsersAdminAction } from "@/modules/admin/user-actions";
import { PERMISSIONS_REGISTRY, PERMISSION_MODULES } from "@/lib/permissions-registry";
import { BASE_MENU_ITEMS } from "@/lib/menu-config";

import { PermissionWorkspace } from "@/components/permissions/PermissionWorkspace";
import { UserManagement } from "./UserManagement";
import { MenuConfigurator } from "@/app/(dashboard)/settings/menu/MenuConfigurator";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata = {
  title: "Quản trị Hệ thống | KLTN ERP/CRM",
  description: "Trung tâm quản trị tài khoản, nhóm quyền, ngoại lệ truy cập và điều hướng menu",
};

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/login");
  }

  const dbUser = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, role: true, active: true, deletedAt: true },
  });

  if (!dbUser || !dbUser.active || dbUser.deletedAt) {
    redirect("/login");
  }

  const isCEO = dbUser.role === "CEO";
  const [hasAdminView, hasAdminPermissions, hasSettingsRoles, hasSettingsMenu, hasHrView] = isCEO
    ? [true, true, true, true, true]
    : await Promise.all([
        hasEffectivePermission(dbUser.id, "admin.view", dbUser.role),
        hasEffectivePermission(dbUser.id, "admin.permissions", dbUser.role),
        hasEffectivePermission(dbUser.id, "settings.roles", dbUser.role),
        hasEffectivePermission(dbUser.id, "settings.menu", dbUser.role),
        hasEffectivePermission(dbUser.id, "hr.view", dbUser.role),
      ]);

  const tabAccess: Record<string, boolean> = {
    users: isCEO || hasAdminView || hasHrView,
    access: isCEO || hasAdminPermissions || hasSettingsRoles,
    permissions: isCEO || hasAdminPermissions,
    roles: isCEO || hasSettingsRoles,
    menu: isCEO || hasSettingsMenu,
    audit: await hasEffectivePermission(dbUser.id, "admin.audit.view", dbUser.role),
  };
  const canAccessAdmin = Object.values(tabAccess).some(Boolean);

  if (!canAccessAdmin) {
    redirect("/");
  }

  const params = await searchParams;
  const tab = typeof params.tab === "string" ? params.tab : "users";
  const view = params.view;
  if (tab === "roles" || tab === "permissions") redirect(`/admin?tab=access&view=${tab}`);
  if (!Object.hasOwn(tabAccess, tab) || !tabAccess[tab]) {
    const firstAllowedTab = Object.keys(tabAccess).find((key) => tabAccess[key]);
    redirect(firstAllowedTab ? `/admin?tab=${firstAllowedTab}` : "/");
  }

  // 0. Dữ liệu Tab: Quản lý Nhân sự & Tài khoản
  let usersData = null;
  if (tab === "users") {
    usersData = await getUsersAdminAction();
  }

  // 1. Dữ liệu Tab 1: Phân quyền trực tiếp nhân viên
  let matrixData = null;
  if (tab === "access" && tabAccess.permissions) {
    matrixData = await getAdminPermissionsMatrixData();
  }

  // 2. Dữ liệu Tab 2: Quản lý Vai trò (Custom Roles)
  let rolesData = null;
  if (tab === "access" && tabAccess.roles) {
    rolesData = await getRolesPermissionsData();
  }

  // 3. Dữ liệu Tab 3: Cấu hình Menu Đa cấp
  let menuData = null;
  let menuRolesData = null;
  if (tab === "menu") {
    [menuData, menuRolesData] = await Promise.all([
      getMenuConfigData(),
      getRolesPermissionsData(),
    ]);
  }

  const auditData = tab === "audit" ? await readAuditPage(parseAuditFilters(params)) : null;

  const pageTitleByTab: Record<string, string> = {
    users: "Tài khoản người dùng",
    access: "Phân quyền",
    menu: "Kiểm soát menu đa cấp",
    audit: "Nhật ký truy vết",
  };

  return (
    <div className="min-w-0 space-y-6 pb-16">
      {tab !== "users" && tab !== "audit" && (
        <header className="border-b border-zinc-200 pb-4 dark:border-zinc-800">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
              {pageTitleByTab[tab]}
            </h1>
          </div>
        </header>
      )}

      {/* ── Tab: Quản trị Nhân sự & Tài khoản ── */}
      {tab === "users" && usersData?.data && (
        <UserManagement
          initialUsers={usersData.data.users}
          departments={usersData.data.departments}
          positions={usersData.data.positions}
          currentUserId={dbUser.id}
          currentUserRole={dbUser.role}
        />
      )}

      {tab === "access" && (
        <PermissionWorkspace
          initialView={view === "permissions" && tabAccess.permissions ? "permissions" : tabAccess.roles ? "roles" : "permissions"}
          currentUserId={dbUser.id}
          overrides={matrixData ?? undefined}
          roles={rolesData ? {
            initialRoles: rolesData.customRoles,
            initialPermissions: rolesData.rolePermissions,
            initialUsers: rolesData.users,
            registry: PERMISSIONS_REGISTRY.filter((permission) => permission.key !== "admin.audit.view"),
            modules: PERMISSION_MODULES,
          } : undefined}
        />
      )}

      {/* ── Tab 3: Cấu hình Menu Đa cấp ── */}
      {tab === "menu" && menuData && menuRolesData && (
        <div className="space-y-4">
          <MenuConfigurator
            initialConfig={menuData.menuConfig}
            baseMenuItems={BASE_MENU_ITEMS}
            users={menuData.users}
            roles={menuRolesData.customRoles}
          />
        </div>
      )}

      {auditData && <AuditLogsTab data={auditData} kinds={auditKinds} />}
    </div>
  );
}
