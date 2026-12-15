import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ auth: vi.fn(), actor: vi.fn(), permission: vi.fn(), invoice: vi.fn(), issue: vi.fn(), config: vi.fn(), check: vi.fn(), prepare: vi.fn(), preview: vi.fn(), draft: vi.fn(), publish: vi.fn(), sync: vi.fn(), revalidate: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/db", () => ({ prisma: { user: { findUnique: mocks.actor }, invoice: { findFirst: mocks.invoice }, misaInvoiceIssue: { findUnique: mocks.issue } } }));
vi.mock("@/lib/rbac", () => ({ requirePermission: mocks.permission }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("../misa-config", () => ({ getMisaConfig: mocks.config }));
vi.mock("../misa-service", () => ({ checkMisaSetup: mocks.check, prepareMisaInvoice: mocks.prepare, previewMisaInvoice: mocks.preview, previewMisaDraft: mocks.draft, publishMisaInvoice: mocks.publish, syncMisaInvoice: mocks.sync, misaIssueView: () => null }));
import { checkMisaSetupAction, getMisaInvoiceAction, prepareMisaInvoiceAction, previewMisaInvoiceAction, publishMisaInvoiceAction, syncMisaInvoiceAction } from "../misa-actions";
const input = { invoiceId: "i", refId: "7d0f5713-e1f6-41ec-95b1-1a3cb0de1379", payloadHash: "a".repeat(64), sandboxConfirmed: true };
const date = { invoiceDate: "2026-11-20" };
beforeEach(() => {
  vi.resetAllMocks(); mocks.auth.mockResolvedValue({ user: { id: "u", role: "CEO" } });
  mocks.actor.mockResolvedValue({ id: "u", role: "FINANCE", active: true, deletedAt: null });
  mocks.invoice.mockResolvedValue({ id: "i" });
  mocks.config.mockReturnValue({ series: "1K26TYY", password: "never-expose", clientSecret: "never-expose" });
});
describe("MISA action boundaries", () => {
  it("uses DB role and finance.invoice for all provider operations", async () => {
    await checkMisaSetupAction(); await previewMisaInvoiceAction({ invoiceId: "i", date }); await prepareMisaInvoiceAction({ invoiceId: "i", date }); await publishMisaInvoiceAction(input); await syncMisaInvoiceAction({ invoiceId: "i" });
    expect(mocks.permission).toHaveBeenCalledTimes(5);
    for (const call of mocks.permission.mock.calls) expect(call).toEqual(["u", "FINANCE", "finance.invoice"]);
    expect(mocks.publish).toHaveBeenCalledWith("i", input.refId, input.payloadHash, "u");
    expect(mocks.preview).toHaveBeenCalledWith("i", "u", date);
  });
  it("never returns credentials through context", async () => {
    const result = await getMisaInvoiceAction({ invoiceId: "i" });
    expect(result.success).toBe(true); expect(JSON.stringify(result)).not.toContain("never-expose");
    expect(mocks.permission).toHaveBeenCalledWith("u", "FINANCE", "finance.view");
  });
  it.each([null, { id: "u", active: false }, { id: "u", active: true, deletedAt: new Date() }])("rejects missing/inactive/deleted accounts", async (actor) => {
    mocks.actor.mockResolvedValue(actor); expect((await publishMisaInvoiceAction(input)).success).toBe(false); expect(mocks.publish).not.toHaveBeenCalled();
  });
  it("blocks revoked permissions and unsigned sandbox confirmation", async () => {
    mocks.permission.mockRejectedValue(new Error("Không có quyền"));
    expect((await previewMisaInvoiceAction({ invoiceId: "i", date })).success).toBe(false); expect(mocks.preview).not.toHaveBeenCalled();
    expect((await prepareMisaInvoiceAction({ invoiceId: "i", date })).success).toBe(false); expect(mocks.prepare).not.toHaveBeenCalled();
    expect((await publishMisaInvoiceAction({ ...input, sandboxConfirmed: false })).success).toBe(false);
    expect((await publishMisaInvoiceAction({ ...input, SignType: 5 })).success).toBe(false);
    expect((await publishMisaInvoiceAction({ ...input, payload: {} })).success).toBe(false); expect(mocks.publish).not.toHaveBeenCalled();
  });
  it("allows a view-only preview without a date but requires an explicit date for publication preparation", async () => {
    expect((await previewMisaInvoiceAction({ invoiceId: "i" })).success).toBe(true);
    expect(mocks.preview).toHaveBeenCalledWith("i", "u", undefined);
    expect(mocks.prepare).not.toHaveBeenCalled();
    expect((await previewMisaInvoiceAction({ invoiceId: "i", date: { invoiceDate: "" } })).success).toBe(false);
    expect((await prepareMisaInvoiceAction({ invoiceId: "i" })).success).toBe(false);
    expect((await prepareMisaInvoiceAction({ invoiceId: "i", date: { invoiceDate: "" } })).success).toBe(false);
    expect(mocks.prepare).not.toHaveBeenCalled();
    expect((await previewMisaInvoiceAction({ invoiceId: "i", date })).success).toBe(true);
    expect(mocks.preview).toHaveBeenCalledWith("i", "u", date);
    expect((await prepareMisaInvoiceAction({ invoiceId: "i", date })).success).toBe(true);
    expect(mocks.prepare).toHaveBeenCalledWith("i", "u", date);
  });
  it("exposes a disabled integration without hiding previously saved state", async () => {
    mocks.config.mockImplementation(() => { throw new Error("MISA test chưa bật"); });
    const result = await getMisaInvoiceAction({ invoiceId: "i" });
    expect(result).toMatchObject({ success: true, data: { ready: false, reason: "MISA test chưa bật" } });
  });
});
