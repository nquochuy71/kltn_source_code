import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/actor", () => ({ getActor: vi.fn() }));
vi.mock("@/modules/google/meet", () => ({ createGoogleMeetSpace: vi.fn() }));
vi.mock("@/lib/db", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({
    datasourceUrl: process.env.CHAT_GROUP_MEET_TEST_DATABASE_URL || "postgresql://unused:unused@localhost:1/unused",
  }) };
});

import { POST } from "@/app/api/chat/meetings/route";
import { GET as getMinutes } from "@/app/api/chat/meetings/[id]/minutes/route";
import { GET as getArchive } from "@/app/api/chat/meeting-minutes/route";
import { GET as getEmployees } from "@/app/api/chat/users/route";
import { getActor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { createGoogleMeetSpace } from "@/modules/google/meet";
import { getOrCreateDirectConversation } from "../service";
import { subscribeChatEvents } from "../realtime";
import type { ChatRealtimeEvent } from "../types";

const prefix = `group-meet-${randomUUID()}`;
const [host, first, second, outsider, inactive] = ["host", "first", "second", "outsider", "inactive"]
  .map(label => `${prefix}-${label}`);
const userIds = [host, first, second, outsider, inactive];
const url = "https://meet.google.com/abc-defg-hij";

function actAs(userId: string) {
  vi.mocked(getActor).mockResolvedValue({ userId, role: "ACCOUNTANT", roles: [] });
}

function post(recipientIds: string[], requestId = randomUUID()) {
  return POST(new Request("http://localhost/api/chat/meetings", {
    method: "POST",
    body: JSON.stringify({ requestId, recipientIds }),
  }));
}

function readMinutes(inviteId: string) {
  return getMinutes(new Request(`http://localhost/api/chat/meetings/${inviteId}/minutes`), {
    params: Promise.resolve({ id: inviteId }),
  });
}

describe.skipIf(!process.env.CHAT_GROUP_MEET_TEST_DATABASE_URL)("web group Google Meet invitations with PostgreSQL", () => {
  beforeAll(async () => {
    await prisma.user.createMany({ data: userIds.map(id => ({
      id, name: id, email: `${id}@example.invalid`, passwordHash: "not-a-real-password", role: "ACCOUNTANT", active: id !== inactive,
    })) });
  });

  beforeEach(() => {
    vi.resetAllMocks();
    actAs(host);
    vi.mocked(createGoogleMeetSpace).mockResolvedValue({ name: "spaces/test", meetingUri: url, meetingCode: "abc-defg-hij" });
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { userId: host, action: "chat.meet.create" } });
    await prisma.chatConversation.deleteMany({ where: { createdById: host } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  it("creates one Meet on concurrent retries, sends only to selected employees and shares the approved minutes", async () => {
    const direct = await getOrCreateDirectConversation(host, first);
    const events: ChatRealtimeEvent[] = [];
    const unsubscribe = [first, second, outsider].map(id => subscribeChatEvents(id, event => events.push(event)));
    const requestId = randomUUID();
    try {
      const [initial, replay] = await Promise.all([
        post([first, second], requestId),
        post([second, first], requestId),
      ]);
      expect(initial.status).toBe(201);
      expect(replay.status).toBe(201);
      const { data } = await initial.json();
      expect(data).toMatchObject({ url, recipientCount: 2 });
      expect((await replay.json()).data).toEqual(data);
      expect(createGoogleMeetSpace).toHaveBeenCalledTimes(1);
      expect((await post([first, outsider], requestId)).status).toBe(409);
      expect(createGoogleMeetSpace).toHaveBeenCalledTimes(1);

      const invitations = await prisma.chatMessage.findMany({
        where: { senderId: host, type: "MEET_INVITE" },
        include: { conversation: { include: { participants: true } } },
      });
      const forEmployee = (userId: string) => invitations.find(invite =>
        invite.conversation.participants.some(member => member.userId === userId))!;
      expect(invitations).toHaveLength(2);
      expect(forEmployee(first).conversationId).toBe(direct.id);
      expect(forEmployee(first).content).toBe(url);
      expect(forEmployee(second).content).toBe(url);
      expect(forEmployee(first).meetingInviteRootId ?? forEmployee(first).id).toBe(data.inviteId);
      expect(forEmployee(second).meetingInviteRootId ?? forEmployee(second).id).toBe(data.inviteId);
      expect(forEmployee(outsider)).toBeUndefined();
      expect(events.map(event => event.message.id).sort()).toEqual(invitations.map(invite => invite.id).sort());

      const notifications = await prisma.notification.findMany({
        where: { entityId: { in: invitations.map(invite => invite.id) }, type: "CHAT_MESSAGE" },
        orderBy: { userId: "asc" },
        select: { userId: true, entityId: true },
      });
      expect(notifications).toEqual([
        { userId: first, entityId: forEmployee(first).id },
        { userId: second, entityId: forEmployee(second).id },
      ]);
      expect(await prisma.auditLog.count({ where: { entityId: data.inviteId, action: "chat.meet.create" } })).toBe(1);

      const approved = { discussion: `Họp thử nghiệm ${prefix}`, decisions: "Thống nhất nội dung", actionItems: "", openIssues: "" };
      const draft = { ...approved, discussion: `Nội dung riêng ${prefix}` };
      const archiveUrl = new URL("http://localhost/api/chat/meeting-minutes");
      archiveUrl.searchParams.set("q", prefix.toUpperCase());
      await prisma.chatMeetingMinutes.create({
        data: { inviteId: data.inviteId, transcript: "Bản chép lời của người tổ chức", draft },
      });
      const ownerArchive = await getArchive(new Request(archiveUrl));
      expect(ownerArchive.status).toBe(200);
      const { data: ownerPage } = await ownerArchive.json();
      expect(ownerPage.items).toHaveLength(1);
      expect(ownerPage.items[0]).toMatchObject({ inviteId: data.inviteId, organizer: host, invitedPeople: [first, second] });
      expect(ownerPage.items[0]).not.toHaveProperty("approvedAt");
      expect(ownerPage.items[0]).not.toHaveProperty("transcript");
      actAs(second);
      expect((await (await getArchive(new Request(archiveUrl))).json()).data.items).toEqual([]);

      await prisma.chatMeetingMinutes.update({ where: { inviteId: data.inviteId }, data: { approved, approvedAt: new Date() } });
      for (const employee of [first, second]) {
        actAs(employee);
        const response = await readMinutes(forEmployee(employee).id);
        expect(response.status).toBe(200);
        const { data: state } = await response.json();
        expect(state).toMatchObject({ canRecord: false, minutes: { content: approved } });
        expect(state.minutes).not.toHaveProperty("transcript");
        const archive = await getArchive(new Request(archiveUrl));
        expect(archive.status).toBe(200);
        const { data: page } = await archive.json();
        expect(page.items).toHaveLength(1);
        expect(page.items[0]).toMatchObject({ inviteId: forEmployee(employee).id, organizer: host, invitedPeople: [employee] });
        expect(page.items[0].title).toContain("Họp thử nghiệm");
        const hiddenDraftQuery = new URL(archiveUrl);
        hiddenDraftQuery.searchParams.set("q", `Nội dung riêng ${prefix}`);
        expect((await (await getArchive(new Request(hiddenDraftQuery))).json()).data.items).toEqual([]);
      }
      actAs(outsider);
      expect((await (await getArchive(new Request(archiveUrl))).json()).data.items).toEqual([]);
      expect((await readMinutes(forEmployee(first).id)).status).toBe(404);
      expect((await readMinutes(forEmployee(second).id)).status).toBe(404);
    } finally {
      unsubscribe.forEach(stop => stop());
    }
  });

  it("filters the employee directory and rejects invalid or inactive participants before calling Google", async () => {
    const response = await getEmployees(new Request(`http://localhost/api/chat/users?q=${prefix}`));
    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data.map((user: { id: string }) => user.id).sort()).toEqual([first, second, outsider].sort());
    expect((await post([])).status).toBe(422);
    expect((await post([first, first])).status).toBe(422);
    expect((await post([host])).status).toBe(422);
    expect((await post([first, inactive])).status).toBe(404);
    actAs(inactive);
    expect((await post([first])).status).toBe(404);
    expect(createGoogleMeetSpace).not.toHaveBeenCalled();
  });
});
