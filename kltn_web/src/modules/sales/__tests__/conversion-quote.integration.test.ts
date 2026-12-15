import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { NotificationService } from "@/modules/notifications/service";
import { createLeadContractDraft } from "../lead-contract";
import { saveContract } from "@/modules/contract/service";
import { contractSchema } from "@/modules/contract/schema";

const fixture = vi.hoisted(() => ({ actorId: "", role: "CEO" as "CEO" | "SALES", taxPeriod: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ auth: async () => ({ user: { id: fixture.actorId, role: fixture.role } }) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn() }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/modules/notifications/service", () => ({ NotificationService: { emit: vi.fn().mockResolvedValue(undefined) } }));
vi.mock("../lib/quote-tax-period-db", () => ({ getQuoteTaxPeriod: fixture.taxPeriod }));
vi.mock("../lead-contract", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lead-contract")>();
  return { ...actual, createLeadContractDraft: vi.fn(actual.createLeadContractDraft) };
});

import { convertWonLeadToCustomerAndContractAction, getLeadConversionQuoteAction } from "../actions";

fixture.actorId = "conversion-quote-" + randomUUID();
const leadIds: string[] = [];
const customerIds: string[] = [];
let catalogId: string;
let yearlyCatalogId: string;

beforeAll(async () => {
  await prisma.user.create({ data: { id: fixture.actorId, role: "CEO", name: "Conversion quote QA",
    email: fixture.actorId + "@example.invalid", passwordHash: "fixture-hash" } });
  const catalog = await prisma.serviceCatalog.create({ data: { code: fixture.actorId, name: "QA saved service",
    category: "QA", serviceType: "ONE_OFF" } });
  catalogId = catalog.id;
  const yearly = await prisma.serviceCatalog.create({ data: { code: fixture.actorId + "-yearly",
    name: "QA báo cáo tài chính cuối năm", category: "QA", serviceType: "YEARLY" } });
  yearlyCatalogId = yearly.id;
});
beforeEach(() => { fixture.taxPeriod.mockReset().mockResolvedValue("KHONG_AP_DUNG"); vi.mocked(NotificationService.emit).mockResolvedValue(undefined); });
afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { userId: fixture.actorId } });
  await prisma.lead.deleteMany({ where: { id: { in: leadIds } } });
  await prisma.customerService.deleteMany({ where: { customerId: { in: customerIds } } });
  await prisma.contact.deleteMany({ where: { customerId: { in: customerIds } } });
  await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
  if (catalogId) await prisma.serviceCatalog.delete({ where: { id: catalogId } });
  if (yearlyCatalogId) await prisma.serviceCatalog.delete({ where: { id: yearlyCatalogId } });
  await prisma.user.deleteMany({ where: { id: fixture.actorId } });
});

async function createLead() {
  const lead = await prisma.lead.create({ data: {
    title: fixture.actorId + randomUUID(), companyName: "Conversion quote QA", customerType: "HO_KINH_DOANH",
    contactPhone: "0900000000", businessField: "QA services", taxPeriod: "KHONG_AP_DUNG", status: "QUOTED",
    assigneeId: fixture.actorId, legalRepName: "QA representative", legalRepTitle: "Chủ hộ",
    value: 570n, vatPercent: 0, discountPercent: 5, paymentTerms: "QA payment terms",
    items: { create: { serviceCatalogId: catalogId, serviceName: "QA dịch vụ kế toán theo quý",
      quantity: 3, unitPrice: 200n, amount: 600n, billingType: "DINH_KY_THANG", scopeIncluded: "QA included" } },
  }, include: { items: true } });
  leadIds.push(lead.id);
  return lead;
}

async function preview(leadId: string) {
  const response = await getLeadConversionQuoteAction(leadId);
  if (!response.success) throw new Error(response.error);
  return response.data;
}

function wizard(quoteHash: string) {
  return { quoteHash, serviceStartAt: "2026-11-23", legalRepName: "QA representative", legalRepTitle: "Chủ hộ" };
}

it("loads the latest saved quote instead of the values available when the pipeline was loaded", async () => {
  const lead = await createLead();
  const old = await preview(lead.id);
  await prisma.lead.update({ where: { id: lead.id }, data: { value: 1200n, discountPercent: 0,
    items: { update: { where: { id: lead.items[0].id }, data: { serviceName: "QA revised service",
      quantity: 2, unitPrice: 600n, amount: 1200n, billingType: "DINH_KY_NAM" } } } } });
  const latest = await preview(lead.id);
  expect(latest.quoteHash).not.toBe(old.quoteHash);
  expect(latest.items[0]).toMatchObject({ name: "QA revised service", quantity: 2, unitPrice: 600,
    amount: 1200, billingCycle: "NAM" });
  expect(latest.grandTotal).toBe(1200);
  expect(latest.issue).toBeNull();
});

