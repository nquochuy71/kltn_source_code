import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { DEFAULT_MENU_CONFIG, type SystemMenuConfig } from "@/lib/menu-config";

const MenuConfigSchema = z.object({
  globalHiddenIds: z.array(z.string()).default([]),
  roleMenuConfigs: z.record(z.string(), z.record(z.string(), z.boolean())).default({}),
  userMenuConfigs: z.record(z.string(), z.record(z.string(), z.boolean())).default({}),
});

/** Do not call the admin action: it also loads all users, unnecessary for guidance.
 * A failed read must not silently claim the default menu is currently visible. */
export async function loadAiNavigationConfig(): Promise<SystemMenuConfig> {
  const setting = await prisma.systemSetting.findUnique({ where: { key: "menu_config" }, select: { value: true } });
  return setting?.value ? MenuConfigSchema.parse(JSON.parse(setting.value)) : DEFAULT_MENU_CONFIG;
}
