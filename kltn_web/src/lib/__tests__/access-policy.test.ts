import { describe, expect, it } from "vitest";
import {
  assertResourcePermission,
  canAccessResource,
  type PolicySubject,
} from "../access-policy";
import { normalizeStoredRolePermissions } from "../permissions-registry";

function subject(permissions: string[], role: PolicySubject["role"] = "SALES"): PolicySubject {
  return {
    userId: "user-test",
    role,
    permissions: new Set(permissions),
  };
}

describe("shared access policy", () => {
  it("phân biệt quyền đọc và tạo khách hàng", () => {
    const access = subject(["crm.view"]);
    expect(canAccessResource(access, "customer", "read")).toBe(true);
    expect(canAccessResource(access, "customer", "create")).toBe(false);
  });

  it.each(["SALES", "CEO"] as const)("không cho %s xóa khách hàng dù còn quyền cũ", (role) => {
    const access = subject(["crm.view", "crm.create", "crm.edit", "crm.delete"], role);
    expect(canAccessResource(access, "customer", "read")).toBe(true);
    expect(canAccessResource(access, "customer", "create")).toBe(true);
    expect(canAccessResource(access, "customer", "update")).toBe(true);
    expect(canAccessResource(access, "customer", "delete")).toBe(false);
    expect(() => assertResourcePermission(access, "customer", "delete")).toThrow();
  });

  it("loại quyền xóa khách hàng cũ khi tải ma trận phân quyền", () => {
    expect(normalizeStoredRolePermissions("SALES", ["crm.view", "crm.edit", "crm.delete"]))
      .toEqual(["crm.view", "crm.edit"]);
  });

  it("chặn thao tác không có permission cụ thể", () => {
    const access = subject(["tasks.view"], "ACCOUNTANT");
    expect(() => assertResourcePermission(access, "task", "create")).toThrow(/tasks\.create/);
  });

  it.each([
    ["contract", "contracts.view"],
    ["invoice", "finance.view"],
    ["payment", "finance.view"],
    ["employee", "hr.view"],
    ["attendance", "hr.attendance"],
    ["leave_request", "hr.view"],
    ["remote_work_request", "hr.attendance"],
    ["lead", "sales.view"],
    ["contact", "crm.view"],
    ["customer_onboarding", "crm.view"],
    ["service_catalog", "sales.view"],
    ["customer_service", "crm.view"],
    ["contract_service_item", "contracts.view"],
    ["task_checklist", "tasks.view"],
    ["task_template", "tasks.view"],
    ["task_revert", "tasks.view"],
  ] as const)("kiểm tra quyền đọc %s bằng permission %s", (resource, permission) => {
    expect(canAccessResource(subject([permission]), resource, "read")).toBe(true);
    expect(canAccessResource(subject([]), resource, "read")).toBe(false);
  });

  it("cho CEO đi qua chính sách tài nguyên", () => {
    expect(canAccessResource(subject([], "CEO"), "dashboard", "delete")).toBe(true);
  });
});
