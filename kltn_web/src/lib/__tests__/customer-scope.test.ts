import { describe, it, expect } from "vitest";
import {
  canViewAllCustomers,
  getSubordinateUserIds,
  willCauseSupervisorCycle,
  getCustomerScopeWhere,
  getUserEffectivePermissions,
  invalidateRbacCache,
} from "../rbac";
import { prisma } from "../db";

describe("KLTN-CRM-005 Customer Scope & Hierarchy Tests", () => {
  describe("canViewAllCustomers", () => {
    it("should return true for CEO role", async () => {
      const isAllowed = await canViewAllCustomers("usr_ceo_admin", "CEO");
      expect(isAllowed).toBe(true);
    });

    it("should scope the seeded accounting manager to assigned customers", async () => {
      const isAllowed = await canViewAllCustomers("usr_acc_manager_1", "MANAGER");
      expect(isAllowed).toBe(false);
    });

    it("should allow SALES to view all customers", async () => {
      expect(await canViewAllCustomers("usr_sales_staff", "SALES")).toBe(true);
    });

    it("should allow the seeded finance employee to read across CRM while restricting ACCOUNTANT and HR", async () => {
      expect(await canViewAllCustomers("usr_acc_staff_1a1", "ACCOUNTANT")).toBe(false);
      expect(await canViewAllCustomers("usr_finance_staff", "FINANCE")).toBe(true);
      expect(await canViewAllCustomers("usr_hr_manager", "HR")).toBe(false);
    });

    it("grants sales supervision without inheriting accounting manager permissions", async () => {
      const user = await prisma.user.findUniqueOrThrow({ where: { id: "usr_sales_manager" } });
      expect(user.role).toBe("SALES");
      const permissions = await getUserEffectivePermissions(user.id, user.role);
      expect(permissions).toEqual(expect.arrayContaining(["sales.assign", "sales.convert", "hr.leave.approve"]));
      expect(permissions).not.toContain("tasks.view");
      expect(permissions).not.toContain("finance.payment");
    });

    it("should return true for any user with explicit crm.view_all permission", async () => {
      // Giả lập cấp quyền crm.view_all tạm thời cho một user qua CustomRole
      const tempUser = await prisma.user.create({
        data: {
          email: `test_perm_${Date.now()}@kltn.com`,
          name: "Test Perm User",
          passwordHash: "dummy",
          role: "FINANCE",
        },
      });

      const tempRole = await prisma.customRole.create({
        data: {
          code: `ROLE_AUDITOR_${Date.now()}`,
          name: "Auditor",
          permissions: {
            create: [{ permission: "crm.view_all" }],
          },
        },
      });

      await prisma.userRole.create({
        data: {
          userId: tempUser.id,
          roleCode: tempRole.code,
        },
      });

      invalidateRbacCache();

      try {
        const hasViewAll = await canViewAllCustomers(tempUser.id, "FINANCE");
        expect(hasViewAll).toBe(true);
      } finally {
        await prisma.userRole.deleteMany({ where: { userId: tempUser.id } });
        await prisma.rolePermission.deleteMany({ where: { roleCode: tempRole.code } });
        await prisma.customRole.delete({ where: { code: tempRole.code } });
        await prisma.user.delete({ where: { id: tempUser.id } });
        invalidateRbacCache();
      }
    });
  });

  describe("getSubordinateUserIds & Hierarchy Traversal", () => {
    it("should return empty array for a leaf employee (no reports)", async () => {
      const subs = await getSubordinateUserIds("usr_acc_staff_1a1");
      expect(subs).toEqual([]);
    });

    it("should return direct subordinates for Senior 1A", async () => {
      const subs = await getSubordinateUserIds("usr_acc_senior_1a");
      expect(subs).toContain("usr_acc_staff_1a1");
      expect(subs).toContain("usr_acc_staff_1a2");
      expect(subs.length).toBe(2);
    });

    it("should recursively return all direct and indirect subordinates for Accounting Manager 1", async () => {
      const subs = await getSubordinateUserIds("usr_acc_manager_1");
      // Seniors:
      expect(subs).toContain("usr_acc_senior_1a");
      // Staffs:
      expect(subs).toContain("usr_acc_staff_1a1");
      expect(subs).toContain("usr_acc_staff_1a2");
      expect(subs.length).toBe(3);
    });

    it("should return entire organization subordinates for CEO", async () => {
      const subs = await getSubordinateUserIds("usr_ceo_admin");
      expect(subs.length).toBe(9);
      expect(subs).toContain("usr_acc_manager_1");
      expect(subs).toContain("usr_acc_senior_1a");
      expect(subs).toContain("usr_acc_staff_1a1");
      expect(subs).toContain("usr_acc_staff_1a2");
      expect(subs).toContain("usr_sales_manager");
      expect(subs).toContain("usr_sales_staff");
      expect(subs).toContain("usr_sales_staff_2");
      expect(subs).toContain("usr_finance_staff");
      expect(subs).toContain("usr_hr_manager");
    });
  });

  describe("willCauseSupervisorCycle (Cycle Prevention)", () => {
    it("should return true if trying to set self as supervisor", async () => {
      const cycle = await willCauseSupervisorCycle("usr_acc_senior_1a", "usr_acc_senior_1a");
      expect(cycle).toBe(true);
    });

    it("should return true if manager tries to set subordinate as supervisor", async () => {
      // Accounting Manager cannot set Senior 1A as supervisor
      const cycle1 = await willCauseSupervisorCycle("usr_acc_manager_1", "usr_acc_senior_1a");
      expect(cycle1).toBe(true);

      // Accounting Manager cannot set Staff 1A1 as supervisor
      const cycle2 = await willCauseSupervisorCycle("usr_acc_manager_1", "usr_acc_staff_1a1");
      expect(cycle2).toBe(true);

      // Senior 1A cannot set Staff 1A1 as supervisor
      const cycle3 = await willCauseSupervisorCycle("usr_acc_senior_1a", "usr_acc_staff_1a1");
      expect(cycle3).toBe(true);
    });

    it("should return false for valid hierarchy changes", async () => {
      // Staff 1A1 can set Accounting Manager or CEO as supervisor
      const ok1 = await willCauseSupervisorCycle("usr_acc_staff_1a1", "usr_acc_manager_1");
      expect(ok1).toBe(false);

      const ok2 = await willCauseSupervisorCycle("usr_acc_staff_1a1", "usr_ceo_admin");
      expect(ok2).toBe(false);

      // Senior 1A can set CEO as supervisor
      const ok3 = await willCauseSupervisorCycle("usr_acc_senior_1a", "usr_ceo_admin");
      expect(ok3).toBe(false);
    });
  });

  describe("getCustomerScopeWhere & Database Scoping", () => {
    it("CEO sees all customers in the system", async () => {
      const where = await getCustomerScopeWhere({ userId: "usr_ceo_admin", role: "CEO" });
      const count = await prisma.customer.count({ where });
      expect(count).toBeGreaterThanOrEqual(30);
    });

    it("Accounting Manager 1 sees all 30 customers managed by the accounting department", async () => {
      const where = await getCustomerScopeWhere({
        userId: "usr_acc_manager_1",
        role: "MANAGER",
      });
      const customers = await prisma.customer.findMany({
        where,
        select: { fileCode: true, assigneeId: true, managerId: true },
      });

      expect(customers).toHaveLength(30);
      expect(customers.every((c) => c.managerId === "usr_acc_manager_1")).toBe(true);
    });

    it("Senior 1A Kế toán sees the 27 customers assigned to Senior 1A", async () => {
      const where = await getCustomerScopeWhere({
        userId: "usr_acc_senior_1a",
        role: "ACCOUNTANT",
      });
      const customers = await prisma.customer.findMany({
        where,
        select: { fileCode: true, assigneeId: true },
      });

      expect(customers).toHaveLength(27);
      expect(customers.every((c) => c.assigneeId === "usr_acc_senior_1a")).toBe(true);
    });

    it("Staff 1A1 Kế toán sees the 8 active customers where they are executor", async () => {
      const where = await getCustomerScopeWhere({
        userId: "usr_acc_staff_1a1",
        role: "ACCOUNTANT",
      });
      const customers = await prisma.customer.findMany({
        where,
        select: { serviceStatus: true, executorId: true },
      });

      expect(customers).toHaveLength(8);
      expect(customers.every((c) => c.serviceStatus === "ACTIVE")).toBe(true);
      expect(customers.every((c) => c.executorId === "usr_acc_staff_1a1")).toBe(true);
    });

    it("Staff 1A2 Kế toán sees the 7 active customers where they are executor", async () => {
      const where = await getCustomerScopeWhere({
        userId: "usr_acc_staff_1a2",
        role: "ACCOUNTANT",
      });
      const customers = await prisma.customer.findMany({
        where,
        select: { serviceStatus: true, executorId: true },
      });

      expect(customers).toHaveLength(7);
      expect(customers.every((c) => c.serviceStatus === "ACTIVE")).toBe(true);
      expect(customers.every((c) => c.executorId === "usr_acc_staff_1a2")).toBe(true);
    });

    it("Finance can look up customer records for receipts while HR sees no unassigned customers", async () => {
      const whereFinance = await getCustomerScopeWhere({
        userId: "usr_finance_staff",
        role: "FINANCE",
      });
      const countFinance = await prisma.customer.count({ where: whereFinance });
      expect(countFinance).toBeGreaterThanOrEqual(30);

      const whereHr = await getCustomerScopeWhere({
        userId: "usr_hr_manager",
        role: "HR",
      });
      const countHr = await prisma.customer.count({ where: whereHr });
      expect(countHr).toBe(0);
    });

    it("supports scopeFilter = 'MINE' to restrict to personal customers", async () => {
      const whereAll = await getCustomerScopeWhere(
        { userId: "usr_ceo_admin", role: "CEO" },
        "ALL",
      );
      const countAll = await prisma.customer.count({ where: whereAll });
      expect(countAll).toBeGreaterThanOrEqual(30);

      const whereMine = await getCustomerScopeWhere(
        { userId: "usr_ceo_admin", role: "CEO" },
        "MINE",
      );
      const countMine = await prisma.customer.count({ where: whereMine });
      expect(countMine).toBe(0);
    });
  });
});
