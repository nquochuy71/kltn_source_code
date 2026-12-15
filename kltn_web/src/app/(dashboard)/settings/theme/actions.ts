"use server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { z } from "zod";
import { audit } from "@/lib/audit";

const themeConfigSchema = z.object({
  id: z.string().optional().default("custom"),
  name: z.string().optional().default("Tùy chỉnh"),
  type: z.string().optional().default("custom"),
  primary: z.string().min(1, "Màu primary không được để trống"),
  primaryHover: z.string().min(1, "Màu primaryHover không được để trống"),
  primaryLight: z.string().min(1, "Màu primaryLight không được để trống"),
  accent: z.string().min(1, "Màu accent không được để trống"),
  badgeText: z.string().min(1, "Màu badgeText không được để trống"),
  darkBg: z.string().optional(),
  mode: z.enum(["light", "dark", "system"]).optional().default("system"),
});

export async function saveThemeSettingAction(themeJson: string) {
  const session = await auth();
  if (!session?.user) {
    return { success: false, error: "Bạn chưa đăng nhập." };
  }

  // RBAC check: Chỉ CEO hoặc MANAGER mới có quyền lưu cấu hình giao diện hệ thống
  if (!session.user.role || !["CEO", "MANAGER"].includes(session.user.role)) {
    return { success: false, error: "Bạn không có quyền cập nhật cấu hình giao diện hệ thống." };
  }

  try {
    let rawJson: unknown;
    try {
      rawJson = JSON.parse(themeJson);
    } catch {
      return { success: false, error: "Định dạng JSON cấu hình không hợp lệ." };
    }

    const parsed = themeConfigSchema.safeParse(rawJson);
    if (!parsed.success) {
      return {
        success: false,
        error: "Dữ liệu cấu hình giao diện không hợp lệ: " + (parsed.error.issues[0]?.message || ""),
      };
    }

    const validatedJson = JSON.stringify(parsed.data);

    await prisma.systemSetting.upsert({
      where: { key: "theme_config" },
      update: { value: validatedJson },
      create: { key: "theme_config", value: validatedJson },
    });

    await audit({
      userId: session.user.id,
      action: "settings.updateTheme",
      entityType: "SystemSetting",
      entityId: "theme_config",
      detail: `Cập nhật cấu hình giao diện (Chủ đề: ${parsed.data.name}, Mode: ${parsed.data.mode})`,
    });

    return { success: true, message: "Lưu cấu hình giao diện & chế độ hiển thị thành công!" };
  } catch (error) {
    console.error("Lỗi khi lưu theme_config:", error);
    return { success: false, error: "Không thể lưu cấu hình giao diện vào cơ sở dữ liệu." };
  }
}
