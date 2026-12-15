import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";

const fixture = vi.hoisted(() => ({ actorId: "", taxPeriod: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ auth: async () => ({ user: { id: fixture.actorId, role: "CEO" } }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../lib/quote-tax-period-db", () => ({ getQuoteTaxPeriod: fixture.taxPeriod }));

import { saveQuoteAction } from "../quote-actions";
import { updateLeadAction } from "../actions";

const leadIds: string[] = [];
fixture.actorId = "quote-policy-" + randomUUID();
beforeAll(async () => {
  await prisma.user.create({ data: { id: fixture.actorId, name: "Quote policy QA", role: "CEO",
    email: fixture.actorId + "@example.invalid", passwordHash: "fixture-hash" } });
});
afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { userId: fixture.actorId, entityType: "Lead", entityId: { in: leadIds } } });
  await prisma.lead.deleteMany({ where: { id: { in: leadIds } } });
  await prisma.user.deleteMany({ where: { id: fixture.actorId } });
});

it("rolls back quote/item edits if another request wins the opportunity during saving", async () => {
  const lead = await prisma.lead.create({ data: {
    title: "Quote concurrency QA", assigneeId: fixture.actorId, status: "WAITING_SIGN",
    value: 110n, vatPercent: 10, discountPercent: 0, paymentTerms: "Original terms",
    items: { create: { serviceName: "QA original service", quantity: 1, unitPrice: 100n, amount: 100n, billingType: "ONEOFF" } },
  }, include: { items: true } });
  leadIds.push(lead.id);
  let signalReady!: () => void;
  let releaseSave!: () => void;
  const ready = new Promise<void>((resolve) => { signalReady = resolve; });
  const resume = new Promise<void>((resolve) => { releaseSave = resolve; });
  fixture.taxPeriod.mockImplementationOnce(async () => { signalReady(); await resume; return null; });
  const saving = saveQuoteAction(lead.id, {
    items: [{ serviceName: "QA changed service", billingType: "ONEOFF", quantity: 1, unitPrice: 999, amount: 999 }],
    vatPercent: 10, discountPercent: 0, paymentTerms: "Changed terms", grandTotal: 1099,
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([ready, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Save did not reach the transaction checkpoint")), 4000);
    })]);
    await prisma.lead.update({ where: { id: lead.id }, data: { status: "WON" } });
  } finally {
    clearTimeout(timer);
    releaseSave();
  }
  expect(await saving).toMatchObject({ success: false, code: "QUOTE_CONFLICT" });
  const stored = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id }, include: { items: true } });
  expect(stored.status).toBe("WON");
  expect(stored.value).toBe(110n);
  expect(stored.paymentTerms).toBe("Original terms");
  expect(stored.items).toHaveLength(1);
  expect(stored.items[0].id).toBe(lead.items[0].id);
  expect(stored.items[0].serviceName).toBe("QA original service");
  expect(await prisma.auditLog.count({ where: { userId: fixture.actorId, entityId: lead.id, action: "sales.quote.save" } })).toBe(0);
}, 15000);

it("keeps the saved quote and its detailed fields when only opportunity information is saved", async () => {
  const lead = await prisma.lead.create({ data: {
    title: "Separate opportunity form QA", assigneeId: fixture.actorId, status: "QUOTED",
    customerType: "DOANH_NGHIEP", companyName: "QA company", contactName: "QA contact", contactPhone: "0900000000",
    value: 110n, vatPercent: 10, discountPercent: 0, paymentTerms: "Saved payment terms",
    items: { create: { serviceName: "QA annual service", quantity: 1, unitPrice: 100n, amount: 100n,
      billingType: "DINH_KY_NAM", applicablePeriod: "2026", documentVolume: "QA volume",
      scopeIncluded: "QA included", scopeExcluded: "QA excluded" } },
  }, include: { items: true } });
  leadIds.push(lead.id);
  const form = new FormData();
  for (const [key, value] of Object.entries({ title: "Updated opportunity title", customerType: "DOANH_NGHIEP",
    companyName: "QA company", contactName: "QA contact", contactPhone: "0900000000", assigneeId: fixture.actorId })) {
    form.set(key, value);
  }
  expect(await updateLeadAction(lead.id, form)).toMatchObject({ success: true });
  const stored = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id }, include: { items: true } });
  expect(stored.title).toBe("Updated opportunity title");
  expect(stored.status).toBe("QUOTED");
  expect(stored.value).toBe(110n);
  expect(stored.paymentTerms).toBe("Saved payment terms");
  expect(stored.vatPercent).toBe(10);
  expect(stored.discountPercent).toBe(0);
  expect(stored.items).toEqual(lead.items);
});
