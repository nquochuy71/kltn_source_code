import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { prisma } from "@/lib/db";
import { CustomerType, ServiceStatus, TaskStatus } from "@prisma/client";
import { saveCustomer } from "../service";
import { customerSchema } from "../schema";
import { propagateAssignment } from "@/lib/assignment";
import { generateJobForCustomer } from "@/modules/ops/service";
import type { Actor } from "@/lib/actor";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/audit", () => ({
  audit: vi.fn(),
}));
vi.mock("@/lib/notifications", () => ({
  notify: vi.fn(),
}));

describe("Customer Executor & Assignment Propagation Tests", () => {
  let ceoActor: Actor;
  let oldExecutorId: string;
  let newExecutorId: string;
  let specialistId: string;
  let managerId: string;
  let customerId: string;
  let serviceCatalogId: string;
  let customerServiceId: string;

  beforeAll(async () => {
    // 1. Tạo users test
    const ceo = await prisma.user.create({
      data: {
        id: "usr_test_ceo_exec",
        email: "ceo_exec@test.com",
        name: "Test CEO Exec",
        passwordHash: "dummy",
        role: "CEO",
      },
    });
    ceoActor = { userId: ceo.id, role: ceo.role, roles: [ceo.role] };

    const mgr = await prisma.user.create({
      data: {
        id: "usr_test_mgr_exec",
        email: "mgr_exec@test.com",
        name: "Test Manager Exec",
        passwordHash: "dummy",
        role: "MANAGER",
      },
    });
    managerId = mgr.id;

    const spec = await prisma.user.create({
      data: {
        id: "usr_test_spec_exec",
        email: "spec_exec@test.com",
        name: "Test Specialist Exec",
        passwordHash: "dummy",
        role: "ACCOUNTANT",
      },
    });
    specialistId = spec.id;

    const oldExec = await prisma.user.create({
      data: {
        id: "usr_test_old_exec",
        email: "old_exec@test.com",
        name: "Old Executor",
        passwordHash: "dummy",
        role: "ACCOUNTANT",
      },
    });
    oldExecutorId = oldExec.id;

    const newExec = await prisma.user.create({
      data: {
        id: "usr_test_new_exec",
        email: "new_exec@test.com",
        name: "New Executor",
        passwordHash: "dummy",
        role: "ACCOUNTANT",
      },
    });
    newExecutorId = newExec.id;

    // 2. Lấy ServiceCatalog đã seed
    const catalog = await prisma.serviceCatalog.findFirstOrThrow({
      where: { code: "KT-DINH-KY-THANG", active: true },
      select: { id: true },
    });
    serviceCatalogId = catalog.id;

    // 3. Tạo khách hàng
    const cust = await prisma.customer.create({
      data: {
        name: "Công ty TNHH Thử Nghiệm Executor",
        customerType: CustomerType.DOANH_NGHIEP,
        serviceStatus: ServiceStatus.ACTIVE,
        taxCode: "0999888777",
        managerId,
        assigneeId: specialistId,
        executorId: oldExecutorId,
      },
    });
    customerId = cust.id;

    const cs = await prisma.customerService.create({
      data: {
        customerId,
        serviceCatalogId,
        billingCycle: "THANG",
        active: true,
        status: "ACTIVE",
        managerId,
        assigneeId: specialistId,
        executorId: oldExecutorId,
      },
    });
    customerServiceId = cs.id;
    await prisma.contract.create({ data: {
      customerId, status: "ACTIVE", effectiveAt: new Date("2020-01-01"), expireAt: new Date("2099-12-31"),
      items: { create: { order: 1, serviceCatalogId, name: "Executor test coverage", unitPrice: 1n } },
    } });
  });

  afterAll(async () => {
    // Dọn dẹp dữ liệu test
    await prisma.taskChecklistItem.deleteMany({ where: { task: { customerId } } });
    await prisma.task.deleteMany({ where: { customerId } });
    await prisma.customerService.deleteMany({ where: { customerId } });
    await prisma.contract.deleteMany({ where: { customerId } });
    await prisma.customer.deleteMany({ where: { id: customerId } });
    await prisma.user.deleteMany({
      where: {
        id: {
          in: [
            ceoActor.userId,
            managerId,
            specialistId,
            oldExecutorId,
            newExecutorId,
          ],
        },
      },
    });
  });

  it("1. Sinh việc kế thừa đúng executorId từ Customer / CustomerService", async () => {
    const period = "2026-10";
    const createdCount = await generateJobForCustomer(
      customerServiceId,
      period,
      ceoActor,
      {
        managerId,
        assigneeId: specialistId,
        executorId: oldExecutorId,
      }
    );

    expect(createdCount).toBeGreaterThan(0);

    // Kiểm tra parent task
    const parent = await prisma.task.findFirst({
      where: { customerId, period, type: "CATEGORY_JOB" },
    });
    expect(parent).not.toBeNull();
    expect(parent?.executorId).toBe(oldExecutorId);
    expect(parent?.assigneeId).toBe(specialistId);
    expect(parent?.managerId).toBe(managerId);

    // Kiểm tra child tasks
    const children = await prisma.task.findMany({
      where: { parentTaskId: parent!.id },
    });
    expect(children.length).toBeGreaterThan(0);
    for (const child of children) {
      expect(child.executorId).toBe(oldExecutorId);
    }
  });

  it("2. Khi công việc chưa bắt đầu đầu việc nào: đổi người thực hiện ở khách hàng sẽ đổi ở kỳ làm việc và toàn bộ bước con", async () => {
    // Kỳ 2026-10 hiện tại chưa ai bắt đầu (đều TODO, startedAt null)
    const parentBefore = await prisma.task.findFirst({
      where: { customerId, period: "2026-10", type: "CATEGORY_JOB" },
    });
    expect(parentBefore?.executorId).toBe(oldExecutorId);

    // Đổi executorId qua saveCustomer
    const input = customerSchema.parse({
      name: "Công ty TNHH Thử Nghiệm Executor",
      customerType: CustomerType.DOANH_NGHIEP,
      serviceStatus: ServiceStatus.ACTIVE,
      taxCode: "0999888777",
      address: "123 Đường Test, Hà Nội",
      legalRepName: "Nguyễn Văn Test",
      businessField: "Dịch vụ kế toán",
      managerId,
      assigneeId: specialistId,
      executorId: newExecutorId,
    });
    await saveCustomer(ceoActor, customerId, input);

    // Kiểm tra Customer trong DB
    const custUpdated = await prisma.customer.findUnique({ where: { id: customerId } });
    expect(custUpdated?.executorId).toBe(newExecutorId);

    // Kiểm tra kỳ làm việc (parent task) và các bước con đã đổi sang newExecutorId
    const parentAfter = await prisma.task.findFirst({
      where: { customerId, period: "2026-10", type: "CATEGORY_JOB" },
    });
    expect(parentAfter?.executorId).toBe(newExecutorId);

    const childrenAfter = await prisma.task.findMany({
      where: { parentTaskId: parentAfter!.id },
    });
    for (const child of childrenAfter) {
      expect(child.executorId).toBe(newExecutorId);
    }
  });

  it("3. Khi kỳ làm việc đã có bước bắt đầu: bước đã bắt đầu giữ nguyên, các bước chưa bắt đầu và parent được cập nhật", async () => {
    // Tạo 1 kỳ mới 2026-11
    const period = "2026-11";
    await generateJobForCustomer(
      customerServiceId,
      period,
      ceoActor,
      {
        managerId,
        assigneeId: specialistId,
        executorId: newExecutorId,
      }
    );

    const parent = await prisma.task.findFirst({
      where: { customerId, period, type: "CATEGORY_JOB" },
    });
    const children = await prisma.task.findMany({
      where: { parentTaskId: parent!.id },
      orderBy: { id: "asc" },
    });
    expect(children.length).toBeGreaterThan(0);

    // Giả lập bước 1 đã bắt đầu thực hiện (IN_PROGRESS, startedAt != null)
    await prisma.task.update({
      where: { id: children[0].id },
      data: {
        status: TaskStatus.IN_PROGRESS,
        startedAt: new Date(),
        executorId: newExecutorId,
      },
    });

    // Bây giờ đổi executor khách hàng trở lại oldExecutorId
    await propagateAssignment(
      { customerId },
      { executorId: newExecutorId },
      { executorId: oldExecutorId }
    );

    // Bước 1 (đã bắt đầu) PHẢI giữ nguyên newExecutorId
    const step1 = await prisma.task.findUnique({ where: { id: children[0].id } });
    expect(step1?.executorId).toBe(newExecutorId);

    // Bước 2 (chưa bắt đầu) PHẢI được đổi sang oldExecutorId
    const step2 = await prisma.task.findUnique({ where: { id: children[1].id } });
    expect(step2?.executorId).toBe(oldExecutorId);

    // Parent task được đổi sang oldExecutorId
    const parentUpdated = await prisma.task.findUnique({ where: { id: parent!.id } });
    expect(parentUpdated?.executorId).toBe(oldExecutorId);
  });

  it("4. Các công việc đã hoàn thành (DONE / SUBMITTED) tuyệt đối không bị thay đổi người thực hiện", async () => {
    const period = "2026-12";
    await generateJobForCustomer(
      customerServiceId,
      period,
      ceoActor,
      {
        managerId,
        assigneeId: specialistId,
        executorId: oldExecutorId,
      }
    );

    const parent = await prisma.task.findFirst({
      where: { customerId, period, type: "CATEGORY_JOB" },
    });
    const children = await prisma.task.findMany({
      where: { parentTaskId: parent!.id },
    });

    // Đánh dấu bước 1 là DONE
    await prisma.task.update({
      where: { id: children[0].id },
      data: {
        status: TaskStatus.DONE,
        completedAt: new Date(),
        executorId: oldExecutorId,
      },
    });

    // Đổi executor
    await propagateAssignment(
      { customerId },
      { executorId: oldExecutorId },
      { executorId: newExecutorId }
    );

    // Bước đã DONE vẫn giữ nguyên oldExecutorId
    const doneStep = await prisma.task.findUnique({ where: { id: children[0].id } });
    expect(doneStep?.executorId).toBe(oldExecutorId);

    // Bước chưa bắt đầu nhận newExecutorId
    const todoStep = await prisma.task.findUnique({ where: { id: children[1].id } });
    expect(todoStep?.executorId).toBe(newExecutorId);
  });
});
