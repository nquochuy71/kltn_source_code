import { NextResponse } from "next/server";
import { getActor, type Actor } from "@/lib/actor";
import { ValidationError } from "@/lib/errors";
import { chatApiError, chatUnauthorized, chatValidationError } from "@/modules/chat/http";
import { getMeetingInvite } from "@/modules/chat/meeting-minutes";
import { CreateMeetingTaskSchema } from "@/modules/chat/meeting-task-schema";
import { createMeetingTask, getMeetingTasks } from "@/modules/chat/meeting-tasks";
import { ChatMessageIdSchema } from "@/modules/chat/validation";

type Context = { params: Promise<{ id: string }> };
type Invite = Awaited<ReturnType<typeof getMeetingInvite>>;

async function withMeeting(context: Context, handle: (actor: Actor, invite: Invite) => Promise<unknown>) {
  try {
    const actor = await getActor();
    if (!actor) return chatUnauthorized();
    const id = ChatMessageIdSchema.safeParse((await context.params).id);
    if (!id.success) return chatValidationError(id.error);
    const data = await handle(actor, await getMeetingInvite(actor.userId, id.data));
    return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return chatApiError(error, "Không thể xử lý công việc từ biên bản.");
  }
}

export function GET(_request: Request, context: Context) {
  return withMeeting(context, getMeetingTasks);
}

export function POST(request: Request, context: Context) {
  return withMeeting(context, async (actor, invite) => {
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
      throw new ValidationError("Cần dữ liệu JSON.");
    }
    const body = await request.text();
    if (body.length > 24_000) throw new ValidationError("Nội dung công việc quá dài.");
    let input: unknown;
    try {
      input = JSON.parse(body);
    } catch {
      throw new ValidationError("Yêu cầu tạo công việc không hợp lệ.");
    }
    const parsed = CreateMeetingTaskSchema.safeParse(input);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message);
    return createMeetingTask(actor, invite, parsed.data);
  });
}
