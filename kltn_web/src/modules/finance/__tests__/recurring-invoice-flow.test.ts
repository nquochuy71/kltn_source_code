import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const mocks = vi.hoisted(() => ({
  contractFindMany: vi.fn(),
  invoiceFindFirst: vi.fn(),
  invoiceCreate: vi.fn(),
  audit: vi.fn(),
  creationAudit: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    $transaction: async (run: (tx: unknown) => unknown) => run({ invoice: { create: mocks.invoiceCreate }, auditLog: { create: mocks.creationAudit } }),
    contract: { findMany: mocks.contractFindMany },
    invoice: {
      findFirst: mocks.invoiceFindFirst,
      create: mocks.invoiceCreate,
    },
  },
}));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/lib/push", () => ({ notify: vi.fn() }));

import { generateInvoicesFromContracts } from "../service";

function recurringContract(overrides: Record<string, unknown> = {}) {
  return {
    id: "contract-1",
    customerId: "customer-1",
    contractCode: "HD-001",
    status: "ACTIVE",
    deletedAt: null,
    contractType: "DINH_KY",
    docType: "HOP_DONG",
    billingCycle: "THANG",
    effectiveAt: new Date("2026-01-01T00:00:00+07:00"),
    serviceStartAt: new Date("2026-01-01T00:00:00+07:00"),
    expireAt: new Date("2026-12-31T23:59:59+07:00"),
    serviceEndAt: null,
    terminationDate: null,
    grossFee: 1_500_000n,
    netFee: 1_400_000n,
    recurringNetFee: 1_000_000n,
    vatPercent: 8,
    paymentTerms: "Thanh toan trong 10 ngay",
    customer: {
      name: "Cong ty A",
      customerType: "DOANH_NGHIEP",
    },
    children: [],
    ...overrides,
  };
}

describe("recurring invoice generation flow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.contractFindMany.mockResolvedValue([recurringContract()]);
    mocks.invoiceFindFirst.mockResolvedValue(null);
    mocks.invoiceCreate.mockResolvedValue({ id: "invoice-1" });
    mocks.audit.mockResolvedValue(undefined);
  });

  it("previews with the production eligibility rules without writing data", async () => {
    const result = await generateInvoicesFromContracts("2026-09", {
      source: "CRON",
      dryRun: true,
    });

    expect(result).toMatchObject({
      count: 1,
      scannedCount: 1,
      skippedCount: 0,
      failedCount: 0,
    });
    expect(mocks.invoiceFindFirst).toHaveBeenCalledOnce();
    expect(mocks.invoiceCreate).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("creates one draft invoice with deterministic business fields", async () => {
    const result = await generateInvoicesFromContracts("2026-09", {
      actorUserId: "user-1",
      source: "MANUAL",
    });

    expect(result.count).toBe(1);
    expect(mocks.invoiceCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        customerId: "customer-1",
        contractId: "contract-1",
        amount: 1_080_000n,
        period: "2026-09",
        status: "DRAFT",
        generationKey: "RECURRING:contract-1:2026-09",
        issueDate: null,
        dueDate: null,
      }),
      select: { id: true },
    });
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({
      userId: "user-1",
      action: "finance.recurringInvoices.generate",
      entityId: "2026-09",
    }));
    expect(mocks.creationAudit).toHaveBeenCalledWith({ data: expect.objectContaining({ userId: "user-1", action: "finance.invoice.createDraft", entityId: "invoice-1" }) });
  });

  it("uses the latest applicable addendum price and payment term", async () => {
    mocks.contractFindMany.mockResolvedValue([
      recurringContract({
        children: [{
          grossFee: 2_000_000n,
          netFee: 1_800_000n,
          recurringNetFee: 1_800_000n,
          effectiveAt: new Date("2026-08-01"), signedAt: null, expireAt: null, serviceEndAt: null, terminationDate: null, accumulateToParent: false,
          vatPercent: 10,
          paymentTerms: "Thanh toan trong 30 ngay",
        }],
      }),
    ]);

    await generateInvoicesFromContracts("2026-09");

    expect(mocks.invoiceCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        amount: 1_980_000n,
        vatPercent: 10,
        dueDate: null,
      }),
    }));
  });

  it("skips an invoice that already exists for the contract and period", async () => {
    mocks.invoiceFindFirst.mockResolvedValue({ id: "existing-invoice" });

    const result = await generateInvoicesFromContracts("2026-09");

    expect(result).toMatchObject({ count: 0, skippedCount: 1, failedCount: 0 });
    expect(result.skipped[0]?.reason).toBe("Hợp đồng đã có hóa đơn trong kỳ này.");
    expect(mocks.invoiceCreate).not.toHaveBeenCalled();
  });

  it("skips legacy totals until a cycle fee is explicitly configured, including dry-run", async () => {
    mocks.contractFindMany.mockResolvedValue([recurringContract({ recurringNetFee: null })]);
    for (const dryRun of [false, true]) {
      const result = await generateInvoicesFromContracts("2026-09", { dryRun });
      expect(result).toMatchObject({ count: 0, skippedCount: 1 });
      expect(result.skipped[0].reason).toContain("phí mỗi kỳ");
    }
    expect(mocks.invoiceCreate).not.toHaveBeenCalled();
  });

  it("isolates a contract write failure and reports it in the batch result", async () => {
    mocks.invoiceCreate.mockRejectedValue(new Error("database unavailable"));

    const result = await generateInvoicesFromContracts("2026-09");

    expect(result).toMatchObject({ count: 0, skippedCount: 0, failedCount: 1 });
    expect(result.failed[0]).toMatchObject({
      contractId: "contract-1",
      reason: "database unavailable",
    });
    expect(mocks.audit).toHaveBeenCalledOnce();
  });
  it("treats a concurrent unique-key conflict as a skip, not a new draft", async () => {
    mocks.invoiceCreate.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "6.1.0", meta: { target: ["generationKey"] } }));
    expect(await generateInvoicesFromContracts("2026-09")).toMatchObject({ count: 0, skippedCount: 1, failedCount: 0 });
    expect(mocks.creationAudit).not.toHaveBeenCalled();
  });
  it("continues creating other drafts when one contract fails", async () => {
    mocks.contractFindMany.mockResolvedValue([recurringContract(), recurringContract({ id: "contract-2", contractCode: "HD-002" })]);
    mocks.invoiceCreate.mockRejectedValueOnce(new Error("write failed")).mockResolvedValueOnce({ id: "invoice-2" });
    const result = await generateInvoicesFromContracts("2026-09", { source: "CRON" });
    expect(result).toMatchObject({ count: 1, failedCount: 1 });
    expect(result.created[0]).toMatchObject({ contractId: "contract-2", invoiceId: "invoice-2" });
  });
  it("preserves the recurring reservation of a deleted invoice instead of disguising it as a race", async () => {
    mocks.invoiceFindFirst.mockResolvedValue({ id: "deleted", deletedAt: new Date("2026-10-01") });
    const result = await generateInvoicesFromContracts("2026-09");
    expect(result).toMatchObject({ count: 0, skippedCount: 1 });
    expect(result.skipped[0].reason).toContain("kiểm tra lịch sử");
    expect(mocks.invoiceCreate).not.toHaveBeenCalled();
  });
  it("does not mistake an unrelated unique violation for a successful recurring reservation", async () => {
    mocks.invoiceCreate.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("other unique failure", { code: "P2002", clientVersion: "6.1.0", meta: { target: ["id"] } }));
    expect(await generateInvoicesFromContracts("2026-09")).toMatchObject({ count: 0, skippedCount: 0, failedCount: 1 });
  });
});
