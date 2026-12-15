"use server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  PERMISSION_MODULES,
  PERMISSIONS_REGISTRY,
  type PermissionDefinition,
} from "@/lib/permissions-registry";
import { getCachedRolePermissions, getUserRoles, hasEffectivePermission } from "@/lib/rbac";
import { PermissionEffect, Role } from "@prisma/client";
import { revalidatePath, unstable_noStore as noStore } from "next/cache";
import { z } from "zod";
import { normalizeOverrideEntries } from "@/lib/permission-override-display";

const OverrideEffectSchema = z.enum(["INHERIT", "ALLOW", "DENY"]);
const BatchOverrideSchema = z.object({
  targetUserId: z.string().min(1, "Thiếu tài khoản cần cấu hình"),
  overrides: z.record(z.string(), OverrideEffectSchema),
});

const PROTECTED_SELF_PERMISSIONS = new Set(["admin.permissions", "settings.roles"]);
const VALID_PERMISSION_KEYS = new Set(PERMISSIONS_REGISTRY.map((permission) => permission.key));

export type UserMatrixItem = {
  id: string;
  name: string;
  email: string;
  role: Role;
  secondaryRoles: string[];
  departmentName?: string;
  overrides: Record<string, "ALLOW" | "DENY">;
  rolePermissions: string[];
  effectivePermissions: string[];
};

export type AdminPermissionsMatrixData = {
  users: UserMatrixItem[];
  modules: { code: string; label: string }[];
  permissions: PermissionDefinition[];
  rolePermissions: Record<string, string[]>;
};

async function requirePermissionsAdministrator() {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Vui lòng đăng nhập để quản lý ngoại lệ quyền.");

  const actor = await prisma.user.findFirst({
    where: { id: session.user.id, active: true, deletedAt: null },
    select: { id: true, role: true },
  });
  const canManage =
    actor &&
    (actor.role === "CEO" ||
      (await hasEffectivePermission(actor.id, "admin.permissions", actor.role)));

  if (!actor || !canManage) throw new Error("Bạn không có quyền quản lý ngoại lệ quyền của tài khoản.");
  return actor;
}

export async function getAdminPermissionsMatrixData(): Promise<AdminPermissionsMatrixData> {
  noStore();
  await requirePermissionsAdministrator();

  const [dbUsers, dbOverrides, rolePermissions] = await Promise.all([
    prisma.user.findMany({
      where: { deletedAt: null, active: true },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        department: { select: { name: true } },
        userRoles: { select: { roleCode: true } },
      },
      orderBy: [{ role: "asc" }, { name: "asc" }],
    }),
    prisma.userPermissionOverride.findMany({
      where: { user: { active: true, deletedAt: null } },
      select: { userId: true, permission: true, effect: true },
    }),
    getCachedRolePermissions(),
  ]);

  const overridesByUser: Record<string, Record<string, "ALLOW" | "DENY">> = {};
  for (const override of dbOverrides) {
    overridesByUser[override.userId] ??= {};
    overridesByUser[override.userId][override.permission] = override.effect;
  }
  for (const userId of Object.keys(overridesByUser)) {
    overridesByUser[userId] = normalizeOverrideEntries(dbOverrides.filter(item => item.userId === userId));
  }

  const users = dbUsers.map<UserMatrixItem>((user) => {
    const secondaryRoles = user.userRoles
      .map((membership) => membership.roleCode)
      .filter((roleCode) => roleCode !== user.role);
    const allRoles = Array.from(new Set([user.role, ...secondaryRoles]));
    const overrides = overridesByUser[user.id] ?? {};
    const inheritedPermissions = new Set<string>();

    for (const roleCode of allRoles) {
      for (const permission of rolePermissions[roleCode] ?? []) inheritedPermissions.add(permission);
    }

    const isAuditCeo = allRoles.includes("CEO");
    if (isAuditCeo) inheritedPermissions.add("admin.audit.view");
    else inheritedPermissions.delete("admin.audit.view");

    const effectivePermissions = user.role === "CEO"
      ? new Set(PERMISSIONS_REGISTRY.map((permission) => permission.key))
      : new Set(inheritedPermissions);
    if (user.role !== "CEO") {
      for (const [permission, effect] of Object.entries(overrides)) {
        if (effect === "DENY") effectivePermissions.delete(permission);
        if (effect === "ALLOW") effectivePermissions.add(permission);
      }
    }

    if (isAuditCeo) effectivePermissions.add("admin.audit.view");

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      secondaryRoles,
      departmentName: user.department?.name,
      overrides,
      rolePermissions: Array.from(inheritedPermissions),
      effectivePermissions: Array.from(effectivePermissions),
    };
  });

  return { users, modules: PERMISSION_MODULES, permissions: PERMISSIONS_REGISTRY, rolePermissions };
}

