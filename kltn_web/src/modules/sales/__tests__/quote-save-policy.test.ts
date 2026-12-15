import { beforeEach, describe, expect, it, vi } from "vitest";
import { LeadStatus, Prisma } from "@prisma/client";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), access: vi.fn(), audit: vi.fn(), conflicts: vi.fn(), taxPeriod: vi.fn(),
  transaction: vi.fn(), findLead: vi.fn(), updateLead: vi.fn(), deleteItems: vi.fn(), createItems: vi.fn(),
  revalidate: vi.fn(), bankAccounts: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/db", () => ({ prisma: {
  $transaction: mocks.transaction, lead: { findUniqueOrThrow: mocks.findLead },
  bankAccount: { findMany: mocks.bankAccounts },
} }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("../access", () => ({ requireLeadAccess: mocks.access }));
vi.mock("../lib/quote-tax-period-db", () => ({ getQuoteTaxPeriod: mocks.taxPeriod }));
vi.mock("../lib/quote-service-conflicts", async (original) => ({
  ...await original<typeof import("../lib/quote-service-conflicts")>(), assertQuoteServiceConflicts: mocks.conflicts,
}));
vi.mock("../quote-render", () => ({ exportQuoteDocx: vi.fn(), qrOptions: {}, transferSchema: {} }));

import { getQuoteExportContextAction, saveQuoteAction } from "../quote-actions";

const tx = {
  lead: { findUniqueOrThrow: mocks.findLead, update: mocks.updateLead },
  leadItem: { deleteMany: mocks.deleteItems, createMany: mocks.createItems },
};
const updatedAt = new Date("2026-11-22T01:00:00Z");
const storedItem = {
  id: "item-qa", leadId: "lead-qa", serviceCatalogId: null, serviceName: "QA service",
  billingType: "ONEOFF", quantity: 2, unitPrice: 100n, amount: 200n, note: "",
  scopeIncluded: null, scopeExcluded: null, applicablePeriod: null, documentVolume: null,
  discountPercent: 0, vatPercent: 0, status: "ACTIVE", cancelReason: null,
  cancelledAt: null, cancelledById: null, createdAt: updatedAt,
};
const payload = {
  items: [{ serviceName: "QA service", billingType: "ONEOFF", quantity: 2, unitPrice: 100, amount: 200 }],
  vatPercent: 10, discountPercent: 0, paymentTerms: "QA terms", grandTotal: 220,
};
const openStages = [LeadStatus.NEW, LeadStatus.QUALIFYING, LeadStatus.QUOTED, LeadStatus.WAITING_SIGN, LeadStatus.LOST];
function lead(status: LeadStatus = LeadStatus.NEW) {
  return { id: "lead-qa", status, updatedAt, deletedAt: null, linkedCustomerId: null,
    value: 220n, vatPercent: 10, discountPercent: 0, paymentTerms: "QA terms", items: [storedItem],
    companyName: "QA company", contactName: "QA contact", contactPhone: null, contactEmail: null,
    linkedCustomer: null,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ user: { id: "actor-qa", role: "SALES" } });
  mocks.access.mockResolvedValue(undefined);
  mocks.findLead.mockResolvedValue(lead());
  mocks.bankAccounts.mockResolvedValue([]);
  mocks.conflicts.mockResolvedValue(undefined);
  mocks.taxPeriod.mockResolvedValue(null);
  mocks.updateLead.mockResolvedValue({});
  mocks.audit.mockResolvedValue(undefined);
  mocks.transaction.mockImplementation(async (work: (client: typeof tx) => Promise<unknown>) => work(tx));
});

