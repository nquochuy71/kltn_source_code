"use server";

import { prisma } from "@/lib/db";
import { Role } from "@prisma/client";
import { auth } from "@/lib/auth";
import { revalidatePath, unstable_noStore as noStore } from "next/cache";
import {
  DEFAULT_ROLE_PERMISSIONS,
  normalizeStoredRolePermissions,
  PERMISSIONS_REGISTRY,
} from "@/lib/permissions-registry";
import { invalidateRbacCache, hasEffectivePermission } from "@/lib/rbac";
import { z } from "zod";

export type CustomRoleDef = {
  code: string;
  name: string;
  description?: string;
  isSystem?: boolean;
};

export type RolesPermissionsData = {
  customRoles: CustomRoleDef[];
  rolePermissions: Record<string, string[]>;
  users: RoleAssignableUser[];
};

export type RoleAssignableUser = {
  id: string;
  name: string;
  email: string;
  primaryRole: Role;
  departmentName?: string;
  jobTitleName?: string;
  supplementaryRoleCodes: string[];
};

const SaveRolePermissionsSchema = z.object({
  roleCode: z.string().trim().min(1),
  permissions: z.array(z.string().trim().min(1)).max(200),
});

const SetRoleMembersSchema = z.object({
  roleCode: z.string().trim().min(1),
  userIds: z.array(z.string().min(1)).max(500),
});
const CreateRoleSchema = z.object({
  code: z.string().trim().min(2, "Mã nhóm quyền tối thiểu 2 ký tự").max(50),
  name: z.string().trim().min(2, "Tên nhóm quyền tối thiểu 2 ký tự").max(100),
  description: z.string().trim().max(500).optional(),
});
const UpdateRoleSchema = z.object({
  roleCode: z.string().trim().min(1),
  name: z.string().trim().min(2, "Tên nhóm quyền tối thiểu 2 ký tự").max(100),
  description: z.string().trim().max(500).optional(),
});

const SYSTEM_ROLES: CustomRoleDef[] = [
  { code: "CEO", name: "Ban Giám Đốc (CEO)", description: "Toàn quyền điều hành và quản trị hệ thống", isSystem: true },
  { code: "MANAGER", name: "Trưởng Bộ Phận / Quản Lý", description: "Quản lý nhân sự và giám sát công việc thuộc bộ phận", isSystem: true },
  { code: "ACCOUNTANT", name: "Kế Toán Dịch Vụ", description: "Xử lý hồ sơ, chứng từ và kê khai thuế cho khách hàng", isSystem: true },
  { code: "SALES", name: "Kinh Doanh (Sales)", description: "Tìm kiếm cơ hội, tư vấn và lập báo giá hợp đồng", isSystem: true },
  { code: "FINANCE", name: "Kế Toán Nội Bộ", description: "Quản lý thu chi, công nợ và đối soát tài chính công ty", isSystem: true },
  { code: "HR", name: "Quản Trị Nhân Sự", description: "Quản lý hồ sơ nhân viên, chấm công và đơn từ", isSystem: true },
];

async function requireRolesReader() {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Vui lòng đăng nhập để xem nhóm quyền.");
  const user = await prisma.user.findFirst({
    where: { id: session.user.id, active: true, deletedAt: null },
    select: { id: true, role: true },
  });
  if (!user) throw new Error("Tài khoản không còn hoạt động.");
  const canRead =
    user.role === "CEO" ||
    (await hasEffectivePermission(user.id, "settings.roles", user.role)) ||
    (await hasEffectivePermission(user.id, "settings.menu", user.role)) ||
    (await hasEffectivePermission(user.id, "admin.view", user.role)) ||
    (await hasEffectivePermission(user.id, "hr.configure", user.role)) ||
    (await hasEffectivePermission(user.id, "hr.view", user.role));
  if (!canRead) throw new Error("Bạn không có quyền xem danh sách nhóm quyền.");
  return user;
}

