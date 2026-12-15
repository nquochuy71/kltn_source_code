import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const fixtures = vi.hoisted(() => ({
  actor: vi.fn(),
  membership: vi.fn(),
  aiAccess: vi.fn(),
  providerSettings: vi.fn(),
  generate: vi.fn(),
  audit: vi.fn(),
  invite: vi.fn(),
  read: vi.fn(),
  readWritten: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  hasMinutesStore: true,
  findPart: vi.fn(),
  findParts: vi.fn(),
  createPart: vi.fn(),
  deleteParts: vi.fn(),
  transcribe: vi.fn(),
  summarize: vi.fn(),
  staff: vi.fn(),
}));

vi.mock("@/lib/actor", () => ({ getActor: fixtures.actor }));
vi.mock("@/lib/audit", () => ({ audit: fixtures.audit }));
vi.mock("@/modules/chat/service", () => ({ assertChatMembership: fixtures.membership }));
vi.mock("@/modules/ai/permissions", () => ({ buildAiAccessContext: fixtures.aiAccess }));
vi.mock("@/modules/ai/settings", () => ({ getAiProviderSettings: fixtures.providerSettings }));
vi.mock("@/modules/chat/meeting-minutes-ai", () => ({
  generateMinutesFromAudio: fixtures.generate,
  transcribeMeetingPart: fixtures.transcribe,
  summarizeMeetingTranscript: fixtures.summarize,
}));
vi.mock("@/lib/db", () => {
  const chatMeetingMinutes = {
    findUnique: fixtures.read,
    findUniqueOrThrow: fixtures.readWritten,
    createMany: fixtures.create,
    updateMany: fixtures.update,
  };
  const chatMeetingTranscriptPart = {
    findUnique: fixtures.findPart,
    findMany: fixtures.findParts,
    createMany: fixtures.createPart,
    deleteMany: fixtures.deleteParts,
  };
  return {
    prisma: {
      chatMessage: { findFirst: fixtures.invite },
      user: { findMany: fixtures.staff },
      get chatMeetingMinutes() { return fixtures.hasMinutesStore ? chatMeetingMinutes : undefined; },
      chatMeetingTranscriptPart,
      $transaction: (callback: (tx: unknown) => unknown) => callback({ chatMeetingMinutes, chatMeetingTranscriptPart }),
    },
  };
});

import { DELETE, GET, PATCH, POST, PUT } from "@/app/api/chat/meetings/[id]/minutes/route";
import { AppError, NotFoundError } from "@/lib/errors";
import { MEETING_MAX_BYTES } from "../meeting-minutes-schema";

const url = "https://erp.example/api/chat/meetings/meet-1/minutes";
const context = { params: Promise.resolve({ id: "meet-1" }) };
const recordingId = "85461ef5-29b3-4765-9487-a1bd585b4632";
const draft = {
  discussion: "Rà soát hồ sơ tháng 11.",
  decisions: "Chốt dùng danh sách chứng từ mới.",
  actionItems: "An gửi danh sách, hạn chưa xác định.",
  openIssues: "",
};
const approved = { ...draft, actionItems: "An gửi danh sách vào thứ Hai." };
const draftRecord = { draft, transcript: "Chép lời nguồn", approvedAt: null, approved: null };
const approvedRecord = { ...draftRecord, approved, approvedAt: new Date("2026-11-26T08:00:00Z") };

function audioRequest(options?: { consent?: string; body?: Uint8Array<ArrayBuffer>; bytes?: number; partIndex?: number }) {
  const headers = new Headers({ "Content-Type": "audio/webm", "X-Meeting-Consent": options?.consent ?? "acknowledged" });
  if (options?.bytes) headers.set("Content-Length", String(options.bytes));
  const part = options?.partIndex;
  const endpoint = part === undefined ? url : `${url}?recordingId=${recordingId}&partCount=2&partIndex=${part}`;
  return new Request(endpoint, {
    method: part === undefined ? "POST" : "PUT", headers, body: options?.body ?? new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x01]),
  });
}

