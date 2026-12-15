import { beforeEach, describe, expect, it, vi } from "vitest";
import { ForbiddenError } from "@/lib/errors";

const mocks = vi.hoisted(() => ({ access: vi.fn(), findLead: vi.fn(), claim: vi.fn(),
  render: vi.fn(), send: vi.fn(), audit: vi.fn(), auth: vi.fn(), validateStage: vi.fn(),
  transaction: vi.fn(), advance: vi.fn(), currentStage: vi.fn(), stageAudit: vi.fn(), revalidate: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("../access", () => ({ requireLeadAccess: mocks.access }));
vi.mock("@/lib/db", () => ({ prisma: { lead: { findUnique: mocks.findLead }, auditLog: { create: mocks.claim }, $transaction: mocks.transaction } }));
vi.mock("@/lib/audit", () => ({ auditBestEffort: mocks.audit, audit: mocks.stageAudit }));
vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("../actions", () => ({ validateStatusTransition: mocks.validateStage }));
vi.mock("../quote-render", () => ({ exportQuoteDocx: mocks.render }));
vi.mock("@/lib/email/resend", () => ({ sendTransactionalEmail: mocks.send }));

import { prepareQuoteEmail, sendQuoteEmail } from "../quote-email";
import { prepareQuoteEmailAction, sendQuoteEmailAction } from "../quote-email-actions";

const actor = { id: "sales-qa", role: "SALES" as const };
const transaction = { lead: { updateMany: mocks.advance, findUnique: mocks.currentStage } };
function savedLead() {
  return { id: "lead-qa", title: "QA opportunity", companyName: "QA company", contactName: "QA contact",
    contactEmail: "customer@example.com", status: "NEW", updatedAt: new Date("2026-11-23T01:00:00Z"),
    vatPercent: 10, discountPercent: 5, paymentTerms: "Saved terms", items: [
      { id: "item-qa", serviceName: "QA service", quantity: 2, unitPrice: 100n, amount: 200n, note: "Saved note" },
    ] };
}
async function request() {
  const preview = await prepareQuoteEmail(actor, "lead-qa");
  return { leadId: preview.leadId, requestId: preview.requestId, quoteHash: preview.quoteHash,
    subject: preview.subject, message: preview.message };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ user: actor });
  mocks.findLead.mockResolvedValue(savedLead());
  mocks.render.mockResolvedValue({ success: true, filename: "QA.docx", base64: Buffer.from("QA document").toString("base64") });
  mocks.send.mockResolvedValue({ sent: true, providerMessageId: "message-qa" });
  mocks.validateStage.mockResolvedValue({ success: true });
  mocks.advance.mockResolvedValue({ count: 1 });
  mocks.transaction.mockImplementation(async (work: (tx: typeof transaction) => Promise<unknown>) => work(transaction));
  const claimed = new Set<string>();
  mocks.claim.mockImplementation(async ({ data }: { data: { id: string } }) => {
    if (claimed.has(data.id)) throw { code: "P2002" };
    claimed.add(data.id);
    return data;
  });
});

describe("preparing a quote email", () => {
  it("shows the saved recipient and calculated total without sending anything", async () => {
    const result = await prepareQuoteEmail(actor, "lead-qa");
    expect(result).toMatchObject({ recipient: "customer@example.com", itemsCount: 1, grandTotal: 209 });
    expect(mocks.access).toHaveBeenCalledWith(actor.id, actor.role, "sales.quote", "lead-qa");
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.claim).not.toHaveBeenCalled();
  });

  it.each([null, "", "not-an-email"])("rejects an unusable customer email: %s", async (contactEmail) => {
    mocks.findLead.mockResolvedValue({ ...savedLead(), contactEmail });
    await expect(prepareQuoteEmail(actor, "lead-qa")).rejects.toThrow("email hợp lệ");
  });

  it("rejects an empty quote and a missing/deleted opportunity", async () => {
    mocks.findLead.mockResolvedValueOnce({ ...savedLead(), items: [] }).mockResolvedValueOnce(null);
    await expect(prepareQuoteEmail(actor, "lead-qa")).rejects.toThrow("chưa có dịch vụ");
    await expect(prepareQuoteEmail(actor, "lead-qa")).rejects.toThrow("Không tìm thấy");
  });

  it("enforces current permission and ownership before loading data", async () => {
    mocks.access.mockRejectedValue(new ForbiddenError());
    await expect(prepareQuoteEmail(actor, "lead-qa")).rejects.toThrow("FORBIDDEN");
    expect(mocks.findLead).not.toHaveBeenCalled();
  });
});

