import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { LeadStatus } from "@prisma/client";
import { prisma } from "@/lib/db";

const fixture = vi.hoisted(() => ({ actorId: "", send: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ auth: async () => ({ user: { id: fixture.actorId, role: "CEO" } }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/email/resend", () => ({ sendTransactionalEmail: fixture.send }));
vi.mock("../quote-render", () => ({ exportQuoteDocx: async () => ({ success: true,
  filename: "QA.docx", base64: Buffer.from("QA quote").toString("base64") }) }));

import { prepareQuoteEmail, sendQuoteEmail } from "../quote-email";

fixture.actorId = "quote-email-stage-" + randomUUID();
const actor = { id: fixture.actorId, role: "CEO" as const };
const leadIds: string[] = [];
beforeAll(async () => {
  await prisma.user.create({ data: { id: actor.id, name: "Quote email stage QA", role: "CEO",
    email: actor.id + "@example.invalid", passwordHash: "fixture-hash" } });
});
beforeEach(() => { fixture.send.mockReset().mockResolvedValue({ sent: true, providerMessageId: "qa-email" }); });
afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { userId: actor.id, entityType: "Lead", entityId: { in: leadIds } } });
  await prisma.lead.deleteMany({ where: { id: { in: leadIds } } });
  await prisma.user.deleteMany({ where: { id: actor.id } });
});

async function createQuote(status: LeadStatus = LeadStatus.NEW) {
  const lead = await prisma.lead.create({ data: {
    title: "Quote email stage QA", assigneeId: actor.id, status, companyName: "QA company",
    contactEmail: "quote-stage-qa@example.invalid", businessField: "QA services", taxPeriod: "KHONG_AP_DUNG",
    value: 110n, vatPercent: 10, discountPercent: 0, paymentTerms: "QA terms",
    items: { create: { serviceName: "QA one-off service", quantity: 1, unitPrice: 100n, amount: 100n, billingType: "ONEOFF" } },
  } });
  leadIds.push(lead.id);
  const preview = await prepareQuoteEmail(actor, lead.id);
  const { leadId, requestId, quoteHash, subject, message } = preview;
  return { lead, input: { leadId, requestId, quoteHash, subject, message } };
}

it.each([LeadStatus.NEW, LeadStatus.QUALIFYING])("persists QUOTED and the transition log after sending from %s", async (status) => {
  const { lead, input } = await createQuote(status);
  fixture.send.mockImplementationOnce(async () => {
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe(status);
    return { sent: true };
  });
  expect((await sendQuoteEmail(actor, input)).warning).toBeUndefined();
  const stored = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id }, include: { items: true } });
  expect(stored.status).toBe("QUOTED");
  expect(stored.value).toBe(110n);
  expect(stored.items[0].unitPrice).toBe(100n);
  expect(await prisma.auditLog.count({ where: { entityId: lead.id, action: "lead.updateStatus" } })).toBe(1);
});

it("does not mark the opportunity quoted if the provider rejects the email", async () => {
  const { lead, input } = await createQuote();
  fixture.send.mockResolvedValueOnce({ sent: false, errorCode: "PROVIDER_ERROR" });
  await expect(sendQuoteEmail(actor, input)).rejects.toThrow("Chưa xác nhận được");
  expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("NEW");
  expect(await prisma.auditLog.count({ where: { entityId: lead.id, action: "lead.updateStatus" } })).toBe(0);
});

it("preserves a concurrent WON transition made while the provider is sending", async () => {
  const { lead, input } = await createQuote();
  fixture.send.mockImplementationOnce(async () => {
    await prisma.lead.update({ where: { id: lead.id }, data: { status: "WON" } });
    return { sent: true };
  });
  expect((await sendQuoteEmail(actor, input)).warning).toBeUndefined();
  expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("WON");
  expect(await prisma.auditLog.count({ where: { entityId: lead.id, action: "lead.updateStatus" } })).toBe(0);
});

it("reports sent with a warning when a concurrent quote edit makes the sent version stale", async () => {
  const { lead, input } = await createQuote();
  fixture.send.mockImplementationOnce(async () => {
    await prisma.lead.update({ where: { id: lead.id }, data: { paymentTerms: "New terms" } });
    return { sent: true };
  });
  expect((await sendQuoteEmail(actor, input)).warning).toContain("Email đã gửi");
  expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("NEW");
  expect(fixture.send).toHaveBeenCalledOnce();
});

it("requires the periodic survey to be saved and accepts a document count of zero", async () => {
  const { lead } = await createQuote();
  await prisma.lead.update({ where: { id: lead.id }, data: {
    taxPeriod: "THANG", firstTaxPeriod: "2026-11", estimatedDocuments: null,
    items: { updateMany: { where: {}, data: { billingType: "DINH_KY_THANG" } } },
  } });
  await expect(prepareQuoteEmail(actor, lead.id)).rejects.toThrow("Vui lòng nhập số chứng từ");
  expect(fixture.send).not.toHaveBeenCalled();
  await prisma.lead.update({ where: { id: lead.id }, data: { estimatedDocuments: 0 } });
  const { leadId, requestId, quoteHash, subject, message } = await prepareQuoteEmail(actor, lead.id);
  expect((await sendQuoteEmail(actor, { leadId, requestId, quoteHash, subject, message })).warning).toBeUndefined();
  expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("QUOTED");
});