async function requireRolesAdministrator() {
  const user = await requireRolesReader();
  const canManage =
    user.role === "CEO" ||
    (await hasEffectivePermission(user.id, "settings.roles", user.role));
  if (!canManage) throw new Error("Bạn không có quyền quản lý nhóm quyền.");
  return user;
}

export async function getRolesPermissionsData(): Promise<RolesPermissionsData> {
  noStore();
  await requireRolesReader();

  try {
    const [initialRoles, users] = await Promise.all([
      prisma.customRole.findMany({
        include: { permissions: true },
        orderBy: { createdAt: "asc" },
      }),
      prisma.user.findMany({
        where: { active: true, deletedAt: null },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          department: { select: { name: true } },
          position: { select: { name: true } },
          userRoles: { select: { roleCode: true } },
        },
        orderBy: { name: "asc" },
      }),
    ]);
    let dbRoles = initialRoles;

    // Nếu chưa khởi tạo vai trò trong DB, tự động seed mặc định
    if (dbRoles.length === 0) {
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
        orderBy: { createdAt: "asc" },
      });
    }

    const customRoles: CustomRoleDef[] = dbRoles.map((r) => ({
      code: r.code,
      name: r.name,
      description: r.description ?? undefined,
      isSystem: r.isSystem,
    }));

    const rolePermissions: Record<string, string[]> = {};
    for (const r of dbRoles) {
      rolePermissions[r.code] = normalizeStoredRolePermissions(
        r.code,
        r.permissions.map((permission) => permission.permission)
      );
    }

    return {
      customRoles,
      rolePermissions,
      users: users.map((user) => ({
        id: user.id,
        name: user.name,
        email: user.email,
        primaryRole: user.role,
        departmentName: user.department?.name,
        // Giữ tên trường DTO cho ma trận quyền; chức vụ hiện lấy từ Position.
        jobTitleName: user.position?.name,
        supplementaryRoleCodes: user.userRoles
          .map((membership) => membership.roleCode)
          .filter((roleCode) => roleCode !== user.role),
      })),
    };
  } catch (error) {
    console.error("Lỗi đọc ma trận phân quyền từ DB:", error);
    throw new Error("Không thể tải cấu hình nhóm quyền. Vui lòng thử lại; không dùng quyền mặc định thay cho dữ liệu đang lưu.");
  }
}

export async function saveRolePermissionsAction(roleCode: string, permissions: string[]) {
  try {
    const actor = await requireRolesAdministrator();
    const parsed = SaveRolePermissionsSchema.safeParse({ roleCode, permissions });
    if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." };
    roleCode = parsed.data.roleCode;
    permissions = Array.from(new Set(parsed.data.permissions));
    if (roleCode === "CEO") return { success: false, error: "Nhóm CEO luôn có toàn quyền và không thể chỉnh sửa." };
    if (permissions.includes("admin.audit.view")) {
      return { success: false, error: "Quyền xem nhật ký truy vết chỉ được cấp theo ngoại lệ tài khoản." };
    }
    const validKeys = new Set(PERMISSIONS_REGISTRY.map((permission) => permission.key));
    const invalidPermission = permissions.find((permission) => !validKeys.has(permission));
    if (invalidPermission) return { success: false, error: `Quyền ${invalidPermission} không tồn tại.` };
    // Đảm bảo roleCode tồn tại trong CustomRole DB
    let roleExist = await prisma.customRole.findUnique({ where: { code: roleCode } });
    if (!roleExist) {
      const sysDef = SYSTEM_ROLES.find((sr) => sr.code === roleCode);
      roleExist = await prisma.customRole.create({
        data: {
          code: roleCode,
          name: sysDef?.name ?? roleCode,
          description: sysDef?.description,
          isSystem: sysDef?.isSystem ?? false,
        },
      });
    }

    const oldPermissions = await prisma.rolePermission.findMany({
      where: { roleCode },
      select: { permission: true },
    });
    await prisma.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({ where: { roleCode } });
      await tx.rolePermission.createMany({
        data: permissions.map((p) => ({
          roleCode,
          permission: p,
        })),
      });
      await tx.auditLog.create({
        data: {
          userId: actor.id,
          action: "rbac.update_group_permissions",
          entityType: "CustomRole",
          entityId: roleCode,
          detail: `Cập nhật quyền nhóm ${roleCode}: ${oldPermissions.length} → ${permissions.length} quyền`,
        },
      });
    });

    // Invalidate in-memory RBAC Cache
    invalidateRbacCache();

    revalidatePath("/settings/roles", "page");
    revalidatePath("/settings/menu", "page");
    revalidatePath("/", "layout");
    return { success: true, message: `Đã cập nhật quyền cho nhóm ${roleCode}.` };
  } catch (error) {
    return { success: false, error: (error as Error).message || "Lỗi khi lưu phân quyền" };
  }
}

