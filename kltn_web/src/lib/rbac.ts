import type { Role, Prisma } from "@prisma/client";
import { prisma } from "./db";
import {
  DEFAULT_ROLE_PERMISSIONS,
  normalizeStoredRolePermissions,
} from "./permissions-registry";
import { ForbiddenError } from "./errors";

// Node.js hot-reload safe global cache for RBAC role-permissions matrix
const isCorePermission = (key: string) => /^(sales|crm|contracts|tasks|services)\./.test(key);

type RbacCache = {
  matrix: Record<string, string[]> | null;
};

const globalCache = globalThis as unknown as {
  rbacCache: RbacCache | undefined;
};

if (!globalCache.rbacCache) {
  globalCache.rbacCache = { matrix: null };
}

/**
 * Xóa cache phân quyền khi có sự thay đổi từ trang quản trị
 */
export function invalidateRbacCache(): void {
  if (globalCache.rbacCache) {
    globalCache.rbacCache.matrix = null;
  }
}

/**
 * Lấy danh sách Vai trò & Phân quyền từ Database có Cache.
 * Tự động Self-Seed các Vai trò Hệ thống mặc định nếu Database chưa được khởi tạo.
 */
export async function getCachedRolePermissions(): Promise<Record<string, string[]>> {
  if (globalCache.rbacCache?.matrix) {
    return globalCache.rbacCache.matrix;
  }

  try {
    let dbRoles = await prisma.customRole.findMany({
      include: { permissions: true },
    });

    // Nếu bảng DB chưa có dữ liệu vai trò, tiến hành tự động khởi tạo mặc định (Self-Seed)
    if (dbRoles.length === 0) {
      const SYSTEM_ROLES = [
        { code: "CEO", name: "Ban Giám Đốc (CEO)", description: "Toàn quyền điều hành và quản trị hệ thống", isSystem: true },
        { code: "MANAGER", name: "Trưởng Bộ Phận / Quản Lý", description: "Quản lý nhân sự và giám sát công việc thuộc bộ phận", isSystem: true },
        { code: "ACCOUNTANT", name: "Kế Toán Dịch Vụ", description: "Xử lý hồ sơ, chứng từ và kê khai thuế cho khách hàng", isSystem: true },
        { code: "SALES", name: "Kinh Doanh (Sales)", description: "Tìm kiếm cơ hội, tư vấn và lập báo giá hợp đồng", isSystem: true },
        { code: "FINANCE", name: "Kế Toán Nội Bộ", description: "Quản lý thu chi, công nợ và đối soát tài chính công ty", isSystem: true },
        { code: "HR", name: "Quản Trị Nhân Sự", description: "Quản lý hồ sơ nhân viên, chấm công và đơn từ", isSystem: true },
      ];

      await prisma.$transaction(async (tx) => {
        for (const r of SYSTEM_ROLES) {
          await tx.customRole.upsert({
            where: { code: r.code },
            create: {
              code: r.code,
              name: r.name,
              description: r.description,
              isSystem: r.isSystem,
              permissions: {
                create: (DEFAULT_ROLE_PERMISSIONS[r.code] ?? []).map((p) => ({
                  permission: p,
                })),
              },
            },
            update: {},
          });
        }
      });

      dbRoles = await prisma.customRole.findMany({
        include: { permissions: true },
      });
    }

    const matrix: Record<string, string[]> = {};
    for (const r of dbRoles) {
      matrix[r.code] = normalizeStoredRolePermissions(
        r.code,
        r.permissions.map((permission) => permission.permission)
      );
    }

    if (globalCache.rbacCache) {
      globalCache.rbacCache.matrix = matrix;
    }

    return matrix;
  } catch (error) {
    console.error("Error reading RBAC cached permissions from DB:", error);
    return DEFAULT_ROLE_PERMISSIONS;
  }
}

/**
 * Lấy danh sách tất cả các vai trò của một User (gồm vai trò chính + vai trò phụ M:N)
 */
export async function getUserRoles(userId: string, primaryRole: string): Promise<string[]> {
  try {
    const customUserRoles = await prisma.userRole.findMany({
      where: { userId },
      select: { roleCode: true },
    });
    return normalizeUserRoles(primaryRole, customUserRoles.map((r) => r.roleCode));
  } catch {
    return [primaryRole];
  }
}

/**
 * Chuẩn hóa nhóm quyền hiệu lực: nhóm chính luôn đứng đầu và không được lặp lại
 * trong danh sách nhóm bổ sung.
 */
export function normalizeUserRoles(primaryRole: string, supplementaryRoleCodes: string[]): string[] {
  return [primaryRole, ...Array.from(new Set(supplementaryRoleCodes.filter((code) => code !== primaryRole)))];
}

