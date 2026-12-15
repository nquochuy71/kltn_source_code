import { AiMutationResource } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  AI_READ_RESOURCE_NAMES,
  AI_MUTATION_RESOURCE_NAMES,
  getAiMutationResourceDefinition,
  getAiReadResourceDefinition,
  getAiReadRequirements,
} from "../resource-registry";

describe("AI resource registry", () => {
  it("đăng ký đầy đủ resource đọc cùng domain và policy resource", () => {
    expect(AI_READ_RESOURCE_NAMES).toEqual([
      "customer",
      "task",
      "contract",
      "invoice",
      "payment",
      "employee",
      "attendance",
      "leave_request",
      "remote_work_request",
      "lead",
      "contact",
      "customer_onboarding",
      "service_catalog",
      "customer_service",
      "contract_service_item",
      "task_checklist",
      "task_template",
      "task_revert",
    ]);
    expect(getAiReadResourceDefinition("customer")).toMatchObject({
      domain: "crm",
      policyResource: "customer",
    });
    expect(getAiReadResourceDefinition("unknown")).toBeNull();
    expect(getAiReadRequirements()).toContainEqual({
      domain: "finance",
      resource: "invoice",
      action: "read",
    });
    expect(getAiReadRequirements()).toContainEqual({
      domain: "hr",
      resource: "attendance",
      action: "read",
    });
    expect(getAiReadRequirements()).toContainEqual({
      domain: "sales",
      resource: "lead",
      action: "read",
    });
    expect(getAiReadRequirements()).toContainEqual({
      domain: "contracts",
      resource: "contract_service_item",
      action: "read",
    });
    expect(getAiReadRequirements()).toContainEqual({
      domain: "tasks",
      resource: "task_checklist",
      action: "read",
    });
  });

  it("dùng chung metadata mutation cho quyền, persistence và audit", () => {
    expect(getAiMutationResourceDefinition("dashboard")).toMatchObject({
      domain: "system",
      policyResource: "dashboard",
      persistenceResource: AiMutationResource.DASHBOARD,
      entityType: "AiDynamicDashboard",
    });
    expect(AI_MUTATION_RESOURCE_NAMES).toEqual(["dashboard"]);
  });
});
