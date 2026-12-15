import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ request: vi.fn(), invoice: vi.fn(), lock: vi.fn(), upsert: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: {
  $transaction: async (run: (tx: unknown) => unknown) => run({ $queryRaw: mocks.lock, invoice: { findFirst: mocks.invoice }, misaInvoiceIssue: { upsert: mocks.upsert } }),
} }));
vi.mock("../misa-config", () => ({ getMisaConfig: () => ({ accountKey: "synthetic-test-account", series: "1K26TYY" }) }));
vi.mock("../misa-client", async (original) => ({ ...await original<typeof import("../misa-client")>(), misaRequest: mocks.request }));
import { previewMisaDraft, publishMisaInvoice } from "../misa-service";

describe("no inferred dates sent to MISA", () => {
  beforeEach(() => vi.clearAllMocks());
  it("rejects an undated draft preview before any provider request", async () => {
    await expect(previewMisaDraft({ invoiceId: "draft", customerId: "c", sellerName: "", sellerTaxCode: "", sellerAddress: "", sellerPhone: "", sellerBankAccount: "", buyerAddress: "Địa chỉ thử", description: "Dịch vụ thử", issueDate: "", dueDate: "", period: "2026-10", amount: "3300000", netAmount: "3000000", vatPercent: 10, paymentMethod: "CK", referenceCode: "", note: "" }, "tester")).rejects.toThrow();
    expect(mocks.request).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
  it("rejects even a corrupt posted record with no date without queuing or publishing", async () => {
    mocks.invoice.mockResolvedValue({ id: "invoice", status: "POSTED", issueDate: null, currency: "VND", isOpening: false });
    await expect(publishMisaInvoice("invoice", "ref", "hash", "tester")).rejects.toThrow("chọn ngày chứng từ");
    expect(mocks.request).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
});