it("creates a draft with the exact saved quote and inactive coverage without activating services", async () => {
  const lead = await createLead();
  const quote = await preview(lead.id);
  expect(quote.items[0].billingCycle).toBe("THANG"); // Explicit quote beats 'theo quý' in the name.
  const result = await convertWonLeadToCustomerAndContractAction(lead.id, undefined, undefined, undefined, wizard(quote.quoteHash));
  if (!result.success || !result.customerId) throw new Error(JSON.stringify(result));
  customerIds.push(result.customerId);
  expect(result.contractId).toBeTruthy();
  const contract = await prisma.contract.findUniqueOrThrow({ where: { id: result.contractId! }, include: { items: true, serviceLinks: true, invoices: true } });
  expect(contract).toMatchObject({ sourceLeadId: lead.id, status: "DRAFT", contractType: "DINH_KY",
    discountPercent: 5, netFee: 570n, vatFee: 0n, grossFee: 570n, signedAt: null, effectiveAt: null,
    paymentTerms: "QA payment terms" });
  expect(contract.items).toHaveLength(1);
  expect(contract.items[0]).toMatchObject({ unit: "Tháng", period: "3", unitPrice: 200n, amount: 600n, scopeIncluded: "QA included" });
  expect(contract.serviceLinks).toHaveLength(1);
  expect(contract.serviceLinks[0]).toMatchObject({ status: "INACTIVE", contractServiceItemId: contract.items[0].id });
  expect(contract.invoices).toHaveLength(0);
  const service = await prisma.customerService.findFirstOrThrow({ where: { customerId: result.customerId } });
  expect(service).toMatchObject({ negotiatedPrice: 200n, billingCycle: "THANG", status: "PENDING", active: false });
  const stored = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id }, include: { items: true } });
  expect(stored.items).toEqual(lead.items);
  expect(stored.value).toBe(570n);
  expect(stored.discountPercent).toBe(5);
});

it.each([{ items: [] }, { items: [{ serviceCatalogId: "forged", name: "Injected service", unitPrice: -1, billingCycle: "NAM" }] }])(
  "rejects client-controlled service lists without creating a customer", async ({ items }) => {
    const lead = await createLead();
    const quote = await preview(lead.id);
    const input = { ...wizard(quote.quoteHash), items };
    expect(await convertWonLeadToCustomerAndContractAction(lead.id, undefined, undefined, undefined, input))
      .toMatchObject({ success: false });
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).linkedCustomerId).toBeNull();
  },
);

it("requires reviewing the new quote if its price changes after the preview", async () => {
  const lead = await createLead();
  const quote = await preview(lead.id);
  await prisma.lead.update({ where: { id: lead.id }, data: { value: 855n,
    items: { update: { where: { id: lead.items[0].id }, data: { unitPrice: 300n, amount: 900n } } } } });
  expect(await convertWonLeadToCustomerAndContractAction(lead.id, undefined, undefined, undefined, wizard(quote.quoteHash)))
    .toMatchObject({ success: false, code: "QUOTE_CHANGED" });
  expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("QUOTED");
});

it("detects a quote change between initial validation and the conversion transaction", async () => {
  const lead = await createLead();
  const quote = await preview(lead.id);
  let signalReady!: () => void;
  let release!: () => void;
  const ready = new Promise<void>((resolve) => { signalReady = resolve; });
  const resume = new Promise<void>((resolve) => { release = resolve; });
  fixture.taxPeriod.mockResolvedValueOnce("KHONG_AP_DUNG").mockImplementationOnce(async () => {
    signalReady(); await resume; return "KHONG_AP_DUNG";
  });
  const converting = convertWonLeadToCustomerAndContractAction(lead.id, undefined, undefined, undefined, wizard(quote.quoteHash));
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([ready, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Conversion did not reach the checkpoint")), 4000);
    })]);
    await prisma.lead.update({ where: { id: lead.id }, data: { paymentTerms: "QA changed terms" } });
  } finally {
    clearTimeout(timer);
    release();
  }
  expect(await converting).toMatchObject({ success: false, code: "QUOTE_CHANGED" });
  const stored = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
  expect(stored.status).toBe("QUOTED");
  expect(stored.linkedCustomerId).toBeNull();
  expect(await prisma.auditLog.count({ where: { userId: fixture.actorId, entityId: lead.id, action: "lead.convert" } })).toBe(0);
}, 15000);

