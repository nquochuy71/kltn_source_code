"use server";

import { getActor } from "@/lib/actor";
import type { z } from "zod";
import { getTaskHandover, handoverTaskToCustomer, handoverPayload } from "./handover-service";

export async function getTaskHandoverAction(taskId: string) {
  const actor = await getActor();
  if (!actor) return { success: false as const, error: "Chưa đăng nhập" };
  return getTaskHandover(actor, taskId);
}

export async function handoverTaskToCustomerAction(input: z.input<typeof handoverPayload>) {
  const actor = await getActor();
  if (!actor) return { success: false as const, error: "Chưa đăng nhập" };
  return handoverTaskToCustomer(actor, input);
}
