import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/lib/actor";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: process.env.MOBILE_AUTH_TEST_DATABASE_URL || "postgresql://unused:unused@localhost:1/unused" }) };
});
vi.mock("@/lib/actor", () => ({ getActor: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
// Exercise real upload validation, ownership and transactions without external storage.
vi.mock("@/lib/storage", () => {
  const files = new Map<string, Buffer>();
  return {
    saveFile: vi.fn(async (buffer: Buffer) => { const storageKey = randomUUID(); files.set(storageKey, buffer); return { storageKey }; }),
    loadFile: vi.fn(async (key: string) => files.get(key)),
    deleteFile: vi.fn(async (key: string) => { files.delete(key); }),
  };
});

import { prisma } from "@/lib/db";
import { getActor } from "@/lib/actor";
import { formatAuditLogForDisplay } from "@/lib/audit-catalog";
import { signMobileTokens } from "@/lib/mobile-auth";
import { downloadLeaveEvidence } from "../leave-drafts";
import { approveLeaveOnBehalfAction, changeLeaveRequestAction, createMyLeaveRequestAction, decideLeaveRequestAction, getLeaveApprovalRequestsAction, getLeaveFormContextAction, getLeaveRequestDetailAction, getMyLeaveRequestsAction, previewLeaveDaysAction } from "../leave-actions";
import { deleteLeaveDraftAction, getLeaveDraftAction, getLeaveDraftsAction, removeLeaveEvidenceAction, saveLeaveDraftAction, uploadLeaveEvidenceAction } from "../leave-draft-actions";
import { GET as mobileGetDraft, PUT as mobileSaveDraft } from "@/app/api/mobile/leave/drafts/[id]/route";
import { GET as webEvidence } from "@/app/api/hr/leave/attachments/[id]/route";

const databaseUrl = process.env.MOBILE_AUTH_TEST_DATABASE_URL;
const prefix = `web-leave-${randomUUID()}`;
const roles = ["ACCOUNTANT", "MANAGER", "ACCOUNTANT", "ACCOUNTANT", "CEO"] as const;
const ids = roles.map((_, index) => `${prefix}-${index}`);
const actors: Actor[] = ids.map((userId, index) => ({ userId, role: roles[index], roles: [roles[index]] }));
const departmentIds = [`${prefix}-dept-a`, `${prefix}-dept-b`];
const code = `WEB_${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`;
const date = "2036-04-14";
const draftInput = { revision: 0, leaveType: code, startDate: date, endDate: date, period: "FULL_DAY" as const, reason: "Synthetic web/mobile evidence" };
let initialized = false, token: string;

function data<T>(result: { success: true; data: T } | { success: false; error: string }): T {
  if (!result.success) throw new Error(result.error);
  return result.data;
}
function upload(name = "evidence.pdf", body = "%PDF-1.7\nsynthetic evidence") {
  const form = new FormData(); form.append("file", new File([body], name, { type: "application/pdf" })); return form;
}
async function clear() {
  await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
  await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
  await prisma.leaveDraft.deleteMany({ where: { userId: { in: ids } } });
  await prisma.leaveRequest.deleteMany({ where: { userId: { in: ids } } });
  await prisma.leaveAllocation.deleteMany({ where: { userId: { in: ids } } });
  await prisma.timekeepingLog.deleteMany({ where: { userId: { in: ids } } });
}

describe.skipIf(!databaseUrl)("web leave actions share the mobile workflow", () => {
  beforeAll(async () => {
    if (!databaseUrl || !/^\/kltn_mb_auth_[a-zA-Z0-9_]+$/.test(new URL(databaseUrl).pathname)) throw new Error("Use an isolated kltn_mb_auth_* database");
    vi.stubEnv("MOBILE_PUSH_ENABLED", "false");
    vi.stubEnv("MOBILE_JWT_SECRET", `synthetic-web-leave-${randomUUID()}`);
    await prisma.department.createMany({ data: departmentIds.map((id, index) => ({ id, code: id, name: `${prefix} Department ${index}` })) });
    await prisma.user.createMany({ data: ids.map((id, index) => ({ id, name: `Synthetic Web Leave ${index}`, email: `${id}@example.invalid`, passwordHash: "fixture-only", role: roles[index], departmentId: departmentIds[index === 2 ? 1 : 0] })) });
    initialized = true;
    await prisma.user.updateMany({ where: { id: { in: [ids[0], ids[2]] } }, data: { supervisorId: ids[1] } });
    await prisma.employeeProfile.createMany({ data: [0, 2, 3, 4].map(index => ({ userId: ids[index], code: `${prefix}-NV-${index}`, annualLeave: 0 })) });
    await prisma.userPermissionOverride.createMany({ data: [{ userId: ids[1], permission: "hr.leave.approve", effect: "ALLOW" }, { userId: ids[3], permission: "hr.leave.approve", effect: "DENY" }] });
    await prisma.leaveTypeSetting.create({ data: { code, label: "Synthetic web leave", deductAnnualLeave: false, approvalMode: "EMPLOYEE_APPROVER" } });
    await prisma.workCalendarException.create({ data: { date, name: prefix, type: "WORKING_DAY" } });
    token = (await signMobileTokens({ id: ids[0], email: `${ids[0]}@example.invalid`, role: "ACCOUNTANT" })).accessToken;
  });
  beforeEach(async () => { await clear(); vi.mocked(getActor).mockResolvedValue(actors[0]); });
  afterAll(async () => {
    try {
      if (initialized) {
        await clear();
        await prisma.workCalendarException.deleteMany({ where: { name: prefix } });
        await prisma.leaveTypeSetting.deleteMany({ where: { code } });
        await prisma.user.deleteMany({ where: { id: { in: ids } } });
      }
      await prisma.department.deleteMany({ where: { id: { in: departmentIds } } });
    } finally { await prisma.$disconnect(); vi.unstubAllEnvs(); }
  });

  it("opens a web draft on mobile and rejects a stale web revision after mobile edits", async () => {
    const id = randomUUID();
    const saved = data(await saveLeaveDraftAction(id, draftInput));
    expect(saved.updatedAt).toEqual(expect.any(String));
    const context = { params: Promise.resolve({ id }) };
    const request = (method = "GET", body?: unknown) => new Request("http://localhost/api/mobile/leave/drafts/test", {
      method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}),
    });
    expect((await (await mobileGetDraft(request(), context)).json()).data.id).toBe(id);
    expect((await mobileSaveDraft(request("PUT", { ...draftInput, revision: saved.revision, reason: "Mobile changed this draft" }), context)).status).toBe(200);
    expect(await saveLeaveDraftAction(id, { ...draftInput, revision: saved.revision })).toMatchObject({ success: false, code: "CONFLICT" });
    expect(data(await getLeaveDraftAction(id)).reason).toBe("Mobile changed this draft");
  });

  it("includes supervised requests in the CEO's all queue while keeping the assigned queue and decision rights separate", async () => {
    let draft = data(await saveLeaveDraftAction(randomUUID(), draftInput));
    draft = data(await uploadLeaveEvidenceAction(draft.id, draft.revision, upload()));
    const other = data(await createMyLeaveRequestAction({ ...draftInput, draftId: draft.id, draftRevision: draft.revision }));
    vi.mocked(getActor).mockResolvedValue(actors[2]);
    const mine = data(await createMyLeaveRequestAction(draftInput));
    await prisma.leaveRequest.update({ where: { id: mine.id }, data: { escalatedApproverId: ids[4] } });

    vi.mocked(getActor).mockResolvedValue(actors[4]);
    expect(data(await getLeaveApprovalRequestsAction("ALL", { queue: "ALL" })).requests).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: other.id, assignedApproverId: ids[1], canApprove: false, canApproveOnBehalf: true }),
      expect.objectContaining({ id: mine.id, canApprove: true, canApproveOnBehalf: false }),
    ]));
    expect(data(await getLeaveApprovalRequestsAction("ALL", { queue: "MINE" })).requests.map(row => row.id)).toEqual([mine.id]);
    const detail = data(await getLeaveRequestDetailAction(other.id));
    expect(detail).toMatchObject({ canApprove: false, canApproveOnBehalf: true });
    expect((await webEvidence(new Request("http://localhost/evidence"), { params: Promise.resolve({ id: detail.request.attachments[0].id }) })).status).toBe(200);
    expect(await decideLeaveRequestAction({ requestId: other.id, status: "APPROVED" })).toMatchObject({ success: false, code: "FORBIDDEN" });

    vi.mocked(getActor).mockResolvedValue(actors[1]);
    expect(await getLeaveApprovalRequestsAction("ALL", { queue: "ALL" })).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(data(await getLeaveRequestDetailAction(other.id)).canApprove).toBe(true);
  });

  it("checks CEO authority and a reason when approving on behalf and records the original reviewer", async () => {
    const request = data(await createMyLeaveRequestAction(draftInput));
    const { updatedAt } = await prisma.leaveRequest.update({ where: { id: request.id }, data: { approvalMode: null }, select: { updatedAt: true } });
    const input = { requestId: request.id, expectedUpdatedAt: updatedAt.toISOString(), reason: "Quản lý đang vắng mặt" };
    vi.mocked(getActor).mockResolvedValue(actors[1]);
    expect(await approveLeaveOnBehalfAction(input)).toMatchObject({ success: false, code: "FORBIDDEN" });
    vi.mocked(getActor).mockResolvedValue(actors[4]);
    expect(await decideLeaveRequestAction({ requestId: request.id, status: "APPROVED" })).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(data(await getLeaveRequestDetailAction(request.id))).toMatchObject({ canApprove: false, canApproveOnBehalf: true });
    expect(await approveLeaveOnBehalfAction({ ...input, reason: "  " })).toMatchObject({ success: false, code: "VALIDATION" });
    expect(await approveLeaveOnBehalfAction({ ...input, expectedUpdatedAt: "2020-01-01T00:00:00.000Z" })).toMatchObject({ success: false, code: "CONFLICT" });
    data(await approveLeaveOnBehalfAction(input));

    expect(await prisma.leaveRequest.findUniqueOrThrow({ where: { id: request.id } })).toMatchObject({
      status: "APPROVED", approverId: ids[4], assignedApproverId: ids[1],
    });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "leave.request.approved_on_behalf", entityId: request.id } });
    expect(audit.userId).toBe(ids[4]);
    expect(JSON.parse(audit.detail!)).toMatchObject({ approvalReason: input.reason, assignedApproverId: ids[1], stage: "FINAL" });
    expect(formatAuditLogForDisplay(audit)).toMatchObject({ metadata: { approvalReason: input.reason } });
    expect(await approveLeaveOnBehalfAction(input)).toMatchObject({ success: false, code: "CONFLICT" });
  });

  it("records leave directly for a CEO with no supervisor while keeping the approval policy for other employees", async () => {
    vi.mocked(getActor).mockResolvedValue(actors[4]);
    expect(data(await getLeaveFormContextAction()).leaveTypes.find(type => type.code === code)).toMatchObject({ approvalMode: "NO_VALIDATION", requiresApproval: false });
    const request = data(await createMyLeaveRequestAction(draftInput));
    expect(await prisma.leaveRequest.findUniqueOrThrow({ where: { id: request.id } })).toMatchObject({
      status: "APPROVED", approvalMode: "NO_VALIDATION", assignedApproverId: null, approverId: null,
    });
    expect(await prisma.notification.count({ where: { entityId: request.id } })).toBe(0);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "leave.request.create", entityId: request.id } });
    expect(JSON.parse(audit.detail!)).toMatchObject({ automaticApprovalReason: "CEO_WITHOUT_SUPERVISOR" });
    vi.mocked(getActor).mockResolvedValue(actors[0]);
    expect(data(await getLeaveFormContextAction()).leaveTypes.find(type => type.code === code)).toMatchObject({ approvalMode: "EMPLOYEE_APPROVER" });
  });

  it("advances only the current approval stage when the CEO approves on behalf", async () => {
    const request = data(await createMyLeaveRequestAction(draftInput));
    const { updatedAt } = await prisma.leaveRequest.update({ where: { id: request.id },
      data: { approvalMode: "BOTH", timeOffOfficerId: ids[1] }, select: { updatedAt: true } });

    vi.mocked(getActor).mockResolvedValue(actors[4]);
    data(await approveLeaveOnBehalfAction({ requestId: request.id, expectedUpdatedAt: updatedAt.toISOString(), reason: "Manager unavailable" }));
    expect(await prisma.leaveRequest.findUniqueOrThrow({ where: { id: request.id } })).toMatchObject({
      status: "PENDING", firstApprovedById: ids[4], assignedApproverId: ids[1], approverId: null,
    });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "leave.request.approved_on_behalf", entityId: request.id } });
    expect(JSON.parse(audit.detail!)).toMatchObject({ stage: "FIRST", nextApproverId: ids[1] });

    vi.mocked(getActor).mockResolvedValue(actors[1]);
    data(await decideLeaveRequestAction({ requestId: request.id, status: "APPROVED" }));
    expect(await prisma.leaveRequest.findUniqueOrThrow({ where: { id: request.id } })).toMatchObject({ status: "APPROVED", approverId: ids[1] });
  });

  it("routes leave normally for a CEO with a supervisor and blocks the CEO from approving the same request", async () => {
    await prisma.user.update({ where: { id: ids[4] }, data: { supervisorId: ids[1] } });
    try {
      vi.mocked(getActor).mockResolvedValue(actors[4]);
      const request = data(await createMyLeaveRequestAction(draftInput));
      expect(await prisma.leaveRequest.findUniqueOrThrow({ where: { id: request.id } })).toMatchObject({
        status: "PENDING", approvalMode: "EMPLOYEE_APPROVER", assignedApproverId: ids[1],
      });
      const detail = data(await getLeaveRequestDetailAction(request.id));
      expect(detail).toMatchObject({ canApprove: false, canApproveOnBehalf: false });
      expect(await approveLeaveOnBehalfAction({ requestId: request.id, expectedUpdatedAt: detail.updatedAt, reason: "Tự duyệt đơn này" }))
        .toMatchObject({ success: false, code: "FORBIDDEN" });
      vi.mocked(getActor).mockResolvedValue(actors[1]);
      data(await decideLeaveRequestAction({ requestId: request.id, status: "APPROVED" }));
      vi.mocked(getActor).mockResolvedValue(actors[4]);
      data(await changeLeaveRequestAction({ requestId: request.id, action: "REQUEST_CANCEL", reason: "Synthetic ordinary cancellation" }));
      expect(await prisma.leaveRequest.findUniqueOrThrow({ where: { id: request.id } })).toMatchObject({
        status: "CANCEL_REQUESTED", assignedApproverId: ids[1],
      });
      expect(data(await getLeaveRequestDetailAction(request.id)).canCancelDirectly).toBeFalsy();
    } finally {
      await prisma.user.update({ where: { id: ids[4] }, data: { supervisorId: null } });
    }
  });

  it.each(["APPROVED", "CANCEL_REQUESTED"] as const)("cancels the CEO's %s leave without a supervisor and restores quota and attendance", async previousStatus => {
    const userId = ids[4];
    await prisma.leaveAllocation.create({ data: { userId, leaveTypeCode: "ANNUAL", name: "Synthetic CEO leave grant",
      createdById: ids[1], status: "APPROVED", days: 2, startDate: "2036-01-01",
      credits: { create: { key: "regular", days: 2, effectiveDate: "2036-01-01" } } } });
    const shift = await prisma.timekeepingSetting.create({ data: { effectiveDate: new Date("2036-01-01"),
      workingDays: ["T2", "T3", "T4", "T5", "T6"], standardCheckIn: "08:00", lateThreshold: "08:15",
      standardCheckOut: "17:00", lunchBreakStart: "12:00", lunchBreakEnd: "13:00" } });
    try {
      const log = await prisma.timekeepingLog.create({ data: { userId, date, isLate: true, status: "LATE",
        checkInTime: new Date(`${date}T03:00:00Z`), checkOutTime: new Date(`${date}T10:00:00Z`) } });
      vi.mocked(getActor).mockResolvedValue(actors[4]);
      const { id } = data(await createMyLeaveRequestAction({ ...draftInput, leaveType: "ANNUAL" }));
      const oldReason = "Synthetic existing cancellation";
      const oldRequestedAt = new Date("2036-04-10T08:00:00Z");
      if (previousStatus === "CANCEL_REQUESTED") await prisma.leaveRequest.update({ where: { id }, data: {
        status: previousStatus, assignedApproverId: ids[1], cancellationReason: oldReason, cancellationRequestedAt: oldRequestedAt,
      } });
      const before = data(await getMyLeaveRequestsAction("ALL", 2036));
      expect(before.canCancelOwnLeaveDirectly).toBe(true);
      expect(before.balance).toMatchObject({ available: 1, leaveUsed: 1 });
      expect(data(await getLeaveRequestDetailAction(id)).canCancelDirectly).toBe(true);
      expect(await prisma.timekeepingLog.findUniqueOrThrow({ where: { id: log.id } })).toMatchObject({ isLate: false });

      const reason = "Synthetic direct cancellation";
      const input = { requestId: id, action: "REQUEST_CANCEL" as const, reason };
      data(await changeLeaveRequestAction(input));
      const row = await prisma.leaveRequest.findUniqueOrThrow({ where: { id } });
      expect(row).toMatchObject({ status: "CANCELLED", cancelledById: userId, assignedApproverId: null,
        cancellationReason: previousStatus === "CANCEL_REQUESTED" ? oldReason : reason });
      if (previousStatus === "CANCEL_REQUESTED") expect(row.cancellationRequestedAt).toEqual(oldRequestedAt);
      expect(data(await getMyLeaveRequestsAction("ALL", 2036)).balance).toMatchObject({ available: 2, leaveUsed: 0 });
      expect(await prisma.timekeepingLog.findUniqueOrThrow({ where: { id: log.id } })).toMatchObject({ isLate: true });
      expect(await prisma.notification.count({ where: { entityId: id } })).toBe(0);
      const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityId: id, action: "leave.request.cancelled", userId } });
      expect(JSON.parse(audit.detail!)).toMatchObject({ previousStatus, automaticCancellationReason: "CEO_WITHOUT_SUPERVISOR" });
      expect(await changeLeaveRequestAction(input)).toMatchObject({ success: false, code: "CONFLICT" });
    } finally {
      await prisma.timekeepingSetting.delete({ where: { id: shift.id } });
    }
  });

  it("prevents another employee from opening, changing, uploading to or deleting a draft", async () => {
    const id = randomUUID(), saved = data(await saveLeaveDraftAction(id, draftInput));
    vi.mocked(getActor).mockResolvedValue(actors[2]);
    for (const result of [await getLeaveDraftAction(id), await saveLeaveDraftAction(id, { ...draftInput, revision: saved.revision }), await uploadLeaveEvidenceAction(id, saved.revision, upload()), await deleteLeaveDraftAction(id)]) {
      expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    }
    expect(data(await getLeaveDraftsAction()).pagination.totalItems).toBe(0);
    expect(await prisma.leaveDraft.count({ where: { id } })).toBe(1);
  });

  it("retains attachments on submission, excludes submitted drafts and makes retries idempotent", async () => {
    const id = randomUUID();
    let saved = data(await saveLeaveDraftAction(id, draftInput));
    saved = data(await uploadLeaveEvidenceAction(id, saved.revision, upload()));
    const input = { ...draftInput, draftId: id, draftRevision: saved.revision };
    const created = data(await createMyLeaveRequestAction(input));
    expect(data(await createMyLeaveRequestAction(input)).id).toBe(created.id);
    expect(await prisma.leaveRequest.count({ where: { userId: ids[0] } })).toBe(1);
    expect(data(await getLeaveDraftsAction()).pagination.totalItems).toBe(0);
    expect(data(await getLeaveRequestDetailAction(created.id)).request.attachments).toHaveLength(1);
    expect(await removeLeaveEvidenceAction(saved.attachments[0].id, saved.revision)).toMatchObject({ success: false, code: "NOT_FOUND" });
    vi.mocked(getActor).mockResolvedValue(actors[1]);
    expect((await downloadLeaveEvidence(actors[1], saved.attachments[0].id)).buffer.toString()).toContain("%PDF-");
    await expect(downloadLeaveEvidence(actors[3], saved.attachments[0].id)).rejects.toThrow();
  });

  it("reads the submitted detail for the owner/reviewer and protects inline files from other users", async () => {
    const id = randomUUID();
    let draft = data(await saveLeaveDraftAction(id, draftInput));
    draft = data(await uploadLeaveEvidenceAction(id, draft.revision, upload()));
    const created = data(await createMyLeaveRequestAction({ ...draftInput, draftId: id, draftRevision: draft.revision }));
    expect(data(await getLeaveRequestDetailAction(created.id))).toMatchObject({ isOwner: true, canApprove: false,
      request: { id: created.id, attachments: [{ id: draft.attachments[0].id, contentType: "application/pdf" }] } });
    const fileId = draft.attachments[0].id;
    const preview = () => webEvidence(new Request(`http://localhost/api/hr/leave/attachments/${fileId}?preview=1`), { params: Promise.resolve({ id: fileId }) });
    vi.mocked(getActor).mockResolvedValue(actors[1]);
    expect(data(await getLeaveRequestDetailAction(created.id))).toMatchObject({ isOwner: false, canApprove: true });
    const response = await preview();
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("Content-Disposition")).toMatch(/^inline;/);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("X-Frame-Options")).toBe("SAMEORIGIN");
    expect(await response.text()).toContain("%PDF-");
    const download = await webEvidence(new Request(`http://localhost/api/hr/leave/attachments/${fileId}`), { params: Promise.resolve({ id: fileId }) });
    expect(download.headers.get("Content-Disposition")).toMatch(/^attachment;/);
    vi.mocked(getActor).mockResolvedValue(actors[3]);
    expect(await getLeaveRequestDetailAction(created.id)).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect((await preview()).status).toBe(403);
    vi.mocked(getActor).mockResolvedValue(null);
    expect((await preview()).status).toBe(401);
  });

  it("supports a safe image preview and leaves DOCX as download-only", async () => {
    const id = randomUUID(), pdfId = randomUUID();
    let draft = data(await saveLeaveDraftAction(id, draftInput));
    const png = new FormData();
    png.append("file", new File([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=", "base64")], "evidence.png", { type: "image/png" }));
    draft = data(await uploadLeaveEvidenceAction(id, draft.revision, png));
    const fileId = draft.attachments[0].id;
    const image = await webEvidence(new Request(`http://localhost/api/hr/leave/attachments/${fileId}?preview=1`), { params: Promise.resolve({ id: fileId }) });
    expect(image.status).toBe(200); expect(image.headers.get("Content-Type")).toBe("image/png");
    let second = data(await saveLeaveDraftAction(pdfId, draftInput));
    const docx = new FormData();
    docx.append("file", new File([Buffer.concat([Buffer.from([80, 75, 3, 4]), Buffer.from("synthetic word/document.xml")])], "evidence.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }));
    second = data(await uploadLeaveEvidenceAction(pdfId, second.revision, docx));
    const docxId = second.attachments[0].id;
    const blocked = await webEvidence(new Request(`http://localhost/api/hr/leave/attachments/${docxId}?preview=1`), { params: Promise.resolve({ id: docxId }) });
    expect(blocked.status).toBe(415);
    expect((await webEvidence(new Request(`http://localhost/api/hr/leave/attachments/${docxId}`), { params: Promise.resolve({ id: docxId }) })).status).toBe(200);
  });

  it("rechecks permission when opening or deciding from an already-loaded detail page", async () => {
    const id = randomUUID(), draft = data(await saveLeaveDraftAction(id, draftInput));
    const created = data(await createMyLeaveRequestAction({ ...draftInput, draftId: id, draftRevision: draft.revision }));
    vi.mocked(getActor).mockResolvedValue(actors[1]);
    const before = data(await getLeaveRequestDetailAction(created.id));
    expect(before.canApprove).toBe(true);
    await prisma.userPermissionOverride.update({ where: { userId_permission: { userId: ids[1], permission: "hr.leave.approve" } }, data: { effect: "DENY" } });
    try {
      expect(await getLeaveRequestDetailAction(created.id)).toMatchObject({ success: false, code: "NOT_FOUND" });
      expect(await decideLeaveRequestAction({ requestId: created.id, status: "APPROVED", expectedUpdatedAt: before.updatedAt })).toMatchObject({ success: false, code: "FORBIDDEN" });
      expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id: created.id } })).status).toBe("PENDING");
    } finally { await prisma.userPermissionOverride.update({ where: { userId_permission: { userId: ids[1], permission: "hr.leave.approve" } }, data: { effect: "ALLOW" } }); }
  });

  it("validates actual file data and uses revision guards for evidence removal", async () => {
    const id = randomUUID(), initial = data(await saveLeaveDraftAction(id, draftInput));
    expect(await uploadLeaveEvidenceAction(id, initial.revision, upload("false.pdf", "not a PDF"))).toMatchObject({ success: false, code: "VALIDATION" });
    expect(await uploadLeaveEvidenceAction(id, initial.revision, new FormData())).toMatchObject({ success: false, code: "VALIDATION" });
    const saved = data(await uploadLeaveEvidenceAction(id, initial.revision, upload()));
    expect(await removeLeaveEvidenceAction(saved.attachments[0].id, initial.revision)).toMatchObject({ success: false, code: "CONFLICT" });
    expect(data(await removeLeaveEvidenceAction(saved.attachments[0].id, saved.revision)).attachments).toHaveLength(0);
    expect((await deleteLeaveDraftAction(id)).success).toBe(true);
  });

  it("paginates and counts submitted requests within reason search without leaking other users", async () => {
    await prisma.leaveRequest.createMany({ data: [
      ...Array.from({ length: 3 }, (_, index) => ({ userId: ids[0], leaveType: "OTHER" as const, leaveTypeCode: code, startDate: new Date(date), endDate: new Date(date), reason: "Shared search", status: index ? "APPROVED" as const : "PENDING" as const })),
      { userId: ids[2], leaveType: "OTHER", leaveTypeCode: code, startDate: new Date(date), endDate: new Date(date), reason: "Shared search" },
    ] });
    const first = data(await getMyLeaveRequestsAction("ALL", 2036, { search: "shared SEARCH", limit: 2 }));
    const second = data(await getMyLeaveRequestsAction("ALL", 2036, { search: "shared SEARCH", limit: 2, page: 2 }));
    expect(first.pagination).toMatchObject({ totalItems: 3, hasMore: true });
    expect(first.balance.year).toBe(2036);
    expect(second.pagination).toMatchObject({ totalItems: 3, hasMore: false });
    expect(new Set([...first.requests, ...second.requests].map(item => item.id)).size).toBe(3);
    expect(first.requests.every(item => item.userId === ids[0])).toBe(true);
    const pending = data(await getMyLeaveRequestsAction("PENDING", 2036, { search: "Shared search" }));
    expect(pending.pagination.totalItems).toBe(1);
    expect(pending.counts).toEqual(first.counts);
    expect(await getMyLeaveRequestsAction("ALL", 2036, { limit: 101 })).toMatchObject({ success: false, code: "VALIDATION" });
    expect(await getLeaveDraftsAction({ page: 100001 })).toMatchObject({ success: false, code: "VALIDATION" });
  });

  it("applies department and employee-code search inside the permitted approval scope", async () => {
    await prisma.leaveRequest.createMany({ data: [0, 2, 3].map(index => ({ userId: ids[index], leaveType: "OTHER", leaveTypeCode: code, startDate: new Date(date), endDate: new Date(date), reason: "Synthetic scoped queue", assignedApproverId: index === 3 ? ids[2] : ids[1] })) });
    vi.mocked(getActor).mockResolvedValue(actors[1]);
    const results = data(await getLeaveApprovalRequestsAction("PENDING", { departmentId: departmentIds[1], search: "NV-2" }));
    expect(results.requests.map(item => item.userId)).toEqual([ids[2]]);
    expect(results.counts.total).toBe(1);
    expect(data(await getLeaveApprovalRequestsAction("PENDING", { search: "NV-3" })).requests).toHaveLength(0);
    vi.mocked(getActor).mockResolvedValue(actors[3]);
    expect(await getLeaveApprovalRequestsAction("PENDING")).toMatchObject({ success: false, code: "FORBIDDEN" });
  });

  it("matches the calendar preview to the submitted half-day and rejects stale decisions", async () => {
    expect(data(await previewLeaveDaysAction({ startDate: date, endDate: date, period: "MORNING" })).totalDays).toBe(0.5);
    expect(await previewLeaveDaysAction({ startDate: "2036-04-15", endDate: date, period: "FULL_DAY" })).toMatchObject({ success: false, code: "VALIDATION" });
    const created = data(await createMyLeaveRequestAction({ leaveType: code, startDate: date, endDate: date, period: "MORNING", reason: "Synthetic half-day" }));
    expect(data(await getLeaveRequestDetailAction(created.id)).request.totalDays).toBe(0.5);
    vi.mocked(getActor).mockResolvedValue(actors[1]);
    const detail = data(await getLeaveRequestDetailAction(created.id));
    expect(detail.canApprove).toBe(true);
    expect(await decideLeaveRequestAction({ requestId: created.id, status: "APPROVED", expectedUpdatedAt: "2000-01-01T00:00:00.000Z" })).toMatchObject({ success: false, code: "CONFLICT" });
    expect((await decideLeaveRequestAction({ requestId: created.id, status: "APPROVED", expectedUpdatedAt: detail.updatedAt })).success).toBe(true);
  });

  it("denies drafts and previews immediately after the actor is disabled", async () => {
    await prisma.user.update({ where: { id: ids[0] }, data: { active: false } });
    try {
      expect(await getLeaveDraftsAction()).toMatchObject({ success: false, code: "FORBIDDEN" });
      expect(await previewLeaveDaysAction({ startDate: date, endDate: date, period: "FULL_DAY" })).toMatchObject({ success: false, code: "FORBIDDEN" });
    } finally { await prisma.user.update({ where: { id: ids[0] }, data: { active: true } }); }
  });
});
