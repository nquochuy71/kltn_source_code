"use server";

import { revalidatePath } from "next/cache";
import { getActor } from "@/lib/actor";
import { toUserMessage } from "@/lib/errors";
import type { ActionResponse } from "@/modules/tasks/actions";
import { getMeetingInvite } from "./meeting-minutes";
import { CreateMeetingTaskSchema, type CreateMeetingTaskInput, type MeetingTasksData } from "./meeting-task-schema";
import { createMeetingTask } from "./meeting-tasks";
import { ChatMessageIdSchema } from "./validation";

export async function createMeetingTaskAction(inviteId: string, input: CreateMeetingTaskInput, attachments?: FormData): Promise<ActionResponse<MeetingTasksData>> {
  const id = ChatMessageIdSchema.safeParse(inviteId);
  const parsed = CreateMeetingTaskSchema.safeParse(input);
  if (!id.success) return { ok: false, error: "Lời mời họp không hợp lệ." };
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message };

  try {
    const actor = await getActor();
    if (!actor) return { ok: false, error: "Vui lòng đăng nhập." };
    const invite = await getMeetingInvite(actor.userId, id.data);
    const data = await createMeetingTask(actor, invite, parsed.data, attachments?.getAll("files"));
    revalidatePath("/tasks");
    revalidatePath("/work");
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}
