import { NextResponse } from "next/server";
import { getActor } from "@/lib/actor";
import { chatApiError, chatUnauthorized, chatValidationError } from "@/modules/chat/http";
import { readMeetingMinutesArchive } from "@/modules/chat/meeting-minutes-archive";
import { MeetingMinutesArchiveQuery } from "@/modules/chat/meeting-minutes-archive-schema";

export async function GET(request: Request) {
  try {
    const actor = await getActor();
    if (!actor) return chatUnauthorized();
    const filters = MeetingMinutesArchiveQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!filters.success) return chatValidationError(filters.error);
    const data = await readMeetingMinutesArchive(actor, filters.data);
    return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return chatApiError(error, "Không thể tải danh sách biên bản.");
  }
}