/**
 * Đọc quyền của vai trò (đồng bộ khi đã có customMatrix)
 */
export function getRolePermissions(roleCode: string, customMatrix?: Record<string, string[]>): string[] {
  if (customMatrix && customMatrix[roleCode]) {
    return customMatrix[roleCode];
  }
  return DEFAULT_ROLE_PERMISSIONS[roleCode] ?? [];
}

/**
 * Kiểm tra phân quyền đồng bộ (hỗ trợ single-role string hoặc multi-role string[])
 */
export function hasPermission(
  userRole: string | string[],
  permissionKey: string,
  customMatrix?: Record<string, string[]>
): boolean {
  const roles = Array.isArray(userRole) ? userRole : [userRole];
  if (roles.includes("CEO")) return true;

  for (const role of roles) {
    const permissions = getRolePermissions(role, customMatrix);
    if (permissions.includes(permissionKey)) {
      return true;
    }
  }
  return false;
}

/**
 * Kiểm tra phân quyền bất đồng bộ từ DB & Cache (hỗ trợ Multi-Role)
 */
export async function hasPermissionAsync(
  userId: string,
  primaryRole: string,
  permissionKey: string
): Promise<boolean> {
  return hasEffectivePermission(userId, permissionKey, primaryRole);
}

/**
 * Lấy danh sách quyền hiệu lực của User (kết hợp Roles + User Overrides)
 * Thứ tự ưu tiên: DENY trực tiếp > ALLOW trực tiếp > ALLOW từ vai trò > Không có quyền.
 */
export async function getUserEffectivePermissions(
  userId: string,
  primaryRole?: string
): Promise<string[]> {
  try {
    let role = primaryRole;
    if (!role) {
      const u = await prisma.user.findUnique({
        where: { id: userId },
        select: { role: true, active: true, deletedAt: true },
      });
      if (!u || !u.active || u.deletedAt) return [];
      role = u.role;
    }

    const roles = await getUserRoles(userId, role);
    if (roles.includes("CEO")) {
      // CEO có toàn quyền quản trị
      const matrix = await getCachedRolePermissions();
      const stored = matrix["CEO"] ?? DEFAULT_ROLE_PERMISSIONS["CEO"] ?? [];
      return Array.from(new Set([...stored, ...DEFAULT_ROLE_PERMISSIONS.CEO.filter(isCorePermission), "admin.audit.view"]));
    }

    const matrix = await getCachedRolePermissions();
    const allowedSet = new Set<string>();

    // 1. Nạp quyền từ các vai trò (chính + phụ)
    for (const r of roles) {
      const perms = matrix[r] ?? DEFAULT_ROLE_PERMISSIONS[r] ?? [];
      for (const p of perms) {
        if (p !== "admin.audit.view") allowedSet.add(p);
      }
    }

    // 2. Nạp và áp dụng quyền ghi đè trực tiếp (User Overrides)
    const overrides = await prisma.userPermissionOverride.findMany({
      where: { userId },
      select: { permission: true, effect: true },
    });

    // Preserve legacy resolution outside the core workflow; apply core DENY last.
    const orderedOverrides = [
      ...overrides.filter(o => !isCorePermission(o.permission) || o.effect !== "DENY"),
      ...overrides.filter(o => isCorePermission(o.permission) && o.effect === "DENY"),
    ];
    for (const ov of orderedOverrides) {
      const permission = ov.permission === "hr.leave" ? "hr.leave.approve" : ov.permission === "sales.configure" ? "services.manage" : ov.permission;
      if (ov.effect === "DENY") {
        allowedSet.delete(permission);
      } else if (ov.effect === "ALLOW") {
        allowedSet.add(permission);
      }
    }

    return Array.from(allowedSet);
  } catch (error) {
    console.error(`Lỗi khi tính quyền hiệu lực cho user ${userId}:`, error);
    return [];
  }
}

/**
 * Kiểm tra xem User có quyền hiệu lực đối với 1 chức năng cụ thể hay không
 */
export async function hasEffectivePermission(
  userId: string,
  permissionKey: string,
  primaryRole?: string
): Promise<boolean> {
  const effectivePermissions = await getUserEffectivePermissions(userId, primaryRole);
  return effectivePermissions.includes(permissionKey);
}

/**
 * Guard bảo vệ endpoint / server action — ném ForbiddenError nếu người dùng không đủ quyền
 */
export async function requirePermission(
  userId: string,
  primaryRole: string,
  permissionKey: string
): Promise<void> {
  // Refresh roles for the core workflow; preserve other modules' existing contract.
  const has = await hasEffectivePermission(userId, permissionKey, isCorePermission(permissionKey) ? undefined : primaryRole);
  if (!has) {
    throw new ForbiddenError(`Bạn không có quyền thực hiện thao tác này (${permissionKey})`);
  }
}