it.each(["empty", "removed", "unlinked"])("blocks handover for a %s quote", async (kind) => {
  const lead = await createLead();
  if (kind === "empty") await prisma.leadItem.deleteMany({ where: { leadId: lead.id } });
  else await prisma.leadItem.update({ where: { id: lead.items[0].id }, data: kind === "removed"
    ? { status: "REMOVED" } : { serviceCatalogId: null } });
  const quote = await preview(lead.id);
  expect(quote.issue).toBeTruthy();
  expect(await convertWonLeadToCustomerAndContractAction(lead.id, undefined, undefined, undefined, wizard(quote.quoteHash)))
    .toMatchObject({ success: false });
  expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).linkedCustomerId).toBeNull();
});

it("allows handover after confirming both existing pending service warnings without the technical prefix", async () => {
  const lead = await createLead();
  const customer = await prisma.customer.create({ data: {
    name: "Existing conversion warning QA", customerType: "HO_KINH_DOANH", serviceStatus: "REVIEWING",
    recurringServices: { create: [catalogId, yearlyCatalogId].map((serviceCatalogId) => ({
      serviceCatalogId, active: false, status: "PENDING", negotiatedPrice: 50n,
    })) },
  } });
  customerIds.push(customer.id);
  await prisma.lead.update({ where: { id: lead.id }, data: {
    linkedCustomerId: customer.id, value: 665n,
    items: { create: { serviceCatalogId: yearlyCatalogId, serviceName: "QA báo cáo tài chính cuối năm",
      billingType: "ONEOFF", quantity: 1, unitPrice: 100n, amount: 100n, applicablePeriod: "2026" } },
  } });
  const quote = await preview(lead.id);
  const input = { ...wizard(quote.quoteHash), linkedCustomerId: customer.id };
  const first = await convertWonLeadToCustomerAndContractAction(lead.id, undefined, undefined, undefined, input);
  expect(first.success).toBe(false);
  expect(first.serviceWarning).toContain("thiếu niên độ");
  expect(first.serviceWarning).toContain("chờ kích hoạt");
  expect(first.serviceWarning).not.toContain("VALIDATION:");
  expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("QUOTED");
  expect((await prisma.customerService.findMany({ where: { customerId: customer.id } }))
    .every((service) => service.negotiatedPrice === 50n)).toBe(true);

  const confirmed = await convertWonLeadToCustomerAndContractAction(lead.id, undefined, undefined, undefined,
    { ...input, confirmedServiceWarning: first.serviceWarning });
  expect(confirmed).toMatchObject({ success: true, customerId: customer.id });
  expect(confirmed.contractId).toBeTruthy();
  expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("WON");
  const services = await prisma.customerService.findMany({ where: { customerId: customer.id } });
  expect(services).toHaveLength(2);
  expect(services.every((service) => service.status === "PENDING" && !service.active)).toBe(true);
  expect(await prisma.auditLog.count({ where: { userId: fixture.actorId, entityId: lead.id, action: "lead.convert" } })).toBe(1);
});

it("preserves mixed cycles, quantities, scope, discount and VAT through draft save", async () => {
  const lead = await createLead();
  await prisma.lead.update({ where: { id: lead.id }, data: { value: 523n, vatPercent: 10,
    items: { create: { serviceCatalogId: yearlyCatalogId, serviceName: "Annual QA", quantity: 1,
      billingType: "ONEOFF", unitPrice: 100n, amount: 100n, applicablePeriod: "2026",
      scopeExcluded: "QA excluded", documentVolume: "20 documents" } } } });
  const quote = await preview(lead.id);
  const result = await convertWonLeadToCustomerAndContractAction(lead.id, undefined, undefined, undefined, wizard(quote.quoteHash));
  if (!result.success || !result.customerId || !result.contractId) throw new Error(JSON.stringify(result));
  customerIds.push(result.customerId);
  const draft = await prisma.contract.findUniqueOrThrow({ where: { id: result.contractId }, include: { items: { orderBy: { order: "asc" } } } });
  expect(draft).toMatchObject({ status: "DRAFT", netFee: 665n, vatFee: 67n, grossFee: 732n });
  expect(draft.items[1]).toMatchObject({ unit: "Lần", period: "1", applicablePeriod: "2026", scopeExcluded: "QA excluded", documentVolume: "20 documents" });
  const saved = await saveContract({ userId: fixture.actorId, role: "CEO", roles: [] }, contractSchema.parse({ ...draft,
    customerRep: "QA representative", signedAt: "2026-12-01", effectiveAt: "2026-12-01", serviceStartAt: "2026-12-01",
    expireAt: "2026-12-31", serviceEndAt: "2026-12-31", items: draft.items.map((item) => ({ ...item, unitPrice: item.unitPrice.toString() })) }));
  expect(saved.grossFee).toBe(draft.grossFee);
  const links = await prisma.customerServiceContractLink.findMany({ where: { contractId: draft.id }, include: { contractServiceItem: true } });
  expect(links).toHaveLength(2);
  expect(links.every((link) => link.status === "INACTIVE" && link.contractServiceItem)).toBe(true);
  expect(links.some((link) => link.contractServiceItem?.scopeExcluded === "QA excluded")).toBe(true);
});

