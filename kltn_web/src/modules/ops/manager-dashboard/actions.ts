"use server";

import { getActor } from "@/lib/actor";
import { toUserMessage } from "@/lib/errors";
import { z } from "zod";
import { generateTasksForServiceAction } from "../actions";
import { loadDashboardGenerationCandidates } from "./service";

export async function generateDashboardTasks(input: Record<string, unknown>, serviceId?: string) {
  try {
    const actor = await getActor();
    if (!actor) return { ok: false as const, error: "Vui lòng đăng nhập lại." };
    const id = z.string().min(1).max(128).optional().safeParse(serviceId);
    if (!id.success) return { ok: false as const, error: "Mã dịch vụ không hợp lệ." };
    const { services, filters } = await loadDashboardGenerationCandidates(actor, input, id.data);
    if (!services.length) return { ok: false as const, error: "Không còn dịch vụ đủ điều kiện trong bộ lọc hiện tại." };
    const results = [];
    for (const service of services) {
      // Run serially because services of the same customer share the lifecycle lock.
      const generated = await generateTasksForServiceAction(service.serviceId!, filters.period, "dashboard");
      results.push({ id: service.id, name: service.title, count: generated.data?.created ?? 0, error: generated.success ? null : generated.error });
    }
    return { ok: true as const, results };
  } catch (error) {
    return { ok: false as const, error: toUserMessage(error) };
  }
}
