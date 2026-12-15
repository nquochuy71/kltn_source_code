import { beforeEach, expect, it, vi } from "vitest";
import { createLead } from "../lead-intake";
import { mobileLeadInput } from "../mobile-leads";

const db = vi.hoisted(() => ({ customer: vi.fn(), findLead: vi.fn(), create: vi.fn(), lock: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {
  customer: { findFirst: db.customer },
  $transaction: (run: (tx: unknown) => unknown) => run({
    $queryRaw: db.lock, lead: { findFirst: db.findLead, create: db.create },
  }),
} }));
vi.mock("../access", () => ({ requireLeadAccess: vi.fn(), requireLeadAssignment: vi.fn() }));
vi.mock("@/lib/rbac", () => ({ getCustomerScopeWhere: vi.fn().mockResolvedValue({ deletedAt: null }) }));
vi.mock("../lib/quote-tax-period-db", () => ({ getQuoteTaxPeriod: vi.fn() }));
vi.mock("../lib/quote-service-conflicts", () => ({ assertQuoteServiceConflicts: vi.fn(), QuoteServiceWarning: class extends Error {} }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/modules/notifications/service", () => ({ NotificationService: { emit: vi.fn() } }));

const actor = { id: "sales-1", role: "SALES" as const };
const input = () => {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    title: "Nhu cầu dịch vụ - Test", companyName: "Test", taxCode: "0312345678-001",
    contactName: "Người trao đổi", contactPhone: "0901234567", legalRepName: "Người ký",
  })) form.set(key, value);
  return form;
};

beforeEach(() => {
  vi.clearAllMocks();
  db.customer.mockResolvedValue(null);
  db.findLead.mockResolvedValue(null);
  db.create.mockResolvedValue({ id: "new", status: "NEW", assigneeId: actor.id });
});

it("kiểm tra lead đang mở sau khi khóa cùng MST và từ chối tạo trùng", async () => {
  db.findLead.mockResolvedValue({ id: "existing" });
  await expect(createLead(actor, input(), true)).resolves.toMatchObject({ success: false });
  expect(db.lock.mock.invocationCallOrder[0]).toBeLessThan(db.findLead.mock.invocationCallOrder[0]);
  expect(db.findLead.mock.calls[0][0].where.OR[0].taxCode.in).toEqual(["0312345678-001", "0312345678001"]);
  expect(db.create).not.toHaveBeenCalled();
});

it("giữ riêng người liên hệ và đại diện pháp luật, giao lead mới cho người tạo", async () => {
  await expect(createLead(actor, input(), true)).resolves.toMatchObject({ success: true, leadId: "new" });
  expect(db.create).toHaveBeenCalledWith({ data: expect.objectContaining({
    contactName: "Người trao đổi", legalRepName: "Người ký", assigneeId: actor.id, status: "NEW",
  }) });
});

it("bắt buộc số điện thoại và chuẩn hóa MST chi nhánh", () => {
  const fields = { companyName: "Test", customerType: "DOANH_NGHIEP", taxCode: "0312345678-001" };
  expect(mobileLeadInput.safeParse(fields).success).toBe(false);
  expect(mobileLeadInput.parse({ ...fields, contactPhone: "0901234567" }).taxCode).toBe("0312345678001");
});
