import "server-only";
import type { Actor } from "@/lib/actor";
import { buildPolicySubject, canAccessResource } from "@/lib/access-policy";
import { getTaskScopeWhere } from "@/lib/access-scope";
import { prisma } from "@/lib/db";
import { AppError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { normalizeAiText } from "@/modules/ai/scope-policy";
import { createAdHocTask, getAdHocCreateOptions } from "@/modules/tasks/adhoc-service";
import type { getMeetingInvite } from "./meeting-minutes";
import { MeetingContentSchema } from "./meeting-minutes-schema";
import { extractMeetingTaskProposals, matchMeetingTaskAssignee } from "./meeting-task-proposals";
import type { CreateMeetingTaskInput, MeetingTasksData } from "./meeting-task-schema";

type Invite = Awaited<ReturnType<typeof getMeetingInvite>>;

async function approvedTaskSource(invite: Invite) {
  if (!invite.isOwner) throw new ForbiddenError("Chỉ người tạo lời mời có thể giao việc từ biên bản.");
  const minutes = await prisma.chatMeetingMinutes.findUnique({
    where: { inviteId: invite.id }, select: { approvedAt: true, approved: true },
  });
  if (!minutes) throw new NotFoundError("Chưa có biên bản cuộc họp.");
  return minutes.approvedAt ? MeetingContentSchema.parse(minutes.approved).actionItems : null;
}

async function linkedCustomerIds(inviteId: string) {
  const links = await prisma.chatMeetingReference.findMany({
    where: { inviteId, targetType: "CUSTOMER" }, select: { targetId: true },
  });
  return links.map(({ targetId }) => targetId);
}

async function labelDuplicateAssignees(assignees: { id: string; name: string }[]) {
  const counts = new Map<string, number>();
  for (const { name } of assignees) {
    const key = normalizeAiText(name);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const duplicates = assignees.filter(({ name }) => (counts.get(normalizeAiText(name)) ?? 0) > 1);
  if (!duplicates.length) return assignees;
  const rows = await prisma.user.findMany({
    where: { id: { in: duplicates.map(({ id }) => id) } },
    select: { id: true, email: true, employeeProfile: { select: { code: true } }, department: { select: { name: true } } },
  });
  const labels = new Map(rows.map((row) => [row.id, [row.employeeProfile?.code || row.email, row.department?.name].filter(Boolean).join(" · ")]));
  return assignees.map((item) => {
    const suffix = labels.get(item.id);
    return suffix ? { ...item, label: `${item.name} · ${suffix}` } : item;
  });
}

export async function getMeetingTasks(actor: Actor, invite: Invite): Promise<MeetingTasksData> {
  const source = await approvedTaskSource(invite);
  if (source === null) return { status: "pending_approval" };
  const proposals = extractMeetingTaskProposals(source);
  const customerIds = await linkedCustomerIds(invite.id);
  const options = await getAdHocCreateOptions(actor, { customerIds });
  if (!options.canCreate) return { status: "forbidden" };
  if (!proposals.length) return { status: "ready", currentUserId: actor.userId, proposals: [], assignees: [], customers: [] };

  const where = { meetingInviteId: invite.id, meetingActionKey: { in: proposals.map((proposal) => proposal.actionKey) } };
  const [currentUser, subject, createdKeys] = await Promise.all([
    prisma.user.findUnique({ where: { id: actor.userId }, select: { id: true, name: true } }),
    buildPolicySubject(actor.userId),
    prisma.task.findMany({ where, select: { meetingActionKey: true, adHocAssignmentBatchId: true } }),
  ]);
  const assignees = await labelDuplicateAssignees(currentUser ? [currentUser, ...options.staff] : options.staff);
  const exists = new Set(createdKeys.map(({ meetingActionKey }) => meetingActionKey));
  const byBatch = new Map(createdKeys.flatMap(({ adHocAssignmentBatchId, meetingActionKey }) =>
    adHocAssignmentBatchId && meetingActionKey ? [[adHocAssignmentBatchId, meetingActionKey] as const] : []));
  const readable = exists.size && canAccessResource(subject, "task", "read") ? await prisma.task.findMany({
    where: { meetingInviteId: invite.id, deletedAt: null, AND: [
      { OR: [{ meetingActionKey: where.meetingActionKey }, { adHocAssignmentBatchId: { in: [...byBatch.keys()] } }] },
      await getTaskScopeWhere(subject),
    ] },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, title: true, meetingActionKey: true, adHocAssignmentBatchId: true, assignee: { select: { id: true, name: true } } },
  }) : [];
  const byKey = new Map<string, typeof readable>();
  for (const task of readable) {
    const key = task.meetingActionKey ?? (task.adHocAssignmentBatchId ? byBatch.get(task.adHocAssignmentBatchId) : undefined);
    if (!key) continue;
    const copies = byKey.get(key) ?? [];
    if (task.meetingActionKey) copies.unshift(task);
    else copies.push(task);
    byKey.set(key, copies);
  }

  return {
    status: "ready",
    currentUserId: actor.userId,
    assignees,
    customers: options.customers,
    proposals: proposals.map((proposal) => {
      const copies = byKey.get(proposal.actionKey) ?? [];
      const task = copies[0];
      const people = [...new Map(copies.flatMap(({ assignee }) => assignee ? [[assignee.id, assignee] as const] : [])).values()];
      return {
        ...proposal,
        assigneeId: matchMeetingTaskAssignee(proposal.personName, assignees),
        created: exists.has(proposal.actionKey)
          ? { title: task?.title ?? null, assigneeName: people.map(({ name }) => name).join(", ") || null,
            href: task ? `/tasks/${encodeURIComponent(task.id)}` : null, people }
          : null,
      };
    }),
  };
}

export async function createMeetingTask(actor: Actor, invite: Invite, input: CreateMeetingTaskInput, files?: FormDataEntryValue[]) {
  const source = await approvedTaskSource(invite);
  if (source === null) throw new AppError("MEETING_TASK_REQUIRES_APPROVAL", "Hãy duyệt biên bản trước khi giao việc.", 409);
  if (!extractMeetingTaskProposals(source).some((proposal) => proposal.actionKey === input.actionKey)) {
    throw new ValidationError("Việc này không thuộc nội dung đã duyệt.");
  }
  if (input.customerId && !(await linkedCustomerIds(invite.id)).includes(input.customerId)) {
    throw new ValidationError("Khách hàng chưa được xác nhận là hồ sơ liên quan.");
  }

  const assigneeIds = [...new Set(input.assigneeIds ?? (input.assigneeId ? [input.assigneeId] : []))];
  const isSelfAssigned = assigneeIds.length === 1 && assigneeIds[0] === actor.userId;
  await createAdHocTask(actor, {
    title: input.title,
    assigneeIds: isSelfAssigned ? [] : assigneeIds,
    isSelfAssigned,
    customerId: input.customerId,
    dueAt: input.dueAt,
    note: input.note,
    ...(input.steps && { steps: input.steps }),
  }, { meetingInviteId: invite.id, meetingActionKey: input.actionKey }, files);
  return getMeetingTasks(actor, invite);
}
