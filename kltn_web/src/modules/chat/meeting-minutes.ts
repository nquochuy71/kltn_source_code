import "server-only";
import type { ChatMeetingMinutes, Prisma } from "@prisma/client";
import type { Actor } from "@/lib/actor";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { AppError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { buildAiAccessContext } from "@/modules/ai/permissions";
import { getAiProviderSettings } from "@/modules/ai/settings";
import { assertChatMembership } from "./service";
import { generateMinutesFromAudio, summarizeMeetingTranscript, transcribeMeetingPart } from "./meeting-minutes-ai";
import { isMeetingDepartment, matchMeetingTaskAssignee, parseMeetingActionItems, splitMeetingActionOwners } from "./meeting-action-items";
import {
  MeetingContentSchema,
  type MeetingActionPerson,
  type MeetingContent,
  type MeetingMinutesState,
  type MeetingMinutesView,
  type MeetingPart,
  type MeetingRecording,
} from "./meeting-minutes-schema";

export async function getMeetingInvite(userId: string, inviteId: string) {
  const invite = await prisma.chatMessage.findFirst({
    where: { id: inviteId, type: "MEET_INVITE" },
    select: { id: true, conversationId: true, senderId: true, meetingInviteRootId: true },
  });
  if (!invite) throw new NotFoundError("Không tìm thấy lời mời Google Meet.");
  await assertChatMembership(userId, invite.conversationId);
  return { id: invite.meetingInviteRootId ?? invite.id, isOwner: invite.senderId === userId };
}

type MeetingInvite = Awaited<ReturnType<typeof getMeetingInvite>>;

async function toView(record: ChatMeetingMinutes, isOwner: boolean, viewerUserId: string): Promise<MeetingMinutesView> {
  const content = MeetingContentSchema.parse(record.approved ?? record.draft);
  const mentions = new Set(parseMeetingActionItems(content.actionItems)
    .flatMap(({ personName }) => splitMeetingActionOwners(personName))
    .filter(name => !isMeetingDepartment(name)));
  const actionPeople: MeetingActionPerson[] = [];
  if (mentions.size) {
    const staff = await prisma.user.findMany({
      where: { active: true, deletedAt: null },
      select: { id: true, name: true, employeeProfile: { select: { avatarKey: true, updatedAt: true } } },
    });
    const byId = new Map(staff.map((user) => [user.id, user]));
    for (const mention of mentions) {
      const id = matchMeetingTaskAssignee(mention, staff);
      const user = id ? byId.get(id) : undefined;
      if (!user) continue;
      const avatarUrl = user.employeeProfile?.avatarKey
        ? `/api/users/${encodeURIComponent(user.id)}/avatar?v=${user.employeeProfile.updatedAt.getTime()}` : undefined;
      actionPeople.push({ mention, id: user.id, name: user.name, ...(avatarUrl && { avatarUrl }) });
    }
  }
  return {
    content,
    approvedAt: record.approvedAt?.toISOString() ?? null,
    ...(isOwner ? { transcript: record.transcript } : {}),
    ...(actionPeople.length > 0 && { actionPeople, viewerUserId }),
  };
}

export function assertMeetingOwner(invite: MeetingInvite) {
  if (!invite.isOwner) throw new ForbiddenError("Chỉ người tạo lời mời có thể ghi và duyệt biên bản.");
}

function meetingStorageUnavailable() {
  return new AppError(
    "MEETING_STORAGE_RESTART_REQUIRED",
    "Máy chủ web chưa nạp dữ liệu biên bản mới. Hãy khởi động lại máy chủ web rồi tải lại.",
    503,
  );
}

function meetingMinutesStore(client: Prisma.TransactionClient = prisma) {
  if (!client.chatMeetingMinutes) throw meetingStorageUnavailable();
  return client.chatMeetingMinutes;
}

function meetingPartsStore(client: Prisma.TransactionClient = prisma) {
  if (!client.chatMeetingTranscriptPart) throw meetingStorageUnavailable();
  return client.chatMeetingTranscriptPart;
}

export async function readMeetingMinutes(actor: Actor, invite: MeetingInvite): Promise<MeetingMinutesState> {
  const record = await meetingMinutesStore().findUnique({ where: { inviteId: invite.id } });
  if (record) {
    const minutes = invite.isOwner || record.approvedAt ? await toView(record, invite.isOwner, actor.userId) : null;
    return { minutes, canRecord: false };
  }
  if (!invite.isOwner) return { minutes: null, canRecord: false };

  try {
    await buildAiAccessContext(actor);
  } catch (error) {
    if (!(error instanceof ForbiddenError)) throw error;
    return { minutes: null, canRecord: false, recordingUnavailableReason: error.userMessage };
  }
  const settings = await getAiProviderSettings();
  const canRecord = settings.geminiConfigured && settings.enabledProviders.includes("GEMINI");
  if (canRecord) meetingPartsStore();
  return {
    minutes: null,
    canRecord,
    ...(!canRecord && { recordingUnavailableReason: "Quản trị viên cần cấu hình và bật Gemini trong Trợ lý AI." }),
  };
}

export async function createMeetingMinutes(
  actor: Actor,
  invite: MeetingInvite,
  readAudio: () => Promise<Buffer>,
  signal: AbortSignal,
) {
  assertMeetingOwner(invite);
  await buildAiAccessContext(actor);
  const existing = await meetingMinutesStore().findUnique({ where: { inviteId: invite.id } });
  if (existing) return toView(existing, true, actor.userId);

  await assertGeminiAvailable();
  const { transcript, minutes: draft, model } = await generateMinutesFromAudio(await readAudio(), signal);
  return saveMeetingDraft(actor, invite, { transcript, draft, model }, signal);
}

export async function assertGeminiAvailable() {
  const settings = await getAiProviderSettings();
  if (!settings.enabledProviders.includes("GEMINI") || !settings.geminiConfigured) {
    throw new ForbiddenError("Quản trị viên cần cấu hình và bật Gemini trong Trợ lý AI.");
  }
}

async function recheckProcessingAccess(actor: Actor, invite: MeetingInvite, signal: AbortSignal) {
  // Permissions may change while the provider processes the recording.
  assertMeetingOwner(await getMeetingInvite(actor.userId, invite.id));
  await buildAiAccessContext(actor);
  signal.throwIfAborted();
}

async function saveMeetingDraft(
  actor: Actor,
  invite: MeetingInvite,
  input: { transcript: string; draft: MeetingContent; model: string; recording?: MeetingRecording; transcriptModels?: string[] },
  signal: AbortSignal,
) {
  await recheckProcessingAccess(actor, invite, signal);

  const record = await prisma.$transaction(async (tx) => {
    const store = meetingMinutesStore(tx);
    const { transcript, draft, model, recording } = input;
    const { count } = await store.createMany({
      data: { inviteId: invite.id, transcript, draft },
      skipDuplicates: true,
    });
    if (count) {
      await audit({
        userId: actor.userId, action: "chat.meeting_minutes.created", entityType: "ChatMeetingMinutes",
        entityId: invite.id, detail: JSON.stringify({
          model,
          recordingConsentConfirmed: true,
          partCount: recording?.partCount ?? 1,
          ...(input.transcriptModels ? { transcriptModels: input.transcriptModels } : {}),
        }),
      }, tx);
    }
    if (recording) {
      await meetingPartsStore(tx).deleteMany({ where: { inviteId: invite.id } });
    }
    return store.findUniqueOrThrow({ where: { inviteId: invite.id } });
  });
  return toView(record, true, actor.userId);
}

const PART_RETENTION_MS = 24 * 60 * 60 * 1_000;

export async function processMeetingPart(
  actor: Actor,
  invite: MeetingInvite,
  part: MeetingPart,
  readAudio: () => Promise<Buffer>,
  signal: AbortSignal,
): Promise<{ minutes: MeetingMinutesView | null }> {
  assertMeetingOwner(invite);
  await buildAiAccessContext(actor);
  const minutes = await meetingMinutesStore().findUnique({ where: { inviteId: invite.id } });
  if (minutes) return { minutes: await toView(minutes, true, actor.userId) };

  const parts = meetingPartsStore();
  if (part.partIndex === 0) {
    await parts.deleteMany({ where: { inviteId: invite.id, createdAt: { lt: new Date(Date.now() - PART_RETENTION_MS) } } });
  }
  const key = { inviteId: invite.id, recordingId: part.recordingId, partIndex: part.partIndex };
  const existing = await parts.findUnique({ where: { inviteId_recordingId_partIndex: key } });
  if (existing) {
    if (existing.partCount !== part.partCount) {
      throw new AppError("MEETING_PART_COUNT_CONFLICT", "Số đoạn của bản ghi đã thay đổi. Hãy ghi lại cuộc họp.", 409);
    }
    return { minutes: null };
  }

  await assertGeminiAvailable();
  const { transcript, model } = await transcribeMeetingPart(await readAudio(), signal);
  await recheckProcessingAccess(actor, invite, signal);
  const completedConcurrently = await meetingMinutesStore().findUnique({ where: { inviteId: invite.id } });
  if (completedConcurrently) return { minutes: await toView(completedConcurrently, true, actor.userId) };
  await parts.createMany({ data: { ...key, partCount: part.partCount, transcript, model }, skipDuplicates: true });
  return { minutes: null };
}

export async function finalizeMeetingRecording(actor: Actor, invite: MeetingInvite, recording: MeetingRecording, signal: AbortSignal) {
  assertMeetingOwner(invite);
  await buildAiAccessContext(actor);
  const store = meetingMinutesStore();
  const existing = await store.findUnique({ where: { inviteId: invite.id } });
  if (existing) return toView(existing, true, actor.userId);

  const parts = await meetingPartsStore().findMany({
    where: { inviteId: invite.id, recordingId: recording.recordingId },
    orderBy: { partIndex: "asc" },
  });
  if (parts.length !== recording.partCount || parts.some((part, i) => part.partIndex !== i || part.partCount !== recording.partCount)) {
    const completedConcurrently = await store.findUnique({ where: { inviteId: invite.id } });
    if (completedConcurrently) return toView(completedConcurrently, true, actor.userId);
    throw new AppError("MEETING_PARTS_INCOMPLETE", "Chưa nhận đủ các đoạn đã ghi. Hãy thử gửi lại.", 409);
  }
  if (!parts.some((part) => part.transcript)) {
    await discardMeetingRecording(invite, recording.recordingId);
    throw new AppError("MEETING_AUDIO_NO_SPEECH", "Không nhận diện được lời nói. Hãy kiểm tra âm thanh tab Meet và microphone.", 422);
  }

  const transcript = parts.length === 1 ? parts[0].transcript : parts.map(
    (part) => `[Đoạn ${part.partIndex + 1}]\n${part.transcript || "[Không nhận diện được lời nói]"}`,
  ).join("\n\n");
  await assertGeminiAvailable();
  const { minutes: draft, model } = await summarizeMeetingTranscript(transcript, signal);
  const transcriptModels = [...new Set(parts.map((part) => part.model))];
  return saveMeetingDraft(actor, invite, { transcript, draft, model, recording, transcriptModels }, signal);
}

export async function discardMeetingRecording(invite: MeetingInvite, recordingId: string) {
  assertMeetingOwner(invite);
  await meetingPartsStore().deleteMany({ where: { inviteId: invite.id, recordingId } });
}

export async function approveMeetingMinutes(actor: Actor, invite: MeetingInvite, approved: MeetingContent) {
  assertMeetingOwner(invite);
  const record = await prisma.$transaction(async (tx) => {
    const store = meetingMinutesStore(tx);
    const { count } = await store.updateMany({
      where: { inviteId: invite.id, approvedAt: null },
      data: { approved, approvedAt: new Date() },
    });
    const saved = await store.findUnique({ where: { inviteId: invite.id } });
    if (!saved) throw new NotFoundError("Chưa có bản nháp biên bản để duyệt.");
    if (count) {
      await audit({
        userId: actor.userId, action: "chat.meeting_minutes.approved",
        entityType: "ChatMeetingMinutes", entityId: invite.id,
      }, tx);
    }
    return saved;
  });
  return toView(record, true, actor.userId);
}