export async function setRoleMembersAction(roleCode: string, userIds: string[]) {
  try {
    const actor = await requireRolesAdministrator();
    const parsed = SetRoleMembersSchema.safeParse({ roleCode, userIds });
    if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." };
    const input = { roleCode: parsed.data.roleCode, userIds: Array.from(new Set(parsed.data.userIds)) };
    if (input.roleCode === "CEO") {
      return { success: false, error: "Nhóm CEO chỉ có thể được gán làm nhóm chính trong hồ sơ tài khoản." };
    }

    const [role, users, oldMemberships] = await Promise.all([
      prisma.customRole.findUnique({ where: { code: input.roleCode }, select: { code: true, name: true } }),
      prisma.user.findMany({
        where: { id: { in: input.userIds }, active: true, deletedAt: null },
        select: { id: true, role: true },
      }),
      prisma.userRole.findMany({
        where: { roleCode: input.roleCode },
        select: { userId: true },
      }),
    ]);
    if (!role) return { success: false, error: "Nhóm quyền không tồn tại." };
    if (users.length !== input.userIds.length) {
      return { success: false, error: "Danh sách chứa tài khoản không tồn tại hoặc đã ngừng hoạt động." };
    }

    const supplementaryUserIds = users
      .filter((user) => user.role !== input.roleCode && user.role !== "CEO")
      .map((user) => user.id);
    await prisma.$transaction(async (tx) => {
      await tx.userRole.deleteMany({ where: { roleCode: input.roleCode } });
      if (supplementaryUserIds.length > 0) {
        await tx.userRole.createMany({
          data: supplementaryUserIds.map((userId) => ({ userId, roleCode: input.roleCode })),
        });
      }
      await tx.auditLog.create({
        data: {
          userId: actor.id,
          action: "rbac.assign_group_members",
          entityType: "CustomRole",
          entityId: input.roleCode,
          detail: `Cập nhật thành viên nhóm ${role.name} (${input.roleCode}): ${oldMemberships.length} → ${supplementaryUserIds.length} thành viên bổ sung`,
        },
      });
    });

    invalidateRbacCache();
    revalidatePath("/admin", "page");
    revalidatePath("/", "layout");
    return { success: true, message: `Đã cập nhật thành viên bổ sung của nhóm ${role.name}.` };
  } catch (error) {
    return { success: false, error: (error as Error).message || "Không thể cập nhật thành viên nhóm quyền." };
  }
}

export async function createCustomRoleAction(input: { code: string; name: string; description?: string }) {
  try {
    const actor = await requireRolesAdministrator();
    const parsed = CreateRoleSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." };
    const cleanCode = parsed.data.code.toUpperCase().replace(/[^A-Z0-9_]/g, "_");
    const existing = await prisma.customRole.findUnique({ where: { code: cleanCode } });
    if (existing) {
      return { success: false, error: `Mã nhóm quyền ${cleanCode} đã tồn tại trong hệ thống.` };
    }

    await prisma.$transaction(async (tx) => {
      await tx.customRole.create({
        data: {
          code: cleanCode,
          name: parsed.data.name,
          description: parsed.data.description || "",
          isSystem: false,
        },
      });
      await tx.auditLog.create({
        data: {
          userId: actor.id,
          action: "rbac.create_group",
          entityType: "CustomRole",
          entityId: cleanCode,
          detail: `Tạo nhóm quyền tùy biến "${parsed.data.name}" (${cleanCode}) chưa có quyền mặc định`,
        },
      });
    });

    // Invalidate in-memory RBAC Cache
    invalidateRbacCache();

    revalidatePath("/settings/roles", "page");
    return { success: true, message: `Đã tạo nhóm quyền "${parsed.data.name}" (${cleanCode}).` };
  } catch (error) {
    return { success: false, error: (error as Error).message || "Lỗi khi tạo nhóm quyền" };
  }
}

