"use server";

import { audit } from "@/lib/audit";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { auth } from "@/lib/auth";
import { revalidatePath, unstable_noStore as noStore } from "next/cache";
import { SystemMenuConfig, DEFAULT_MENU_CONFIG } from "@/lib/menu-config";
import { hasEffectivePermission } from "@/lib/rbac";

export async function getMenuConfigData() {
  noStore(); // Đảm bảo luôn đọc dữ liệu tươi mới từ DB, không bị dính cache Next.js

  let menuConfig: SystemMenuConfig = DEFAULT_MENU_CONFIG;

  try {
    const setting = await prisma.systemSetting.findUnique({
      where: { key: "menu_config" },
    });
    if (setting?.value) {
      const parsed = JSON.parse(setting.value);
      menuConfig = {
        globalHiddenIds: parsed.globalHiddenIds || [],
        roleMenuConfigs: parsed.roleMenuConfigs || {},
        userMenuConfigs: parsed.userMenuConfigs || {},
      };
    }
  } catch (error) {
    console.error("Error reading menu_config:", error);
  }

  const users = await prisma.user.findMany({
    where: { active: true, deletedAt: null },
    select: { id: true, name: true, email: true, role: true },
    orderBy: { name: "asc" },
  });

  return { menuConfig, users };
}

const menuConfigSchema = z.object({
  globalHiddenIds: z.array(z.string()),
  roleMenuConfigs: z.record(z.string(), z.record(z.string(), z.boolean())),
  userMenuConfigs: z.record(z.string(), z.record(z.string(), z.boolean())),
});

async function persistMenuConfig(userId: string, config: SystemMenuConfig, reset: boolean) {
  const payload = JSON.stringify(config);
  await prisma.$transaction(async (tx) => {
    const current = await tx.systemSetting.findUnique({ where: { key: "menu_config" } });
    if (current?.value === payload || (!current && payload === JSON.stringify(DEFAULT_MENU_CONFIG))) return;
    const setting = await tx.systemSetting.upsert({
      where: { key: "menu_config" },
      update: { value: payload },
      create: { key: "menu_config", value: payload },
    });
    await audit({
      action: reset ? "settings.menu.reset" : "settings.menu.update",
      userId, entityType: "SystemSetting", entityId: setting.key,
      detail: { meta: {
        hiddenCount: config.globalHiddenIds.length,
        roleConfigCount: Object.keys(config.roleMenuConfigs).length,
        userConfigCount: Object.keys(config.userMenuConfigs).length,
      } },
    }, tx);
  }, { isolationLevel: "Serializable" });
}

export async function saveMenuConfigAction(config: SystemMenuConfig) {
  const session = await auth();
  if (!session?.user?.id) {
    return { success: false, error: "Vui lòng đăng nhập để thực hiện thao tác." };
  }

  // Tra cứu role thực tế từ DB để tránh dính stale session JWT
  const dbUser = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { role: true },
  });

  const canManage = 
    dbUser && 
    (dbUser.role === "CEO" || await hasEffectivePermission(session.user.id, "settings.menu", dbUser.role));

  if (!canManage) {
    return { success: false, error: "Bạn không có quyền thay đổi cấu hình hiển thị Menu (yêu cầu quyền settings.menu)." };
  }

  try {
    const parsed = menuConfigSchema.safeParse(config);
    if (!parsed.success) return { success: false, error: "Cấu hình menu không hợp lệ." };
    await persistMenuConfig(session.user.id, parsed.data, false);

    revalidatePath("/settings/menu", "page");
    revalidatePath("/settings/roles", "page");
    revalidatePath("/", "layout");
    return { success: true, message: "Đã cập nhật cấu hình menu hệ thống thành công!" };
  } catch (error) {
    return { success: false, error: (error as Error).message || "Lỗi khi lưu cấu hình menu" };
  }
}

export async function resetMenuConfigAction() {
  const session = await auth();
  if (!session?.user?.id) {
    return { success: false, error: "Vui lòng đăng nhập để thực hiện thao tác." };
  }

  const dbUser = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { role: true },
  });

  const canManage = 
    dbUser && 
    (dbUser.role === "CEO" || await hasEffectivePermission(session.user.id, "settings.menu", dbUser.role));

  if (!canManage) {
    return { success: false, error: "Bạn không có quyền đặt lại cấu hình Menu (yêu cầu quyền settings.menu)." };
  }

  try {
    await persistMenuConfig(session.user.id, DEFAULT_MENU_CONFIG, true);

    revalidatePath("/settings/menu", "page");
    revalidatePath("/settings/roles", "page");
    revalidatePath("/", "layout");
    return { success: true, message: "Đã khôi phục cấu hình Menu mặc định thành công!" };
  } catch (error) {
    return { success: false, error: (error as Error).message || "Lỗi khi đặt lại menu" };
  }
}
