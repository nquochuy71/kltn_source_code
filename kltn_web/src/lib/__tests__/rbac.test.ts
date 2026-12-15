import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  hasPermission,
  hasPermissionAsync,
  requirePermission,
  getCachedRolePermissions,
  invalidateRbacCache,
  getUserRoles,
  normalizeUserRoles,
} from "../rbac";
import { prisma } from "../db";
import { ForbiddenError } from "../errors";

describe("RBAC Dynamic & Multi-role Unit/Integration Tests", () => {
  const testUserEmail = `test_rbac_${Date.now()}@example.com`;
  let testUserId: string;

  beforeAll(async () => {
    // Khởi tạo user giả lập
    const u = await prisma.user.create({
      data: {
        email: testUserEmail,
        name: "Test RBAC User",
        passwordHash: "dummy-hash",
        role: "SALES",
      },
    });
    testUserId = u.id;
  });

  afterAll(async () => {
    // Dọn dẹp dữ liệu test
    if (testUserId) {
      await prisma.userRole.deleteMany({ where: { userId: testUserId } });
      await prisma.user.delete({ where: { id: testUserId } });
    }
  });

  describe("Synchronous Permission Checks (hasPermission)", () => {
    it("should keep the primary group first and remove duplicate supplementary groups", () => {
      expect(normalizeUserRoles("SALES", ["SALES", "HR", "HR", "FINANCE"]))
        .toEqual(["SALES", "HR", "FINANCE"]);
    });

    it("should allow CEO 100% permissions", () => {
      expect(hasPermission("CEO", "sales.view")).toBe(true);
      expect(hasPermission("CEO", "contracts.activate")).toBe(true);
      expect(hasPermission("CEO", "non_existent_key")).toBe(true);
    });

    it("should allow single role specific permissions", () => {
      expect(hasPermission("SALES", "sales.view")).toBe(true);
      expect(hasPermission("SALES", "contracts.activate")).toBe(false);
    });

    it("should support Multi-Role union permissions", () => {
      const multiRoles = ["SALES", "HR"];
      // SALES có sales.view, HR có hr.attendance
      expect(hasPermission(multiRoles, "sales.view")).toBe(true);
      expect(hasPermission(multiRoles, "hr.attendance")).toBe(true);
      expect(hasPermission(multiRoles, "hr.payroll")).toBe(false);
      expect(hasPermission(multiRoles, "contracts.activate")).toBe(false);
    });
  });

  describe("Database Persistence & Cache Layer", () => {
    it("should fetch role permissions matrix and populate cache", async () => {
      invalidateRbacCache();
      const matrix = await getCachedRolePermissions();
      expect(matrix).toBeDefined();
      expect(matrix["CEO"]).toBeDefined();
      expect(matrix["SALES"]).toContain("sales.view");
      expect(matrix["HR"]).not.toContain("hr.payroll");
    });

    it("should retrieve user roles including primary role and M:N custom roles", async () => {
      // Gán thêm vai trò HR phụ cho testUser
      await prisma.userRole.upsert({
        where: { userId_roleCode: { userId: testUserId, roleCode: "HR" } },
        create: { userId: testUserId, roleCode: "HR" },
        update: {},
      });

      const roles = await getUserRoles(testUserId, "SALES");
      expect(roles).toContain("SALES");
      expect(roles).toContain("HR");
    });

    it("should validate async permission checks via hasPermissionAsync", async () => {
      // testUserId có 2 vai trò: SALES + HR
      const canSales = await hasPermissionAsync(testUserId, "SALES", "sales.view");
      const canHr = await hasPermissionAsync(testUserId, "SALES", "hr.attendance");
      const canActivate = await hasPermissionAsync(testUserId, "SALES", "contracts.activate");

      expect(canSales).toBe(true);
      expect(canHr).toBe(true);
      expect(canActivate).toBe(false);
    });

    it("should throw ForbiddenError on requirePermission failure", async () => {
      await expect(
        requirePermission(testUserId, "SALES", "contracts.activate")
      ).rejects.toThrow(ForbiddenError);
    });

    it("should pass requirePermission when user has the permission", async () => {
      await expect(
        requirePermission(testUserId, "SALES", "sales.view")
      ).resolves.toBeUndefined();
    });
  });
});