export async function updateCustomRoleAction(roleCode: string, input: { name: string; description?: string }) {
  try {
    const actor = await requireRolesAdministrator();
    const parsed = UpdateRoleSchema.safeParse({ roleCode, ...input });
    if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." };
    const role = await prisma.customRole.findUnique({ where: { code: roleCode } });
    if (!role) {
      return { success: false, error: `Không tìm thấy nhóm quyền ${roleCode}.` };
    }

    await prisma.$transaction(async (tx) => {
      await tx.customRole.update({
        where: { code: roleCode },
        data: { name: parsed.data.name, description: parsed.data.description || "" },
      });
      await tx.auditLog.create({
        data: {
          userId: actor.id,
          action: "rbac.update_group",
          entityType: "CustomRole",
          entityId: roleCode,
          detail: `Đổi thông tin nhóm ${roleCode}: "${role.name}" → "${parsed.data.name}"`,
        },
      });
    });

    invalidateRbacCache();
    revalidatePath("/settings/roles", "page");
    return { success: true, message: `Đã cập nhật nhóm quyền "${parsed.data.name}".` };
  } catch (error) {
    return { success: false, error: (error as Error).message || "Lỗi khi cập nhật nhóm quyền" };
  }
}

export async function deleteCustomRoleAction(roleCode: string) {
  try {
    const actor = await requireRolesAdministrator();
    const parsedRoleCode = z.string().trim().min(1).safeParse(roleCode);
    if (!parsedRoleCode.success) return { success: false, error: "Mã nhóm quyền không hợp lệ." };
    roleCode = parsedRoleCode.data;
    const role = await prisma.customRole.findUnique({ where: { code: roleCode } });
    if (!role) {
      return { success: false, error: `Không tìm thấy nhóm quyền ${roleCode} để xóa.` };
    }

    if (role.isSystem) {
      return { success: false, error: "Không được phép xóa nhóm quyền mặc định của hệ thống." };
    }

    // Đếm số lượng nhân sự đang sử dụng vai trò này (ở cả User.role enum và bảng liên kết UserRole)
    const isSystemEnum = ["CEO", "MANAGER", "ACCOUNTANT", "SALES", "FINANCE", "HR"].includes(roleCode);
    const primaryUsersCount = isSystemEnum
      ? await prisma.user.count({
          where: { role: roleCode as Role, deletedAt: null },
        })
      : 0;
    const secondaryUsersCount = await prisma.userRole.count({
      where: { roleCode, user: { deletedAt: null } },
    });

    const totalUsers = primaryUsersCount + secondaryUsersCount;

    if (totalUsers > 0) {
      return {
        success: false,
        error: `Không thể xóa nhóm quyền này vì đang có ${totalUsers} nhân sự được gán. Vui lòng phân bổ lại trước.`,
      };
    }

    await prisma.$transaction(async (tx) => {
      await tx.customRole.delete({ where: { code: roleCode } });
      await tx.auditLog.create({
        data: {
          userId: actor.id,
          action: "rbac.delete_group",
          entityType: "CustomRole",
          entityId: roleCode,
          detail: `Xóa nhóm quyền tùy biến ${roleCode}`,
        },
      });
    });

    invalidateRbacCache();
    revalidatePath("/settings/roles", "page");
    revalidatePath("/settings/menu", "page");
    revalidatePath("/", "layout");

    return { success: true, message: `Đã xóa nhóm quyền ${roleCode}.` };
  } catch (error) {
    return { success: false, error: (error as Error).message || "Lỗi khi xóa nhóm quyền" };
  }
}