it("returns the same draft on retries and concurrent confirmations", async () => {
  const lead = await createLead();
  const quote = await preview(lead.id);
  const results = await Promise.all([1, 2].map(() => convertWonLeadToCustomerAndContractAction(lead.id, undefined, undefined, undefined, wizard(quote.quoteHash))));
  for (const result of results) {
    if (result.customerId) customerIds.push(result.customerId);
    expect(result.success).toBe(true);
  }
  expect(results[0].contractId).toBe(results[1].contractId);
  const retry = await convertWonLeadToCustomerAndContractAction(lead.id, undefined, undefined, undefined, wizard(quote.quoteHash));
  expect(retry).toMatchObject({ success: true, contractId: results[0].contractId });
  expect(await prisma.contract.count({ where: { sourceLeadId: lead.id } })).toBe(1);
  expect(await prisma.auditLog.count({ where: { entityId: lead.id, action: "lead.convert" } })).toBe(1);
});

it("rolls back the customer, services, contract and audit when contract creation fails", async () => {
  const lead = await createLead();
  const quote = await preview(lead.id);
  const { createLeadContractDraft: actual } = await vi.importActual<typeof import("../lead-contract")>("../lead-contract");
  let provisionalCustomerId = "";
  vi.mocked(createLeadContractDraft).mockImplementationOnce(async (...args) => {
    provisionalCustomerId = args[2].id;
    await actual(...args);
    throw new Error("QA forced failure after draft creation");
  });
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(await convertWonLeadToCustomerAndContractAction(lead.id, undefined, undefined, undefined, wizard(quote.quoteHash))).toMatchObject({ success: false });
  } finally { log.mockRestore(); }
  expect(provisionalCustomerId).toBeTruthy();
  expect(await prisma.customer.count({ where: { id: provisionalCustomerId } })).toBe(0);
  expect(await prisma.contract.count({ where: { sourceLeadId: lead.id } })).toBe(0);
  expect(await prisma.customerService.count({ where: { customerId: provisionalCustomerId } })).toBe(0);
  expect(await prisma.auditLog.count({ where: { userId: fixture.actorId, entityId: lead.id } })).toBe(0);
  expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("QUOTED");
});

it("does not report a committed handover as failed when notification delivery fails", async () => {
  const lead = await createLead();
  const quote = await preview(lead.id);
  vi.mocked(NotificationService.emit).mockRejectedValueOnce(new Error("QA notification failure"));
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const result = await convertWonLeadToCustomerAndContractAction(lead.id, undefined, undefined, undefined, wizard(quote.quoteHash));
    if (result.customerId) customerIds.push(result.customerId);
    expect(result).toMatchObject({ success: true, contractId: expect.any(String) });
  } finally { log.mockRestore(); }
});

it("does not guess a contract from a legacy WON lead's title", async () => {
  const lead = await createLead();
  await prisma.lead.update({ where: { id: lead.id }, data: { status: "WON" } });
  expect(await convertWonLeadToCustomerAndContractAction(lead.id)).toMatchObject({ success: false, error: expect.stringContaining("chưa có liên kết hợp đồng") });
  expect(await prisma.contract.count({ where: { sourceLeadId: lead.id } })).toBe(0);
});

it("requires contract creation permission as well as lead conversion permission", async () => {
  const lead = await createLead();
  fixture.role = "SALES";
  await prisma.user.update({ where: { id: fixture.actorId }, data: { role: "SALES" } });
  await prisma.userPermissionOverride.createMany({ data: [
    ...["sales.view", "sales.view_all", "sales.convert"].map((permission) => ({ userId: fixture.actorId, permission, effect: "ALLOW" as const })),
    { userId: fixture.actorId, permission: "contracts.create", effect: "DENY" },
  ] });
  try {
    expect(await convertWonLeadToCustomerAndContractAction(lead.id)).toMatchObject({ success: false, error: expect.stringContaining("contracts.create") });
    expect(await prisma.contract.count({ where: { sourceLeadId: lead.id } })).toBe(0);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).linkedCustomerId).toBeNull();
  } finally {
    await prisma.userPermissionOverride.deleteMany({ where: { userId: fixture.actorId } });
    await prisma.user.update({ where: { id: fixture.actorId }, data: { role: "CEO" } });
    fixture.role = "CEO";
  }
});
