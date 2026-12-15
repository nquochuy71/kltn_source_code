import { afterAll, beforeAll, describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { isTemplateApplicableForPeriod, generateTasksForCustomer, startTask, completeTask } from "../service";
import { prisma } from "@/lib/db";
import { TaskStatus } from "@prisma/client";
import type { Actor } from "@/lib/actor";

describe("SOP Frequency Logic & Standardized Services", () => {
  describe("isTemplateApplicableForPeriod - Phân biệt chu kỳ Tháng vs Quý", () => {
    it("Tần suất THEO_KY_KE_KHAI_KHACH_HANG với khách khai thuế theo QUÝ: 2 tháng đầu quý = false, tháng cuối quý = true", () => {
      // Quý 1: Tháng 1 & 2 -> false, Tháng 3 -> true
      expect(isTemplateApplicableForPeriod("THEO_KY_KE_KHAI_KHACH_HANG", 1, "QUY")).toBe(false);
      expect(isTemplateApplicableForPeriod("THEO_KY_KE_KHAI_KHACH_HANG", 2, "QUY")).toBe(false);
      expect(isTemplateApplicableForPeriod("THEO_KY_KE_KHAI_KHACH_HANG", 3, "QUY")).toBe(true);

      // Quý 3: Tháng 7 & 8 -> false, Tháng 9 -> true
      expect(isTemplateApplicableForPeriod("THEO_KY_KE_KHAI_KHACH_HANG", 7, "QUARTERLY")).toBe(false);
      expect(isTemplateApplicableForPeriod("THEO_KY_KE_KHAI_KHACH_HANG", 8, "QUARTERLY")).toBe(false);
      expect(isTemplateApplicableForPeriod("THEO_KY_KE_KHAI_KHACH_HANG", 9, "QUARTERLY")).toBe(true);

      // Quý 4: Tháng 10 & 11 -> false, Tháng 12 -> true
      expect(isTemplateApplicableForPeriod("THEO_KY_KE_KHAI_KHACH_HANG", 10, "QUY")).toBe(false);
      expect(isTemplateApplicableForPeriod("THEO_KY_KE_KHAI_KHACH_HANG", 11, "QUY")).toBe(false);
      expect(isTemplateApplicableForPeriod("THEO_KY_KE_KHAI_KHACH_HANG", 12, "QUY")).toBe(true);
    });

    it("Tần suất THEO_KY_KE_KHAI_KHACH_HANG với khách khai thuế theo THÁNG: Mọi tháng đều = true", () => {
      for (let m = 1; m <= 12; m++) {
        expect(isTemplateApplicableForPeriod("THEO_KY_KE_KHAI_KHACH_HANG", m, "THANG")).toBe(true);
        expect(isTemplateApplicableForPeriod("THEO_KY_KE_KHAI_KHACH_HANG", m, "MONTHLY")).toBe(true);
      }
    });

    it("Tần suất QUY cố định: Chỉ áp dụng vào tháng cuối quý (3, 6, 9, 12)", () => {
      expect(isTemplateApplicableForPeriod("QUY", 1)).toBe(false);
      expect(isTemplateApplicableForPeriod("QUY", 2)).toBe(false);
      expect(isTemplateApplicableForPeriod("QUY", 3)).toBe(true);
      expect(isTemplateApplicableForPeriod("QUARTERLY", 8)).toBe(false);
      expect(isTemplateApplicableForPeriod("QUARTERLY", 9)).toBe(true);
    });

    it("Tần suất THANG cố định: Áp dụng cho mọi tháng", () => {
      expect(isTemplateApplicableForPeriod("THANG", 1)).toBe(true);
      expect(isTemplateApplicableForPeriod("THANG", 8)).toBe(true);
      expect(isTemplateApplicableForPeriod("MONTHLY", 9)).toBe(true);
    });

    it("Tần suất NAM (Năm): Chỉ áp dụng vào tháng 12 (hoặc tháng chốt năm)", () => {
      expect(isTemplateApplicableForPeriod("NAM", 8)).toBe(false);
      expect(isTemplateApplicableForPeriod("YEARLY", 12)).toBe(true);
      expect(isTemplateApplicableForPeriod("NAM", 3, null, 3)).toBe(true); // yearlyMonth = 3
    });

    it("Tần suất VU_VIEC (Vụ việc): Chỉ áp dụng khi billingCycle là VU_VIEC hoặc ONE_OFF", () => {
      expect(isTemplateApplicableForPeriod("VU_VIEC", 9, null, null, "VU_VIEC")).toBe(true);
      expect(isTemplateApplicableForPeriod("VU_VIEC", 9, null, null, "ONE_OFF")).toBe(true);
      expect(isTemplateApplicableForPeriod("VU_VIEC", 9, null, null, "THANG")).toBe(false);
    });
  });

  describe("Cấu hình CSDL Chuẩn hóa Dịch vụ & TaskCategory trọng tâm", () => {
    it("Đã cấu hình đủ 3 TaskCategory trọng tâm", async () => {
      const expectedCodes = [
        "TAX_ACCOUNTING",
        "ACC_HKD",
        "ACC_BCTC_YEARLY",
      ];

      const categories = await prisma.taskCategory.findMany({
        where: { code: { in: expectedCodes } },
        select: { code: true, name: true },
      });

      const foundCodes = categories.map((c) => c.code);
      for (const code of expectedCodes) {
        expect(foundCodes).toContain(code);
      }
    });

    it("Các SKU dịch vụ kế toán thuế đều được gắn đúng taskCategoryId", async () => {
      const services = await prisma.serviceCatalog.findMany({
        where: {
          code: {
            in: [
              "KT-DINH-KY-THANG",
              "KT-DINH-KY-QUY",
              "KT-HKD-QUY",
              "KT-HKD-THANG",
              "KT-BCTC-QTN",
            ],
          },
        },
        include: { taskCategory: true },
      });

      expect(services.length).toBe(5);
      for (const s of services) {
        expect(s.taskCategoryId).not.toBeNull();
        expect(s.taskCategory).toBeDefined();
      }

      // Kiểm tra cụ thể từng mapping
      const findCatCode = (svcCode: string) => services.find((s) => s.code === svcCode)?.taskCategory?.code;
      expect(findCatCode("KT-DINH-KY-THANG")).toBe("TAX_ACCOUNTING");
      expect(findCatCode("KT-DINH-KY-QUY")).toBe("TAX_ACCOUNTING");
      expect(findCatCode("KT-HKD-QUY")).toBe("ACC_HKD");
      expect(findCatCode("KT-HKD-THANG")).toBe("ACC_HKD");
      expect(findCatCode("KT-BCTC-QTN")).toBe("ACC_BCTC_YEARLY");
    });

    it("Quy trình Kế toán thuế TAX_ACCOUNTING có Giai đoạn 3 với tần suất THEO_KY_KE_KHAI_KHACH_HANG", async () => {
      const cat = await prisma.taskCategory.findUnique({
        where: { code: "TAX_ACCOUNTING" },
        include: { stages: { orderBy: { order: "asc" } } },
      });

      expect(cat).toBeDefined();
      expect(cat!.stages.length).toBe(3);
      expect(cat!.stages[0].frequency).toBe("THANG");
      expect(cat!.stages[1].frequency).toBe("THANG");
      expect(cat!.stages[2].frequency).toBe("THEO_KY_KE_KHAI_KHACH_HANG");
    });
  });

  describe("Sinh công việc từ cấu hình SOP", () => {
    const managerId = "usr_acc_manager_1";
    const assigneeId = "usr_acc_senior_1a";
    const executorId = "usr_acc_staff_1a1";
    const manager: Actor = { userId: managerId, role: "MANAGER", roles: ["MANAGER"] };
    const executor: Actor = { userId: executorId, role: "ACCOUNTANT", roles: ["ACCOUNTANT"] };
    const customerIds: string[] = [];
    let enterpriseId: string;
    let householdId: string;

    async function createQuarterlyCustomer(code: string, customerType: "DOANH_NGHIEP" | "HO_KINH_DOANH") {
      const catalog = await prisma.serviceCatalog.findUniqueOrThrow({ where: { code } });
      const customer = await prisma.customer.create({ data: {
        name: `Kiểm thử SOP ${code}`, customerType, serviceStatus: "ACTIVE", taxPeriod: "QUY",
        managerId, assigneeId, executorId,
        recurringServices: { create: {
          serviceCatalogId: catalog.id, billingCycle: "QUY", workFrequency: "THANG",
          status: "ACTIVE", active: true, managerId, assigneeId, executorId,
        } },
        contracts: { create: {
          status: "ACTIVE", effectiveAt: new Date("2026-01-01"), expireAt: new Date("2099-12-31"),
          items: { create: { order: 1, name: catalog.name, unit: "Quý", serviceCatalogId: catalog.id } },
        } },
      } });
      customerIds.push(customer.id);
      return customer.id;
    }

    beforeAll(async () => {
      enterpriseId = await createQuarterlyCustomer("KT-DINH-KY-QUY", "DOANH_NGHIEP");
      householdId = await createQuarterlyCustomer("KT-HKD-QUY", "HO_KINH_DOANH");
      await generateTasksForCustomer(manager, enterpriseId, "2026-11");
      await generateTasksForCustomer(manager, enterpriseId, "2026-12");
      await generateTasksForCustomer(manager, householdId, "2026-12");
    });

    afterAll(async () => {
      const tasks = await prisma.task.findMany({
        where: { customerId: { in: customerIds } },
        select: { id: true },
      });
      const ids = tasks.map(({ id }) => id);
      await prisma.notification.deleteMany({ where: { entityId: { in: ids } } });
      await prisma.auditLog.deleteMany({ where: { entityId: { in: [...ids, ...customerIds] } } });
      await prisma.task.deleteMany({ where: { id: { in: ids } } });
      await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
    });

    it("Sinh giai đoạn 1 và 2 cho khách khai QUÝ vào tháng thứ hai", async () => {
      const tasks = await prisma.task.findMany({
        where: { customerId: enterpriseId, period: "2026-11", parentTaskId: { not: null } },
        select: { phase: true },
      });
      expect(new Set(tasks.map((task) => task.phase))).toEqual(new Set([1, 2]));
    });

    it("Sinh cả ba giai đoạn cho khách khai QUÝ vào tháng cuối quý", async () => {
      const tasks = await prisma.task.findMany({
        where: { customerId: enterpriseId, period: "2026-12", parentTaskId: { not: null } },
        select: { phase: true },
      });
      expect(new Set(tasks.map((task) => task.phase))).toEqual(new Set([1, 2, 3]));
    });

    it("Sinh đủ tám đầu việc SOP cho hộ kinh doanh vào tháng cuối quý", async () => {
      const tasks = await prisma.task.findMany({
        where: { customerId: householdId, period: "2026-12", parentTaskId: { not: null } },
        select: { templateCode: true },
      });
      expect(tasks).toHaveLength(8);
      expect(tasks.map((task) => task.templateCode)).toEqual(expect.arrayContaining(["HKD-01", "HKD-03", "HKD-07"]));
    });

    it("Hoàn thành AC-07 sau khi hoàn thành Gate AC-01", async () => {
      const where = { customerId: enterpriseId, period: "2026-11" };
      expect(await prisma.taskChecklistItem.count({ where: { task: where } })).toBe(0);
      for (const templateCode of ["AC-01", "AC-07"]) {
        const task = await prisma.task.findFirstOrThrow({ where: { ...where, templateCode } });
        await startTask(executor, task.id);
        await completeTask(executor, task.id);
        const completed = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
        expect(completed.status).toBe(TaskStatus.DONE);
      }
    });
  });
});
