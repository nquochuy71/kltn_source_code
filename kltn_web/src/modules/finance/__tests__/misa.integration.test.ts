import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
vi.mock("server-only", () => ({}));
const gateway = vi.hoisted(() => ({ request: vi.fn(), account: "", certificateOk: true }));
vi.mock("../misa-config", () => ({ getMisaConfig: () => ({ clientId: "fake-test-app", clientSecret: "fake-only", taxCode: "0101243150-733", username: "test@example.invalid", password: "fake-only", accountKey: gateway.account, series: "1K26TYY", certificateSerial: "ABC123" }) }));
vi.mock("../misa-client", async (original) => ({ ...await original<typeof import("../misa-client")>(), misaRequest: gateway.request }));
import { prisma } from "@/lib/db";
import { checkMisaSetup, downloadMisaInvoice, prepareMisaInvoice, previewMisaInvoice, previewMisaDraft, publishMisaInvoice, syncMisaInvoice, processMisaQueue } from "../misa-service";
import { MisaApiError } from "../misa-client";
import { resetInvoiceToDraft } from "../invoice-workflow-service";
import { createFinanceTestActor, confirmTestInvoice } from "./helpers/invoice-fixture";
import { invoiceBusinessDate } from "../invoice-workflow";
vi.mock("@/modules/timekeeping/calendar-service", () => ({ loadCalendarContext: async () => ({ settings: [{ effectiveDate: new Date("2020-01-01"), workingDays: ["T2", "T3", "T4", "T5", "T6", "T7", "CN"], isActive: true }], exceptions: [] }) }));
const taxDate = () => ({ invoiceDate: invoiceBusinessDate(new Date()) });