function finalizeRequest() {
  return new Request(url, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ recordingId, partCount: 2 }),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  fixtures.hasMinutesStore = true;
  fixtures.actor.mockResolvedValue({ userId: "host" });
  fixtures.invite.mockResolvedValue({ id: "meet-1", senderId: "host", conversationId: "chat-1" });
  fixtures.providerSettings.mockResolvedValue({ enabledProviders: ["GEMINI"], geminiConfigured: true });
  fixtures.staff.mockResolvedValue([]);
});

describe("Google Meet minutes", () => {
  it("explains how to recover when an older running Prisma Client cannot read meeting minutes", async () => {
    fixtures.hasMinutesStore = false;

    const response = await GET(new Request(url), context);

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ success: false, code: "MEETING_STORAGE_RESTART_REQUIRED" });
  });

  it("keeps draft and transcript private and only shows approved content to the other member", async () => {
    fixtures.actor.mockResolvedValue({ userId: "peer" });
    fixtures.read.mockResolvedValueOnce(draftRecord).mockResolvedValueOnce(approvedRecord);

    const draftResponse = await GET(new Request(url), context);
    expect((await draftResponse.json()).data).toEqual({ minutes: null, canRecord: false });
    const approvedResponse = await GET(new Request(url), context);
    expect((await approvedResponse.json()).data.minutes).toEqual({
      content: approved, approvedAt: approvedRecord.approvedAt.toISOString(),
    });
    fixtures.membership.mockRejectedValue(new NotFoundError());
    expect((await GET(new Request(url), context)).status).toBe(404);
  });

  it("resolves each named owner separately and leaves ambiguous mentions unresolved", async () => {
    const actionItems = [
      "- Rà soát hồ sơ",
      "+ Người phụ trách: Anh Cảnh, Phạm Ngọc Sơn và An",
      "- Kiểm tra hàng tồn",
      "+ Người phụ trách: An",
      "- Lập kế hoạch tuyển dụng",
      "+ Người phụ trách: Phòng Nhân sự",
    ].join("\n");
    fixtures.actor.mockResolvedValue({ userId: "peer" });
    fixtures.read.mockResolvedValueOnce({ ...draftRecord, draft: { ...draft, actionItems } });
    expect((await (await GET(new Request(url), context)).json()).data.minutes).toBeNull();
    expect(fixtures.staff).not.toHaveBeenCalled();

    fixtures.read.mockResolvedValueOnce({ ...approvedRecord, approved: { ...approved, actionItems } });
    fixtures.staff.mockResolvedValue([
      { id: "canh", name: "Chu Đức Cảnh", employeeProfile: { avatarKey: "private-key", updatedAt: new Date(10) } },
      { id: "son", name: "Phạm Ngọc Sơn", employeeProfile: null },
      { id: "an-1", name: "Nguyễn Văn An", employeeProfile: null },
      { id: "an-2", name: "Lê Ngọc An", employeeProfile: null },
    ]);
    const response = await GET(new Request(url), context);
    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data.minutes.viewerUserId).toBe("peer");
    expect(data.minutes.actionPeople).toEqual([
      { mention: "Anh Cảnh", id: "canh", name: "Chu Đức Cảnh", avatarUrl: "/api/users/canh/avatar?v=10" },
      { mention: "Phạm Ngọc Sơn", id: "son", name: "Phạm Ngọc Sơn" },
    ]);
    expect(data.minutes.transcript).toBeUndefined();
    expect(fixtures.generate).not.toHaveBeenCalled();
  });

  it("rejects recording without consent, ownership, or an acceptable WebM payload before calling AI", async () => {
    expect((await POST(audioRequest({ consent: "false" }), context)).status).toBe(422);
    expect((await POST(audioRequest({ body: new Uint8Array([1, 2, 3, 4]) }), context)).status).toBe(422);
    expect((await POST(audioRequest({ bytes: MEETING_MAX_BYTES + 1 }), context)).status).toBe(413);
    fixtures.actor.mockResolvedValue({ userId: "peer" });
    expect((await POST(audioRequest(), context)).status).toBe(403);
    expect(fixtures.generate).not.toHaveBeenCalled();
  });

  it("persists the transcript and draft, then returns it on a retry without another AI call", async () => {
    fixtures.generate.mockResolvedValue({ transcript: draftRecord.transcript, minutes: draft, model: "gemini-test" });
    fixtures.create.mockResolvedValue({ count: 1 });
    fixtures.readWritten.mockResolvedValue(draftRecord);
    const response = await POST(audioRequest(), context);
    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual({ content: draft, transcript: draftRecord.transcript, approvedAt: null });
    expect(fixtures.create).toHaveBeenCalledWith({
      data: { inviteId: "meet-1", transcript: draftRecord.transcript, draft }, skipDuplicates: true,
    });

    fixtures.read.mockResolvedValue(draftRecord);
    expect((await POST(audioRequest(), context)).status).toBe(200);
    expect(fixtures.generate).toHaveBeenCalledTimes(1);
    expect(fixtures.audit).toHaveBeenCalledTimes(1);
  });

  it("publishes the reviewer's edits through a conditional update and audits only the first approval", async () => {
    fixtures.update.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    fixtures.read.mockResolvedValue(approvedRecord);
    const request = () => new Request(url, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(approved),
    });

    const first = await PATCH(request(), context);
    expect((await first.json()).data.content).toEqual(approved);
    expect((await PATCH(request(), context)).status).toBe(200);
    expect(fixtures.update).toHaveBeenCalledWith({
      where: { inviteId: "meet-1", approvedAt: null },
      data: { approved, approvedAt: expect.any(Date) },
    });
    expect(fixtures.audit).toHaveBeenCalledTimes(1);
  });

  it("reuses the accepted part and can retry only a failed transcription", async () => {
    fixtures.transcribe
      .mockResolvedValueOnce({ transcript: "Phần một", model: "gemini-test" })
      .mockRejectedValueOnce(new AppError("MEETING_AI_RATE_LIMIT", "Thử lại", 429))
      .mockResolvedValueOnce({ transcript: "Phần hai", model: "gemini-test" });

    expect((await PUT(audioRequest({ partIndex: 0 }), context)).status).toBe(200);
    expect((await PUT(audioRequest({ partIndex: 1 }), context)).status).toBe(429);
    fixtures.findPart.mockResolvedValueOnce({ partCount: 2, transcript: "Phần một" });
    expect((await PUT(audioRequest({ partIndex: 0 }), context)).status).toBe(200);
    expect((await PUT(audioRequest({ partIndex: 1 }), context)).status).toBe(200);
    expect(fixtures.transcribe).toHaveBeenCalledTimes(3);
    expect(fixtures.createPart).toHaveBeenCalledTimes(2);
  });

  it("requires the complete sequence, then summarizes ordered transcripts into one draft and removes staged parts", async () => {
    const first = { partIndex: 0, partCount: 2, transcript: "Phần một", model: "gemini-test" };
    const second = { partIndex: 1, partCount: 2, transcript: "Phần hai", model: "gemini-test" };
    fixtures.findParts.mockResolvedValueOnce([second]).mockResolvedValueOnce([first, second]);
    expect((await POST(finalizeRequest(), context)).status).toBe(409);
    expect(fixtures.summarize).not.toHaveBeenCalled();

    const transcript = "[Đoạn 1]\nPhần một\n\n[Đoạn 2]\nPhần hai";
    fixtures.summarize.mockResolvedValueOnce({ minutes: draft, model: "gemini-test" });
    fixtures.create.mockResolvedValueOnce({ count: 1 });
    fixtures.readWritten.mockResolvedValueOnce({ ...draftRecord, transcript });
    const response = await POST(finalizeRequest(), context);
    expect(response.status).toBe(200);
    expect(fixtures.summarize).toHaveBeenCalledWith(transcript, expect.any(AbortSignal));
    expect(fixtures.create).toHaveBeenCalledExactlyOnceWith({
      data: { inviteId: "meet-1", transcript, draft }, skipDuplicates: true,
    });
    expect(fixtures.deleteParts).toHaveBeenCalledExactlyOnceWith({ where: { inviteId: "meet-1" } });
  });

  it("does not allow another chat member to upload or discard a recording", async () => {
    fixtures.actor.mockResolvedValue({ userId: "peer" });
    expect((await PUT(audioRequest({ partIndex: 0 }), context)).status).toBe(403);
    expect((await DELETE(new Request(`${url}?recordingId=${recordingId}`, { method: "DELETE" }), context)).status).toBe(403);
    expect(fixtures.transcribe).not.toHaveBeenCalled();
    expect(fixtures.deleteParts).not.toHaveBeenCalled();
  });
});
