import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ auth: vi.fn(), user: vi.fn(), permission: vi.fn(), document: vi.fn(), actor: vi.fn(), invoice: vi.fn(), download: vi.fn(), audit: vi.fn(), redirect: vi.fn(), notFound: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/rbac", () => ({ hasEffectivePermission: mocks.permission }));
vi.mock("@/lib/db", () => ({ prisma: { user: { findUnique: mocks.user }, vatDemoInvoice: { findUnique: mocks.document }, invoice: { findFirst: mocks.invoice }, auditLog: { create: mocks.audit } } }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect, notFound: mocks.notFound }));
vi.mock("../misa-access", () => ({ requireMisaActor: mocks.actor }));
vi.mock("../misa-service", () => ({ downloadMisaInvoice: mocks.download }));
import LegacyDocumentPage from "@/app/finance-documents/vat-demo/[id]/page";
import DocumentPage from "@/app/finance-documents/invoices/[id]/page";
import { GET } from "@/app/api/finance/invoices/[id]/misa/download/route";
import { MisaApiError } from "../misa-client";
const id = "7d0f5713-e1f6-41ec-95b1-1a3cb0de1379";
beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ user: { id: "u" } });
  mocks.user.mockResolvedValue({ id: "u", role: "FINANCE", active: true, deletedAt: null });
  mocks.permission.mockResolvedValue(true);
  mocks.document.mockResolvedValue({ invoiceId: "internal-id", invoice: { deletedAt: null, customer: { deletedAt: null } } });
  mocks.redirect.mockImplementation(() => { throw new Error("REDIRECT"); });
  mocks.notFound.mockImplementation(() => { throw new Error("NOT_FOUND"); });
  mocks.actor.mockResolvedValue({ id: "u" }); mocks.invoice.mockResolvedValue({ id: "internal-id" });
  mocks.download.mockResolvedValue({ content: Buffer.from("%PDF-provider-only"), filename: "MISA-TEST.pdf", mime: "application/pdf" });
});
describe("retired local VAT document URLs", () => {
  it.each([LegacyDocumentPage, DocumentPage])("redirects old bookmarks to the MISA workflow without rendering or issuing", async (page) => {
    await expect(page({ params: Promise.resolve({ id }) })).rejects.toThrow("REDIRECT");
    expect(mocks.redirect).toHaveBeenCalledWith("/finance/invoices/internal-id#misa-invoice");
    expect(mocks.download).not.toHaveBeenCalled();
  });
  it("rejects invalid/missing documents and deleted invoices", async () => {
    await expect(LegacyDocumentPage({ params: Promise.resolve({ id: "bad" }) })).rejects.toThrow("NOT_FOUND");
    expect(mocks.document).not.toHaveBeenCalled();
    mocks.document.mockResolvedValue(null);
    await expect(LegacyDocumentPage({ params: Promise.resolve({ id }) })).rejects.toThrow("NOT_FOUND");
  });
  it("requires active DB user and finance.view, even for old URLs", async () => {
    mocks.permission.mockResolvedValue(false);
    await expect(DocumentPage({ params: Promise.resolve({ id }) })).rejects.toThrow("NOT_FOUND");
    expect(mocks.document).not.toHaveBeenCalled();
    mocks.permission.mockResolvedValue(true); mocks.user.mockResolvedValue({ active: false });
    await expect(DocumentPage({ params: Promise.resolve({ id }) })).rejects.toThrow("NOT_FOUND");
  });
});
function get(format = "Pdf", disposition = "attachment") {
  return GET(new Request(`http://localhost/api/finance/invoices/internal-id/misa/download?format=${format}&disposition=${disposition}`), { params: Promise.resolve({ id: "internal-id" }) });
}
describe("MISA-only PDF/XML viewing and downloading", () => {
  it.each(["attachment", "inline"])("returns actual provider PDF bytes with disposition %s", async (disposition) => {
    const response = await get("Pdf", disposition);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("%PDF-provider-only");
    expect(response.headers.get("content-disposition")).toContain(disposition);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(mocks.actor).toHaveBeenCalledWith("finance.view");
    expect(mocks.download).toHaveBeenCalledWith("internal-id", "Pdf");
  });
  it("forces XML to download rather than rendering active content", async () => {
    const response = await get("Xml", "inline"); expect(response.headers.get("content-disposition")).toContain("attachment");
  });
  it("does not fall back to a local PDF when MISA cannot provide one", async () => {
    mocks.download.mockRejectedValue(new MisaApiError("TLS_ERROR", "DOWNLOAD"));
    const response = await get();
    expect(response.status).toBe(400); expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.text()).toContain("TLS_ERROR"); expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("blocks downloads on revoked permission or missing invoice", async () => {
    mocks.actor.mockRejectedValue(new Error("Không có quyền")); expect((await get()).status).toBe(400);
    expect(mocks.download).not.toHaveBeenCalled();
    mocks.actor.mockResolvedValue({ id: "u" }); mocks.invoice.mockResolvedValue(null); expect((await get()).status).toBe(400);
    expect(mocks.download).not.toHaveBeenCalled();
  });
  it("validates format and disposition before provider access", async () => {
    expect((await get("Html")).status).toBe(400); expect((await get("Pdf", "invalid")).status).toBe(400);
    expect(mocks.download).not.toHaveBeenCalled();
  });
});