describe("saving quotes without changing the opportunity stage", () => {
  it.each(openStages)("preserves %s while recalculating the quote from unit prices", async (status) => {
    mocks.findLead.mockResolvedValue(lead(status));
    const result = await saveQuoteAction("lead-qa", {
      ...payload, grandTotal: 1,
      items: [{ ...payload.items[0], unitPrice: 200, amount: 1 }],
    });
    expect(result).toMatchObject({ success: true });
    const mutation = mocks.updateLead.mock.calls[0][0];
    expect(mutation.data).not.toHaveProperty("status");
    expect(mutation.data.value).toBe(440n);
    expect(mutation.where).toEqual({ id: "lead-qa", status, updatedAt });
    expect(mocks.transaction.mock.calls[0][1]).toEqual({ isolationLevel: "Serializable" });
    expect(mocks.createItems.mock.calls[0][0].data[0].amount).toBe(400n);
    expect(mocks.audit).toHaveBeenCalledOnce();
    expect(mocks.audit.mock.calls[0][0].detail.meta.status).toBe(status);
  });

  it.each(openStages)("does not rewrite items or audit an unchanged quote in %s", async (status) => {
    mocks.findLead.mockResolvedValue(lead(status));
    expect(await saveQuoteAction("lead-qa", payload)).toMatchObject({ success: true });
    expect(mocks.updateLead).not.toHaveBeenCalled();
    expect(mocks.deleteItems).not.toHaveBeenCalled();
    expect(mocks.createItems).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it.each([false, true])("rejects a WON quote before any mutation, changed=%s", async (changed) => {
    mocks.findLead.mockResolvedValue(lead(LeadStatus.WON));
    const result = await saveQuoteAction("lead-qa", { ...payload, paymentTerms: changed ? "Changed terms" : payload.paymentTerms });
    expect(result).toMatchObject({ success: false, code: "QUOTE_LOCKED" });
    expect(mocks.deleteItems).not.toHaveBeenCalled();
    expect(mocks.createItems).not.toHaveBeenCalled();
    expect(mocks.updateLead).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("uses the database stage even if the client claims the opportunity is still open", async () => {
    mocks.findLead.mockResolvedValue(lead(LeadStatus.WON));
    const stalePayload = { ...payload, status: "NEW" };
    expect(await saveQuoteAction("lead-qa", stalePayload)).toMatchObject({ success: false, code: "QUOTE_LOCKED" });
    expect(mocks.updateLead).not.toHaveBeenCalled();
  });

  it("keeps item identities when only payment terms change", async () => {
    expect(await saveQuoteAction("lead-qa", { ...payload, paymentTerms: "Updated terms" })).toMatchObject({ success: true });
    expect(mocks.deleteItems).not.toHaveBeenCalled();
    expect(mocks.createItems).not.toHaveBeenCalled();
    expect(mocks.updateLead.mock.calls[0][0].data.paymentTerms).toBe("Updated terms");
  });

  it("retains removed service history and excludes it from the amount due", async () => {
    const cancelledAt = new Date("2026-11-01T01:00:00Z");
    const removed = { ...storedItem, id: "removed-qa", serviceName: "Old QA service", status: "REMOVED",
      cancelReason: "Outside scope", cancelledAt, cancelledById: "previous-actor" };
    mocks.findLead.mockResolvedValue({ ...lead(LeadStatus.QUOTED), items: [storedItem, removed] });
    const result = await saveQuoteAction("lead-qa", { ...payload, paymentTerms: "Updated terms", items: [
      ...payload.items, { ...payload.items[0], id: removed.id, serviceName: removed.serviceName,
        status: "REMOVED", cancelReason: "Outside scope" },
    ] });
    expect(result).toMatchObject({ success: true });
    expect(mocks.updateLead.mock.calls[0][0].data.value).toBe(220n);
    expect(mocks.deleteItems).not.toHaveBeenCalled();
    expect(mocks.createItems).not.toHaveBeenCalled();
  });

  it("records the actor and time when a service is removed without changing the stage", async () => {
    mocks.findLead.mockResolvedValue({ ...lead(LeadStatus.QUOTED), items: [storedItem,
      { ...storedItem, id: "second-item", serviceName: "Second QA service" }] });
    const result = await saveQuoteAction("lead-qa", { ...payload, items: [
      ...payload.items, { ...payload.items[0], id: "second-item", serviceName: "Second QA service",
        status: "REMOVED", cancelReason: "Customer declined" },
    ] });
    expect(result).toMatchObject({ success: true });
    expect(mocks.createItems.mock.calls[0][0].data[1]).toMatchObject({
      status: "REMOVED", cancelReason: "Customer declined", cancelledAt: expect.any(Date), cancelledById: "actor-qa",
    });
    expect(mocks.updateLead.mock.calls[0][0].data).not.toHaveProperty("status");
    expect(mocks.updateLead.mock.calls[0][0].data.value).toBe(220n);
  });

  it("requires a removal reason and at least one active service", async () => {
    expect(await saveQuoteAction("lead-qa", { ...payload, items: [{ ...payload.items[0], status: "REMOVED" }] }))
      .toMatchObject({ success: false });
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(await saveQuoteAction("lead-qa", { ...payload, items: [
      ...payload.items, { ...payload.items[0], serviceName: "Removed QA", status: "REMOVED" },
    ] })).toMatchObject({ success: false, error: "Nhập lý do loại bỏ dịch vụ khỏi báo giá." });
    expect(mocks.updateLead).not.toHaveBeenCalled();
  });

  it.each(["P2034", "P2025"])("reports a concurrent change (%s) without auditing success", async (code) => {
    mocks.updateLead.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("concurrent change", { code, clientVersion: "6.1.0" }));
    expect(await saveQuoteAction("lead-qa", { ...payload, paymentTerms: "Updated terms" }))
      .toMatchObject({ success: false, code: "QUOTE_CONFLICT" });
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it.each([
    { items: [] },
    { items: [{ ...payload.items[0], serviceName: "   " }] },
    { items: [{ ...payload.items[0], quantity: 0 }] },
    { items: [{ ...payload.items[0], quantity: 1.5 }] },
    { items: [{ ...payload.items[0], unitPrice: -1 }] },
    { vatPercent: Number.NaN },
    { discountPercent: 101 },
  ])("rejects invalid quote fields before opening a transaction: %j", async (invalid) => {
    expect(await saveQuoteAction("lead-qa", { ...payload, ...invalid })).toMatchObject({ success: false });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("requires authentication and opportunity access", async () => {
    mocks.auth.mockResolvedValueOnce(null);
    expect(await saveQuoteAction("lead-qa", payload)).toMatchObject({ success: false });
    expect(mocks.transaction).not.toHaveBeenCalled();
    mocks.access.mockRejectedValueOnce(new Error("Forbidden"));
    await expect(saveQuoteAction("lead-qa", payload)).rejects.toThrow("Forbidden");
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});

describe("quote export context", () => {
  it("loads the persisted quote for a won opportunity, including zero VAT and discount", async () => {
    mocks.findLead.mockResolvedValue({ ...lead(LeadStatus.WON), vatPercent: 0, discountPercent: 0, paymentTerms: "" });
    const context = await getQuoteExportContextAction("lead-qa");
    expect(context.lead.status).toBe("WON");
    expect(context.savedQuote).toMatchObject({ vatPercent: 0, discountPercent: 0, paymentTerms: "", grandTotal: 200 });
    expect(context.savedQuote?.items[0]).toMatchObject({ serviceName: "QA service", unitPrice: 100, quantity: 2 });
    expect(mocks.findLead.mock.calls[0][0].select.items.where).toEqual({ status: { not: "REMOVED" } });
  });

  it("keeps draft export available for an open opportunity", async () => {
    expect((await getQuoteExportContextAction("lead-qa")).savedQuote).toBeNull();
  });
});
