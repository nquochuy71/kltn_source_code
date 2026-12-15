import "server-only";
import { Prisma } from "@prisma/client";
import type { Actor } from "@/lib/actor";
import { buildPolicySubject, canAccessResource } from "@/lib/access-policy";
import { getTaskScopeWhere } from "@/lib/access-scope";
import { prisma } from "@/lib/db";
import { isStepComplete } from "@/modules/ops/parent-status";
import { parseMeetingActionItems } from "./meeting-action-items";
import type { MeetingMinutesArchiveFilter, MeetingMinutesArchivePage } from "./meeting-minutes-archive-schema";
import { MeetingContentSchema } from "./meeting-minutes-schema";
import { assertActiveChatUser } from "./service";

const pageSize = 12;

function titleFromContent(content: unknown) {
  const parsed = MeetingContentSchema.safeParse(content);
  if (!parsed.success) return "Biên bản Google Meet";
  const { discussion, decisions, actionItems, openIssues } = parsed.data;
  const firstLine = [discussion, decisions, parseMeetingActionItems(actionItems)[0]?.title, openIssues]
    .flatMap(section => section?.split(/\r?\n/) ?? [])
    .map(line => line.trim().replace(/^(?:[-*+•]\s+|\d+[.)]\s+)/u, ""))
    .find(line => /\p{L}/u.test(line));
  if (!firstLine) return "Biên bản Google Meet";
  return firstLine.length > 110 ? `${firstLine.slice(0, 107).trimEnd()}…` : firstLine;
}

export async function readMeetingMinutesArchive(actor: Actor, filter: MeetingMinutesArchiveFilter): Promise<MeetingMinutesArchivePage> {
  await assertActiveChatUser(actor.userId);
  const from = filter.from ? new Date(`${filter.from}T00:00:00+07:00`) : null;
  const to = filter.to ? new Date(`${filter.to}T23:59:59.999+07:00`) : null;
  const rows = await prisma.$queryRaw<{
    rootId: string; inviteId: string; conversationId: string; invitedAt: Date; organizerId: string | null; organizer: string | null; content: unknown;
  }[]>(Prisma.sql`
    WITH visible_minutes AS (
      SELECT m."inviteId" AS "rootId", m."createdAt", visible.id AS "inviteId", visible."conversationId",
        root."createdAt" AS "invitedAt", root."senderId" AS "organizerId", organizer.name AS organizer,
        CASE WHEN m."approvedAt" IS NULL THEN m.draft ELSE m.approved END AS content
      FROM chat_meeting_minutes AS m
      JOIN chat_messages AS root ON root.id = m."inviteId" AND root.type = 'MEET_INVITE'
      LEFT JOIN "User" AS organizer ON organizer.id = root."senderId"
      JOIN LATERAL (
        SELECT invite.id, invite."conversationId" FROM chat_messages AS invite
        JOIN chat_participants AS member ON member."conversationId" = invite."conversationId" AND member."userId" = ${actor.userId}
        WHERE invite.type = 'MEET_INVITE' AND (invite.id = root.id OR invite."meetingInviteRootId" = root.id)
        ORDER BY (invite.id = root.id) DESC, invite.id ASC
        LIMIT 1
      ) AS visible ON TRUE
      WHERE (m."approvedAt" IS NOT NULL OR root."senderId" = ${actor.userId})
        ${from ? Prisma.sql`AND root."createdAt" >= ${from}` : Prisma.empty}
        ${to ? Prisma.sql`AND root."createdAt" <= ${to}` : Prisma.empty}
    )
    SELECT "rootId", "inviteId", "conversationId", "invitedAt", "organizerId", organizer, content
    FROM visible_minutes
    ${filter.q ? Prisma.sql`WHERE strpos(lower(concat_ws(' ', organizer, content->>'discussion', content->>'decisions', content->>'actionItems', content->>'openIssues')), lower(${filter.q})) > 0` : Prisma.empty}
    ORDER BY "createdAt" DESC, "rootId" DESC
    LIMIT ${pageSize + 1} OFFSET ${(filter.page - 1) * pageSize}
  `);
  const visible = rows.slice(0, pageSize);
  if (!visible.length) return { items: [], hasMore: false };

  const rootIds = visible.map(row => row.rootId);
  const [invites, subject] = await Promise.all([
    prisma.chatMessage.findMany({
      where: { type: "MEET_INVITE", OR: [{ id: { in: rootIds } }, { meetingInviteRootId: { in: rootIds } }],
        conversation: { participants: { some: { userId: actor.userId } } } },
      select: { id: true, meetingInviteRootId: true, conversation: { select: { participants: { select: {
        user: { select: { id: true, name: true } },
      } } } } },
    }),
    buildPolicySubject(actor.userId),
  ]);
  const invitedPeople = new Map<string, Map<string, string>>();
  for (const invite of invites) {
    const rootId = invite.meetingInviteRootId ?? invite.id;
    const people = invitedPeople.get(rootId) ?? new Map<string, string>();
    invite.conversation.participants.forEach(({ user }) => people.set(user.id, user.name));
    invitedPeople.set(rootId, people);
  }

  const canReadTasks = canAccessResource(subject, "task", "read");
  const groupedTasks = canReadTasks ? await prisma.task.groupBy({
    by: ["meetingInviteId", "status", "requiresReview"],
    where: { AND: [{ meetingInviteId: { in: rootIds }, parentTaskId: null, deletedAt: null }, await getTaskScopeWhere(subject)] },
    _count: { _all: true },
  }) : [];
  const progress = new Map<string, { completed: number; total: number }>();
  for (const group of groupedTasks) {
    if (!group.meetingInviteId) continue;
    const counts = progress.get(group.meetingInviteId) ?? { completed: 0, total: 0 };
    counts.total += group._count._all;
    if (isStepComplete(group)) counts.completed += group._count._all;
    progress.set(group.meetingInviteId, counts);
  }

  return {
    hasMore: rows.length > pageSize,
    items: visible.map(row => ({
      inviteId: row.inviteId,
      conversationId: row.conversationId,
      title: titleFromContent(row.content),
      invitedAt: row.invitedAt.toISOString(),
      organizer: row.organizer,
      invitedPeople: [...(invitedPeople.get(row.rootId) ?? [])].filter(([id]) => id !== row.organizerId).map(([, name]) => name).sort((a, b) => a.localeCompare(b, "vi")),
      taskProgress: progress.get(row.rootId) ?? null,
    })),
  };
}
