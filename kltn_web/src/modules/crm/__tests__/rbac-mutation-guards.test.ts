import { beforeEach, describe, expect, it, vi } from "vitest";
import { changeOnboardingStatus, activateCustomerAndServices } from "../service";
import { deleteContract, setContractStatus, terminateContract } from "@/modules/contract/service";
import { requirePermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: { customer: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() }, contract: { findFirst: vi.fn(), update: vi.fn() } } }));
vi.mock("@/lib/rbac", () => ({ requirePermission: vi.fn(), hasPermissionAsync: vi.fn(), hasEffectivePermission: vi.fn(), getCustomerScopeWhere: vi.fn(), canManageCustomerRecord: vi.fn() }));
vi.mock("@/lib/storage", () => ({ saveFile: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/push", () => ({ notify: vi.fn() }));

const actor = { userId: "accountant", role: "ACCOUNTANT" as const, roles: ["CUSTOM"] };
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requirePermission).mockImplementation(async (_id, _role, permission) => {
    if (permission !== "crm.edit") throw new Error(`Denied: ${permission}`);
  });
});

describe("server mutation permission boundaries", () => {
  it("requires delete permission even before looking up a draft contract", async () => {
    await expect(deleteContract(actor, "draft")).rejects.toThrow("contracts.delete");
    expect(prisma.contract.findFirst).not.toHaveBeenCalled();
  });
  it("requires activation instead of edit permission", async () => {
    await expect(setContractStatus(actor, "draft", "ACTIVE")).rejects.toThrow("contracts.activate");
    expect(prisma.contract.update).not.toHaveBeenCalled();
  });
  it("requires terminate permission before processing contract services", async () => {
    await expect(terminateContract(actor, "active", true)).rejects.toThrow("contracts.terminate");
    expect(prisma.contract.findFirst).not.toHaveBeenCalled();
  });
  it("prevents onboarding approval through either public service entry point", async () => {
    await expect(changeOnboardingStatus(actor, "customer", "ACTIVE")).rejects.toThrow("crm.onboarding.verify");
    await expect(activateCustomerAndServices(actor, "customer", [])).rejects.toThrow("crm.onboarding.verify");
    expect(prisma.customer.update).not.toHaveBeenCalled();
  });
});
