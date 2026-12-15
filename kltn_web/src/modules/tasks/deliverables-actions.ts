"use server";

import { getActor } from "@/lib/actor";
import { uploadTaskDeliverableFile, addTaskDeliverableLink, removeTaskDeliverable, toggleDeliverableFinal } from "./deliverables-service";

export async function uploadTaskDeliverableFileAction(taskId: string, file: File, title?: string, note?: string) {
  const actor = await getActor();
  if (!actor) return { success: false as const, error: "Chưa đăng nhập" };
  return uploadTaskDeliverableFile(actor, taskId, file, title, note);
}

export async function addTaskDeliverableLinkAction(taskId: string, url: string, title: string, note?: string) {
  const actor = await getActor();
  if (!actor) return { success: false as const, error: "Chưa đăng nhập" };
  return addTaskDeliverableLink(actor, taskId, url, title, note);
}

export async function removeTaskDeliverableAction(deliverableId: string) {
  const actor = await getActor();
  if (!actor) return { success: false as const, error: "Chưa đăng nhập" };
  return removeTaskDeliverable(actor, deliverableId);
}

export async function toggleDeliverableFinalAction(deliverableId: string) {
  const actor = await getActor();
  if (!actor) return { success: false as const, error: "Chưa đăng nhập" };
  return toggleDeliverableFinal(actor, deliverableId);
}