export async function requireEffectivePermission(
  userId: string,
  permissionKey: string,
  primaryRole?: string
): Promise<void> {
  // Refresh roles for the core workflow; preserve other modules' existing contract.
  const has = await hasEffectivePermission(userId, permissionKey, isCorePermission(permissionKey) ? undefined : primaryRole);
  if (!has) {
    throw new ForbiddenError(`Bạn không có quyền thực hiện thao tác này (${permissionKey})`);
  }
}

// ── Scope & Dynamic Helper functions cho các phân hệ ─────────────────────────

/**
 * Lấy danh sách toàn bộ ID nhân viên cấp dưới trực tiếp & gián tiếp (hậu duệ trong cây tổ chức)
 * Hỗ trợ nhiều tầng cấp bậc (1-2-4-8...) với cơ chế phát hiện chu trình an toàn.
 */
export async function getSubordinateUserIds(userId: string, maxDepth = 20): Promise<string[]> {
  const result: string[] = [];
  const visited = new Set<string>([userId]);
  let currentLevelIds = [userId];
  let depth = 0;

  while (currentLevelIds.length > 0 && depth < maxDepth) {
    depth++;
    const directReports: Array<{ id: string }> = await prisma.user.findMany({
      where: {
        supervisorId: { in: currentLevelIds },
        deletedAt: null,
      },
      select: { id: true },
    });

    const nextLevelIds: string[] = [];
    for (const report of directReports) {
      if (!visited.has(report.id)) {
        visited.add(report.id);
        result.push(report.id);
        nextLevelIds.push(report.id);
      }
    }
    currentLevelIds = nextLevelIds;
  }

  return result;
}

/**
 * Kiểm tra xem việc gán targetSupervisorId cho userId có tạo chu trình (cycle) trong cây tổ chức hay không.
 * Ví dụ: Không thể gán chính mình hoặc cấp dưới của mình làm quản lý của mình.
 */
export async function willCauseSupervisorCycle(userId: string, targetSupervisorId: string): Promise<boolean> {
  if (!targetSupervisorId) return false;
  if (userId === targetSupervisorId) return true;

  // Nếu targetSupervisorId nằm trong danh sách cấp dưới của userId -> Tạo chu trình!
  const descendants = await getSubordinateUserIds(userId);
  return descendants.includes(targetSupervisorId);
}

/**
 * Kiểm tra quyền xem toàn bộ khách hàng
 */
export async function canViewAllCustomers(userId: string, role: Role): Promise<boolean> {
  if (role === "CEO" || role === "SALES") return true;
  return hasEffectivePermission(userId, "crm.view_all", role);
}

/**
 * @deprecated Dùng canViewAllCustomers(userId, role) bất đồng bộ chính xác
 */
export function canBrowseAllCustomers(role: Role): boolean {
  return role === "CEO";
}

export function canEditCustomer(role: Role): boolean {
  return role === "CEO" || role === "MANAGER" || role === "SALES" || role === "ACCOUNTANT";
}

/**
 * Kiểm tra xem Actor có quyền cập nhật/chỉnh sửa một khách hàng cụ thể hay không:
 * - CEO: Toàn quyền cập nhật mọi khách hàng.
 * - Quản lý (MANAGER): Cập nhật khách mình quản lý, phụ trách, hoặc do cấp dưới của mình phụ trách/quản lý.
 * - Chuyên viên (Người phụ trách): Cập nhật khách mình phụ trách (assigneeId === userId) hoặc cấp dưới nếu có.
 * - Người thực hiện (Kế toán dịch vụ / Staff): CHỈ là executorId, KHÔNG có quyền cập nhật hồ sơ khách hàng.
 */
export async function canManageCustomerRecord(
  actor: { userId: string; role: Role },
  customer: { managerId?: string | null; assigneeId?: string | null; executorId?: string | null }
): Promise<boolean> {
  if (actor.role === "CEO") return true;

  const hasEditPerm = await hasEffectivePermission(actor.userId, "crm.edit", actor.role);
  if (!hasEditPerm) return false;
  if (await hasEffectivePermission(actor.userId, "crm.view_all", actor.role)) return true;

  const userId = actor.userId;
  if (customer.assigneeId === userId || customer.managerId === userId) {
    return true;
  }

  const subordinates = await getSubordinateUserIds(userId);
  if (subordinates.length > 0) {
    if (customer.assigneeId && subordinates.includes(customer.assigneeId)) {
      return true;
    }
    if (customer.managerId && subordinates.includes(customer.managerId)) {
      return true;
    }
  }

  return false;
}

export function canViewFinance(role: Role): boolean {
  return role === "CEO" || role === "MANAGER" || role === "FINANCE";
}

