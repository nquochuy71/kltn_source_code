import { randomUUID, randomInt } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { utils, write } from "xlsx";
import { prisma } from "@/lib/db";
import { createLeadAction, deleteLeadAction, getLeadActivityLogsAction, updateLeadAction } from "@/modules/sales/actions";
import { exportQuoteDocxAction, saveQuoteAction } from "@/modules/sales/quote-actions";
import { importCustomersExcel } from "@/modules/crm/import-action";
import { mutateBankAccount } from "@/modules/settings/bank-account-actions";
import { formatAuditLogForDisplay } from "@/lib/audit-catalog";

const actorId = "audit-002-" + randomUUID();
let taxCode: string;
const leadIds: string[] = [];
const importFileName = actorId + ".xlsx";
let batchId: string | undefined;
let bankId: string | undefined;

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  auth: async () => ({ user: { id: actorId, role: "CEO", name: "Audit test" } }),
}));
vi.mock("@/modules/notifications/service", () => ({ NotificationService: { emit: vi.fn() } }));

beforeAll(async () => {
  await prisma.user.create({
    data: { id: actorId, role: "CEO", name: "Audit test", email: actorId + "@example.invalid", passwordHash: "fixture-hash" },
  });
});

afterAll(async () => {
  batchId ??= (await prisma.importBatch.findFirst({ where: { source: importFileName }, select: { id: true } }))?.id;
  await prisma.auditLog.deleteMany({ where: {
    userId: actorId, OR: [
      { entityType: "Lead", entityId: { in: leadIds } },
      ...(batchId ? [{ entityType: "ImportBatch", entityId: batchId }] : []),
      ...(bankId ? [{ entityType: "BankAccount", entityId: bankId }] : []),
    ],
  } });
  if (batchId) {
    await prisma.importRow.deleteMany({ where: { batchId } });
    await prisma.importBatch.delete({ where: { id: batchId } });
  }
  if (taxCode) await prisma.customer.deleteMany({ where: { taxCode, name: { startsWith: actorId } } });
  if (bankId) await prisma.bankAccount.deleteMany({ where: { id: bankId } });
  await prisma.lead.deleteMany({ where: { id: { in: leadIds } } });
  await prisma.user.deleteMany({ where: { id: actorId } });
});

it("records the Lead lifecycle and exposes only the formatted history", async () => {
  const form = new FormData();
  form.set("title", "Cơ hội audit");
  form.set("source", "Cold Call");
  form.set("assigneeId", actorId);
  form.set("contactEmail", "fixture-contact@example.invalid");
  const created = await createLeadAction(form);
  if (created.leadId) leadIds.push(created.leadId);
  expect(created).toMatchObject({ success: true });
  const leadId = created.leadId!;
  form.set("vatPercent", "8");
  expect(await updateLeadAction(leadId, form)).toMatchObject({ success: true });
  expect(await updateLeadAction(leadId, form)).toMatchObject({ success: true });

  const quote = {
    items: [{ serviceName: "Dịch vụ", billingType: "ONEOFF", quantity: 2, unitPrice: 100, amount: 1 }],
    vatPercent: 10, discountPercent: 0, paymentTerms: "Fixture payment terms", grandTotal: 1,
  };
  expect(await saveQuoteAction(leadId, quote)).toMatchObject({ success: true });
  expect(await saveQuoteAction(leadId, quote)).toMatchObject({ success: true });
  expect((await prisma.lead.findUniqueOrThrow({ where: { id: leadId } })).value).toBe(220n);
  const exported = await exportQuoteDocxAction(leadId, {
    title: "BÁO GIÁ DỊCH VỤ", date: "2026-11-11", terms: "Fixture terms",
    transfer: { content: "" }, draft: quote,
  });
  expect(exported).toMatchObject({ success: true });
  const activity = await getLeadActivityLogsAction(leadId);
  expect(activity.data).toHaveLength(4);
  expect(activity.data.some((event) => event.displaySummary.includes("220"))).toBe(true);
  expect(activity.data.every((event) => !("detail" in event) && !("action" in event))).toBe(true);

  expect(await deleteLeadAction(leadId)).toMatchObject({ success: true });
  const logs = await prisma.auditLog.findMany({ where: { entityType: "Lead", entityId: leadId } });
  expect(logs.map((log) => log.action).sort()).toEqual([
    "sales.lead.create", "sales.lead.delete", "sales.lead.update", "sales.quote.export_docx", "sales.quote.save",
  ]);
  expect(logs.find((log) => log.action === "sales.quote.export_docx")?.detail).toContain('"qrEmbedded":false');
  expect(logs.map((log) => log.detail).join()).not.toMatch(/fixture-contact|Fixture payment terms/);
});

it("records one import summary with created, updated and failed rows", async () => {
  do {
    taxCode = String(randomInt(1_000_000_000, 9_999_999_999));
  } while (await prisma.customer.count({ where: { taxCode } }));
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook, utils.json_to_sheet([
    { "Tên": actorId + " created", MST: taxCode },
    { "Tên": actorId + " updated", MST: taxCode },
    { "Tên": "Invalid fixture", MST: "" },
  ]), "Customers");
  const file = new File([write(workbook, { bookType: "xlsx", type: "buffer" })], importFileName);
  const form = new FormData();
  form.set("file", file);
  const imported = await importCustomersExcel(form);
  batchId = imported.batchId;
  expect(imported).toMatchObject({ ok: true, okCount: 2, failedCount: 1 });
  const logs = await prisma.auditLog.findMany({ where: { entityId: batchId, action: "crm.customer.import" } });
  expect(logs).toHaveLength(1);
  expect(formatAuditLogForDisplay(logs[0]).metadata).toEqual({
    totalRows: 3, okCount: 2, createdCount: 1, updatedCount: 1, failedCount: 1,
  });
});

it("retains only masked bank information after deletion", async () => {
  const accountNumber = String(randomInt(1_000_000_000, 9_999_999_999));
  expect(await mutateBankAccount({ type: "save", data: {
    name: actorId, accountType: "COMPANY", bankBin: "970436", bankBranch: "", accountNumber,
    accountHolder: "FIXTURE HOLDER", active: false, isDefault: false,
  } })).toMatchObject({ success: true });
  const account = await prisma.bankAccount.findFirstOrThrow({ where: { name: actorId } });
  bankId = account.id;
  expect(await mutateBankAccount({ type: "delete", id: account.id })).toMatchObject({ success: true });
  const log = await prisma.auditLog.findFirstOrThrow({ where: { entityId: account.id, action: "bankAccount.delete" } });
  expect(formatAuditLogForDisplay(log)).toMatchObject({
    kind: "SECURITY", severity: "CRITICAL", metadata: { accountNumberMasked: "••••" + accountNumber.slice(-4) },
  });
  expect(log.detail).not.toContain(accountNumber);
  expect(log.detail).not.toContain("FIXTURE HOLDER");
});
