import { NextResponse } from "next/server";
import { getActor, type Actor } from "@/lib/actor";
import { AppError, ValidationError } from "@/lib/errors";
import { chatApiError, chatUnauthorized, chatValidationError } from "@/modules/chat/http";
import {
  approveMeetingMinutes, assertMeetingOwner, createMeetingMinutes, discardMeetingRecording, finalizeMeetingRecording,
  getMeetingInvite, processMeetingPart, readMeetingMinutes,
} from "@/modules/chat/meeting-minutes";
import {
  ApproveMeetingSchema, MEETING_AUDIO_MIME, MEETING_MAX_BYTES, MeetingPartSchema, MeetingRecordingIdSchema, MeetingRecordingSchema,
} from "@/modules/chat/meeting-minutes-schema";
import { ChatMessageIdSchema } from "@/modules/chat/validation";

export const maxDuration = 240;

type Invite = Awaited<ReturnType<typeof getMeetingInvite>>;
type RouteContext = { params: Promise<{ id: string }> };

function respond(data: unknown) {
  return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "no-store" } });
}

async function withInvite(context: RouteContext, handle: (actor: Actor, invite: Invite) => Promise<NextResponse>) {
  try {
    const actor = await getActor();
    if (!actor) return chatUnauthorized();
    const id = ChatMessageIdSchema.safeParse((await context.params).id);
    if (!id.success) return chatValidationError(id.error);
    return await handle(actor, await getMeetingInvite(actor.userId, id.data));
  } catch (error) {
    return chatApiError(error, "Không thể xử lý biên bản cuộc họp.");
  }
}

async function readBody(request: Request, maxBytes: number, limitMessage: string) {
  const tooLarge = () => new AppError("MEETING_BODY_TOO_LARGE", limitMessage, 413);
  if (Number(request.headers.get("content-length")) > maxBytes) throw tooLarge();
  if (!request.body) throw new ValidationError("Yêu cầu chưa chứa dữ liệu.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw tooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, size);
}

export function GET(_request: Request, context: RouteContext) {
  return withInvite(context, async (actor, invite) => respond(await readMeetingMinutes(actor, invite)));
}

function assertAudioRequest(request: Request) {
  if (request.headers.get("x-meeting-consent") !== "acknowledged") {
    throw new ValidationError("Hãy xác nhận người tham gia đã đồng ý thu âm.");
  }
  if (request.headers.get("content-type")?.split(";")[0] !== MEETING_AUDIO_MIME) {
    throw new AppError("MEETING_AUDIO_TYPE", "Cần bản ghi âm WebM.", 415);
  }
}

async function readWebm(request: Request) {
  const audio = await readBody(request, MEETING_MAX_BYTES, "Đoạn ghi âm vượt quá 10 MB.");
  // A standalone MediaRecorder WebM always begins with an EBML header.
  if (audio.length < 4 || audio.readUInt32BE(0) !== 0x1a45dfa3) {
    throw new ValidationError("Bản ghi âm WebM không hợp lệ.");
  }
  return audio;
}

async function readJson(request: Request, limit: number) {
  const body = await readBody(request, limit, "Nội dung biên bản quá dài.");
  try {
    return JSON.parse(body.toString("utf8")) as unknown;
  } catch {
    throw new ValidationError("Nội dung biên bản không hợp lệ.");
  }
}

export function POST(request: Request, context: RouteContext) {
  return withInvite(context, async (actor, invite) => {
    assertMeetingOwner(invite);
    if (request.headers.get("content-type")?.split(";")[0] === "application/json") {
      const recording = MeetingRecordingSchema.safeParse(await readJson(request, 1024));
      if (!recording.success) return chatValidationError(recording.error);
      return respond(await finalizeMeetingRecording(actor, invite, recording.data, request.signal));
    }
    // Existing clients can still submit a single recording as WebM.
    assertAudioRequest(request);
    return respond(await createMeetingMinutes(actor, invite, () => readWebm(request), request.signal));
  });
}

export function PUT(request: Request, context: RouteContext) {
  return withInvite(context, async (actor, invite) => {
    assertMeetingOwner(invite);
    assertAudioRequest(request);
    const query = new URL(request.url).searchParams;
    const part = MeetingPartSchema.safeParse({
      recordingId: query.get("recordingId"),
      partCount: query.get("partCount"),
      partIndex: query.get("partIndex"),
    });
    if (!part.success) return chatValidationError(part.error);
    return respond(await processMeetingPart(actor, invite, part.data, () => readWebm(request), request.signal));
  });
}

export function DELETE(request: Request, context: RouteContext) {
  return withInvite(context, async (_actor, invite) => {
    const recording = MeetingRecordingIdSchema.safeParse(new URL(request.url).searchParams.get("recordingId"));
    if (!recording.success) return chatValidationError(recording.error);
    await discardMeetingRecording(invite, recording.data);
    return respond({ discarded: true });
  });
}

export function PATCH(request: Request, context: RouteContext) {
  return withInvite(context, async (actor, invite) => {
    assertMeetingOwner(invite);
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
      throw new AppError("MEETING_CONTENT_TYPE", "Định dạng biên bản không hợp lệ.", 415);
    }
    const parsed = ApproveMeetingSchema.safeParse(await readJson(request, 128 * 1024));
    if (!parsed.success) return chatValidationError(parsed.error);
    return respond(await approveMeetingMinutes(actor, invite, parsed.data));
  });
}
