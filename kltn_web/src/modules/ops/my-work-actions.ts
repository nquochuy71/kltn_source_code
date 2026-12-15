"use server";

import { z } from "zod";
import { getActor } from "@/lib/actor";
import { ForbiddenError, toUserMessage } from "@/lib/errors";
import { requirePermission } from "@/lib/rbac";
import { getAdHocCreateOptions } from "@/modules/tasks/adhoc-service";
import { getMyWorkData } from "./service";

const filtersSchema = z.object({
  period: z.string().trim().max(32).optional(),
  category: z.string().max(128).optional(),
});

export async function getMyWorkWorkspaceAction(rawFilters: unknown) {
  try {
    const filters = filtersSchema.safeParse(rawFilters);
    if (!filters.success) return { success: false as const, error: "Bộ lọc công việc không hợp lệ." };

    const actor = await getActor();
    if (!actor) throw new ForbiddenError("Vui lòng đăng nhập.");
    await requirePermission(actor.userId, actor.role, "tasks.view");

    const [{ tasks, categories, stats }, createOptions] = await Promise.all([
      getMyWorkData(actor, filters.data.period, filters.data.category, { includeCompleted: true, includeOwnReview: true }),
      getAdHocCreateOptions(actor),
    ]);
    return { success: true as const, data: { tasks, categories, stats, createOptions, userId: actor.userId } };
  } catch (error) {
    return { success: false as const, error: toUserMessage(error) };
  }
}
