import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { prisma } from "@/lib/db";
import { CustomerType, ServiceStatus, TaskStatus } from "@prisma/client";
import { assertTaskAccess, getMyWorkData } from "../service";
import { canManageCustomerRecord, isTaskWorker } from "@/lib/rbac";
import { taskScopeWhere } from "@/lib/scope";
import type { Actor } from "@/lib/actor";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/audit", () => ({
  audit: vi.fn(),
}));
vi.mock("@/lib/push", () => ({
  notify: vi.fn(),
}));

describe("Hierarchy Access Matrix Tests (CEO, Manager, Specialist, Executor)", () => {
  // Test Actor IDs
  const ceoId = "usr_test_h_ceo";
  const mgr1Id = "usr_test_h_mgr1";
  const mgr2Id = "usr_test_h_mgr2";
  const senior1aId = "usr_test_h_sr1a";
  const senior1bId = "usr_test_h_sr1b";
  const staff1a1Id = "usr_test_h_st1a1";
  const staff1a2Id = "usr_test_h_st1a2";

  let ceoActor: Actor;
  let mgr1Actor: Actor;
  let mgr2Actor: Actor;
  let senior1aActor: Actor;
  let senior1bActor: Actor;
  let staff1a1Actor: Actor;
  let staff1a2Actor: Actor;

  let cust1Id: string;
  let cust2Id: string;
  let parentTask1Id: string;
  let step1a1TaskId: string;
  let step1a2TaskId: string;

  beforeAll(async () => {
    // 1. Tạo cây phân cấp người dùng
    // CEO
    await prisma.user.create({
      data: { id: ceoId, email: "ceo_h@test.com", name: "CEO H", passwordHash: "dummy", role: "CEO" },
    });
    ceoActor = { userId: ceoId, role: "CEO", roles: ["CEO"] };

    // 2 Managers (dưới CEO)
    await prisma.user.create({
      data: { id: mgr1Id, email: "mgr1_h@test.com", name: "Manager 1 H", passwordHash: "dummy", role: "MANAGER", supervisorId: ceoId },
    });
    mgr1Actor = { userId: mgr1Id, role: "MANAGER", roles: ["MANAGER"] };

    await prisma.user.create({
      data: { id: mgr2Id, email: "mgr2_h@test.com", name: "Manager 2 H", passwordHash: "dummy", role: "MANAGER", supervisorId: ceoId },
    });
    mgr2Actor = { userId: mgr2Id, role: "MANAGER", roles: ["MANAGER"] };

    // 2 Chuyên viên (dưới Manager 1)
    await prisma.user.create({
      data: { id: senior1aId, email: "sr1a_h@test.com", name: "Senior 1A H", passwordHash: "dummy", role: "ACCOUNTANT", supervisorId: mgr1Id },
    });
    senior1aActor = { userId: senior1aId, role: "ACCOUNTANT", roles: ["ACCOUNTANT"] };

    await prisma.user.create({
      data: { id: senior1bId, email: "sr1b_h@test.com", name: "Senior 1B H", passwordHash: "dummy", role: "ACCOUNTANT", supervisorId: mgr1Id },
    });
    senior1bActor = { userId: senior1bId, role: "ACCOUNTANT", roles: ["ACCOUNTANT"] };

    // 2 Kế toán viên thực hiện (dưới Senior 1A)
    await prisma.user.create({
      data: { id: staff1a1Id, email: "st1a1_h@test.com", name: "Staff 1A1 H", passwordHash: "dummy", role: "ACCOUNTANT", supervisorId: senior1aId },
    });
    staff1a1Actor = { userId: staff1a1Id, role: "ACCOUNTANT", roles: ["ACCOUNTANT"] };

    await prisma.user.create({
      data: { id: staff1a2Id, email: "st1a2_h@test.com", name: "Staff 1A2 H", passwordHash: "dummy", role: "ACCOUNTANT", supervisorId: senior1aId },
    });
    staff1a2Actor = { userId: staff1a2Id, role: "ACCOUNTANT", roles: ["ACCOUNTANT"] };

    // 2. Tạo Category
    const category = await prisma.taskCategory.create({
      data: { code: "CAT_H_TEST", name: "Category H Test", active: true },
    });

    // 3. Tạo Khách hàng 1 (thuộc Nhóm 1: Manager 1, Senior 1A phụ trách, Staff 1A1 thực hiện)
    const cust1 = await prisma.customer.create({
      data: {
        fileCode: "KH_H_01",
        name: "Khách hàng Test H 01",
        customerType: CustomerType.DOANH_NGHIEP,
        serviceStatus: ServiceStatus.ACTIVE,
        serviceYear: 2026,
        managerId: mgr1Id,
        assigneeId: senior1aId,
        executorId: staff1a1Id,
      },
    });
    cust1Id = cust1.id;

    // Tạo Khách hàng 2 (thuộc Nhóm 2: Manager 2 quản lý)
    const cust2 = await prisma.customer.create({
      data: {
        fileCode: "KH_H_02",
        name: "Khách hàng Test H 02",
        customerType: CustomerType.DOANH_NGHIEP,
        serviceStatus: ServiceStatus.ACTIVE,
        serviceYear: 2026,
        managerId: mgr2Id,
      },
    });
    cust2Id = cust2.id;

    // 4. Tạo Job cha cho Khách 1
    const pTask1 = await prisma.task.create({
      data: {
        title: "Kỳ kế toán 2026-03 KH01",
        type: "CATEGORY_JOB",
        period: "2026-03",
        status: TaskStatus.IN_PROGRESS,
        customerId: cust1Id,
        categoryId: category.id,
        managerId: mgr1Id,
        assigneeId: senior1aId,
      },
    });
    parentTask1Id = pTask1.id;

    // Tạo Bước 1 giao cho Staff 1A1 thực hiện
    const s1 = await prisma.task.create({
      data: {
        title: "Bước 1: Nhập chứng từ (Staff 1A1)",
        type: "STEP",
        period: "2026-03",
        status: TaskStatus.IN_PROGRESS,
        parentTaskId: parentTask1Id,
        customerId: cust1Id,
        categoryId: category.id,
        managerId: mgr1Id,
        assigneeId: senior1aId,
        executorId: staff1a1Id,
      },
    });
    step1a1TaskId = s1.id;

    // Tạo Bước 2 giao cho Staff 1A2 thực hiện
    const s2 = await prisma.task.create({
      data: {
        title: "Bước 2: Rà soát sổ cái (Staff 1A2)",
        type: "STEP",
        period: "2026-03",
        status: TaskStatus.TODO,
        parentTaskId: parentTask1Id,
        customerId: cust1Id,
        categoryId: category.id,
        managerId: mgr1Id,
        assigneeId: senior1aId,
        executorId: staff1a2Id,
      },
    });
    step1a2TaskId = s2.id;
  });

  afterAll(async () => {
    // Dọn dẹp dữ liệu test
    await prisma.task.deleteMany({ where: { customerId: { in: [cust1Id, cust2Id] } } });
    await prisma.customer.deleteMany({ where: { id: { in: [cust1Id, cust2Id] } } });
    await prisma.taskCategory.deleteMany({ where: { code: "CAT_H_TEST" } });
    await prisma.user.deleteMany({
      where: { id: { in: [ceoId, mgr1Id, mgr2Id, senior1aId, senior1bId, staff1a1Id, staff1a2Id] } },
    });
  });

  describe("1. CRM Customer Permissions Matrix", () => {
    it("CEO can manage any customer record", async () => {
      const cust1 = { managerId: mgr1Id, assigneeId: senior1aId, executorId: staff1a1Id };
      const cust2 = { managerId: mgr2Id, assigneeId: null, executorId: null };

      expect(await canManageCustomerRecord(ceoActor, cust1)).toBe(true);
      expect(await canManageCustomerRecord(ceoActor, cust2)).toBe(true);
    });

    it("Manager can manage customer if managerId or assigneeId is self or subordinate; blocked on other team", async () => {
      const custTeam1 = { managerId: mgr1Id, assigneeId: senior1aId, executorId: staff1a1Id };
      const custTeam2 = { managerId: mgr2Id, assigneeId: null, executorId: null };

      // Manager 1 quản lý team 1 -> Có quyền
      expect(await canManageCustomerRecord(mgr1Actor, custTeam1)).toBe(true);
      // Manager 1 KHÔNG quản lý team 2 -> Không có quyền
      expect(await canManageCustomerRecord(mgr1Actor, custTeam2)).toBe(false);

      // Manager 2 có quyền với team 2 nhưng không có quyền với team 1
      expect(await canManageCustomerRecord(mgr2Actor, custTeam2)).toBe(true);
      expect(await canManageCustomerRecord(mgr2Actor, custTeam1)).toBe(false);
    });

    it("Specialist (Phụ trách) can manage customer in charge; blocked on other specialist's customer", async () => {
      const custSenior1a = { managerId: mgr1Id, assigneeId: senior1aId, executorId: staff1a1Id };
      const custSenior1b = { managerId: mgr1Id, assigneeId: senior1bId, executorId: null };

      // Senior 1A phụ trách custSenior1a -> Có quyền
      expect(await canManageCustomerRecord(senior1aActor, custSenior1a)).toBe(true);
      // Senior 1A KHÔNG phụ trách custSenior1b -> Không có quyền
      expect(await canManageCustomerRecord(senior1aActor, custSenior1b)).toBe(false);
    });

    it("Executor (Người thực hiện) CANNOT update customer record even if assigned as executor", async () => {
      const custTeam1 = { managerId: mgr1Id, assigneeId: senior1aId, executorId: staff1a1Id };

      // Staff 1A1 là executor của khách nhưng KHÔNG PHẢI phụ trách/quản lý -> Không được cập nhật hồ sơ KH!
      expect(await canManageCustomerRecord(staff1a1Actor, custTeam1)).toBe(false);
    });
  });

  describe("2. Task Operations Permission Matrix (assertTaskAccess)", () => {
    it("CEO has full read and write access to all tasks firm-wide", () => {
      const stepTask = {
        id: step1a1TaskId,
        assigneeId: senior1aId,
        executorId: staff1a1Id,
        managerId: mgr1Id,
      };

      expect(() => assertTaskAccess(ceoActor, stepTask, "read")).not.toThrow();
      expect(() => assertTaskAccess(ceoActor, stepTask, "write")).not.toThrow();
    });

    it("Manager has full read and write access to tasks within team; blocked on other team's tasks", () => {
      const taskTeam1 = {
        id: step1a1TaskId,
        assigneeId: senior1aId,
        executorId: staff1a1Id,
        managerId: mgr1Id,
      };
      const taskTeam2 = {
        id: "task_t2",
        assigneeId: "sr2a",
        executorId: "st2a",
        managerId: mgr2Id,
      };

      // Manager 1 với task của Team 1
      expect(() => assertTaskAccess(mgr1Actor, taskTeam1, "read", [senior1aId, staff1a1Id])).not.toThrow();
      expect(() => assertTaskAccess(mgr1Actor, taskTeam1, "write", [senior1aId, staff1a1Id])).not.toThrow();

      // Manager 1 với task của Team 2 -> Bị Forbidden
      expect(() => assertTaskAccess(mgr1Actor, taskTeam2, "read", [senior1aId, staff1a1Id])).toThrow(/ngoài phạm vi quản lý/);
      expect(() => assertTaskAccess(mgr1Actor, taskTeam2, "write", [senior1aId, staff1a1Id])).toThrow(/ngoài phạm vi quản lý/);
    });

    it("When task manager is updated from Manager 2 to Manager 1: Manager 2 is strictly blocked, Manager 1 has full access", () => {
      // Task ban đầu của Manager 2, được chuyển sang Manager 1
      const task = {
        id: "task_reassigned_1",
        managerId: mgr1Id,
        assigneeId: null,
        executorId: null,
        customer: {
          managerId: mgr2Id,
          assigneeId: null,
        },
      };

      // 1. Manager 2 bị chặn hoàn toàn vì công việc đã thuộc Manager 1
      expect(() => assertTaskAccess(mgr2Actor, task, "write", [])).toThrow(/Quản lý khác phụ trách/);
      expect(() => assertTaskAccess(mgr2Actor, task, "read", [])).toThrow(/Quản lý khác phụ trách/);
      expect(isTaskWorker(mgr2Actor, task, [])).toBe(false);

      // 2. Manager 1 có toàn quyền thao tác và xem công việc
      expect(() => assertTaskAccess(mgr1Actor, task, "write", [senior1aId])).not.toThrow();
      expect(() => assertTaskAccess(mgr1Actor, task, "read", [senior1aId])).not.toThrow();
      expect(isTaskWorker(mgr1Actor, task, [senior1aId])).toBe(true);
    });

    it("When task is reassigned to Senior 1B: Senior 1A is blocked even if customer.assigneeId is Senior 1A", () => {
      const task = {
        id: "task_reassigned_sr",
        managerId: mgr2Id,
        assigneeId: senior1bId, // Chuyển sang Senior 1B
        executorId: null,
        customer: {
          managerId: mgr1Id,
          assigneeId: senior1aId, // Master data customer vẫn trỏ Senior 1A
        },
      };

      // Senior 1A bị chặn hoàn toàn vì task kỳ này đã gán tường minh cho Chuyên viên khác
      expect(() => assertTaskAccess(senior1aActor, task, "read", [staff1a1Id])).toThrow(/được giao cho mình/);
      expect(() => assertTaskAccess(senior1aActor, task, "write", [staff1a1Id])).toThrow(/được giao cho mình/);

      // Manager 1 cũng bị chặn vì việc đã thuộc nhóm quản lý khác
      expect(() => assertTaskAccess(mgr1Actor, task, "read", [senior1aId, staff1a1Id])).toThrow(/ngoài phạm vi quản lý/);
    });

    it("Specialist (Phụ trách) has full read and write access to ALL subtasks of customer in charge", () => {
      // Bước 1 giao cho Staff 1A1
      const step1 = {
        id: step1a1TaskId,
        assigneeId: senior1aId,
        executorId: staff1a1Id,
        managerId: mgr1Id,
      };
      // Bước 2 giao cho Staff 1A2
      const step2 = {
        id: step1a2TaskId,
        assigneeId: senior1aId,
        executorId: staff1a2Id,
        managerId: mgr1Id,
      };

      // Senior 1A là người phụ trách -> Toàn quyền giám sát & can thiệp cả Bước 1 và Bước 2
      expect(() => assertTaskAccess(senior1aActor, step1, "read", [staff1a1Id, staff1a2Id])).not.toThrow();
      expect(() => assertTaskAccess(senior1aActor, step1, "write", [staff1a1Id, staff1a2Id])).not.toThrow();
      expect(() => assertTaskAccess(senior1aActor, step2, "read", [staff1a1Id, staff1a2Id])).not.toThrow();
      expect(() => assertTaskAccess(senior1aActor, step2, "write", [staff1a1Id, staff1a2Id])).not.toThrow();
    });

    it("Executor (Người thực hiện) can ONLY access and operate assigned tasks; forbidden on peer tasks", () => {
      // Bước 1 giao cho Staff 1A1
      const step1 = {
        id: step1a1TaskId,
        assigneeId: senior1aId,
        executorId: staff1a1Id,
        managerId: mgr1Id,
      };
      // Bước 2 giao cho Staff 1A2
      const step2 = {
        id: step1a2TaskId,
        assigneeId: senior1aId,
        executorId: staff1a2Id,
        managerId: mgr1Id,
      };

      // Staff 1A1 được giao Bước 1 -> Có quyền xem và thao tác trên Bước 1
      expect(() => assertTaskAccess(staff1a1Actor, step1, "read", [])).not.toThrow();
      expect(() => assertTaskAccess(staff1a1Actor, step1, "write", [])).not.toThrow();

      // Staff 1A1 KHÔNG được giao Bước 2 (giao cho Staff 1A2) -> Bị cấm xem và thao tác trên Bước 2!
      expect(() => assertTaskAccess(staff1a1Actor, step2, "read", [])).toThrow(/được giao cho mình/);
      expect(() => assertTaskAccess(staff1a1Actor, step2, "write", [])).toThrow(/được giao cho mình/);
    });
  });

  describe("3. WorkBoard Scope Visibility (getMyWorkData)", () => {
    it("Specialist in charge does NOT see subordinates' in-progress/todo tasks in 'Việc của tôi' (anti-clutter & SoD)", async () => {
      const workData = await getMyWorkData(senior1aActor, "2026-03");
      const taskIds = workData.tasks.map((t) => t.id);

      // KLTN-TASK-004: Senior 1A không bị kéo các bước con của cấp dưới vào 'Việc của tôi' gây trùng lặp và bấm hộ
      expect(taskIds).not.toContain(step1a1TaskId);
      expect(taskIds).not.toContain(step1a2TaskId);
    });

    it("Executor ONLY sees subtasks assigned to them as executor; peer subtasks are hidden", async () => {
      const workData1A1 = await getMyWorkData(staff1a1Actor, "2026-03");
      const taskIds1A1 = workData1A1.tasks.map((t) => t.id);

      // Staff 1A1 chỉ thấy Bước 1 (giao cho 1A1)
      expect(taskIds1A1).toContain(step1a1TaskId);
      // Staff 1A1 TUYỆT ĐỐI KHÔNG thấy Bước 2 (giao cho 1A2)
      expect(taskIds1A1).not.toContain(step1a2TaskId);

      const workData1A2 = await getMyWorkData(staff1a2Actor, "2026-03");
      const taskIds1A2 = workData1A2.tasks.map((t) => t.id);

      // Ngược lại, Staff 1A2 chỉ thấy Bước 2, không thấy Bước 1
      expect(taskIds1A2).toContain(step1a2TaskId);
      expect(taskIds1A2).not.toContain(step1a1TaskId);
    });

    it("Managers do NOT see subtasks of subordinates in 'Việc của tôi' (/work), avoiding clutter", async () => {
      const workDataMgr1 = await getMyWorkData(mgr1Actor, "2026-03");
      const taskIdsMgr1 = workDataMgr1.tasks.map((t) => t.id);

      // Manager 1 là Quản lý của parentTask1 nhưng KHÔNG phải executor hay assignee của các bước con
      // -> KHÔNG thấy các bước con này trong "Việc của tôi" (/work) để tránh ngập rác
      expect(taskIdsMgr1).not.toContain(step1a1TaskId);
      expect(taskIdsMgr1).not.toContain(step1a2TaskId);

      // Manager 2 không quản lý parentTask1 -> Hoàn toàn không thấy các bước con này
      const workDataMgr2 = await getMyWorkData(mgr2Actor, "2026-03");
      const taskIdsMgr2 = workDataMgr2.tasks.map((t) => t.id);
      expect(taskIdsMgr2).not.toContain(step1a1TaskId);
      expect(taskIdsMgr2).not.toContain(step1a2TaskId);

      // Khi giao một bước trực tiếp cho Manager 1 xử lý (executorId) -> Manager 1 thấy bước đó trong "Việc của tôi"
      const stepMgr1 = await prisma.task.create({
        data: {
          title: "Bước do Manager 1 trực tiếp xử lý",
          type: "STEP",
          period: "2026-03",
          status: TaskStatus.TODO,
          parentTaskId: parentTask1Id,
          customerId: cust1Id,
          executorId: mgr1Id,
        },
      });
      const workDataMgr1After = await getMyWorkData(mgr1Actor, "2026-03");
      const taskIdsMgr1After = workDataMgr1After.tasks.map((t) => t.id);
      expect(taskIdsMgr1After).toContain(stepMgr1.id);
      expect(taskIdsMgr1After).not.toContain(step1a1TaskId);
      expect(taskIdsMgr1After).not.toContain(step1a2TaskId);
      await prisma.task.delete({ where: { id: stepMgr1.id } });

      // CEO trong "Việc của tôi" (/work): Chỉ thấy việc mà CEO trực tiếp tham gia / phụ trách / quản lý
      // KHÔNG bị dồn toàn bộ công việc công ty vào không gian cá nhân (Bảng công việc /tasks mới thấy toàn diện)
      const workDataCeo = await getMyWorkData(ceoActor, "2026-03");
      const taskIdsCeo = workDataCeo.tasks.map((t) => t.id);
      expect(taskIdsCeo).not.toContain(step1a1TaskId);
      expect(taskIdsCeo).not.toContain(step1a2TaskId);

      // Khi giao một bước trực tiếp cho CEO xử lý -> CEO thấy bước đó trong "Việc của tôi"
      const stepCeo = await prisma.task.create({
        data: {
          title: "Bước do CEO trực tiếp xử lý",
          type: "STEP",
          period: "2026-03",
          status: TaskStatus.TODO,
          parentTaskId: parentTask1Id,
          customerId: cust1Id,
          executorId: ceoId,
        },
      });
      const workDataCeoAfter = await getMyWorkData(ceoActor, "2026-03");
      const taskIdsCeoAfter = workDataCeoAfter.tasks.map((t) => t.id);
      expect(taskIdsCeoAfter).toContain(stepCeo.id);
      expect(taskIdsCeoAfter).not.toContain(step1a1TaskId);
      expect(taskIdsCeoAfter).not.toContain(step1a2TaskId);

      // Dọn dẹp bước của CEO
      await prisma.task.delete({ where: { id: stepCeo.id } });
    });

    it("When reassigning parent job to new Manager & Assignee: old team loses access in 'Việc của tôi', new team sees it", async () => {
      // Chuyển việc parentTask1 từ (Mgr1, Senior1A, Staff1A1/1A2) sang (Mgr2, Senior1B)
      // Giả lập cascade DB như trong updateTask / updateTaskDetail
      await prisma.task.update({
        where: { id: parentTask1Id },
        data: { managerId: mgr2Id, assigneeId: senior1bId, executorId: null },
      });
      try {
        await prisma.task.updateMany({
          where: { parentTaskId: parentTask1Id, deletedAt: null },
          data: { managerId: mgr2Id, assigneeId: senior1bId, executorId: null, status: TaskStatus.TODO },
        });

        // 1. Kiểm tra Manager 1 và Senior 1A (nhóm cũ) -> KHÔNG còn thấy việc trong "Việc của tôi"
        const workDataMgr1 = await getMyWorkData(mgr1Actor, "2026-03");
        const taskIdsMgr1 = workDataMgr1.tasks.map((t) => t.id);
        expect(taskIdsMgr1).not.toContain(step1a1TaskId);
        expect(taskIdsMgr1).not.toContain(step1a2TaskId);

        const workDataSenior1A = await getMyWorkData(senior1aActor, "2026-03");
        const taskIdsSenior1A = workDataSenior1A.tasks.map((t) => t.id);
        expect(taskIdsSenior1A).not.toContain(step1a1TaskId);
        expect(taskIdsSenior1A).not.toContain(step1a2TaskId);

        // 2. Kiểm tra Staff 1A1 (nhân viên thực hiện cũ đã bị reset executorId = null) -> Không còn thấy việc
        const workDataStaff1A1 = await getMyWorkData(staff1a1Actor, "2026-03");
        const taskIdsStaff1A1 = workDataStaff1A1.tasks.map((t) => t.id);
        expect(taskIdsStaff1A1).not.toContain(step1a1TaskId);

        // 3. Kiểm tra Manager 2 và Senior 1B (nhóm mới)
        // Manager 2 là quản lý nên KHÔNG thấy bước con trong "Việc của tôi" (/work)
        const workDataMgr2 = await getMyWorkData(mgr2Actor, "2026-03");
        const taskIdsMgr2 = workDataMgr2.tasks.map((t) => t.id);
        expect(taskIdsMgr2).not.toContain(step1a1TaskId);
        expect(taskIdsMgr2).not.toContain(step1a2TaskId);

        // Senior 1B là người phụ trách trực tiếp các bước con chưa giao ai (assigneeId & executorId = null) -> THẤY công việc
        const workDataSenior1B = await getMyWorkData(senior1bActor, "2026-03");
        const taskIdsSenior1B = workDataSenior1B.tasks.map((t) => t.id);
        expect(taskIdsSenior1B).toContain(step1a1TaskId);
        expect(taskIdsSenior1B).toContain(step1a2TaskId);
      } finally {
        // Khôi phục lại trạng thái ban đầu cho các test khác
        await prisma.task.update({ where: { id: parentTask1Id }, data: { managerId: mgr1Id, assigneeId: senior1aId } });
        await prisma.task.update({ where: { id: step1a1TaskId }, data: { managerId: mgr1Id, assigneeId: senior1aId, executorId: staff1a1Id, status: TaskStatus.IN_PROGRESS } });
        await prisma.task.update({ where: { id: step1a2TaskId }, data: { managerId: mgr1Id, assigneeId: senior1aId, executorId: staff1a2Id, status: TaskStatus.TODO } });
      }
    });

    it("Reviewer khác cấp duyệt chính không nhận việc vào hàng chờ cá nhân", async () => {
      // Gán Mgr2 làm reviewer cho step1a1 (đang ở trạng thái IN_PROGRESS)
      await prisma.task.update({
        where: { id: step1a1TaskId },
        data: { managerId: mgr2Id },
      });

      // Mgr2 KHÔNG phải là managerId hay executorId của step1a1
      // Vì step1a1 đang IN_PROGRESS (không phải REVIEW), Mgr2 TUYỆT ĐỐI không thấy trong "Việc của tôi"
      const workDataMgr2 = await getMyWorkData(mgr2Actor, "2026-03");
      const taskIdsMgr2 = workDataMgr2.tasks.map((t) => t.id);
      expect(taskIdsMgr2).not.toContain(step1a1TaskId);

      // Khi chuyển REVIEW, người phụ trách vẫn là cấp duyệt chính; Mgr2 không nhận hàng chờ.
      await prisma.task.update({
        where: { id: step1a1TaskId },
        data: { status: TaskStatus.REVIEW },
      });
      const workDataMgr2Review = await getMyWorkData(mgr2Actor, "2026-03");
      const taskIdsMgr2Review = workDataMgr2Review.tasks.map((t) => t.id);
      expect(taskIdsMgr2Review).not.toContain(step1a1TaskId);

      // Khôi phục lại trạng thái cũ
      await prisma.task.update({
        where: { id: step1a1TaskId },
        data: { status: TaskStatus.IN_PROGRESS },
      });
    });
  });

  describe("4. Task Board / Kanban Scope Visibility (/tasks & taskScopeWhere)", () => {
    it("Specialist (Phụ trách) and Staff (Người thực hiện) have valid scopeWhere for /tasks board", () => {
      const specialistScope = taskScopeWhere([senior1aId, staff1a1Id, staff1a2Id], true);
      expect(specialistScope).toHaveProperty("OR");

      const staffScope = taskScopeWhere([staff1a1Id], true);
      expect(staffScope).toHaveProperty("OR");

      // CEO scope không bị giới hạn
      const ceoScope = taskScopeWhere(null, true);
      expect(ceoScope).toEqual({});
    });

    it("After reassigning parent task: old team parent job is excluded from old team scope via DB query", async () => {
      // Giả lập kịch bản: Job cha đổi sang mgr2 + senior1b, cascade đã chạy (managerId, assigneeId, executorId=null)
      // Cập nhật trực tiếp DB để giả lập cascade
      await prisma.task.update({ where: { id: parentTask1Id }, data: { managerId: mgr2Id, assigneeId: senior1bId } });
      await prisma.task.updateMany({
        where: { parentTaskId: parentTask1Id, deletedAt: null },
        data: { managerId: mgr2Id, assigneeId: senior1bId, executorId: null },
      });

      // Manager 1 (scopeIds = [mgr1, senior1a, staff1a1, staff1a2])
      const mgr1Jobs = await prisma.task.findMany({
        where: {
          id: parentTask1Id,
          deletedAt: null,
          ...taskScopeWhere([mgr1Id, senior1aId, staff1a1Id, staff1a2Id], true),
        },
      });
      expect(mgr1Jobs).toHaveLength(0); // Manager 1 KHÔNG thấy job này nữa

      // Manager 2 (scopeIds = [mgr2, senior1b])
      const mgr2Jobs = await prisma.task.findMany({
        where: {
          id: parentTask1Id,
          deletedAt: null,
          ...taskScopeWhere([mgr2Id, senior1bId], true),
        },
      });
      expect(mgr2Jobs).toHaveLength(1); // Manager 2 thấy job này

      // Khôi phục lại trạng thái ban đầu cho các test khác
      await prisma.task.update({ where: { id: parentTask1Id }, data: { managerId: mgr1Id, assigneeId: senior1aId } });
      await prisma.task.update({ where: { id: step1a1TaskId }, data: { managerId: mgr1Id, assigneeId: senior1aId, executorId: staff1a1Id } });
      await prisma.task.update({ where: { id: step1a2TaskId }, data: { managerId: mgr1Id, assigneeId: senior1aId, executorId: staff1a2Id } });
    });
  });
});
