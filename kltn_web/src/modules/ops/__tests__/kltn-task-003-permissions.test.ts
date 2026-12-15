import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

import type { Actor } from "@/lib/actor";

let mockCurrentActor: Actor | null = null;
vi.mock("@/lib/actor", () => ({
  requireActor: vi.fn(async () => mockCurrentActor),
  getActor: vi.fn(async () => mockCurrentActor),
}));

import { prisma } from "@/lib/db";
import { TaskStatus, ServiceStatus, type User, type Customer, type TaskCategory, type TaskStage, type TaskTemplate } from "@prisma/client";
import {
  revertTask,
  assertTaskAccess,
  resolveStuck,
} from "../service";
import { assignExecutor } from "@/modules/tasks/actions";
import { ForbiddenError } from "@/lib/errors";

describe("KLTN-TASK-003: Task Lifecycle & RBAC Permissions Tests", () => {
  let ceoUser: User;
  let mgr1User: User;
  let mgr2User: User;
  let reviewerUser: User;
  let seniorAssigneeUser: User;
  let staffExecutorUser: User;

  let ceoActor: Actor;
  let mgr1Actor: Actor;
  let mgr2Actor: Actor;
  let reviewerActor: Actor;
  let seniorActor: Actor;
  let staffActor: Actor;

  let testCustomer: Customer;
  let testCategory: TaskCategory;
  let testStage: TaskStage;
  let gateTemplate: TaskTemplate;

  beforeAll(async () => {
    const timestamp = Date.now();

    ceoUser = await prisma.user.create({
      data: { email: `ceo_${timestamp}@test.com`, name: "CEO User", passwordHash: "x", role: "CEO" },
    });
    mgr1User = await prisma.user.create({
      data: { email: `mgr1_${timestamp}@test.com`, name: "Manager Team 1", passwordHash: "x", role: "MANAGER" },
    });
    mgr2User = await prisma.user.create({
      data: { email: `mgr2_${timestamp}@test.com`, name: "Manager Team 2", passwordHash: "x", role: "MANAGER" },
    });
    reviewerUser = await prisma.user.create({
      data: { email: `rev_${timestamp}@test.com`, name: "Reviewer User", passwordHash: "x", role: "ACCOUNTANT" },
    });
    seniorAssigneeUser = await prisma.user.create({
      data: { email: `senior_${timestamp}@test.com`, name: "Senior Assignee", passwordHash: "x", role: "ACCOUNTANT" },
    });
    staffExecutorUser = await prisma.user.create({
      data: { email: `staff_${timestamp}@test.com`, name: "Staff Executor", passwordHash: "x", role: "ACCOUNTANT" },
    });

    ceoActor = { userId: ceoUser.id, role: "CEO", roles: ["CEO"] };
    mgr1Actor = { userId: mgr1User.id, role: "MANAGER", roles: ["MANAGER"] };
    mgr2Actor = { userId: mgr2User.id, role: "MANAGER", roles: ["MANAGER"] };
    reviewerActor = { userId: reviewerUser.id, role: "ACCOUNTANT", roles: ["ACCOUNTANT"] };
    seniorActor = { userId: seniorAssigneeUser.id, role: "ACCOUNTANT", roles: ["ACCOUNTANT"] };
    staffActor = { userId: staffExecutorUser.id, role: "ACCOUNTANT", roles: ["ACCOUNTANT"] };

    testCustomer = await prisma.customer.create({
      data: {
        name: `Cust_${timestamp}`,
        taxCode: `TC_${timestamp}`,
        serviceStatus: ServiceStatus.ACTIVE,
        managerId: mgr1User.id,
        assigneeId: seniorAssigneeUser.id,
      },
    });

    testCategory = await prisma.taskCategory.create({
      data: { code: `CAT_${timestamp}`, name: "Tax Category" },
    });

    testStage = await prisma.taskStage.create({
      data: { categoryId: testCategory.id, name: "Stage 1", order: 1 },
    });

    gateTemplate = await prisma.taskTemplate.create({
      data: {
        stage: { connect: { id: testStage.id } },
        category: { connect: { id: testCategory.id } },
        code: `GATE_${timestamp}`,
        name: "Tax Filing Gate",
        groupCode: "MAIN",
        sortOrder: 1,
        isGate: true,
        requiresReview: true,
      },
    });
  });

  afterAll(async () => {
    await prisma.taskRevert.deleteMany({
      where: { task: { customerId: testCustomer.id } },
    });
    await prisma.task.deleteMany({
      where: { customerId: testCustomer.id },
    });
    if (gateTemplate?.id) await prisma.taskTemplate.delete({ where: { id: gateTemplate.id } });
    if (testStage?.id) await prisma.taskStage.delete({ where: { id: testStage.id } });
    if (testCategory?.id) await prisma.taskCategory.delete({ where: { id: testCategory.id } });
    if (testCustomer?.id) await prisma.customer.delete({ where: { id: testCustomer.id } });
    await prisma.user.deleteMany({
      where: {
        id: {
          in: [
            ceoUser.id,
            mgr1User.id,
            mgr2User.id,
            reviewerUser.id,
            seniorAssigneeUser.id,
            staffExecutorUser.id,
          ],
        },
      },
    });
  });

  it("1. revertTask: cho phép Reviewer từ chối duyệt khi task đang ở trạng thái REVIEW", async () => {
    // Tạo task ở trạng thái REVIEW
    const task = await prisma.task.create({
      data: {
        title: "Bước kiểm soát kê khai thuế",
        status: TaskStatus.REVIEW,
        customerId: testCustomer.id,
        categoryId: testCategory.id,
        managerId: mgr1User.id,
        assigneeId: seniorAssigneeUser.id,
        executorId: staffExecutorUser.id,
        period: "2026-10",
        templateId: gateTemplate.id,
      },
    });

    const rejectReason = "Hóa đơn số 123 bị sai thuế suất GTGT 8% thành 10%";
    await revertTask(reviewerActor, task.id, rejectReason);

    const reloaded = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
    expect(reloaded.status).toBe(TaskStatus.TODO);
    expect(reloaded.revertReason).toBe(rejectReason);
    expect(reloaded.revertedById).toBe(reviewerUser.id);
    expect(reloaded.completedAt).toBeNull();

    const revertLog = await prisma.taskRevert.findFirst({
      where: { taskId: task.id },
    });
    expect(revertLog).toBeDefined();
    expect(revertLog?.revertReason).toBe(rejectReason);
  });

  it("2. revertTask: cấm Executor tự ý hoàn tác công việc đã hoàn thành (SoD Guard)", async () => {
    const task = await prisma.task.create({
      data: {
        title: "Bước nhập liệu",
        status: TaskStatus.DONE,
        customerId: testCustomer.id,
        categoryId: testCategory.id,
        managerId: mgr1User.id,
        assigneeId: seniorAssigneeUser.id,
        executorId: staffExecutorUser.id,
        period: "2026-10",
      },
    });

    // Staff là executorId, không phải manager và không phải reviewer -> Bị chặn với ForbiddenError
    await expect(
      revertTask(staffActor, task.id, "Nhân viên muốn tự hoàn tác")
    ).rejects.toThrow(ForbiddenError);
  });

  it("3. assertTaskAccess: Reviewer được phân công không bị chặn bởi lỗi quản lý chéo", () => {
    const crossManagerTask = {
      id: "task-cross-mgr",
      title: "Task thuộc Manager 1 nhưng do Reviewer xử lý",
      managerId: mgr1User.id,
      assigneeId: seniorAssigneeUser.id,
      executorId: staffExecutorUser.id,
    };

    // Reviewer thao tác write (Duyệt / Từ chối) trên task của Manager 1 -> Hợp lệ, không bị throw
    expect(() => assertTaskAccess(reviewerActor, crossManagerTask, "write")).not.toThrow();

    // CEO luôn có toàn quyền thao tác trên mọi task
    expect(() => assertTaskAccess(ceoActor, crossManagerTask, "write")).not.toThrow();

    // Manager 2 không liên quan đến task của Manager 1 và không phải reviewer -> Bị chặn
    expect(() => assertTaskAccess(mgr2Actor, crossManagerTask, "write", [])).toThrow(ForbiddenError);
  });

  it("4. resolveStuck: Người phụ trách (assigneeId) được tháo gỡ vướng mắc cho bước của Executor, nhưng không được tự tháo gỡ bước do chính mình làm", async () => {
    // Case 4A: Step do Staff làm (assigneeId !== executorId) -> Senior có quyền tháo gỡ
    const taskByStaff = await prisma.task.create({
      data: {
        title: "Bước do Staff làm bị kẹt",
        status: TaskStatus.STUCK,
        customerId: testCustomer.id,
        categoryId: testCategory.id,
        managerId: mgr1User.id,
        assigneeId: seniorAssigneeUser.id,
        executorId: staffExecutorUser.id,
        period: "2026-10",
      },
    });

    await expect(
      resolveStuck(seniorActor, taskByStaff.id, "Đã cập nhật biểu thuế mới cho nhân viên làm tiếp")
    ).resolves.not.toThrow();

    const reloaded = await prisma.task.findUniqueOrThrow({ where: { id: taskByStaff.id } });
    expect(reloaded.status).toBe(TaskStatus.IN_PROGRESS);
    expect(reloaded.resolutionNote).toBe("Đã cập nhật biểu thuế mới cho nhân viên làm tiếp");

    // Case 4B: Step do chính Senior làm (assigneeId === executorId) -> Senior bị CẤM tự tháo gỡ
    const taskBySenior = await prisma.task.create({
      data: {
        title: "Bước do chính Senior tự làm bị kẹt",
        status: TaskStatus.STUCK,
        customerId: testCustomer.id,
        categoryId: testCategory.id,
        managerId: mgr1User.id,
        assigneeId: seniorAssigneeUser.id,
        executorId: seniorAssigneeUser.id,
        period: "2026-10",
      },
    });

    await expect(
      resolveStuck(seniorActor, taskBySenior.id, "Tự mình tháo gỡ cho mình")
    ).rejects.toThrow(ForbiddenError);

    // Kế toán trưởng (Manager 1) có thẩm quyền tháo gỡ cho Senior
    await expect(
      resolveStuck(mgr1Actor, taskBySenior.id, "Kế toán trưởng tháo gỡ cho Senior")
    ).resolves.not.toThrow();
  });

  it("5. assignExecutor: cập nhật executorId và bảo toàn assigneeId của kỳ", async () => {
    const parentJob = await prisma.task.create({
      data: {
        title: "Kỳ khai thuế tháng 10/2026",
        status: TaskStatus.IN_PROGRESS,
        customerId: testCustomer.id,
        categoryId: testCategory.id,
        managerId: mgr1User.id,
        assigneeId: seniorAssigneeUser.id,
        period: "2026-10",
      },
    });

    const subStep = await prisma.task.create({
      data: {
        title: "Bước 1: Tập hợp hóa đơn",
        status: TaskStatus.TODO,
        parentTaskId: parentJob.id,
        customerId: testCustomer.id,
        categoryId: testCategory.id,
        managerId: mgr1User.id,
        assigneeId: seniorAssigneeUser.id,
        executorId: null,
        period: "2026-10",
      },
    });

    mockCurrentActor = seniorActor;
    const res = await assignExecutor(subStep.id, staffExecutorUser.id);
    expect(res.ok).toBe(true);

    const updatedStep = await prisma.task.findUniqueOrThrow({ where: { id: subStep.id } });
    expect(updatedStep.executorId).toBe(staffExecutorUser.id);
    // assigneeId vẫn giữ nguyên là Senior, KHÔNG bị ghi đè thành staff!
    expect(updatedStep.assigneeId).toBe(seniorAssigneeUser.id);
  });
});
