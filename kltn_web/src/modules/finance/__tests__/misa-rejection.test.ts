import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ issue: {} as Record<string, unknown>, request: vi.fn(), audit: vi.fn() }));
vi.mock("@/lib/db", () => {
  const tx = {
    $queryRaw: vi.fn(), auditLog: { create: mocks.audit },
    misaInvoiceIssue: {
      findUnique: async () => ({ ...mocks.issue }),
      findUniqueOrThrow: async () => ({ ...mocks.issue }),
      update: async ({ data }: { data: Record<string, unknown> }) => {
        for (const [key, value] of Object.entries(data)) {
          mocks.issue[key] = value && typeof value === "object" && "increment" in value
            ? Number(mocks.issue[key]) + Number(value.increment) : value;
        }
        return { ...mocks.issue };
      },
    },
  };
  return { prisma: { ...tx, $transaction: async (run: (value: unknown) => unknown) => run(tx) } };
});
vi.mock("../misa-config", () => ({ getMisaConfig: () => ({ accountKey: "test-account", series: "1K26TYY" }) }));
vi.mock("@/lib/rbac", () => ({ hasEffectivePermission: vi.fn() }));
vi.mock("../misa-client", async (original) => ({ ...await original<typeof import("../misa-client")>(), misaRequest: mocks.request }));
import { syncMisaInvoice } from "../misa-service";
import { MisaApiError } from "../misa-client";
import { isDefinitiveMisaRejection, isMisaPublicationLocked, misaFailureMessage } from "../misa-outcome";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.issue = {
    id: "test-ref", invoiceId: "test-invoice", environment: "TEST", accountKey: "test-account", series: "1K26TYY",
    status: "UNKNOWN", errorCode: "InvalidInvoiceDate", transactionId: null, invoiceNo: null,
    attemptedAt: new Date("2026-10-15"), nextRunAt: null, reconcileAttempts: 4, payloadHash: "test-hash",
  };
  mocks.request.mockResolvedValue({ Success: true, Data: "[]" });
});

describe("MISA explicit date rejection", () => {
  it("classifies a date rejection as definitive without treating uncertainty or duplicates as safe to retry", () => {
    expect(isDefinitiveMisaRejection("InvalidInvoiceDate")).toBe(true);
    for (const code of ["TIMEOUT", "UNCONFIRMED_PUBLISH_RESULT", "DuplicateInvoiceRefID", "InvoiceDuplicated", "Exception"]) {
      expect(isDefinitiveMisaRejection(code)).toBe(false);
    }
    expect(misaFailureMessage("InvalidInvoiceDate")).toContain("ngày hóa đơn cuối cùng");
  });

  it("recovers a historical explicit rejection after a successful empty lookup, without another publishing POST", async () => {
    expect(await syncMisaInvoice("test-invoice", "test-actor")).toMatchObject({ status: "FAILED", errorCode: "InvalidInvoiceDate", lastCheckError: null });
    expect(isMisaPublicationLocked(mocks.issue as { status: string })).toBe(false);
    expect(mocks.request).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.stringContaining("/invoice/status?inputType=2"), ["test-ref"]);
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "finance.misa.statusChecked", userId: "test-actor" }) }));
  });

  it.each(["TIMEOUT", "DuplicateInvoiceRefID"])("keeps %s locked even when the lookup finds no invoice", async (code) => {
    mocks.issue.errorCode = code;
    expect(await syncMisaInvoice("test-invoice", "test-actor")).toMatchObject({ status: "UNKNOWN", lastCheckError: "PROVIDER_NOT_FOUND" });
    expect(isMisaPublicationLocked(mocks.issue as { status: string })).toBe(true);
  });

  it("does not unlock a rejected request that already has a provider identifier", async () => {
    mocks.issue.transactionId = "provider-id";
    expect(await syncMisaInvoice("test-invoice", "test-actor")).toMatchObject({ status: "UNKNOWN", lastCheckError: "PROVIDER_NOT_FOUND" });
  });

  it("does not use a failed lookup as proof of absence", async () => {
    mocks.request.mockRejectedValue(new MisaApiError("TIMEOUT", "STATUS"));
    expect(await syncMisaInvoice("test-invoice", "test-actor")).toMatchObject({ status: "UNKNOWN", lastCheckError: "TIMEOUT" });
  });

  it("accepts a matching issued status ahead of any historical error", async () => {
    mocks.request.mockResolvedValue({ Success: true, Data: JSON.stringify([{ RefID: "test-ref", InvSeries: "1K26TYY", TransactionID: "provider-id", InvNo: "00000001", PublishStatus: 1, IsDelete: false }]) });
    expect(await syncMisaInvoice("test-invoice", "test-actor")).toMatchObject({ status: "ISSUED", transactionId: "provider-id", errorCode: null });
    expect(isMisaPublicationLocked(mocks.issue as { status: string })).toBe(true);
  });
});