export async function batchSaveUserPermissionOverridesAction(
  targetUserId: string,
  overrides: Record<string, "INHERIT" | "ALLOW" | "DENY">,
) {
  try {
    const actor = await requirePermissionsAdministrator();
    const parsed = BatchOverrideSchema.safeParse({ targetUserId, overrides });
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." };
    }

    const entries = Object.entries(parsed.data.overrides);
    if (entries.length === 0) return { success: true, message: "Không có thay đổi cần lưu." };

    const invalidKey = entries.find(([permission]) => !VALID_PERMISSION_KEYS.has(permission));
    if (invalidKey) {
      return { success: false, error: `Quyền ${invalidKey[0]} không tồn tại trong danh mục hệ thống.` };
    }
    if (actor.id === parsed.data.targetUserId && entries.some(([permission]) => PROTECTED_SELF_PERMISSIONS.has(permission))) {
      return { success: false, error: "Bạn không thể tự thay đổi quyền quản trị phân quyền của chính mình." };
    }

    const [target, currentOverrides] = await Promise.all([
      prisma.user.findFirst({
        where: { id: parsed.data.targetUserId, active: true, deletedAt: null },
        select: { id: true, name: true, email: true, role: true },
      }),
      prisma.userPermissionOverride.findMany({
        where: {
          userId: parsed.data.targetUserId,
          permission: { in: [...entries.map(([permission]) => permission), ...(entries.some(([permission]) => permission === "services.manage") ? ["sales.configure"] : [])] },
        },
        select: { permission: true, effect: true },
      }),
    ]);

    if (!target) return { success: false, error: "Không tìm thấy tài khoản cần cấu hình." };
    if (target.role === "CEO") {
      return { success: false, error: "Tài khoản CEO luôn có toàn quyền và không nhận ngoại lệ trực tiếp." };
    }

    const oldState = new Map(Object.entries(normalizeOverrideEntries(currentOverrides)));
    const actualChanges = entries.filter(
      ([permission, effect]) => (oldState.get(permission) ?? "INHERIT") !== effect,
    );
    if (actualChanges.some(([key]) => key === "admin.audit.view") &&
      !(await getUserRoles(actor.id, actor.role)).includes("CEO")) {
      return { success: false, error: "Chỉ CEO được thay đổi ngoại lệ quyền xem nhật ký truy vết." };
    }
    if (actualChanges.length === 0) return { success: true, message: "Không có thay đổi cần lưu." };

    const detail = actualChanges
      .map(([permission, effect]) => `${permission}: ${oldState.get(permission) ?? "INHERIT"} → ${effect}`)
      .join("; ");

    await prisma.$transaction(async (tx) => {
      for (const [permission, effect] of actualChanges) {
        if (permission === "services.manage") {
          await tx.userPermissionOverride.deleteMany({ where: { userId: target.id, permission: "sales.configure" } });
        }
        if (effect === "INHERIT") {
          await tx.userPermissionOverride.deleteMany({ where: { userId: target.id, permission } });
        } else {
          await tx.userPermissionOverride.upsert({
            where: { userId_permission: { userId: target.id, permission } },
            create: {
              userId: target.id,
              permission,
              effect: effect as PermissionEffect,
              createdBy: actor.id,
              updatedBy: actor.id,
            },
            update: { effect: effect as PermissionEffect, updatedBy: actor.id },
          });
        }
      }
      await tx.auditLog.create({
        data: {
          userId: actor.id,
          action: "rbac.update_user_exceptions",
          entityType: "UserPermissionOverride",
          entityId: target.id,
          detail: `Cập nhật ngoại lệ quyền cho ${target.name} (${target.email}): ${detail}`,
        },
      });
    });

    revalidatePath("/admin", "page");
    revalidatePath("/", "layout");
    return { success: true, message: `Đã lưu ${actualChanges.length} thay đổi ngoại lệ quyền cho ${target.name}.` };
  } catch (error) {
    return { success: false, error: (error as Error).message || "Không thể lưu ngoại lệ quyền." };
  }
}
