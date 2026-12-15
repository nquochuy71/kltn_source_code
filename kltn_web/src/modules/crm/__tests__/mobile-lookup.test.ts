import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {
  customer: { count: vi.fn(), findMany: vi.fn(), findFirst: vi.fn() },
  contract: { count: vi.fn(), findMany: vi.fn(), findFirst: vi.fn() },
  attachment: { findFirst: vi.fn() },
} }));
vi.mock("@/lib/rbac", () => ({
  getCustomerScopeWhere: vi.fn(), hasPermissionAsync: vi.fn(),
}));
vi.mock("@/lib/mobile-auth", () => ({ getMobileAuthUser: vi.fn(), mobileError: vi.fn() }));

import { prisma } from "@/lib/db";
import { getCustomerScopeWhere, hasPermissionAsync } from "@/lib/rbac";
import { getMobileAuthUser, mobileError } from "@/lib/mobile-auth";
import { getLookupCustomer, getLookupCustomerAttachment, getLookupContract, getLookupContractAttachment, listLookupContracts, listLookupCustomers, withMobileLookup } from "../mobile-lookup";

const actor = { id: "user-1", role: "ACCOUNTANT" as const };
const scope = { deletedAt: null, OR: [{ assigneeId: "user-1" }] };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCustomerScopeWhere).mockResolvedValue(scope);
});

describe("mobile customer and contract lookup", () => {
  it("checks the effective permission before invoking a lookup", async () => {
    vi.mocked(getMobileAuthUser).mockResolvedValue({ id: actor.id, role: actor.role } as never);
    vi.mocked(hasPermissionAsync).mockResolvedValue(false);
    vi.mocked(mobileError).mockReturnValue(new Response(null, { status: 403 }) as never);
    const callback = vi.fn();
    const response = await withMobileLookup(new Request("http://localhost"), "crm.view", callback);
    expect(response.status).toBe(403);
    expect(callback).not.toHaveBeenCalled();
  });

  it("keeps customer search inside the web customer scope", async () => {
    vi.mocked(prisma.customer.count).mockResolvedValue(0);
    vi.mocked(prisma.customer.findMany).mockResolvedValue([]);
    await listLookupCustomers(actor, "ACME", 1, 20, "ONBOARDING");
    expect(prisma.customer.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { AND: [scope, { serviceStatus: { in: ["LEAD", "REVIEWING"] } }, { OR: [
        { name: { contains: "ACME", mode: "insensitive" } },
        { fileCode: { contains: "ACME", mode: "insensitive" } },
        { taxCode: { contains: "ACME" } },
        { contacts: { some: { phone: { contains: "ACME" }, deletedAt: null } } },
      ] }] },
    }));
  });

  it("does not read linked contracts without contract permission", async () => {
    vi.mocked(prisma.customer.findFirst).mockResolvedValue({ id: "customer-1", name: "ACME", contacts: [], recurringServices: [] } as never);
    vi.mocked(hasPermissionAsync).mockResolvedValue(false);
    const customer = await getLookupCustomer(actor, "customer-1");
    expect(customer?.contracts).toEqual([]);
    expect(prisma.contract.findMany).not.toHaveBeenCalled();
    expect(prisma.customer.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { AND: [scope, { id: "customer-1" }] } }));
  });

  it("binds attachments to the requested customer and excludes task and contract files", async () => {
    await getLookupCustomerAttachment(actor, "customer-1", "file-1");
    expect(prisma.attachment.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "file-1", customerId: "customer-1", customer: scope,
        deletedAt: null, taskId: null, contractId: null, kind: { in: ["DOCUMENT", "OTHER"] } }),
    }));
  });

  it("applies customer scope to contract list and direct detail", async () => {
    vi.mocked(prisma.contract.count).mockResolvedValue(0);
    vi.mocked(prisma.contract.findMany).mockResolvedValue([]);
    vi.mocked(prisma.contract.findFirst).mockResolvedValue(null);
    await listLookupContracts(actor, "HD-01", 1, 20, { status: "ACTIVE", contractType: "DINH_KY", docType: "HOP_DONG" });
    await getLookupContract(actor, "contract-1");
    expect(prisma.contract.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ deletedAt: null, customer: scope, status: "ACTIVE", contractType: "DINH_KY", docType: "HOP_DONG" }),
    }));
    expect(prisma.contract.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "contract-1", deletedAt: null, customer: scope },
    }));
  });

  it("keeps exact monetary values and treats the earliest contract end as the inclusive deadline", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-14T18:00:00Z"));
    try {
      vi.mocked(prisma.contract.count).mockResolvedValue(1);
      vi.mocked(prisma.contract.findMany).mockResolvedValue([{
        id: "contract-1", status: "ACTIVE", expireAt: new Date("2026-12-31"),
        serviceEndAt: new Date("2026-11-15"), recurringNetFee: 3000000n, grossFee: 9007199254740993n,
      }] as never);
      const result = await listLookupContracts(actor, "", 1, 20);
      expect(result.items[0]).toMatchObject({
        documentEnd: "2026-11-15", daysRemaining: 0, isExpiringSoon: true,
        recurringNetFee: "3000000", value: "9007199254740993",
      });
      expect(() => JSON.stringify(result)).not.toThrow();
    } finally { vi.useRealTimers(); }
  });

  it("only serves uploaded files for the scoped contract and the requested attachment", async () => {
    await getLookupContractAttachment(actor, "contract-1", "file-1");
    expect(prisma.attachment.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "file-1", contractId: "contract-1", kind: "CONTRACT",
        manualUpload: true, deletedAt: null, contract: { deletedAt: null, customer: scope } }),
    }));
  });
});
