import { after, NextResponse } from "next/server";
import { getActor, type Actor } from "@/lib/actor";
import { AppError, ValidationError } from "@/lib/errors";
import { chatApiError, chatUnauthorized, chatValidationError } from "@/modules/chat/http";
import { getMeetingInvite } from "@/modules/chat/meeting-minutes";
import { MeetingReferenceCommandSchema } from "@/modules/chat/meeting-reference-schema";
import { getMeetingReferencePanel, startMeetingReferenceAnalysis, writeMeetingReference } from "@/modules/chat/meeting-references";
import { ChatMessageIdSchema } from "@/modules/chat/validation";

export const maxDuration = 240;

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
    return chatApiError(error, "Không thể xử lý danh sách hồ sơ liên quan.");
  }
}

export function GET(_request: Request, context: Context) {
  return withMeeting(context, getMeetingReferencePanel);
}

export function POST(request: Request, context: Context) {
  return withMeeting(context, async (actor, invite) => {
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
      throw new AppError("MEETING_REFERENCE_CONTENT_TYPE", "Cần dữ liệu JSON.", 415);
    }
    const body = await request.text();
    if (body.length > 4096) throw new ValidationError("Yêu cầu liên kết quá dài.");
    let input: unknown;
    try {
      input = JSON.parse(body);
    } catch {
      throw new ValidationError("Yêu cầu liên kết không hợp lệ.");
    }
    const command = MeetingReferenceCommandSchema.safeParse(input);
    if (!command.success) throw new ValidationError(command.error.issues[0]?.message);
    if (command.data.action === "suggest") return startMeetingReferenceAnalysis(actor, invite, after);
    return writeMeetingReference(actor, invite, command.data.target, command.data.action === "link");
  });
}