export type CustomerScopeFilter = "MINE" | "TEAM" | "ALL";

/**
 * Tính toán điều kiện Prisma.CustomerWhereInput dựa trên phân cấp tuyến quản lý (supervisorId)
 * và quyền hạn hiệu lực crm.view_all.
 *
 * @param actor Người dùng hiện tại ({ userId, role })
 * @param scopeFilter Bộ lọc phạm vi ("MINE": của tôi, "TEAM": cấp dưới, "ALL": toàn bộ trong phạm vi)
 */
export async function getCustomerScopeWhere(
  actor: { userId: string; role: Role },
  scopeFilter?: CustomerScopeFilter
): Promise<Prisma.CustomerWhereInput> {
  const base: Prisma.CustomerWhereInput = { deletedAt: null };
  const hasViewAll = await canViewAllCustomers(actor.userId, actor.role);

  // 1. Trường hợp có quyền xem toàn bộ (CEO hoặc có crm.view_all)
  if (hasViewAll) {
    if (scopeFilter === "MINE") {
      return {
        ...base,
        OR: [
          { assigneeId: actor.userId },
          { managerId: actor.userId },

          { executorId: actor.userId },
        ],
      };
    }

    if (scopeFilter === "TEAM") {
      const subordinates = await getSubordinateUserIds(actor.userId);
      if (subordinates.length === 0) {
        // Không có cấp dưới thì nhóm rỗng
        return { ...base, id: "__NONE__" };
      }
      return {
        ...base,
        OR: [
          { assigneeId: { in: subordinates } },
          { managerId: { in: subordinates } },

          { executorId: { in: subordinates } },
        ],
      };
    }

    // Mặc định hoặc "ALL": xem toàn công ty
    return base;
  }

  // 2. Trường hợp nhân sự thông thường (theo tuyến quản lý)
  const subordinates = await getSubordinateUserIds(actor.userId);

  if (scopeFilter === "MINE") {
    return {
      ...base,
      OR: [
        { assigneeId: actor.userId },
        { managerId: actor.userId },

        { executorId: actor.userId },
      ],
    };
  }

  if (scopeFilter === "TEAM") {
    if (subordinates.length === 0) {
      return { ...base, id: "__NONE__" };
    }
    return {
      ...base,
      OR: [
        { assigneeId: { in: subordinates } },
        { managerId: { in: subordinates } },

        { executorId: { in: subordinates } },
      ],
    };
  }

  // Mặc định hoặc "ALL": Của chính mình + Toàn bộ cấp dưới
  const accessibleIds = [actor.userId, ...subordinates];
  return {
    ...base,
    OR: [
      { assigneeId: { in: accessibleIds } },
      { managerId: { in: accessibleIds } },

      { executorId: { in: accessibleIds } },
    ],
  };
}

/**
 * Proxy tương thích cho các hàm đồng bộ legacy (không cho MANAGER hay FINANCE xem toàn bộ ngầm định)
 */
export function customerScopeWhere(userId: string, role: Role): Prisma.CustomerWhereInput {
  const base: Prisma.CustomerWhereInput = { deletedAt: null };
  if (role === "CEO") return base;
  return {
    ...base,
    OR: [
      { assigneeId: userId },
      { managerId: userId },

      { executorId: userId },
    ],
  };
}

export function canCreateTask(role: Role): boolean {
  return role === "CEO" || role === "MANAGER" || role === "ACCOUNTANT";
}

export function canManageTask(role: Role): boolean {
  return role === "CEO" || role === "MANAGER";
}

export function canViewAllData(role: Role): boolean {
  return role === "CEO";
}

/**
 * Kiểm tra xem Actor có quyền thao tác trên task này không:
 * - Role CEO: toàn quyền quản lý toàn firm
 * - Hoặc là Quản lý (managerId), Phụ trách (assigneeId), Người thực hiện (executorId) của task
 * - Hoặc Quản lý có subordinateIds chứa người được phân công của task
 */
export function isTaskWorker(
  actor: { userId: string; role: Role },
  task: { managerId?: string | null; assigneeId?: string | null; executorId?: string | null },
  subordinateIds?: string[],
): boolean {
  if (actor.role === "CEO") return true;
  if (
    task.managerId === actor.userId ||
    task.assigneeId === actor.userId ||
    task.executorId === actor.userId
  ) {
    return true;
  }
  if (subordinateIds && subordinateIds.length > 0) {
    return (
      (!!task.managerId && subordinateIds.includes(task.managerId)) ||
      (!!task.assigneeId && subordinateIds.includes(task.assigneeId)) ||
      (!!task.executorId && subordinateIds.includes(task.executorId))
    );
  }
  return false;
}
