import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getContractScopeWhere,
  getEmployeeScopeWhere,
  getInvoiceScopeWhere,
  getTaskScopeWhere,
} from "../access-scope";
import { getCustomerScopeWhere, getSubordinateUserIds } from "../rbac";
import type { PolicySubject } from "../access-policy";

vi.mock("../rbac", () => ({
  getCustomerScopeWhere: vi.fn(),
  getSubordinateUserIds: vi.fn(),
}));

function subject(role: PolicySubject["role"] = "ACCOUNTANT"): PolicySubject {
  return { userId: "user-1", role, permissions: new Set() };
}

describe("resource data scopes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getCustomerScopeWhere).mockResolvedValue({ assigneeId: "user-1" });
    vi.mocked(getSubordinateUserIds).mockResolvedValue(["user-2", "user-3"]);
  });

  it("Task thường chỉ gồm các vai trò phân công liên quan", async () => {
    const where = await getTaskScopeWhere(subject());
    expect(where.deletedAt).toBeNull();
    expect(where.OR).toEqual(expect.arrayContaining([
      { assigneeId: "user-1" },

      { managerId: "user-1" },
      { executorId: "user-1" },
    ]));
  });

  it("Contract kế thừa đúng Customer scope", async () => {
    await expect(getContractScopeWhere(subject())).resolves.toEqual({
      deletedAt: null,
      customer: { assigneeId: "user-1" },
    });
  });

  it("Finance xem toàn bộ, Accountant chỉ xem công nợ của khách hàng trong scope", async () => {
    await expect(getInvoiceScopeWhere(subject("FINANCE"))).resolves.toEqual({ deletedAt: null });
    await expect(getInvoiceScopeWhere(subject("ACCOUNTANT"))).resolves.toEqual({
      deletedAt: null,
      customer: { assigneeId: "user-1" },
    });
  });

  it("HR xem toàn bộ; Manager xem mình và cấp dưới", async () => {
    await expect(getEmployeeScopeWhere(subject("HR"))).resolves.toEqual({ deletedAt: null });
    await expect(getEmployeeScopeWhere(subject("MANAGER"))).resolves.toEqual({
      deletedAt: null,
      id: { in: ["user-1", "user-2", "user-3"] },
    });
  });
});
