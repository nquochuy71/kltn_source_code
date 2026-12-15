import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  minutes: vi.fn(), references: vi.fn(), options: vi.fn(), create: vi.fn(),
  tasks: vi.fn(), user: vi.fn(), subject: vi.fn(),
  users: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  prisma: {
    chatMeetingMinutes: { findUnique: mocks.minutes },
    chatMeetingReference: { findMany: mocks.references },
    task: { findMany: mocks.tasks },
    user: { findUnique: mocks.user, findMany: mocks.users },
  },
}));
vi.mock("@/lib/access-policy", () => ({ buildPolicySubject: mocks.subject, canAccessResource: () => true }));
vi.mock("@/lib/access-scope", () => ({ getTaskScopeWhere: vi.fn().mockResolvedValue({ deletedAt: null }) }));
vi.mock("@/modules/tasks/adhoc-service", () => ({ getAdHocCreateOptions: mocks.options, createAdHocTask: mocks.create }));

import { extractMeetingTaskProposals, matchMeetingTaskAssignee } from "../meeting-task-proposals";
import { createMeetingTask, getMeetingTasks } from "../meeting-tasks";
import { CreateMeetingTaskSchema } from "../meeting-task-schema";

const actionItems = `- Chốt các công việc với bên CC1:
+ Người phụ trách: chưa xác định
+ Thời hạn: chưa xác định

- Trích xuất lại hợp đồng Việt Hưng:
+ Người phụ trách: Nhân viên kế toán
+ Thời hạn: 30/11/2026

- Giải thích cơ chế VectorDB:
+ Người phụ trách: HaHa
+ Thời hạn: thứ Hai

- Tổng hợp hợp đồng và tài liệu:
+ Người phụ trách: Cường
+ Thời hạn: chưa xác định`;
const approved = { discussion: "", decisions: "", openIssues: "", actionItems };
const actor = { userId: "owner", role: "MANAGER" as const, roles: [] };
const invite = { id: "meet-1", isOwner: true };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.minutes.mockResolvedValue({ approvedAt: new Date(), approved });
  mocks.references.mockResolvedValue([]);
  mocks.options.mockResolvedValue({ canCreate: true, customers: [], staff: [{ id: "ha", name: "HaHa" }] });
  mocks.user.mockResolvedValue({ id: "owner", name: "Người chủ trì" });
  mocks.subject.mockResolvedValue({ ...actor, permissions: new Set(["tasks.view"]) });
  mocks.tasks.mockResolvedValue([]);
});

