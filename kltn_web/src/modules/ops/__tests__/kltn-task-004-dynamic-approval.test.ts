import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

import type { Actor } from "@/lib/actor";
import { revalidatePath } from "next/cache";

let mockCurrentActor: Actor | null = null;
vi.mock("@/lib/actor", () => ({
  requireActor: vi.fn(async () => mockCurrentActor),
  getActor: vi.fn(async () => mockCurrentActor),
}));

import { prisma } from "@/lib/db";
import { TaskStatus, ServiceStatus, type User, type Customer, type TaskCategory, type TaskStage, type TaskTemplate } from "@prisma/client";
import {
  revertTask,
  approveGateTask,
  startTask,
  completeTask,
  getStuckTasksForUser,
  getReviewQueueData,
  getMyWorkData,
  getQcReviewSnapshot,
  recomputeParentStatus,
  getTaskDetailFull,
  assertTaskAccess,
} from "../service";
import { assignExecutor, getTaskDetail } from "@/modules/tasks/actions";
import { getTaskHandoverAction, handoverTaskToCustomerAction } from "@/modules/tasks/handover-actions";
import { removeTaskDeliverableAction } from "@/modules/tasks/deliverables-actions";
import { docsReceivedAction, resolveStuckAction, startTaskAction } from "../actions";
import { ForbiddenError } from "@/lib/errors";
import { taskScopeWhere } from "@/lib/scope";

