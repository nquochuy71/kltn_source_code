import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { vi } from "vitest";
vi.mock("server-only", () => ({}));
import { prisma } from "@/lib/db";
import { TaskStatus, ServiceStatus, type User, type Customer, type TaskCategory, type TaskStage, type TaskTemplate, type ServiceCatalog } from "@prisma/client";
import type { Actor } from "@/lib/actor";
import {
  startTask,
  waitForDocs,
  docsReceived,
  completeTask,
  generateTasksForCustomer,
  getReviewQueueData,
  approveGateTask,
  submitTaskForReview,
  appliesToCycle,
  normalizeCycle,
  assertTaskAccess,
  toggleChecklistItem,
  pauseTask,
  resumeTask,
  revertTask,
  isTemplateApplicableForPeriod,
  getKanbanWorkData,
  updateKanbanTaskStatus,
  getTaskDetailFull,
} from "../service";
import { setGateEnabled } from "../gate-config";

describe("Ops & SOP Module Logic Tests", () => {
  let testUser: User;
  let actor: Actor;
  
  let testCustomer: Customer;
  let testCategory: TaskCategory;
  let testStage: TaskStage;
  let templateNormal: TaskTemplate;
  let templateGate: TaskTemplate;
  let templatePrereq: TaskTemplate;
  let serviceCatalog: ServiceCatalog;

  beforeAll(async () => {
    // 1. Create a test user to satisfy foreign key constraints for audit logs
    testUser = await prisma.user.create({
      data: {
        email: `ops_test_${Date.now()}@example.com`,
        name: "Test Ops Admin",
        passwordHash: "dummy-hash",
        role: "CEO",
      },
    });

    actor = { userId: testUser.id, role: "CEO" as const, roles: ["CEO"] };

    // 2. Create Customer
    testCustomer = await prisma.customer.create({
      data: {
        name: "Test Ops Customer Inc",
        taxCode: "9876543210",
        serviceStatus: ServiceStatus.ACTIVE,
        onboardingStatus: "ACTIVE",
      },
    });

    // 3. Create TaskCategory
    testCategory = await prisma.taskCategory.create({
      data: {
        name: "Test Category Ops",
        code: `TST_${Date.now().toString().slice(-4)}`,
      },
    });

    // 4. Create TaskStage
    testStage = await prisma.taskStage.create({
      data: {
        name: "Giai doan 1",
        order: 1,
        categoryId: testCategory.id,
      },
    });

    // 5. Create TaskTemplates
    // Prerequisite template
    templatePrereq = await prisma.taskTemplate.create({
      data: {
        code: `PRQ_${Date.now().toString().slice(-4)}`,
        name: "Buoc tien quyet",
        groupCode: "AC",
        stageId: testStage.id,
        categoryId: testCategory.id,
        isRequiredDefault: true,
        benchmarkHours: 2.0,
      },
    });

    // Normal template
    templateNormal = await prisma.taskTemplate.create({
      data: {
        code: `NRM_${Date.now().toString().slice(-4)}`,
        name: "Buoc binh thuong",
        groupCode: "AC",
        stageId: testStage.id,
        categoryId: testCategory.id,
        isRequiredDefault: true,
        benchmarkHours: 1.0,
        prerequisiteId: templatePrereq.id,
        deadlineOffset: 5,
        deadlineBase: "PERIOD_START",
      },
    });

    // Gate/Review template
    templateGate = await prisma.taskTemplate.create({
      data: {
        code: `GAT_${Date.now().toString().slice(-4)}`,
        name: "Buoc cua khoa",
        groupCode: "KS",
        stageId: testStage.id,
        categoryId: testCategory.id,
        isRequiredDefault: true,
        isGate: true,
        requiresReview: true,
        benchmarkHours: 3.0,
      },
    });

    // 6. Create Service Catalog
    serviceCatalog = await prisma.serviceCatalog.create({
      data: {
        code: `CAT_${Date.now().toString().slice(-4)}`,
        name: "Test Service Catalog",
        taskCategoryId: testCategory.id,
        category: "Kế toán",
      },
    });
    await prisma.contract.create({ data: {
      customerId: testCustomer.id, status: "ACTIVE", effectiveAt: new Date("2020-01-01"), expireAt: new Date("2099-12-31"),
      items: { create: { order: 1, serviceCatalogId: serviceCatalog.id, name: "Ops test coverage", unitPrice: 1n } },
    } });
  });

  afterAll(async () => {
    // Cleanup everything
    if (testCustomer) {
      await prisma.taskChecklistItem.deleteMany({
        where: { customerId: testCustomer.id },
      });
      await prisma.task.deleteMany({
        where: { customerId: testCustomer.id },
      });
      await prisma.customerService.deleteMany({
        where: { customerId: testCustomer.id },
      });
      await prisma.contract.deleteMany({ where: { customerId: testCustomer.id } });
      await prisma.customer.delete({
        where: { id: testCustomer.id },
      });
    }
    if (testStage) {
      await prisma.taskTemplate.deleteMany({
        where: { categoryId: testCategory.id },
      });
      await prisma.taskStage.deleteMany({
        where: { categoryId: testCategory.id },
      });
      await prisma.serviceCatalog.delete({
        where: { id: serviceCatalog.id },
      });
      await prisma.taskCategory.delete({
        where: { id: testCategory.id },
      });
    }
    if (testUser) {
      await prisma.auditLog.deleteMany({
        where: { userId: testUser.id },
      });
      await prisma.user.delete({
        where: { id: testUser.id },
      });
    }
  });

  it("should not generate tasks if generation period is outside the service date range", async () => {
    // Clean up customer service before test
    await prisma.customerService.deleteMany({ where: { customerId: testCustomer.id } });
    await prisma.task.deleteMany({ where: { customerId: testCustomer.id } });

    // 1. Create a service that is inactive in 2026-07 (e.g. starts in 2026-08)
    const svcFuture = await prisma.customerService.create({
      data: {
        customerId: testCustomer.id,
        serviceCatalogId: serviceCatalog.id,
        active: true,
        status: "ACTIVE",
        startDate: new Date("2026-08-01"),
        endDate: new Date("2026-08-31"),
      },
    });

    // Generate tasks for 2026-07 -> should not generate any child tasks
    const genResult = await generateTasksForCustomer(actor, testCustomer.id, "2026-07");
    expect(genResult.created).toBe(0);

    // Cleanup service
    await prisma.customerService.delete({ where: { id: svcFuture.id } });
  });

  it("should generate tasks successfully and calculate dynamic due date from period start and offset", async () => {
    // Clean up customer service before test
    await prisma.customerService.deleteMany({ where: { customerId: testCustomer.id } });
    await prisma.task.deleteMany({ where: { customerId: testCustomer.id } });

    // Create active service covering 2026-07
    const svcActive = await prisma.customerService.create({
      data: {
        customerId: testCustomer.id,
        serviceCatalogId: serviceCatalog.id,
        active: true,
        status: "ACTIVE",
        startDate: new Date("2026-07-01"),
        endDate: new Date("2026-07-31"),
      },
    });

    // Generate tasks for 2026-07
    const genResult = await generateTasksForCustomer(actor, testCustomer.id, "2026-07");
    expect(genResult.created).toBeGreaterThan(0);

    // Verify normal task due date has 5 days offset from 2026-07-01 -> 2026-07-06
    const normalTask = await prisma.task.findFirst({
      where: { customerId: testCustomer.id, templateId: templateNormal.id, period: "2026-07" },
    });
    expect(normalTask).toBeDefined();
    expect(normalTask?.dueAt?.getUTCDate()).toBe(6);

    // Cleanup service
    await prisma.customerService.delete({ where: { id: svcActive.id } });
  });

  it("should enforce strict transitions and prerequisites on completeTask", async () => {
    // Clean up customer service before test
    await prisma.customerService.deleteMany({ where: { customerId: testCustomer.id } });
    await prisma.task.deleteMany({ where: { customerId: testCustomer.id } });

    const svcActive = await prisma.customerService.create({
      data: {
        customerId: testCustomer.id,
        serviceCatalogId: serviceCatalog.id,
        active: true,
        status: "ACTIVE",
        startDate: new Date("2026-07-01"),
        endDate: new Date("2026-07-31"),
      },
    });
    await generateTasksForCustomer(actor, testCustomer.id, "2026-07");

    const prereqTask = await prisma.task.findFirst({
      where: { customerId: testCustomer.id, templateId: templatePrereq.id },
    });
    const normalTask = await prisma.task.findFirst({
      where: { customerId: testCustomer.id, templateId: templateNormal.id },
    });

    expect(prereqTask).toBeDefined();
    expect(normalTask).toBeDefined();

    // Try to complete normalTask (which has a prerequisite templatePrereq) -> should fail due to prerequisite
    await expect(
      completeTask(actor, normalTask!.id)
    ).rejects.toThrow(/chưa hoàn thành/);

    // Complete prereqTask directly without timer or startedAt -> should succeed
    await completeTask(actor, prereqTask!.id);
    const updatedPrereq = await prisma.task.findUnique({ where: { id: prereqTask!.id } });
    expect(updatedPrereq?.status).toBe(TaskStatus.DONE);

    // Test waiting for docs and receiving docs lifecycle on normalTask
    await startTask(actor, normalTask!.id);
    const inProgTask = await prisma.task.findUnique({ where: { id: normalTask!.id } });
    expect(inProgTask?.status).toBe(TaskStatus.IN_PROGRESS);

    await waitForDocs(actor, normalTask!.id, "Chờ hóa đơn gốc từ khách hàng");
    const waitingTask = await prisma.task.findUnique({ where: { id: normalTask!.id } });
    expect(waitingTask?.status).toBe(TaskStatus.WAITING_DOCS);
    expect(waitingTask?.waitNote).toBe("Chờ hóa đơn gốc từ khách hàng");

    // Completing task while WAITING_DOCS should fail
    await expect(completeTask(actor, normalTask!.id)).rejects.toThrow(/đang chờ tài liệu/);

    // Docs received -> transitions back to IN_PROGRESS
    await docsReceived(actor, normalTask!.id);
    const resumedTask = await prisma.task.findUnique({ where: { id: normalTask!.id } });
    expect(resumedTask?.status).toBe(TaskStatus.IN_PROGRESS);
    expect(resumedTask?.waitStartedAt).toBeNull();
    expect(resumedTask?.waitNote).toBeNull();

    // Complete normalTask -> should succeed
    await completeTask(actor, normalTask!.id);
    const updatedNormal = await prisma.task.findUnique({ where: { id: normalTask!.id } });
    expect(updatedNormal?.status).toBe(TaskStatus.DONE);

    await prisma.customerService.delete({ where: { id: svcActive.id } });
  });

  it("should require active work and deliverables before submitting QC tasks to REVIEW", async () => {
    // Clean up customer service before test
    await prisma.customerService.deleteMany({ where: { customerId: testCustomer.id } });
    await prisma.task.deleteMany({ where: { customerId: testCustomer.id } });

    const svcActive = await prisma.customerService.create({
      data: {
        customerId: testCustomer.id,
        serviceCatalogId: serviceCatalog.id,
        active: true,
        status: "ACTIVE",
        startDate: new Date("2026-07-01"),
        endDate: new Date("2026-07-31"),
      },
    });
    await generateTasksForCustomer(actor, testCustomer.id, "2026-07");

    const gateTask = await prisma.task.findFirst({
      where: { customerId: testCustomer.id, templateId: templateGate.id },
    });
    expect(gateTask).toBeDefined();

    const checker = await prisma.user.create({ data: { email: `qc_checker_${Date.now()}@example.com`, name: "Independent QC", passwordHash: "dummy", role: "MANAGER" } });
    const checkerActor: Actor = { userId: checker.id, role: "MANAGER", roles: ["MANAGER"] };
    await prisma.task.update({ where: { id: gateTask!.id }, data: { assigneeId: actor.userId, managerId: checker.id } });
    await startTask(actor, gateTask!.id);

    const deliverable = await prisma.taskDeliverable.create({
      data: {
        taskId: gateTask!.id,
        type: "LINK",
        title: "Bằng chứng kiểm tra QC",
        url: "https://example.com/qc-evidence",
        isFinal: true,
        createdById: actor.userId,
      },
    });
    await submitTaskForReview(actor, gateTask!.id, [deliverable.id], "Nộp hồ sơ QC");
    const submittedForReview = await prisma.task.findUnique({ where: { id: gateTask!.id } });
    expect(submittedForReview?.status).toBe(TaskStatus.REVIEW);

    // Verify it appears in getReviewQueueData
    const reviewData = await getReviewQueueData(checkerActor);
    const inQueue = reviewData.some((t) => t.id === gateTask!.id);
    expect(inQueue).toBe(true);

    // Approve gate task from REVIEW state -> should transition to SUBMITTED
    await approveGateTask(checkerActor, gateTask!.id, "QC duyệt đạt");
    const approvedGate = await prisma.task.findUnique({ where: { id: gateTask!.id } });
    expect(approvedGate?.status).toBe(TaskStatus.SUBMITTED);

    const periodId = [testCustomer.id, testCategory.id, "2026-07"].join(":");
    try {
      const locks = await prisma.auditLog.findMany({
        where: { action: "ops.lockPeriod", entityType: "Period", entityId: periodId },
      });
      expect(locks).toHaveLength(1);
      expect(locks[0].userId).toBe(checker.id);
      expect(JSON.parse(locks[0].detail ?? "{}").meta).toMatchObject({ period: "2026-07", customerId: testCustomer.id });
      const submission = await prisma.auditLog.findFirstOrThrow({
        where: { action: "ops.submitTaskForReview", entityType: "Task", entityId: gateTask!.id },
      });
      expect(JSON.parse(submission.detail ?? "{}").meta).toMatchObject({ title: gateTask!.title, deliverablesCount: 1 });
    } finally {
      await prisma.auditLog.deleteMany({ where: { userId: checker.id, action: { in: ["ops.lockPeriod", "ops.approveGateTask"] } } });
      await prisma.systemSetting.deleteMany({ where: { key: "lock:" + periodId } });
      await prisma.user.delete({ where: { id: checker.id } });
    }
    await prisma.customerService.delete({ where: { id: svcActive.id } });
  });

  it("should generate distinct parent tasks for multiple CustomerServices of the same customer", async () => {
    // Clean up customer service and tasks before test
    await prisma.customerService.deleteMany({ where: { customerId: testCustomer.id } });
    await prisma.task.deleteMany({ where: { customerId: testCustomer.id } });

    // Create a second ServiceCatalog in the same TaskCategory
    const secondCatalog = await prisma.serviceCatalog.create({
      data: {
        code: `CAT2_${Date.now().toString().slice(-4)}`,
        name: "Second Service Catalog",
        taskCategoryId: testCategory.id,
        category: "Kế toán",
      },
    });
    const contract = await prisma.contract.findFirstOrThrow({ where: { customerId: testCustomer.id, status: "ACTIVE" } });
    await prisma.contractServiceItem.create({ data: { contractId: contract.id, serviceCatalogId: secondCatalog.id, order: 2, name: "Second service coverage", unitPrice: 1n } });

    // Create two active CustomerServices for testCustomer in the same TaskCategory
    const svc1 = await prisma.customerService.create({
      data: {
        customerId: testCustomer.id,
        serviceCatalogId: serviceCatalog.id,
        billingCycle: "THANG",
        active: true,
        status: "ACTIVE",
        startDate: new Date("2026-07-01"),
      },
    });

    const svc2 = await prisma.customerService.create({
      data: {
        customerId: testCustomer.id,
        serviceCatalogId: secondCatalog.id,
        billingCycle: "NAM",
        active: true,
        status: "ACTIVE",
        startDate: new Date("2026-07-01"),
      },
    });

    // Generate tasks for 2026-07
    const result = await generateTasksForCustomer(actor, testCustomer.id, "2026-07");
    expect(result.created).toBeGreaterThan(0);

    // Verify two parent tasks were created, each linked to their respective customerServiceId
    const parentTasks = await prisma.task.findMany({
      where: {
        customerId: testCustomer.id,
        type: "CATEGORY_JOB",
        period: "2026-07",
        deletedAt: null,
      },
    });

    expect(parentTasks).toHaveLength(2);
    const serviceIds = parentTasks.map((t) => t.customerServiceId).sort();
    expect(serviceIds).toEqual([svc1.id, svc2.id].sort());

    // Cleanup
    await prisma.task.deleteMany({ where: { customerId: testCustomer.id } });
    await prisma.customerService.deleteMany({ where: { id: { in: [svc1.id, svc2.id] } } });
    await prisma.serviceCatalog.delete({ where: { id: secondCatalog.id } });
  });

  it("should evaluate appliesToCycle correctly for various billing cycles and appliesWhen patterns", () => {
    expect(normalizeCycle("THANG")).toBe("monthly");
    expect(normalizeCycle("QUY")).toBe("quarterly");
    expect(normalizeCycle("NAM")).toBe("yearly");
    expect(normalizeCycle("VU_VIEC")).toBe("one_off");

    // "monthly|quarterly|yearly" applies to THANG, QUY, NAM
    expect(appliesToCycle("monthly|quarterly|yearly", "THANG")).toBe(true);
    expect(appliesToCycle("monthly|quarterly|yearly", "QUY")).toBe(true);
    expect(appliesToCycle("monthly|quarterly|yearly", "NAM")).toBe(true);

    // "yearly" applies to NAM but NOT THANG or QUY
    expect(appliesToCycle("yearly", "NAM")).toBe(true);
    expect(appliesToCycle("yearly", "THANG")).toBe(false);
    expect(appliesToCycle("yearly", "QUY")).toBe(false);

    // "monthly|quarterly" applies to THANG and QUY but NOT NAM
    expect(appliesToCycle("monthly|quarterly", "THANG")).toBe(true);
    expect(appliesToCycle("monthly|quarterly", "QUY")).toBe(true);
    expect(appliesToCycle("monthly|quarterly", "NAM")).toBe(false);
  });

  it("should enforce strict task access authorization with assertTaskAccess", () => {
    const ceoActor: Actor = { userId: "ceo-1", role: "CEO", roles: ["CEO"] };
    const accountantActor: Actor = { userId: "acc-1", role: "ACCOUNTANT", roles: ["ACCOUNTANT"] };
    const unauthorizedActor: Actor = { userId: "stranger-1", role: "ACCOUNTANT", roles: ["ACCOUNTANT"] };

    const sampleTask = {
      id: "task-1",
      assigneeId: "acc-1",
      managerId: "mgr-1",
    };

    // CEO can access
    expect(() => assertTaskAccess(ceoActor, sampleTask, "read")).not.toThrow();

    // Assignee can access
    expect(() => assertTaskAccess(accountantActor, sampleTask, "read")).not.toThrow();

    // Unauthorized user gets ForbiddenError
    expect(() => assertTaskAccess(unauthorizedActor, sampleTask, "read")).toThrow(/không có quyền/);
    expect(() => assertTaskAccess(unauthorizedActor, sampleTask, "write")).toThrow(/không có quyền/);
  });

  it("should snapshot SOP template fields (isGate, requiresReview, prerequisiteTemplateId, sopSnapshot) upon task creation", async () => {
    // Clean up
    await prisma.customerService.deleteMany({ where: { customerId: testCustomer.id } });
    await prisma.task.deleteMany({ where: { customerId: testCustomer.id } });

    const svc = await prisma.customerService.create({
      data: {
        customerId: testCustomer.id,
        serviceCatalogId: serviceCatalog.id,
        active: true,
        status: "ACTIVE",
        startDate: new Date("2026-07-01"),
      },
    });

    await generateTasksForCustomer(actor, testCustomer.id, "2026-07");

    const createdGateTask = await prisma.task.findFirst({
      where: { customerId: testCustomer.id, templateId: templateGate.id },
    });

    expect(createdGateTask).toBeDefined();
    expect(createdGateTask?.isGate).toBe(true);
    expect(createdGateTask?.sopSnapshot).toBeDefined();
    expect((createdGateTask?.sopSnapshot as Record<string, unknown>)?.code).toBe(templateGate.code);

    await prisma.customerService.delete({ where: { id: svc.id } });
  });

  it("should snapshot TaskTemplateChecklist items on task creation and enforce required checklist before completing task", async () => {
    // Clean up
    await prisma.customerService.deleteMany({ where: { customerId: testCustomer.id } });
    await prisma.task.deleteMany({ where: { customerId: testCustomer.id } });

    // Create template checklist items
    await prisma.taskTemplateChecklist.create({
      data: {
        templateId: templatePrereq.id,
        title: "Kiểm tra hóa đơn đầu vào",
        isRequired: true,
        order: 0,
      },
    });
    await prisma.taskTemplateChecklist.create({
      data: {
        templateId: templatePrereq.id,
        title: "Ghi chú bổ sung (tùy chọn)",
        isRequired: false,
        order: 1,
      },
    });

    const svc = await prisma.customerService.create({
      data: {
        customerId: testCustomer.id,
        serviceCatalogId: serviceCatalog.id,
        active: true,
        status: "ACTIVE",
        startDate: new Date("2026-09-01"),
      },
    });

    await generateTasksForCustomer(actor, testCustomer.id, "2026-09");

    const createdStep1Task = await prisma.task.findFirst({
      where: { customerId: testCustomer.id, templateId: templatePrereq.id },
      include: { checklist: true },
    });

    expect(createdStep1Task).toBeDefined();
    expect(createdStep1Task?.checklist.length).toBe(2);

    const reqItem = createdStep1Task?.checklist.find((c) => c.isRequired);
    const optItem = createdStep1Task?.checklist.find((c) => !c.isRequired);
    expect(reqItem?.title).toBe("Kiểm tra hóa đơn đầu vào");
    expect(optItem?.title).toBe("Ghi chú bổ sung (tùy chọn)");

    // Attempt to complete task with incomplete required checklist -> should throw ValidationError
    await expect(completeTask(actor, createdStep1Task!.id, "Lý do hoàn thành")).rejects.toThrow(/bắt buộc/);

    // Mark required checklist item as done
    await toggleChecklistItem(actor, reqItem!.id, true);

    // Now completing task should succeed even if optional item is undone
    await expect(completeTask(actor, createdStep1Task!.id, "Lý do hoàn thành")).resolves.not.toThrow();

    // Clean up
    await prisma.taskTemplateChecklist.deleteMany({ where: { templateId: templatePrereq.id } });
    await prisma.customerService.delete({ where: { id: svc.id } });
  });

  it("should respect SOP frequency rules (THANG, QUY, THEO_KY_KE_KHAI_KHACH_HANG, NAM, VU_VIEC)", async () => {
    // 1. Create a stage with frequency THEO_KY_KE_KHAI_KHACH_HANG
    const taxStage = await prisma.taskStage.create({
      data: {
        name: "Giai đoạn Kê khai",
        order: 2,
        categoryId: testCategory.id,
        frequency: "THEO_KY_KE_KHAI_KHACH_HANG",
      },
    });

    const taxTemplate = await prisma.taskTemplate.create({
      data: {
        code: `TAX_${Date.now().toString().slice(-4)}`,
        name: "Kê khai thuế GTGT",
        groupCode: "TA",
        stageId: taxStage.id,
        categoryId: testCategory.id,
        isRequiredDefault: true,
        benchmarkHours: 2.0,
      },
    });

    // Yearly template (BCTC)
    const yearlyTemplate = await prisma.taskTemplate.create({
      data: {
        code: `BCTC_${Date.now().toString().slice(-4)}`,
        name: "Báo cáo tài chính năm",
        groupCode: "TA",
        stageId: taxStage.id,
        categoryId: testCategory.id,
        isRequiredDefault: true,
        frequencyOverride: "NAM",
        yearlyMonth: 12,
        benchmarkHours: 8.0,
      },
    });

    // Customer has quarterly tax filing (QUY)
    await prisma.customer.update({
      where: { id: testCustomer.id },
      data: { taxPeriod: "QUY", serviceStatus: ServiceStatus.ACTIVE },
    });

    const svc = await prisma.customerService.create({
      data: {
        customerId: testCustomer.id,
        serviceCatalogId: serviceCatalog.id,
        active: true,
        status: "ACTIVE",
        startDate: new Date("2026-01-01"),
      },
    });

    // Month 2 (Feb) - mid-quarter: Monthly stages are generated, but taxStage (QUY) is NOT generated
    await generateTasksForCustomer(actor, testCustomer.id, "2026-02");
    const febTaxTask = await prisma.task.findFirst({
      where: { customerId: testCustomer.id, templateId: taxTemplate.id, period: "2026-02" },
    });
    expect(febTaxTask).toBeNull();

    // Month 3 (Mar) - quarter-end: taxStage (QUY) IS generated
    await generateTasksForCustomer(actor, testCustomer.id, "2026-03");
    const marTaxTask = await prisma.task.findFirst({
      where: { customerId: testCustomer.id, templateId: taxTemplate.id, period: "2026-03" },
    });
    expect(marTaxTask).toBeDefined();

    // Month 11 (Nov): Yearly template is NOT generated
    await generateTasksForCustomer(actor, testCustomer.id, "2026-11");
    const novYearlyTask = await prisma.task.findFirst({
      where: { customerId: testCustomer.id, templateId: yearlyTemplate.id, period: "2026-11" },
    });
    expect(novYearlyTask).toBeNull();

    // Month 12 (Dec): Yearly template IS generated
    await generateTasksForCustomer(actor, testCustomer.id, "2026-12");
    expect(appliesToCycle("monthly|quarterly", "QUY")).toBe(true);
    expect(appliesToCycle("monthly|quarterly", "NAM")).toBe(false);

    // Cleanup
    await prisma.customerService.delete({ where: { id: svc.id } });
    await prisma.taskTemplate.deleteMany({ where: { id: { in: [taxTemplate.id, yearlyTemplate.id] } } });
    await prisma.taskStage.delete({ where: { id: taxStage.id } });
  });

  it("should enforce strict task access authorization with assertTaskAccess", () => {
    const ceoActor: Actor = { userId: "ceo-1", role: "CEO", roles: ["CEO"] };
    const accountantActor: Actor = { userId: "acc-1", role: "ACCOUNTANT", roles: ["ACCOUNTANT"] };
    const unauthorizedActor: Actor = { userId: "stranger-1", role: "ACCOUNTANT", roles: ["ACCOUNTANT"] };

    const sampleTask = {
      id: "task-1",
      assigneeId: "acc-1",
      managerId: "mgr-1",
    };

    // CEO can access
    expect(() => assertTaskAccess(ceoActor, sampleTask, "read")).not.toThrow();

    // Assignee can access
    expect(() => assertTaskAccess(accountantActor, sampleTask, "read")).not.toThrow();

    // Unauthorized user gets ForbiddenError
    expect(() => assertTaskAccess(unauthorizedActor, sampleTask, "read")).toThrow(/không có quyền/);
    expect(() => assertTaskAccess(unauthorizedActor, sampleTask, "write")).toThrow(/không có quyền/);
  });

  it("should snapshot SOP template fields (isGate, requiresReview, prerequisiteTemplateId, sopSnapshot) upon task creation", async () => {
    // Clean up
    await prisma.customerService.deleteMany({ where: { customerId: testCustomer.id } });
    await prisma.task.deleteMany({ where: { customerId: testCustomer.id } });

    const svc = await prisma.customerService.create({
      data: {
        customerId: testCustomer.id,
        serviceCatalogId: serviceCatalog.id,
        active: true,
        status: "ACTIVE",
        startDate: new Date("2026-07-01"),
      },
    });

    await generateTasksForCustomer(actor, testCustomer.id, "2026-07");

    const createdGateTask = await prisma.task.findFirst({
      where: { customerId: testCustomer.id, templateId: templateGate.id },
    });

    expect(createdGateTask).toBeDefined();
    expect(createdGateTask?.isGate).toBe(true);
    expect(createdGateTask?.sopSnapshot).toBeDefined();
    expect((createdGateTask?.sopSnapshot as Record<string, unknown>)?.code).toBe(templateGate.code);

    await prisma.customerService.delete({ where: { id: svc.id } });
  });

  it("should snapshot TaskTemplateChecklist items on task creation and enforce required checklist before completing task", async () => {
    // Clean up
    await prisma.customerService.deleteMany({ where: { customerId: testCustomer.id } });
    await prisma.task.deleteMany({ where: { customerId: testCustomer.id } });

    // Create template checklist items
    await prisma.taskTemplateChecklist.create({
      data: {
        templateId: templatePrereq.id,
        title: "Kiểm tra hóa đơn đầu vào",
        isRequired: true,
        order: 0,
      },
    });
    await prisma.taskTemplateChecklist.create({
      data: {
        templateId: templatePrereq.id,
        title: "Ghi chú bổ sung (tùy chọn)",
        isRequired: false,
        order: 1,
      },
    });

    const svc = await prisma.customerService.create({
      data: {
        customerId: testCustomer.id,
        serviceCatalogId: serviceCatalog.id,
        active: true,
        status: "ACTIVE",
        startDate: new Date("2026-09-01"),
      },
    });

    await generateTasksForCustomer(actor, testCustomer.id, "2026-09");

    const createdStep1Task = await prisma.task.findFirst({
      where: { customerId: testCustomer.id, templateId: templatePrereq.id },
      include: { checklist: true },
    });

    expect(createdStep1Task).toBeDefined();
    expect(createdStep1Task?.checklist.length).toBe(2);

    const reqItem = createdStep1Task?.checklist.find((c) => c.isRequired);
    const optItem = createdStep1Task?.checklist.find((c) => !c.isRequired);
    expect(reqItem?.title).toBe("Kiểm tra hóa đơn đầu vào");
    expect(optItem?.title).toBe("Ghi chú bổ sung (tùy chọn)");

    // Attempt to complete task with incomplete required checklist -> should throw ValidationError
    await expect(completeTask(actor, createdStep1Task!.id, "Lý do hoàn thành")).rejects.toThrow(/bắt buộc/);

    // Mark required checklist item as done
    await toggleChecklistItem(actor, reqItem!.id, true);

    // Now completing task should succeed even if optional item is undone
    await expect(completeTask(actor, createdStep1Task!.id, "Lý do hoàn thành")).resolves.not.toThrow();

    // Clean up
    await prisma.taskTemplateChecklist.deleteMany({ where: { templateId: templatePrereq.id } });
    await prisma.customerService.delete({ where: { id: svc.id } });
  });

  it("should respect SOP frequency rules (THANG, QUY, THEO_KY_KE_KHAI_KHACH_HANG, NAM, VU_VIEC)", async () => {
    // 1. Create a stage with frequency THEO_KY_KE_KHAI_KHACH_HANG
    const taxStage = await prisma.taskStage.create({
      data: {
        name: "Giai đoạn Kê khai",
        order: 2,
        categoryId: testCategory.id,
        frequency: "THEO_KY_KE_KHAI_KHACH_HANG",
      },
    });

    const taxTemplate = await prisma.taskTemplate.create({
      data: {
        code: `TAX_${Date.now().toString().slice(-4)}`,
        name: "Kê khai thuế GTGT",
        groupCode: "TA",
        stageId: taxStage.id,
        categoryId: testCategory.id,
        isRequiredDefault: true,
        benchmarkHours: 2.0,
      },
    });

    // Yearly template (BCTC)
    const yearlyTemplate = await prisma.taskTemplate.create({
      data: {
        code: `BCTC_${Date.now().toString().slice(-4)}`,
        name: "Báo cáo tài chính năm",
        groupCode: "TA",
        stageId: taxStage.id,
        categoryId: testCategory.id,
        isRequiredDefault: true,
        frequencyOverride: "NAM",
        yearlyMonth: 12,
        benchmarkHours: 8.0,
      },
    });

    // Customer has quarterly tax filing (QUY)
    await prisma.customer.update({
      where: { id: testCustomer.id },
      data: { taxPeriod: "QUY", serviceStatus: ServiceStatus.ACTIVE },
    });

    const svc = await prisma.customerService.create({
      data: {
        customerId: testCustomer.id,
        serviceCatalogId: serviceCatalog.id,
        active: true,
        status: "ACTIVE",
        startDate: new Date("2026-01-01"),
      },
    });

    // Month 2 (Feb) - mid-quarter: Monthly stages are generated, but taxStage (QUY) is NOT generated
    await generateTasksForCustomer(actor, testCustomer.id, "2026-02");
    const febTaxTask = await prisma.task.findFirst({
      where: { customerId: testCustomer.id, templateId: taxTemplate.id, period: "2026-02" },
    });
    expect(febTaxTask).toBeNull();

    // Month 3 (Mar) - quarter-end: taxStage (QUY) IS generated
    await generateTasksForCustomer(actor, testCustomer.id, "2026-03");
    const marTaxTask = await prisma.task.findFirst({
      where: { customerId: testCustomer.id, templateId: taxTemplate.id, period: "2026-03" },
    });
    expect(marTaxTask).toBeDefined();

    // Month 11 (Nov): Yearly template is NOT generated
    await generateTasksForCustomer(actor, testCustomer.id, "2026-11");
    const novYearlyTask = await prisma.task.findFirst({
      where: { customerId: testCustomer.id, templateId: yearlyTemplate.id, period: "2026-11" },
    });
    expect(novYearlyTask).toBeNull();

    // Month 12 (Dec): Yearly template IS generated
    await generateTasksForCustomer(actor, testCustomer.id, "2026-12");
    const decYearlyTask = await prisma.task.findFirst({
      where: { customerId: testCustomer.id, templateId: yearlyTemplate.id, period: "2026-12" },
    });
    expect(decYearlyTask).toBeDefined();

    // Cleanup
    await prisma.customerService.delete({ where: { id: svc.id } });
    await prisma.taskTemplate.deleteMany({ where: { id: { in: [taxTemplate.id, yearlyTemplate.id] } } });
    await prisma.taskStage.delete({ where: { id: taxStage.id } });
  });

  describe("Parent-Child Task Safeguards & Interactive Action State Machine", () => {
    it("should prevent direct completion or start on parent category job tasks when subtasks exist", async () => {
      // Create a parent task
      const parentTask = await prisma.task.create({
        data: {
          title: "Parent Job kỳ 2026-09",
          type: "CATEGORY_JOB",
          status: TaskStatus.TODO,
          customerId: testCustomer.id,
          categoryId: testCategory.id,
          period: "2026-09",
        },
      });

      // Create a subtask under the parent
      const subtask = await prisma.task.create({
        data: {
          title: "Subtask con 1",
          type: "TASK",
          status: TaskStatus.TODO,
          customerId: testCustomer.id,
          parentTaskId: parentTask.id,
          period: "2026-09",
        },
      });

      // Attempt to directly complete parent task -> should throw ValidationError
      await expect(completeTask(actor, parentTask.id)).rejects.toThrow(
        /Không thể trực tiếp đánh dấu hoàn thành/
      );

      // Attempt to directly start parent task -> should throw ValidationError
      await expect(startTask(actor, parentTask.id)).rejects.toThrow(
        /Không thể bắt đầu trực tiếp/
      );

      // Cleanup
      await prisma.task.delete({ where: { id: subtask.id } });
      await prisma.task.delete({ where: { id: parentTask.id } });
    });

    it("should handle pause and resume transitions on subtasks with accumulated pausedSeconds", async () => {
      const task = await prisma.task.create({
        data: {
          title: "Subtask thử nghiệm Pause/Resume",
          type: "TASK",
          status: TaskStatus.TODO,
          customerId: testCustomer.id,
          period: "2026-09",
        },
      });

      // Start task -> IN_PROGRESS
      await startTask(actor, task.id);
      let loaded = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
      expect(loaded.status).toBe(TaskStatus.IN_PROGRESS);

      // Pause task -> pausedAt recorded while status remains IN_PROGRESS
      await pauseTask(actor, task.id);
      loaded = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
      expect(loaded.status).toBe(TaskStatus.IN_PROGRESS);
      expect(loaded.pausedAt).toBeDefined();

      // Resume task -> IN_PROGRESS with accumulated seconds
      await resumeTask(actor, task.id);
      loaded = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
      expect(loaded.status).toBe(TaskStatus.IN_PROGRESS);
      expect(loaded.pausedAt).toBeNull();
      expect(loaded.pausedSeconds).toBeGreaterThanOrEqual(0);

      // Cleanup
      await prisma.task.delete({ where: { id: task.id } });
    });

    it("should allow reverting a completed task with audit reason and reset status", async () => {
      const task = await prisma.task.create({
        data: {
          title: "Subtask thử nghiệm Revert",
          type: "TASK",
          status: TaskStatus.TODO,
          customerId: testCustomer.id,
          period: "2026-09",
        },
      });

      // Complete task
      await completeTask(actor, task.id);
      let loaded = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
      expect(loaded.status).toBe(TaskStatus.DONE);

      // Revert task with reason -> resets to TODO for redo
      const reason = "Phát hiện sai sót số liệu cần kiểm tra lại";
      await revertTask(actor, task.id, reason);

      loaded = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
      expect(loaded.status).toBe(TaskStatus.TODO);
      expect(loaded.completedAt).toBeNull();
      expect(loaded.revertReason).toBe(reason);
      expect(loaded.revertedById).toBe(actor.userId);
      expect(loaded.revertedAt).toBeDefined();

      // Check TaskRevert record
      const revertLog = await prisma.taskRevert.findFirst({
        where: { taskId: task.id },
      });
      expect(revertLog).toBeDefined();
      expect(revertLog?.revertReason).toBe(reason);

      // Cleanup
      await prisma.taskRevert.deleteMany({ where: { taskId: task.id } });
      await prisma.task.delete({ where: { id: task.id } });
    });

    it("should correctly evaluate isTemplateApplicableForPeriod for VU_VIEC / ONE_OFF", () => {
      // In monthly cycle, VU_VIEC should NOT apply
      expect(isTemplateApplicableForPeriod("VU_VIEC", 9, null, null, "THANG")).toBe(false);
      expect(isTemplateApplicableForPeriod("ONE_OFF", 9, null, null, "MONTHLY")).toBe(false);

      // In VU_VIEC / ONE_OFF cycle, VU_VIEC SHOULD apply
      expect(isTemplateApplicableForPeriod("VU_VIEC", 9, null, null, "VU_VIEC")).toBe(true);
      expect(isTemplateApplicableForPeriod("ONE_OFF", 9, null, null, "ONE_OFF")).toBe(true);
      expect(isTemplateApplicableForPeriod("ONEOFF", 9, null, null, "VU_VIEC")).toBe(true);
    });

    it("should exclude special tasks (ANNUAL_FILING and XUAT_HOA_DON) from getKanbanWorkData", async () => {
      const parent = await prisma.task.create({
        data: {
          title: "Job bình thường",
          type: "CATEGORY_JOB",
          status: TaskStatus.TODO,
          customerId: testCustomer.id,
          categoryId: testCategory.id,
          period: "2026-10",
        },
      });

      const normalSub = await prisma.task.create({
        data: {
          parentTaskId: parent.id,
          title: "Bước thường",
          type: "TASK",
          status: TaskStatus.TODO,
          customerId: testCustomer.id,
          categoryId: testCategory.id,
          period: "2026-10",
          phase: 1,
        },
      });

      const specialSub1 = await prisma.task.create({
        data: {
          parentTaskId: parent.id,
          title: "Quyết toán năm",
          type: "ANNUAL_FILING",
          status: TaskStatus.TODO,
          customerId: testCustomer.id,
          categoryId: testCategory.id,
          period: "2026-10",
          phase: 1,
        },
      });

      const specialSub2 = await prisma.task.create({
        data: {
          parentTaskId: parent.id,
          title: "Xuất hóa đơn",
          type: "XUAT_HOA_DON",
          status: TaskStatus.TODO,
          customerId: testCustomer.id,
          categoryId: testCategory.id,
          period: "2026-10",
          phase: 1,
        },
      });

      const kanban = await getKanbanWorkData(actor, { period: "2026-10" });
      const ids = kanban.tasks.map((t) => t.id);

      expect(ids).toContain(normalSub.id);
      expect(ids).not.toContain(specialSub1.id);
      expect(ids).not.toContain(specialSub2.id);

      // Cleanup
      await prisma.task.deleteMany({ where: { id: { in: [normalSub.id, specialSub1.id, specialSub2.id, parent.id] } } });
    });

    it("should compute isLocked = true for Phase 2 step when Phase 1 Gate is not done and block status update", async () => {
      await setGateEnabled(true);
      const parent = await prisma.task.create({
        data: {
          title: "Job có Gate",
          type: "CATEGORY_JOB",
          status: TaskStatus.TODO,
          customerId: testCustomer.id,
          categoryId: testCategory.id,
          period: "2028-05",
        },
      });

      const gateStep1 = await prisma.task.create({
        data: {
          parentTaskId: parent.id,
          title: "Cửa ải GĐ 1",
          type: "TASK",
          status: TaskStatus.TODO,
          customerId: testCustomer.id,
          categoryId: testCategory.id,
          templateId: templateGate.id,
          period: "2028-05",
          phase: 1,
          isGate: true,
        },
      });

      const step2 = await prisma.task.create({
        data: {
          parentTaskId: parent.id,
          title: "Bước thuộc GĐ 2",
          type: "TASK",
          status: TaskStatus.TODO,
          customerId: testCustomer.id,
          categoryId: testCategory.id,
          period: "2028-05",
          phase: 2,
        },
      });

      const kanban = await getKanbanWorkData(actor, { period: "2028-05" });
      const foundStep2 = kanban.tasks.find((t) => t.id === step2.id);

      expect(foundStep2).toBeDefined();
      expect(foundStep2?.isLocked).toBe(true);

      // Should block updateKanbanTaskStatus
      await expect(
        updateKanbanTaskStatus(actor, step2.id, "IN_PROGRESS")
      ).rejects.toThrow(/cửa khóa/i);

      // Cleanup
      await prisma.task.deleteMany({ where: { id: { in: [gateStep1.id, step2.id, parent.id] } } });
      await setGateEnabled(false);
    });

    it("Task 2.1: getTaskDetailFull tính toán chính xác isLocked cho các bước con theo phaseGateLocked", async () => {
      await setGateEnabled(true);
      const parent = await prisma.task.create({
        data: {
          title: "Kỳ kiểm tra Drawer Gate 2028-06",
          type: "CATEGORY_JOB",
          status: TaskStatus.TODO,
          customerId: testCustomer.id,
          categoryId: testCategory.id,
          period: "2028-06",
        },
      });

      const gateStep1 = await prisma.task.create({
        data: {
          parentTaskId: parent.id,
          title: "Gate GĐ1 Drawer",
          type: "TASK",
          status: TaskStatus.TODO,
          customerId: testCustomer.id,
          categoryId: testCategory.id,
          templateId: templateGate.id,
          period: "2028-06",
          phase: 1,
          isGate: true,
        },
      });

      const step2 = await prisma.task.create({
        data: {
          parentTaskId: parent.id,
          title: "Bước GĐ2 Drawer",
          type: "TASK",
          status: TaskStatus.TODO,
          customerId: testCustomer.id,
          categoryId: testCategory.id,
          period: "2028-06",
          phase: 2,
        },
      });

      // 1. Khi Gate GĐ1 chưa xong -> Bước GĐ2 bị khóa
      const detail1 = await getTaskDetailFull(actor, parent.id);
      const subtask1 = detail1.steps.find((s) => s.id === step2.id);
      expect(subtask1).toBeDefined();
      expect(subtask1?.isLocked).toBe(true);

      // 2. Khi Gate GĐ1 đã DONE -> Bước GĐ2 tự động mở khóa
      await prisma.task.update({
        where: { id: gateStep1.id },
        data: { status: TaskStatus.DONE, completedAt: new Date() },
      });

      const detail2 = await getTaskDetailFull(actor, parent.id);
      const subtask2 = detail2.steps.find((s) => s.id === step2.id);
      expect(subtask2).toBeDefined();
      expect(subtask2?.isLocked).toBe(false);

      // Cleanup
      await prisma.task.deleteMany({ where: { id: { in: [gateStep1.id, step2.id, parent.id] } } });
      await setGateEnabled(false);
    });

    it("Task 2.1 ERP Stage Gate: Cho phép tắt khóa Gate của GĐ trước qua cấu hình enforcePrevGate = false", async () => {
      await setGateEnabled(true);

      // Dọn sạch bản ghi PARALLEL cũ nếu còn tồn đọng từ test trước
      await prisma.task.deleteMany({ where: { category: { code: "PARALLEL" } } });
      await prisma.taskTemplate.deleteMany({ where: { code: "PAR-G1" } });
      await prisma.taskStage.deleteMany({ where: { category: { code: "PARALLEL" } } });
      await prisma.taskCategory.deleteMany({ where: { code: "PARALLEL" } });

      // Tạo riêng 1 category và 2 stage: Stage 1 và Stage 2 (tắt enforcePrevGate)
      const cat = await prisma.taskCategory.create({
        data: { name: "Dịch vụ Tư vấn Song song", code: "PARALLEL", order: 99 },
      });

      const stg1 = await prisma.taskStage.create({
        data: { name: "Giai đoạn 1", order: 1, categoryId: cat.id, enforcePrevGate: true },
      });

      const stg2 = await prisma.taskStage.create({
        data: { name: "Giai đoạn 2 (Làm song song)", order: 2, categoryId: cat.id, enforcePrevGate: false },
      });

      const gateTmpl = await prisma.taskTemplate.create({
        data: {
          code: "PAR-G1",
          name: "Cửa khóa GĐ1",
          groupCode: "AC",
          stageId: stg1.id,
          categoryId: cat.id,
          isGate: true,
        },
      });

      const parent = await prisma.task.create({
        data: {
          title: "Kỳ kiểm tra Parallel Gate 2028-07",
          type: "CATEGORY_JOB",
          status: TaskStatus.TODO,
          customerId: testCustomer.id,
          categoryId: cat.id,
          period: "2028-07",
        },
      });

      const gateStep1 = await prisma.task.create({
        data: {
          parentTaskId: parent.id,
          title: "Gate GĐ1 Chưa làm",
          type: "TASK",
          status: TaskStatus.TODO,
          customerId: testCustomer.id,
          categoryId: cat.id,
          templateId: gateTmpl.id,
          period: "2028-07",
          phase: 1,
          isGate: true,
        },
      });

      const step2 = await prisma.task.create({
        data: {
          parentTaskId: parent.id,
          title: "Bước GĐ2 Song song",
          type: "TASK",
          status: TaskStatus.TODO,
          customerId: testCustomer.id,
          categoryId: cat.id,
          period: "2028-07",
          phase: 2,
        },
      });

      // 1. Khi stage 2 có enforcePrevGate = false => GĐ2 KHÔNG BỊ KHÓA dù Gate GĐ1 chưa làm!
      const detail = await getTaskDetailFull(actor, parent.id);
      const sub2 = detail.steps.find((s) => s.id === step2.id);
      expect(sub2).toBeDefined();
      expect(sub2?.isLocked).toBe(false);

      // Cho phép nhân viên bắt đầu làm việc bình thường
      await expect(startTask(actor, step2.id)).resolves.not.toThrow();

      // 2. Khi bật lại enforcePrevGate = true trên Stage 2 => Lập tức bị khóa lại
      await prisma.taskStage.update({
        where: { id: stg2.id },
        data: { enforcePrevGate: true },
      });

      const detailLocked = await getTaskDetailFull(actor, parent.id);
      const sub2Locked = detailLocked.steps.find((s) => s.id === step2.id);
      expect(sub2Locked?.isLocked).toBe(true);

      // Cleanup
      await prisma.task.deleteMany({ where: { id: { in: [gateStep1.id, step2.id, parent.id] } } });
      await prisma.taskTemplate.delete({ where: { id: gateTmpl.id } });
      await prisma.taskStage.deleteMany({ where: { id: { in: [stg1.id, stg2.id] } } });
      await prisma.taskCategory.delete({ where: { id: cat.id } });
      await setGateEnabled(false);
    });
  });
});