describe("MISA sandbox lifecycle on PostgreSQL, fake provider only", () => {
  let actorId: string, customerId: string;
  const invoices: string[] = [];
  const published = new Map<string, { RefID: string; TransactionID: string; InvNo: string; InvSeries: string }>();
  let publishingOverride: ((body: unknown) => Promise<unknown>) | null = null;
  let statusOverride: unknown = null;
  let templateOk = true;
  beforeAll(async () => {
    gateway.account = `test-only-misa-${randomUUID()}`;
    actorId = (await createFinanceTestActor()).id;
    customerId = (await prisma.customer.create({ data: { name: "MISA synthetic integration test", taxCode: "0310000000", customerType: "DOANH_NGHIEP" } })).id;
  });
  afterAll(async () => {
    if (invoices.length) {
      await prisma.misaInvoiceIssue.deleteMany({ where: { invoiceId: { in: invoices } } });
      await prisma.vatDemoInvoice.deleteMany({ where: { invoiceId: { in: invoices } } });
      await prisma.invoice.deleteMany({ where: { id: { in: invoices } } });
    }
    if (customerId) await prisma.customer.delete({ where: { id: customerId } });
    if (actorId) { await prisma.auditLog.deleteMany({ where: { userId: actorId } }); await prisma.user.delete({ where: { id: actorId } }); }
  });
  beforeEach(() => {
    gateway.account = `test-only-misa-${randomUUID()}`;
    gateway.request.mockReset(); publishingOverride = null; statusOverride = null; templateOk = true; gateway.certificateOk = true;
    gateway.request.mockImplementation(async (_config, path: string, body: unknown) => {
      if (path.startsWith("/invoice/templates")) return { Success: true, Data: JSON.stringify([{ InvSeries: "1K26TYY", InvTemplateNo: "1", Inactive: !templateOk, IsSendSummary: false, TemplateName: "Test only" }]) };
      if (path === "/invoice/get-certificates") return { Success: true, Data: JSON.stringify([{ CertificateSN: "ABC123", AuthOrganizeName: "MISA TEST SANDBOX", IsAutoSign: gateway.certificateOk, EffectiveTime: "2020-01-01", ExpirationTime: "2099-12-31" }]) };
      if (path === "/invoice/unpublishview") return { Success: true, Data: "https://app3.meinvoice.vn/fake-preview-test-only" };
      if (path === "/invoice/publishing") return publishingOverride ? publishingOverride(body) : recordIssued(body);
      if (path.startsWith("/invoice/status")) {
        if (statusOverride) return statusOverride;
        const key = (body as string[])[0];
        const match = [...published.values()].find((row) => row.RefID === key || row.TransactionID === key);
        return { Success: true, Data: JSON.stringify(match ? [{ ...match, PublishStatus: 1, SendTaxStatus: 2, IsDelete: false }] : []) };
      }
      if (path.startsWith("/invoice/Download")) return { Success: true, Data: JSON.stringify([{ TransactionID: (body as string[])[0], data: path.includes("Xml") ? "<HDon>synthetic only</HDon>" : Buffer.from("%PDF-1.7\nsynthetic only").toString("base64"), ErrorCode: null }]) };
      throw new Error(`Unexpected fake gateway route ${path}`);
    });
  });
  function recordIssued(body: unknown) {
    const data = (body as { InvoiceData: Array<{ RefID: string; InvSeries: string }> }).InvoiceData[0];
    const row = { RefID: data.RefID, TransactionID: `TEST-${data.RefID}`, InvNo: "00000001", InvSeries: data.InvSeries };
    published.set(data.RefID, row);
    return { Success: true, Data: JSON.stringify({ publishInvoiceResult: JSON.stringify([{ ...row, ErrorCode: null }]) }) };
  }
  async function invoice() {
    const row = await prisma.invoice.create({ data: { customerId, number: `DRAFT-${randomUUID()}`, amount: 5_500_000n, paidAmount: 0n, vatPercent: 10, issueDate: new Date("2026-10-15"), dueDate: new Date("2026-10-30"), period: "2026-10", status: "DRAFT" } });
    invoices.push(row.id); await confirmTestInvoice(row.id, actorId); return row.id;
  }
  it("previews an old document without a tax date and never creates a publishable request", async () => {
    const id = await invoice();
    const preview = await previewMisaInvoice(id, actorId);
    expect(preview).toMatchObject({ publishable: false, previewDate: "2026-10-15", dateSource: "document" });
    const body = gateway.request.mock.calls.find(call => call[1] === "/invoice/unpublishview")![2] as { InvDate: string; RefID: string };
    expect(body.InvDate).toBe("2026-10-15");
    expect(await prisma.misaInvoiceIssue.findUnique({ where: { invoiceId: id } })).toBeNull();
    await expect(publishMisaInvoice(id, body.RefID, "a".repeat(64), actorId)).rejects.toThrow("Cần xem trước");
    expect(gateway.request.mock.calls.some(call => call[1] === "/invoice/publishing")).toBe(false);
  });
  it("does not overwrite a separately prepared date when viewing with a different date", async () => {
    const id = await invoice(); await prepareMisaInvoice(id, actorId, taxDate());
    const before = await prisma.misaInvoiceIssue.findUniqueOrThrow({ where: { invoiceId: id } });
    expect(await previewMisaInvoice(id, actorId, { invoiceDate: "2026-10-02" })).toMatchObject({ publishable: false, previewDate: "2026-10-02", dateSource: "chosen" });
    expect(await prisma.misaInvoiceIssue.findUniqueOrThrow({ where: { invoiceId: id } })).toEqual(before);
    await expect(prepareMisaInvoice(id, actorId, { invoiceDate: "2026-10-02" })).rejects.toThrow("quá hạn");
  });
  it("previews an unsaved draft without persisting an inferred tax date", async () => {
    const id = randomUUID();
    const preview = await previewMisaDraft({ invoiceId: id, customerId, sellerName: "", sellerTaxCode: "", sellerAddress: "", sellerPhone: "", sellerBankAccount: "", buyerAddress: "Địa chỉ thử", description: "Dịch vụ thử", issueDate: "2026-10-02", dueDate: "2026-10-17", period: "2026-10", amount: "3300000", netAmount: "3000000", vatPercent: 10, paymentMethod: "CK", referenceCode: "", note: "" }, actorId);
    expect(preview).toMatchObject({ publishable: false, previewDate: "2026-10-02", dateSource: "document" });
    expect(await prisma.invoice.findUnique({ where: { id } })).toBeNull();
    expect(await prisma.misaInvoiceIssue.findUnique({ where: { invoiceId: id } })).toBeNull();
  });
  it("does not create a replacement preview for an uncertain publication", async () => {
    const id = await invoice(); await prepareMisaInvoice(id, actorId, taxDate());
    await prisma.misaInvoiceIssue.update({ where: { invoiceId: id }, data: { status: "UNKNOWN", attemptedAt: new Date() } });
    gateway.request.mockClear();
    await expect(previewMisaInvoice(id, actorId)).rejects.toThrow("Không được tạo bản xem thử");
    expect(gateway.request).not.toHaveBeenCalled();
    expect((await prisma.misaInvoiceIssue.findUniqueOrThrow({ where: { invoiceId: id } })).status).toBe("UNKNOWN");
  });
  it("previews, publishes once, persists status/downloads, and leaves debt/receipts unchanged", async () => {
    const id = await invoice(); const preview = await prepareMisaInvoice(id, actorId, taxDate());
    expect(preview.previewUrl).toContain("meinvoice.vn");
    expect((await publishMisaInvoice(id, preview.refId, preview.payloadHash, actorId))?.status).toBe("ISSUED");
    await publishMisaInvoice(id, preview.refId, preview.payloadHash, actorId);
    expect(gateway.request.mock.calls.filter((call) => call[1] === "/invoice/publishing")).toHaveLength(1);
    expect((await syncMisaInvoice(id, actorId))?.status).toBe("ISSUED");
    const request = await prisma.misaInvoiceIssue.findUniqueOrThrow({ where: { invoiceId: id } });
    expect(request.invoiceDate).toBe(taxDate().invoiceDate);
    expect((request.payload as { InvDate: string }).InvDate).toBe(taxDate().invoiceDate);
    expect((await downloadMisaInvoice(id, "Pdf")).content.toString()).toContain("%PDF-");
    expect((await downloadMisaInvoice(id, "Xml")).content.toString()).toContain("<HDon>");
    const row = await prisma.invoice.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ amount: 5_500_000n, paidAmount: 0n, status: "POSTED" });
    expect(row.issueDate).toEqual(new Date("2026-10-15"));
    expect(await prisma.paymentLedger.count({ where: { invoiceId: id } })).toBe(0);
    await expect(resetInvoiceToDraft({ invoiceId: id }, actorId)).rejects.toThrow("đã gửi MISA");
  });
  it("requires a fresh preview and rejects stale hashes before any publish request", async () => {
    const id = await invoice(); const preview = await prepareMisaInvoice(id, actorId, taxDate());
    await expect(publishMisaInvoice(id, preview.refId, "a".repeat(64), actorId)).rejects.toThrow("không còn khớp");
    await prisma.misaInvoiceIssue.update({ where: { invoiceId: id }, data: { previewedAt: new Date(Date.now() - 5 * 60_000) } });
    await expect(publishMisaInvoice(id, preview.refId, preview.payloadHash, actorId)).rejects.toThrow("hết hạn");
    expect(gateway.request.mock.calls.some((call) => call[1] === "/invoice/publishing")).toBe(false);
  });
  it("rejects overdue tax dates before contacting the provider and leaves the document date intact", async () => {
    const id = await invoice();
    const old = new Date(); old.setUTCDate(old.getUTCDate() - 4);
    gateway.request.mockClear();
    await expect(prepareMisaInvoice(id, actorId, { ...taxDate(), invoiceDate: invoiceBusinessDate(old) })).rejects.toThrow("quá hạn");
    expect(gateway.request).not.toHaveBeenCalled();
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id } })).issueDate).toEqual(new Date("2026-10-15"));
  });
  it("stops a queued invoice that has aged beyond its deadline without publishing or changing dates", async () => {
    const id = await invoice(); await prepareMisaInvoice(id, actorId, taxDate());
    const old = new Date(); old.setUTCDate(old.getUTCDate() - 4);
    const oldDate = invoiceBusinessDate(old);
    await prisma.misaInvoiceIssue.update({ where: { invoiceId: id }, data: { status: "QUEUED", queuedById: actorId, queuedAt: new Date(), nextRunAt: new Date(), invoiceDate: oldDate } });
    gateway.request.mockClear();
    await processMisaQueue();
    expect(await prisma.misaInvoiceIssue.findUniqueOrThrow({ where: { invoiceId: id } })).toMatchObject({ status: "FAILED", errorCode: "INVOICE_DATE_OVERDUE", invoiceDate: oldDate, attemptedAt: null });
    expect(gateway.request.mock.calls.some(call => call[1] === "/invoice/publishing")).toBe(false);
  });
  it("rejects missing/inactive templates and non-auto sandbox signatures", async () => {
    templateOk = false; await expect(checkMisaSetup()).rejects.toThrow("mẫu GTGT");
    templateOk = true; gateway.certificateOk = false; await expect(checkMisaSetup()).rejects.toThrow("chứng thư");
  });
  it("does not send drafts or mutate reset invoices from an old preview", async () => {
    const id = await invoice(); const preview = await prepareMisaInvoice(id, actorId, taxDate());
    await resetInvoiceToDraft({ invoiceId: id }, actorId);
    await expect(publishMisaInvoice(id, preview.refId, preview.payloadHash, actorId)).rejects.toThrow("đã xác nhận");
    expect(gateway.request.mock.calls.some((call) => call[1] === "/invoice/publishing")).toBe(false);
  });
  it("claims one invoice once under concurrency and serializes other invoices of the same series", async () => {
    const id = await invoice(), other = await invoice();
    const first = await prepareMisaInvoice(id, actorId, taxDate()), second = await prepareMisaInvoice(other, actorId, taxDate());
    let release!: () => void, started!: () => void;
    const wait = new Promise<void>((resolve) => { release = resolve; });
    const ready = new Promise<void>((resolve) => { started = resolve; });
    publishingOverride = async (body) => { started(); await wait; return recordIssued(body); };
    const publishing = publishMisaInvoice(id, first.refId, first.payloadHash, actorId);
    try {
      await ready;
      expect((await publishMisaInvoice(id, first.refId, first.payloadHash, actorId))?.status).toBe("PUBLISHING");
      expect((await publishMisaInvoice(other, second.refId, second.payloadHash, actorId))?.status).toBe("QUEUED");
      expect(gateway.request.mock.calls.filter((call) => call[1] === "/invoice/publishing")).toHaveLength(1);
    } finally { release(); await publishing; }
  });
  it("recovers timeout-after-side-effect by the same RefID, never sends a second POST", async () => {
    const id = await invoice(); const preview = await prepareMisaInvoice(id, actorId, taxDate());
    publishingOverride = async (body) => { recordIssued(body); throw new MisaApiError("NETWORK_OR_TIMEOUT"); };
    expect((await publishMisaInvoice(id, preview.refId, preview.payloadHash, actorId))?.status).toBe("UNKNOWN");
    expect((await prisma.misaInvoiceIssue.findUniqueOrThrow({ where: { invoiceId: id } })).status).toBe("UNKNOWN");
    expect((await publishMisaInvoice(id, preview.refId, preview.payloadHash, actorId))?.status).toBe("UNKNOWN");
    await expect(resetInvoiceToDraft({ invoiceId: id }, actorId)).rejects.toThrow("đã gửi MISA");
    await prisma.misaInvoiceIssue.update({ where: { invoiceId: id }, data: { nextRunAt: new Date(Date.now() - 1) } });
    expect((await syncMisaInvoice(id, actorId))?.status).toBe("ISSUED");
    expect(gateway.request.mock.calls.find((call) => String(call[1]).startsWith("/invoice/status"))?.[1]).toContain("inputType=2");
    expect(gateway.request.mock.calls.filter((call) => call[1] === "/invoice/publishing")).toHaveLength(1);
  });
  it("keeps unresolved requests locked after provider rejection or an empty lookup", async () => {
    const id = await invoice(); const preview = await prepareMisaInvoice(id, actorId, taxDate());
    publishingOverride = async () => { throw new MisaApiError("InvalidTaxCode"); };
    expect((await publishMisaInvoice(id, preview.refId, preview.payloadHash, actorId))?.status).toBe("UNKNOWN");
    expect((await syncMisaInvoice(id, actorId))?.status).toBe("UNKNOWN");
    const saved = await prisma.misaInvoiceIssue.findUniqueOrThrow({ where: { invoiceId: id } });
    expect(saved).toMatchObject({ status: "UNKNOWN", id: preview.refId, errorCode: "InvalidTaxCode" });
    await expect(downloadMisaInvoice(id, "Pdf")).rejects.toThrow("Chỉ tải");
  });
});