describe("KLTN-TASK-004: 3-Tier Dynamic Approval, Assignee Revert & Anti-Clutter Tests", () => {
  let ceoUser: User;
  let mgrUser: User;
  let seniorAssigneeUser: User;
  let staffExecutorUser: User;

  let mgrActor: Actor;
  let seniorActor: Actor;
  let staffActor: Actor;

  let testCustomer: Customer;
  let testCategory: TaskCategory;
  let testStage: TaskStage;
  let gateTemplate: TaskTemplate;
  let normalTemplate: TaskTemplate;

  beforeAll(async () => {
    const timestamp = Date.now();

    ceoUser = await prisma.user.create({
      data: { email: `ceo04_${timestamp}@test.com`, name: "CEO User", passwordHash: "x", role: "CEO" },
    });
    mgrUser = await prisma.user.create({
      data: { email: `mgr04_${timestamp}@test.com`, name: "Manager User", passwordHash: "x", role: "MANAGER" },
    });
    seniorAssigneeUser = await prisma.user.create({
      data: { email: `senior04_${timestamp}@test.com`, name: "Senior Assignee", passwordHash: "x", role: "ACCOUNTANT" },
    });
    staffExecutorUser = await prisma.user.create({
      data: { email: `staff04_${timestamp}@test.com`, name: "Staff Executor", passwordHash: "x", role: "ACCOUNTANT" },
    });

    mgrActor = { userId: mgrUser.id, role: "MANAGER", roles: ["MANAGER"] };
    seniorActor = { userId: seniorAssigneeUser.id, role: "ACCOUNTANT", roles: ["ACCOUNTANT"] };
    staffActor = { userId: staffExecutorUser.id, role: "ACCOUNTANT", roles: ["ACCOUNTANT"] };

    testCustomer = await prisma.customer.create({
      data: {
        name: `Cust_004_${timestamp}`,
        taxCode: `TC004_${timestamp}`,
        serviceStatus: ServiceStatus.ACTIVE,
        managerId: mgrUser.id,
        assigneeId: seniorAssigneeUser.id,
      },
    });

    testCategory = await prisma.taskCategory.create({
      data: { code: `CAT004_${timestamp}`, name: "Tax Category 004" },
    });

    testStage = await prisma.taskStage.create({
      data: { categoryId: testCategory.id, name: "Stage 004", order: 1 },
    });

    gateTemplate = await prisma.taskTemplate.create({
      data: {
        stage: { connect: { id: testStage.id } },
        category: { connect: { id: testCategory.id } },
        code: `GATE004_${timestamp}`,
        name: "Tax Filing Gate 004",
        groupCode: "MAIN",
        isGate: true,
        requiresReview: true,
        benchmarkHours: 2.0,
      },
    });

    normalTemplate = await prisma.taskTemplate.create({
      data: {
        stage: { connect: { id: testStage.id } },
        category: { connect: { id: testCategory.id } },
        code: `NORM004_${timestamp}`,
        name: "Data Entry 004",
        groupCode: "MAIN",
        isGate: false,
        requiresReview: false,
        benchmarkHours: 1.0,
      },
    });
  });

  afterAll(async () => {
    await prisma.taskRevert.deleteMany({
      where: { task: { customerId: testCustomer.id } },
    });
    await prisma.task.deleteMany({ where: { customerId: testCustomer.id } });
    await prisma.taskTemplate.deleteMany({ where: { id: { in: [gateTemplate.id, normalTemplate.id] } } });
    await prisma.taskStage.deleteMany({ where: { id: testStage.id } });
    await prisma.taskCategory.deleteMany({ where: { id: testCategory.id } });
    await prisma.customer.deleteMany({ where: { id: testCustomer.id } });
    await prisma.user.deleteMany({
      where: { id: { in: [ceoUser.id, mgrUser.id, seniorAssigneeUser.id, staffExecutorUser.id] } },
    });
  });

  it("1. revertTask: Người phụ trách (assigneeId) có quyền hoàn tác bước việc do Executor làm sai", async () => {
    const parentJob = await prisma.task.create({
      data: {
        title: "Kỳ khai thuế tháng 1/2026",
        status: TaskStatus.IN_PROGRESS,
        customerId: testCustomer.id,
        categoryId: testCategory.id,
        managerId: mgrUser.id,
        assigneeId: seniorAssigneeUser.id,
        period: "2026-01",
      },
    });

    const stepTask = await prisma.task.create({
      data: {
        title: "Bước 1: Lập tờ khai thuế",
        status: TaskStatus.DONE,
        parentTaskId: parentJob.id,
        customerId: testCustomer.id,
        categoryId: testCategory.id,
        managerId: mgrUser.id,
        assigneeId: seniorAssigneeUser.id,
        executorId: staffExecutorUser.id,
        period: "2026-01",
        templateId: normalTemplate.id,
      },
    });

    const rejectReason = "Hóa đơn số 00123 sai thuế suất 8% thành 10%, yêu cầu kiểm tra lại";
    // Senior là assigneeId, khác executorId -> Có quyền hoàn tác
    await expect(revertTask(seniorActor, stepTask.id, rejectReason)).resolves.not.toThrow();

    const reloaded = await prisma.task.findUniqueOrThrow({ where: { id: stepTask.id } });
    expect(reloaded.status).toBe(TaskStatus.TODO);
    expect(reloaded.revertReason).toBe(rejectReason);
    expect(reloaded.revertedById).toBe(seniorAssigneeUser.id);
  });

  it("2. revertTask: Người phụ trách tự làm (executorId === assigneeId) KHÔNG được tự hoàn tác chính mình (Maker-Checker)", async () => {
    const stepSelf = await prisma.task.create({
      data: {
        title: "Bước khó do Senior tự làm",
        status: TaskStatus.DONE,
        customerId: testCustomer.id,
        categoryId: testCategory.id,
        managerId: mgrUser.id,
        assigneeId: seniorAssigneeUser.id,
        executorId: seniorAssigneeUser.id, // Senior tự làm
        period: "2026-02",
        templateId: normalTemplate.id,
      },
    });

    // Senior là executorId -> Bị chặn tự hoàn tác việc của chính mình
    await expect(revertTask(seniorActor, stepSelf.id, "Tự hoàn tác")).rejects.toThrow(ForbiddenError);

    // Kế toán trưởng (Manager) có quyền hoàn tác bước này
    await expect(revertTask(mgrActor, stepSelf.id, "Kế toán trưởng yêu cầu làm lại")).resolves.not.toThrow();
  });

  it("chỉ cộng giờ của phiên mới qua nhiều lần yêu cầu làm lại", async () => {
    const task = await prisma.task.create({
      data: {
        title: "Kiểm tra giờ làm lại", status: "DONE",
        customerId: testCustomer.id, categoryId: testCategory.id, period: "2028-11",
        managerId: mgrUser.id, assigneeId: seniorAssigneeUser.id, executorId: staffExecutorUser.id,
        actualHours: 1, startedAt: new Date(Date.now() - 8 * 3600000), pausedSeconds: 900,
      },
    });
    for (const previousHours of [1, 1.5]) {
      await revertTask(seniorActor, task.id, "Cần làm lại");
      await prisma.task.update({ where: { id: task.id }, data: { revertedAt: new Date(Date.now() - 3 * 3600000) } });
      const beforeStart = Date.now();
      await startTask(staffActor, task.id);
      const started = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
      expect(started.startedAt?.getTime()).toBeGreaterThanOrEqual(beforeStart);
      expect(started.pausedSeconds).toBe(0);
      expect(started.actualHours).toBe(previousHours);
      await prisma.task.update({ where: { id: task.id }, data: { startedAt: new Date(Date.now() - 1800000) } });
      await completeTask(staffActor, task.id);
      const finished = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
      expect(finished.actualHours).toBe(previousHours + 0.5);
    }
  });

  it("3. approveGateTask: Phân tuyến duyệt 3 cấp tự động (Staff làm -> Senior duyệt; Senior làm -> Manager duyệt)", async () => {
    // Case 3A: Staff làm bước QC -> Senior có quyền duyệt
    const qcStepByStaff = await prisma.task.create({
      data: {
        title: "Bước QC do Staff làm",
        requiresReview: true,
        status: TaskStatus.REVIEW,
        customerId: testCustomer.id,
        categoryId: testCategory.id,
        managerId: mgrUser.id,
        assigneeId: seniorAssigneeUser.id,
        executorId: staffExecutorUser.id,
        period: "2026-03",
        templateId: gateTemplate.id,
      },
    });

    // Staff không được tự duyệt
    await expect(approveGateTask(staffActor, qcStepByStaff.id)).rejects.toThrow(ForbiddenError);

    // Senior phụ trách được duyệt
    await expect(approveGateTask(seniorActor, qcStepByStaff.id, "Senior duyệt đạt")).resolves.not.toThrow();
    const approvedStep = await prisma.task.findUniqueOrThrow({ where: { id: qcStepByStaff.id } });
    expect(approvedStep.status).toBe(TaskStatus.SUBMITTED);

    // Case 3B: Senior tự làm bước QC -> Senior KHÔNG được tự duyệt, Manager duyệt
    const qcStepBySenior = await prisma.task.create({
      data: {
        title: "Bước QC do Senior tự làm",
        requiresReview: true,
        status: TaskStatus.REVIEW,
        customerId: testCustomer.id,
        categoryId: testCategory.id,
        managerId: mgrUser.id,
        assigneeId: seniorAssigneeUser.id,
        executorId: seniorAssigneeUser.id,
        period: "2026-04",
        templateId: gateTemplate.id,
      },
    });

    // Senior không được tự duyệt việc mình làm
    await expect(approveGateTask(seniorActor, qcStepBySenior.id)).rejects.toThrow(ForbiddenError);

    // Manager duyệt bước này
    await expect(approveGateTask(mgrActor, qcStepBySenior.id, "Manager duyệt đạt")).resolves.not.toThrow();
  });

  it("Quản lý không nhận hàng chờ của nhân viên nhưng vẫn được chủ động duyệt", async () => {
    const task = await prisma.task.create({ data: {
      title: "QC management override", status: TaskStatus.REVIEW, requiresReview: true,
      customerId: testCustomer.id, categoryId: testCategory.id,
      assigneeId: seniorAssigneeUser.id, executorId: staffExecutorUser.id,
      managerId: mgrUser.id, period: "2027-01",
    } });
    const managerQueue = await getReviewQueueData(mgrActor);
    expect(managerQueue.some(item => item.id === task.id)).toBe(false);
    const seniorQueue = await getReviewQueueData(seniorActor);
    expect(seniorQueue.some(item => item.id === task.id)).toBe(true);
    await expect(approveGateTask(mgrActor, task.id, "Manager intervention")).resolves.not.toThrow();
  });

  it("QC snapshot chỉ trả tài liệu lượt mới nhất và chặn quyết định trên lượt cũ", async () => {
    const task = await prisma.task.create({ data: {
      title: "QC snapshot review", status: TaskStatus.REVIEW, requiresReview: true,
      customerId: testCustomer.id, categoryId: testCategory.id, period: "2027-02",
      assigneeId: seniorAssigneeUser.id, executorId: staffExecutorUser.id, managerId: mgrUser.id,
    } });
    const old = await prisma.taskDeliverable.create({ data: { taskId: task.id, type: "LINK", title: "Old draft", url: "https://example.com/old", createdById: staffExecutorUser.id } });
    const current = await prisma.taskDeliverable.create({ data: { taskId: task.id, type: "LINK", title: "Current result", url: "https://example.com/current", createdById: staffExecutorUser.id } });
    const first = await prisma.taskReviewSubmission.create({ data: { taskId: task.id, deliverableIds: [old.id], submittedById: staffExecutorUser.id, submittedAt: new Date("2026-01-01") } });
    const latest = await prisma.taskReviewSubmission.create({ data: { taskId: task.id, deliverableIds: [current.id], submittedById: staffExecutorUser.id, submissionNote: "Current submission" } });
    const snapshot = await getQcReviewSnapshot(seniorActor, task.id);
    expect(snapshot.submissionId).toBe(latest.id);
    expect(snapshot.items.map(item => item.id)).toEqual([current.id]);
    expect(snapshot.note).toBe("Current submission");
    await expect(getQcReviewSnapshot(staffActor, task.id)).rejects.toThrow(ForbiddenError);
    await expect(approveGateTask(seniorActor, task.id, undefined, first.id)).rejects.toThrow(/Lượt nộp đã thay đổi/);
    await expect(revertTask(seniorActor, task.id, "Fix", first.id)).rejects.toThrow(/Lượt nộp đã thay đổi/);
    await expect(approveGateTask(seniorActor, task.id, "Checked", latest.id)).resolves.not.toThrow();
    const oldSubmission = await prisma.taskReviewSubmission.findUniqueOrThrow({ where: { id: first.id } });
    expect(oldSubmission.approvedAt).toBeNull();
    await expect(getQcReviewSnapshot(seniorActor, task.id)).rejects.toThrow(/không còn chờ duyệt/);
  });

  it("việc sự vụ nội bộ có hồ sơ kết quả nhưng không có luồng bàn giao khách hàng", async () => {
    const task = await prisma.task.create({ data: {
      title: "Việc nội bộ", type: "ADHOC_JOB", status: "DONE",
      assigneeId: staffExecutorUser.id, executorId: staffExecutorUser.id, managerId: mgrUser.id,
    } });
    try {
      mockCurrentActor = staffActor;
      const dossier = await getTaskHandoverAction(task.id);
      expect(dossier).toMatchObject({
        success: true, supportsCustomerHandover: false,
        data: { isParent: true, canManage: true, canSubmit: false },
      });
    } finally {
      mockCurrentActor = null;
      await prisma.task.delete({ where: { id: task.id } });
    }
  });

  it("Nộp khách chỉ khi hoàn tất QC, có đúng hồ sơ; mở lại con yêu cầu bàn giao lại", async () => {
    const parent = await prisma.task.create({ data: {
      title: "Customer handover test", type: "CATEGORY_JOB", customerId: testCustomer.id,
      categoryId: testCategory.id, period: "2028-01", assigneeId: seniorAssigneeUser.id, managerId: mgrUser.id,
    } });
    const qc = await prisma.task.create({ data: { title: "QC required", parentTaskId: parent.id, status: "DONE", requiresReview: true, customerId: testCustomer.id, categoryId: testCategory.id, period: "2028-01", assigneeId: seniorAssigneeUser.id, executorId: staffExecutorUser.id, managerId: mgrUser.id } });
    const doc = await prisma.taskDeliverable.create({ data: { taskId: parent.id, type: "LINK", title: "Final result", url: "https://example.com/final", createdById: seniorAssigneeUser.id } });
    try {
      mockCurrentActor = seniorActor;
      await recomputeParentStatus(parent.id);
      expect((await prisma.task.findUniqueOrThrow({ where: { id: parent.id } })).status).toBe("IN_PROGRESS");
      expect(await getTaskHandoverAction(parent.id)).toMatchObject({
        success: true, supportsCustomerHandover: true, data: { canSubmit: false },
      });
      const early = await handoverTaskToCustomerAction({ taskId: parent.id, ids: [doc.id] });
      expect(early.success).toBe(false);
      await prisma.task.update({ where: { id: qc.id }, data: { status: "REVIEW" } });
      await recomputeParentStatus(parent.id);
      expect((await prisma.task.findUniqueOrThrow({ where: { id: parent.id } })).status).toBe("REVIEW");
      await prisma.task.update({ where: { id: qc.id }, data: { status: "SUBMITTED" } });
      await recomputeParentStatus(parent.id);
      expect((await prisma.task.findUniqueOrThrow({ where: { id: parent.id } })).status).toBe("DONE");
      expect((await handoverTaskToCustomerAction({ taskId: parent.id, ids: ["wrong-document"] })).success).toBe(false);
      mockCurrentActor = staffActor;
      expect((await handoverTaskToCustomerAction({ taskId: parent.id, ids: [doc.id] })).success).toBe(false);
      mockCurrentActor = seniorActor;
      expect((await handoverTaskToCustomerAction({ taskId: parent.id, ids: [doc.id], recipient: "Customer", note: "Final package" })).success).toBe(true);
      expect((await prisma.task.findUniqueOrThrow({ where: { id: parent.id } })).status).toBe("DELIVERED");
      expect((await prisma.taskDeliverable.findUniqueOrThrow({ where: { id: doc.id } })).isLocked).toBe(true);
      expect((await removeTaskDeliverableAction(doc.id)).success).toBe(false);
      expect((await handoverTaskToCustomerAction({ taskId: parent.id, ids: [doc.id] })).success).toBe(false);
      const snapshot = await getTaskHandoverAction(parent.id);
      expect(snapshot.success && snapshot.data.history[0].ids).toEqual([doc.id]);
      await revertTask(seniorActor, qc.id, "Correct output");
      expect((await prisma.task.findUniqueOrThrow({ where: { id: parent.id } })).status).toBe("IN_PROGRESS");
      expect(await prisma.taskHandover.count({ where: { taskId: parent.id, invalidatedAt: null } })).toBe(0);
      expect(await prisma.taskHandover.count({ where: { taskId: parent.id } })).toBe(1);
      expect((await prisma.taskDeliverable.findUniqueOrThrow({ where: { id: doc.id } })).isLocked).toBe(true);
    } finally { mockCurrentActor = null; }
  });

  it("Người làm bước con được mở drawer cha và hồ sơ chỉ đọc; thu hồi khi giao lại bước", async () => {
    const parent = await prisma.task.create({ data: { title: "Parent read via child", type: "CATEGORY_JOB", customerId: testCustomer.id, categoryId: testCategory.id, assigneeId: seniorAssigneeUser.id, managerId: mgrUser.id } });
    const step = await prisma.task.create({ data: { title: "Assigned child", parentTaskId: parent.id, assigneeId: seniorAssigneeUser.id, executorId: staffExecutorUser.id } });
    try {
      mockCurrentActor = staffActor;
      expect(await prisma.task.count({ where: { id: parent.id, ...taskScopeWhere([staffActor.userId], true) } })).toBe(1);
      expect((await getTaskDetail(parent.id)).ok).toBe(true);
      expect((await getTaskDetailFull(staffActor, parent.id)).id).toBe(parent.id);
      const scopedParent = { ...parent, children: [step] };
      expect(() => assertTaskAccess(staffActor, scopedParent, "write")).toThrow(ForbiddenError);
      const dossier = await getTaskHandoverAction(parent.id);
      expect(dossier.success).toBe(true);
      if (dossier.success) { expect(dossier.data.canManage).toBe(false); expect(dossier.data.canSubmit).toBe(false); }
      await expect(handoverTaskToCustomerAction({ taskId: parent.id, ids: ["any"] })).resolves.toMatchObject({ success: false });
      await prisma.task.update({ where: { id: step.id }, data: { executorId: seniorAssigneeUser.id } });
      expect((await getTaskDetail(parent.id)).ok).toBe(false);
      await expect(getTaskDetailFull(staffActor, parent.id)).rejects.toThrow(ForbiddenError);
      expect((await getTaskHandoverAction(parent.id)).success).toBe(false);
      await prisma.task.update({ where: { id: step.id }, data: { executorId: staffExecutorUser.id, deletedAt: new Date() } });
      expect((await getTaskDetail(parent.id)).ok).toBe(false);
    } finally { mockCurrentActor = null; }
  });

  it.each(["receive-docs", "resolve-stuck", "start"] as const)("%s: cha trở về IN_PROGRESS và làm mới mọi màn hình", async mode => {
    const parent = await prisma.task.create({ data: { title: `Parent recovery ${mode}`, type: "CATEGORY_JOB", customerId: testCustomer.id, categoryId: testCategory.id, period: "2028-02", assigneeId: seniorAssigneeUser.id, managerId: mgrUser.id } });
    const common = { parentTaskId: parent.id, customerId: testCustomer.id, categoryId: testCategory.id, period: "2028-02", assigneeId: seniorAssigneeUser.id, managerId: mgrUser.id, executorId: staffExecutorUser.id };
    await prisma.task.createMany({ data: [
      { ...common, title: "Already completed", status: "DONE" },
      { ...common, title: "Not started", status: "TODO" },
      { ...common, title: "Other work", status: mode === "start" ? "TODO" : "IN_PROGRESS" },
    ] });
    const target = await prisma.task.create({ data: { ...common, title: "Recover this step", status: mode === "start" ? "TODO" : mode === "receive-docs" ? "WAITING_DOCS" : "STUCK", startedAt: mode === "start" ? null : new Date(), waitStartedAt: mode === "receive-docs" ? new Date() : null } });
    await recomputeParentStatus(parent.id);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: parent.id } })).status).toBe(mode === "start" ? "TODO" : mode === "receive-docs" ? "WAITING_DOCS" : "STUCK");
    try {
      mockCurrentActor = mode === "resolve-stuck" ? seniorActor : staffActor;
      vi.mocked(revalidatePath).mockClear();
      const result = mode === "start" ? await startTaskAction(target.id) : mode === "receive-docs" ? await docsReceivedAction(target.id) : await resolveStuckAction(target.id, "Resolved, continue working");
      expect(result.success).toBe(true);
      expect((await prisma.task.findUniqueOrThrow({ where: { id: target.id } })).status).toBe("IN_PROGRESS");
      expect((await prisma.task.findUniqueOrThrow({ where: { id: parent.id } })).status).toBe("IN_PROGRESS");
      expect(await getTaskDetail(parent.id)).toMatchObject({ ok: true, data: { status: "IN_PROGRESS" } });
      expect((await getTaskDetailFull(mockCurrentActor, parent.id)).status).toBe("IN_PROGRESS");
      expect(revalidatePath).toHaveBeenCalledWith("/tasks");
      expect(revalidatePath).toHaveBeenCalledWith("/tasks/[id]", "page");
      for (const route of ["/work", "/work/stuck", "/work/review", "/work/manager"]) expect(revalidatePath).toHaveBeenCalledWith(route);
    } finally { mockCurrentActor = null; }
  });

  it("4. startTask: Cấm bấm hộ việc đã giao cho người khác (SoD Audit Trail)", async () => {
    const assignedTask = await prisma.task.create({
      data: {
        title: "Bước đã giao cho Staff",
        status: TaskStatus.TODO,
        customerId: testCustomer.id,
        categoryId: testCategory.id,
        managerId: mgrUser.id,
        assigneeId: seniorAssigneeUser.id,
        executorId: staffExecutorUser.id,
        period: "2026-05",
        templateId: normalTemplate.id,
      },
    });

    // Senior phụ trách cố bấm 'Bắt đầu' hộ Staff -> Bị chặn
    await expect(startTask(seniorActor, assignedTask.id)).rejects.toThrow(ForbiddenError);

    // Staff thực hiện bấm 'Bắt đầu' -> Thành công
    await expect(startTask(staffActor, assignedTask.id)).resolves.not.toThrow();
  });

  it("5. assignExecutor: Cấm bỏ nhận (unclaim) khi công việc đang chạy giờ (IN_PROGRESS)", async () => {
    const runningTask = await prisma.task.create({
      data: {
        title: "Bước đang bấm giờ",
        status: TaskStatus.IN_PROGRESS,
        startedAt: new Date(),
        customerId: testCustomer.id,
        categoryId: testCategory.id,
        managerId: mgrUser.id,
        assigneeId: seniorAssigneeUser.id,
        executorId: staffExecutorUser.id,
        period: "2026-06",
        templateId: normalTemplate.id,
      },
    });

    mockCurrentActor = staffActor;
    // Bỏ nhận (executorId: null) khi đang IN_PROGRESS -> Bị từ chối
    const resUnclaim = await assignExecutor(runningTask.id, null);
    expect(resUnclaim.ok).toBe(false);
    expect(resUnclaim.error).toContain("Không thể bỏ nhận");
  });

  it("6. getStuckTasksForUser: Loại bỏ bản ghi rỗng của Kỳ cha và trả về đầy đủ ghi chú vướng mắc", async () => {
    const parentJob = await prisma.task.create({
      data: {
        title: "Kỳ khai thuế cha bị tắc",
        status: TaskStatus.STUCK,
        stuckNote: null, // Kỳ cha luôn có stuckNote null
        customerId: testCustomer.id,
        categoryId: testCategory.id,
        managerId: mgrUser.id,
        assigneeId: seniorAssigneeUser.id,
        period: "2026-07",
      },
    });

    const stuckStep = await prisma.task.create({
      data: {
        title: "Bước con bị kẹt",
        status: TaskStatus.STUCK,
        stuckNote: "Thiếu chữ ký số của Giám đốc",
        stuckAt: new Date(),
        parentTaskId: parentJob.id,
        customerId: testCustomer.id,
        categoryId: testCategory.id,
        managerId: mgrUser.id,
        assigneeId: seniorAssigneeUser.id,
        executorId: staffExecutorUser.id,
        period: "2026-07",
        templateCode: "AC-01",
      },
    });

    const stuckTasks = await getStuckTasksForUser(mgrUser.id, "MANAGER");
    const stuckIds = stuckTasks.map((t) => t.id);

    // Kỳ cha tuyệt đối KHÔNG xuất hiện trên bảng vướng mắc
    expect(stuckIds).not.toContain(parentJob.id);

    // Bước con xuất hiện và có nội dung rõ ràng, không rỗng ""
    const foundChild = stuckTasks.find((t) => t.id === stuckStep.id);
    expect(foundChild).toBeDefined();
    expect(foundChild?.stuckNote).toBe("Thiếu chữ ký số của Giám đốc");
    expect(foundChild?.templateCode).toBe("AC-01");
  });

  it("7. getReviewQueueData và getMyWorkData: Phụ trách thấy việc cấp dưới chờ duyệt, Quản lý không bị rác", async () => {
    const parentJob = await prisma.task.create({
      data: {
        title: "Kỳ cha review queue test",
        period: "2026-08",
        status: TaskStatus.TODO,
        customerId: testCustomer.id,
        categoryId: testCategory.id,
        managerId: mgrUser.id,
        assigneeId: seniorAssigneeUser.id,
        executorId: null,
        type: "CATEGORY_JOB",
      },
    });

    const subStepReview = await prisma.task.create({
      data: {
        title: "Bước con chờ duyệt cấp dưới",
        status: TaskStatus.REVIEW,
        parentTaskId: parentJob.id,
        customerId: testCustomer.id,
        categoryId: testCategory.id,
        templateId: gateTemplate.id,
        managerId: mgrUser.id,
        assigneeId: seniorAssigneeUser.id,
        executorId: staffExecutorUser.id,
        period: "2026-08",
        templateCode: "AC-08",
        isGate: true,
        requiresReview: true,
      },
    });

    // 1. Phụ trách (Senior) vào Hàng chờ duyệt (/work/review) PHẢI THẤY bước của cấp dưới
    const seniorReviewQueue = await getReviewQueueData(seniorActor);
    const seniorReviewIds = seniorReviewQueue.map((t) => t.id);
    expect(seniorReviewIds).toContain(subStepReview.id);

    // 2. Phụ trách vào Việc của tôi (/work) PHẢI THẤY bước của cấp dưới
    const seniorMyWork = await getMyWorkData(seniorActor, "2026-08");
    const seniorWorkIds = seniorMyWork.tasks.map((t) => t.id);
    expect(seniorWorkIds).toContain(subStepReview.id);

    // 3. Quản lý (Manager) vào Hàng chờ duyệt và Việc của tôi KHÔNG ĐƯỢC THẤY bước của cấp dưới (Assignee duyệt)
    const mgrReviewQueue = await getReviewQueueData(mgrActor);
    const mgrReviewIds = mgrReviewQueue.map((t) => t.id);
    expect(mgrReviewIds).not.toContain(subStepReview.id);

    const mgrMyWork = await getMyWorkData(mgrActor, "2026-08");
    const mgrWorkIds = mgrMyWork.tasks.map((t) => t.id);
    expect(mgrWorkIds).not.toContain(subStepReview.id);

    const staffMyWork = await getMyWorkData(staffActor, "2026-08", undefined, { includeCompleted: true, includeOwnReview: true });
    expect(staffMyWork.tasks.find(task => task.id === subStepReview.id)).toMatchObject({ status: "REVIEW", canApproveQc: false });

    const staffQueue = await getReviewQueueData(staffActor, {}, { includeOwn: true });
    expect(staffQueue.find(task => task.id === subStepReview.id)).toMatchObject({ submittedByMe: true, canReview: false });
    const staffAssignedQueue = await getReviewQueueData(staffActor);
    expect(staffAssignedQueue.some(task => task.id === subStepReview.id)).toBe(false);

    const seniorWebQueue = await getReviewQueueData(seniorActor, {}, { includeOwn: true });
    expect(seniorWebQueue.find(task => task.id === subStepReview.id)).toMatchObject({ submittedByMe: false, canReview: true });

    const managerWebQueue = await getReviewQueueData(mgrActor, {}, { includeOwn: true });
    expect(managerWebQueue.some(task => task.id === subStepReview.id)).toBe(false);
  });

  it("8. Giao nhầm rồi gán lại cho người khác: Staff bị rút việc không còn thấy Kỳ làm việc cha", async () => {
    const parentJob = await prisma.task.create({
      data: {
        title: "Kỳ cha test giao nhầm",
        period: "2026-09",
        status: TaskStatus.TODO,
        customerId: testCustomer.id,
        categoryId: testCategory.id,
        managerId: mgrUser.id,
        assigneeId: seniorAssigneeUser.id,
        executorId: null,
        type: "CATEGORY_JOB",
      },
    });

    const step = await prisma.task.create({
      data: {
        title: "Bước con gán cho staff",
        status: TaskStatus.TODO,
        parentTaskId: parentJob.id,
        customerId: testCustomer.id,
        categoryId: testCategory.id,
        templateId: normalTemplate.id,
        managerId: mgrUser.id,
        assigneeId: seniorAssigneeUser.id,
        executorId: staffExecutorUser.id,
        period: "2026-09",
        templateCode: "AC-09",
      },
    });

    // Ban đầu Staff có 1 bước con -> Thấy kỳ cha trong scope
    const scopeBefore = taskScopeWhere([staffExecutorUser.id], true);
    const parentCountBefore = await prisma.task.count({
      where: { id: parentJob.id, ...scopeBefore },
    });
    expect(parentCountBefore).toBe(1);

    // Gán lại bước con cho SeniorAssignee (Staff không còn bước nào trong kỳ cha này)
    mockCurrentActor = seniorActor;
    const resAssign = await assignExecutor(step.id, seniorAssigneeUser.id);
    expect(resAssign.ok).toBe(true);

    // Sau khi gán lại: Staff có 0 bước con -> KHÔNG THẤY kỳ cha nữa
    const scopeAfter = taskScopeWhere([staffExecutorUser.id], true);
    const parentCountAfter = await prisma.task.count({
      where: { id: parentJob.id, ...scopeAfter },
    });
    expect(parentCountAfter).toBe(0);
  });
});