describe("sending a persisted quote", () => {
  it("sends a server-generated Word attachment to the stored address, escapes HTML and audits the result", async () => {
    const input = { ...await request(), message: "Hello <script> & 'customer'\nSecond line" };
    expect(await sendQuoteEmail(actor, input)).toMatchObject({ recipient: "customer@example.com" });
    expect(mocks.render).toHaveBeenCalledWith(actor, "lead-qa", undefined, true);
    const email = mocks.send.mock.calls[0][0];
    expect(email.to).toBe("customer@example.com");
    expect(email.text).toBe(input.message);
    expect(email.html).toContain("&lt;script&gt; &amp; &#39;customer&#39;");
    expect(email.html).not.toContain("<script>");
    expect(email.attachments[0]).toMatchObject({ filename: "QA.docx", content: Buffer.from("QA document") });
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "sales.quote.email.sent",
      userId: actor.id, entityId: "lead-qa", detail: { meta: expect.objectContaining({ providerMessageId: "message-qa" }) } }));
  });

  it("allows a won quote to be sent without modifying its saved stage", async () => {
    mocks.findLead.mockResolvedValue({ ...savedLead(), status: "WON" });
    await expect(sendQuoteEmail(actor, await request())).resolves.toHaveProperty("recipient");
    expect(mocks.send).toHaveBeenCalledOnce();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("claims concurrent/replayed requests atomically so only one reaches the email provider", async () => {
    const input = await request();
    const outcomes = await Promise.allSettled([sendQuoteEmail(actor, input), sendQuoteEmail(actor, input)]);
    expect(outcomes.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(mocks.send).toHaveBeenCalledOnce();
    await expect(sendQuoteEmail(actor, input)).rejects.toThrow("đã được tiếp nhận");
    expect(mocks.send).toHaveBeenCalledOnce();
  });

  it.each(["recipient", "price"])("refuses a stale confirmation after the %s changes", async (changed) => {
    const input = await request();
    const next = savedLead();
    if (changed === "recipient") next.contactEmail = "other@example.com";
    else next.items[0].unitPrice = 999n;
    mocks.findLead.mockResolvedValue(next);
    await expect(sendQuoteEmail(actor, input)).rejects.toThrow("đã thay đổi");
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.claim).not.toHaveBeenCalled();
  });

  it("checks for changes again after generating the attachment", async () => {
    const input = await request();
    mocks.findLead.mockResolvedValueOnce(savedLead()).mockResolvedValueOnce({ ...savedLead(), paymentTerms: "Changed terms" });
    await expect(sendQuoteEmail(actor, input)).rejects.toThrow("đã thay đổi");
    expect(mocks.render).toHaveBeenCalledOnce();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("rechecks permission after rendering and stops if access was revoked", async () => {
    const input = await request();
    mocks.access.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new ForbiddenError());
    await expect(sendQuoteEmail(actor, input)).rejects.toThrow("FORBIDDEN");
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it.each([
    { to: "attacker@example.com" }, { attachments: [{ filename: "external.docx" }] },
    { subject: "Subject\r\nBcc: other@example.com" }, { message: "" }, { requestId: "invalid" },
  ])("rejects invalid or injected input before accessing the database: %o", async (patch) => {
    const input = await request();
    mocks.findLead.mockClear();
    await expect(sendQuoteEmail(actor, { ...input, ...patch })).rejects.toThrow("không hợp lệ");
    expect(mocks.findLead).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("does not send if rendering or durable audit storage fails", async () => {
    const input = await request();
    mocks.render.mockResolvedValueOnce({ success: false, error: "Template failed" });
    await expect(sendQuoteEmail(actor, input)).rejects.toThrow("Template failed");
    mocks.claim.mockRejectedValueOnce(new Error("DB unavailable"));
    await expect(sendQuoteEmail(actor, input)).rejects.toThrow("DB unavailable");
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("explains missing email configuration without reporting a successful send", async () => {
    const input = await request();
    mocks.send.mockResolvedValue({ sent: false, errorCode: "EMAIL_NOT_CONFIGURED" });
    await expect(sendQuoteEmail(actor, input)).rejects.toThrow("Chưa cấu hình email");
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "sales.quote.email.failed" }));
    expect(mocks.advance).not.toHaveBeenCalled();
  });

  it("keeps an uncertain attempt claimed so retries cannot silently duplicate the email", async () => {
    const input = await request();
    mocks.send.mockRejectedValue(new Error("Connection lost"));
    await expect(sendQuoteEmail(actor, input)).rejects.toThrow("Chưa xác nhận được");
    await expect(sendQuoteEmail(actor, input)).rejects.toThrow("đã được tiếp nhận");
    expect(mocks.send).toHaveBeenCalledOnce();
    expect(mocks.advance).not.toHaveBeenCalled();
  });
});

describe("advancing the opportunity only after sending its quote", () => {
  it.each(["NEW", "QUALIFYING"])("advances %s to QUOTED and audits the change in the same transaction", async (status) => {
    mocks.findLead.mockResolvedValue({ ...savedLead(), status });
    mocks.send.mockImplementation(async () => {
      expect(mocks.advance).not.toHaveBeenCalled();
      return { sent: true };
    });
    const result = await sendQuoteEmail(actor, await request());
    expect(result.warning).toBeUndefined();
    expect(mocks.advance).toHaveBeenCalledWith({ where: {
      id: "lead-qa", deletedAt: null, status, updatedAt: savedLead().updatedAt,
    }, data: { status: "QUOTED" } });
    expect(mocks.stageAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: "lead.updateStatus", entityId: "lead-qa", detail: expect.stringContaining(`[${status}] sang [QUOTED]`),
    }), transaction);
  });

  it.each(["QUOTED", "WAITING_SIGN", "WON", "LOST"])("preserves %s when sending/resending", async (status) => {
    mocks.findLead.mockResolvedValue({ ...savedLead(), status });
    await sendQuoteEmail(actor, await request());
    expect(mocks.send).toHaveBeenCalledOnce();
    expect(mocks.advance).not.toHaveBeenCalled();
    expect(mocks.stageAudit).not.toHaveBeenCalled();
  });

  it.each(["NEW", "QUOTED", "WON"])("checks specialist requirements before offering or sending an email for %s", async (status) => {
    mocks.findLead.mockResolvedValue({ ...savedLead(), status });
    const input = await request();
    mocks.validateStage.mockResolvedValue({ success: false, error: "Thiếu lĩnh vực kinh doanh." });
    await expect(prepareQuoteEmail(actor, "lead-qa")).rejects.toThrow("Thiếu lĩnh vực");
    await expect(sendQuoteEmail(actor, input)).rejects.toThrow("Thiếu lĩnh vực");
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.advance).not.toHaveBeenCalled();
  });

  it("does not change stage after a provider rejection", async () => {
    mocks.send.mockResolvedValue({ sent: false, errorCode: "PROVIDER_ERROR" });
    await expect(sendQuoteEmail(actor, await request())).rejects.toThrow("Chưa xác nhận được");
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it.each(["QUOTED", "WAITING_SIGN", "WON", "LOST"])("does not overwrite concurrent progression to %s during delivery", async (status) => {
    mocks.advance.mockResolvedValue({ count: 0 });
    mocks.currentStage.mockResolvedValue({ status });
    expect((await sendQuoteEmail(actor, await request())).warning).toBeUndefined();
    expect(mocks.stageAudit).not.toHaveBeenCalled();
  });

  it("warns if a concurrent edit prevents updating the sent version", async () => {
    mocks.advance.mockResolvedValue({ count: 0 });
    mocks.currentStage.mockResolvedValue({ status: "NEW" });
    const result = await sendQuoteEmail(actor, await request());
    expect(result.recipient).toBe("customer@example.com");
    expect(result.warning).toContain("Email đã gửi");
    expect(mocks.stageAudit).not.toHaveBeenCalled();
  });

  it.each(["database", "audit"])("keeps email success explicit after a %s failure while recording the stage", async (failure) => {
    const input = await request();
    if (failure === "database") mocks.transaction.mockRejectedValue(new Error("DB unavailable"));
    else mocks.stageAudit.mockRejectedValue(new Error("Audit unavailable"));
    const result = await sendQuoteEmail(actor, input);
    expect(result.recipient).toBe("customer@example.com");
    expect(result.warning).toContain("Email đã gửi nhưng chưa cập nhật");
    expect(mocks.send).toHaveBeenCalledOnce();
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "sales.quote.email.stage_update_failed" }));
  });
});

describe("quote email server actions", () => {
  it("invalidates the list and detail pages after a successful send", async () => {
    expect(await sendQuoteEmailAction(await request())).toMatchObject({ success: true });
    expect(mocks.revalidate).toHaveBeenCalledWith("/sales");
    expect(mocks.revalidate).toHaveBeenCalledWith("/sales/[id]", "page");
  });

  it("requires authentication for both preparation and sending", async () => {
    mocks.auth.mockResolvedValue(null);
    expect(await prepareQuoteEmailAction("lead-qa")).toMatchObject({ success: false, error: "Vui lòng đăng nhập lại." });
    expect(await sendQuoteEmailAction({})).toMatchObject({ success: false, error: "Vui lòng đăng nhập lại." });
    expect(mocks.access).not.toHaveBeenCalled();
  });

  it("returns a safe permission error without exposing server internals", async () => {
    mocks.access.mockRejectedValue(new ForbiddenError("Không được gửi báo giá."));
    expect(await prepareQuoteEmailAction("lead-qa")).toEqual({ success: false, error: "Không được gửi báo giá." });
  });
});
