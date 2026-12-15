import { beforeEach, describe, expect, it, vi } from "vitest";
import { lookupTaxPayer } from "../lead-intake";
import { fetchTaxPayer } from "@/lib/tax-payer-lookup";
import { requireLeadAccess } from "../access";

const db = vi.hoisted(() => ({ customer: vi.fn(), lead: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: { customer: { findFirst: db.customer }, lead: { findFirst: db.lead } } }));
vi.mock("@/lib/rbac", () => ({ getCustomerScopeWhere: vi.fn() }));
vi.mock("../access", () => ({ requireLeadAccess: vi.fn(), requireLeadAssignment: vi.fn() }));
vi.mock("../lib/quote-tax-period-db", () => ({ getQuoteTaxPeriod: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/modules/notifications/service", () => ({ NotificationService: { emit: vi.fn() } }));
vi.mock("@/lib/tax-payer-lookup", () => ({ fetchTaxPayer: vi.fn() }));

const actor = { id: "sales-user", role: "SALES" as const };
beforeEach(() => {
  vi.clearAllMocks();
  db.customer.mockResolvedValue({ id: "customer", name: "Tên nội bộ", fileCode: "QA-1" });
  db.lead.mockResolvedValue(null);
  vi.mocked(fetchTaxPayer).mockResolvedValue({ success: true, data: {
    taxID: "0312345678", name: "Tên tra cứu", address: "Địa chỉ", taxDepartment: "Cơ quan thuế", status: "Đang hoạt động",
  } });
});

describe("existing Sales tax lookup contract", () => {
  it("preserves Sales permission and local-match metadata", async () => {
    expect(await lookupTaxPayer(actor, "0312345678")).toMatchObject({ success: true, data: {
      name: "Tên tra cứu", existingCustomer: { id: "customer", fileCode: "QA-1" }, existingLead: null,
    } });
    expect(requireLeadAccess).toHaveBeenCalledWith(actor.id, actor.role, "sales.view");
  });

  it("keeps the mobile public-only path free of local database lookups", async () => {
    expect(await lookupTaxPayer(actor, "0312345678", false)).toMatchObject({ success: true, data: { existingCustomer: null, existingLead: null } });
    expect(db.customer).not.toHaveBeenCalled();
    expect(db.lead).not.toHaveBeenCalled();
  });

  it("preserves local-match hints on a provider 404", async () => {
    vi.mocked(fetchTaxPayer).mockResolvedValue({ success: false, error: "Không tìm thấy NNT", notFound: true });
    expect(await lookupTaxPayer(actor, "0312345678")).toMatchObject({ success: false, error: "Không tìm thấy NNT", data: {
      name: "Tên nội bộ", status: "Không có trên TCT", existingCustomer: { id: "customer" },
    } });
  });
});