describe("work proposals from approved meeting minutes", () => {
  it("extracts titles, assignee text and explicit due dates from existing meeting minutes", () => {
    const proposals = extractMeetingTaskProposals(actionItems);
    expect(proposals.map(({ title, personName, dueAt, dueText }) => [title, personName, dueAt, dueText])).toEqual([
      ["Chốt các công việc với bên CC1", null, null, null],
      ["Trích xuất lại hợp đồng Việt Hưng", "Nhân viên kế toán", "2026-11-30", "30/11/2026"],
      ["Giải thích cơ chế VectorDB", "HaHa", null, "thứ Hai"],
      ["Tổng hợp hợp đồng và tài liệu", "Cường", null, null],
    ]);
    expect(extractMeetingTaskProposals(actionItems).map((proposal) => proposal.actionKey)).toEqual(proposals.map((proposal) => proposal.actionKey));
    expect(extractMeetingTaskProposals("Không có việc cần làm.")).toEqual([]);
  });

  it("leaves ambiguous names and generic job titles for a person to choose", () => {
    const assignees = [
      { id: "a", name: "Nguyễn Văn Cường" }, { id: "b", name: "Trần Văn Cường" },
      { id: "ha", name: "HaHa" }, { id: "role-name", name: "Nhân viên kế toán" },
    ];
    expect(matchMeetingTaskAssignee("HaHa", assignees)).toBe("ha");
    expect(matchMeetingTaskAssignee("anh Nguyễn Văn Cường", assignees)).toBe("a");
    expect(matchMeetingTaskAssignee("Cường", assignees)).toBeNull();
    expect(matchMeetingTaskAssignee("Nhân viên kế toán", assignees)).toBeNull();
  });

  it("prefills scoped options and shows a persisted task instead of an editable duplicate", async () => {
    const proposals = extractMeetingTaskProposals(actionItems);
    mocks.tasks.mockResolvedValueOnce([{ meetingActionKey: proposals[0].actionKey }]).mockResolvedValueOnce([
      { id: "task-1", meetingActionKey: proposals[0].actionKey, title: "Việc đã chốt", assignee: { id: "ha", name: "HaHa" } },
    ]);
    const result = await getMeetingTasks(actor, invite);
    expect(result).toMatchObject({ status: "ready", proposals: [
      { created: { href: "/tasks/task-1", title: "Việc đã chốt", assigneeName: "HaHa" } },
      { assigneeId: null }, { assigneeId: "ha" }, { assigneeId: null },
    ] });
  });

  it("displays employee codes for duplicate full names without selecting either account", async () => {
    mocks.options.mockResolvedValue({
      canCreate: true, customers: [], staff: [{ id: "a", name: "Văn Cường" }, { id: "b", name: "Văn Cường" }],
    });
    mocks.users.mockResolvedValue([
      { id: "a", employeeProfile: { code: "NV0001" }, department: null },
      { id: "b", employeeProfile: { code: "NV0002" }, department: null },
    ]);
    const result = await getMeetingTasks(actor, invite);
    expect(result).toMatchObject({
      status: "ready",
      assignees: [{ id: "owner" }, { label: "Văn Cường · NV0001" }, { label: "Văn Cường · NV0002" }],
      proposals: [{}, {}, {}, { assigneeId: null }],
    });
    expect(mocks.users).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: ["a", "b"] } } }));
  });

  it("recovers the group from its source key and uses a readable copy if the anchor was deleted", async () => {
    const [proposal] = extractMeetingTaskProposals(actionItems);
    mocks.tasks.mockResolvedValueOnce([{ meetingActionKey: proposal.actionKey, adHocAssignmentBatchId: "batch-1" }]).mockResolvedValueOnce([
      { id: "copy-2", meetingActionKey: null, adHocAssignmentBatchId: "batch-1", title: "Việc nhóm", assignee: { id: "ha", name: "HaHa" } },
      { id: "copy-3", meetingActionKey: null, adHocAssignmentBatchId: "batch-1", title: "Việc nhóm", assignee: { id: "owner", name: "Người chủ trì" } },
    ]);
    const result = await getMeetingTasks(actor, invite);
    expect(result).toMatchObject({ status: "ready", proposals: [
      { created: { href: "/tasks/copy-2", people: [{ id: "ha", name: "HaHa" }, { id: "owner", name: "Người chủ trì" }] } }, {}, {}, {},
    ] });
  });

  it("forwards all distinct meeting recipients and accepts the legacy single recipient payload", async () => {
    const [proposal] = extractMeetingTaskProposals(actionItems);
    const input = { actionKey: proposal.actionKey, title: "Chuẩn bị hồ sơ", customerId: null, dueAt: null, note: null };
    expect(CreateMeetingTaskSchema.safeParse({ ...input, assigneeId: "ha" }).success).toBe(true);
    expect(CreateMeetingTaskSchema.safeParse({ ...input, assigneeIds: [] }).success).toBe(false);
    await createMeetingTask(actor, invite, CreateMeetingTaskSchema.parse({ ...input, assigneeIds: ["owner", "ha", "ha"] }));
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith(actor,
      expect.objectContaining({ assigneeIds: ["owner", "ha"], isSelfAssigned: false }),
      { meetingInviteId: invite.id, meetingActionKey: proposal.actionKey }, undefined);
  });

  it("requires an approved item, and passes the edited assignee and a durable source into the existing creation flow", async () => {
    const actionKey = extractMeetingTaskProposals(actionItems)[0].actionKey;
    const input = { actionKey, title: "Tiêu đề đã chỉnh", assigneeId: "ha", dueAt: "2026-12-03", note: null, customerId: null };
    mocks.minutes.mockResolvedValueOnce({ approvedAt: null, approved: null });
    await expect(createMeetingTask(actor, invite, input)).rejects.toMatchObject({ httpStatus: 409 });
    await expect(createMeetingTask(actor, { ...invite, isOwner: false }, input)).rejects.toMatchObject({ httpStatus: 403 });
    await expect(createMeetingTask(actor, invite, { ...input, actionKey: "0".repeat(32) })).rejects.toMatchObject({ httpStatus: 422 });
    expect(mocks.create).not.toHaveBeenCalled();
    await createMeetingTask(actor, invite, input);
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith(actor, {
      title: input.title, assigneeIds: ["ha"], isSelfAssigned: false, customerId: null, dueAt: input.dueAt, note: null,
    }, { meetingInviteId: invite.id, meetingActionKey: actionKey }, undefined);
  });

  it("uses the ordinary task step schema and forwards steps and instruction files with the meeting source", async () => {
    const actionKey = extractMeetingTaskProposals(actionItems)[0].actionKey;
    const values = { actionKey, title: "Rà soát", assigneeId: "ha", customerId: null, dueAt: null, note: null };
    const steps = [{ title: "Kiểm tra file", isGate: true, requiresReview: true }];
    expect(CreateMeetingTaskSchema.safeParse({ ...values, steps: [{ title: " " }] }).success).toBe(false);
    const input = CreateMeetingTaskSchema.parse({ ...values, steps });
    const files = [new File(["mẫu"], "Hướng dẫn.txt", { type: "text/plain" })];
    await createMeetingTask(actor, invite, input, files);
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith(actor, expect.objectContaining({ assigneeIds: ["ha"], steps }), {
      meetingInviteId: invite.id, meetingActionKey: actionKey,
    }, files);
  });
});
