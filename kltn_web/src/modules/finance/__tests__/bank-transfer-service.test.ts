import { invoicePaymentStatus } from "../invoice-status";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  lock: vi.fn(), invoiceFind: vi.fn(), invoiceUpdate: vi.fn(), customerFind: vi.fn(), customerUpdate: vi.fn(),
  requestFind: vi.fn(), requestFindUnique: vi.fn(), requestCreate: vi.fn(), requestCancel: vi.fn(),
  transferFind: vi.fn(), transferCreate: vi.fn(), transferUpdate: vi.fn(), transferList: vi.fn(), transferLatest: vi.fn(),
  ledgerFind: vi.fn(), ledgerCreate: vi.fn(), audit: vi.fn(), config: vi.fn(), qr: vi.fn(), emit: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ prisma: {
  user: { findMany: async () => [{ id: "finance", role: "FINANCE" }, { id: "other", role: "SALES" }] },
  invoice: { findUnique: mocks.invoiceFind }, bankTransferTransaction: { findMany: mocks.transferList, findFirst: mocks.transferLatest },
  $transaction: async (run: (tx: unknown) => unknown) => run({
    $queryRaw: mocks.lock,
    invoice: { findUnique: mocks.invoiceFind, update: mocks.invoiceUpdate },
    customer: { findUnique: mocks.customerFind, update: mocks.customerUpdate },
    financePaymentRequest: { findFirst: mocks.requestFind, findUnique: mocks.requestFindUnique, create: mocks.requestCreate, updateMany: mocks.requestCancel },
    bankTransferTransaction: { findUnique: mocks.transferFind, create: mocks.transferCreate, update: mocks.transferUpdate },
    paymentLedger: { findFirst: mocks.ledgerFind, create: mocks.ledgerCreate }, auditLog: { create: mocks.audit },
  }),
} }));
vi.mock("@/lib/rbac", () => ({ hasEffectivePermission: async (id: string) => id === "finance" }));
vi.mock("@/modules/notifications/service", () => ({ NotificationService: { emit: mocks.emit } }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/push", () => ({ notify: vi.fn() }));
vi.mock("../bank-transfer-config", () => ({ getSePayTestConfig: mocks.config, buildSePayQrUrl: mocks.qr }));

import { BankTransferConflictError, createInvoicePaymentRequest, getInvoiceTransferStatus, handleSePayTransfer, listBankTransfers, reconcileBankTransfer } from "../bank-transfer-service";
import type { SePayTransfer } from "../bank-transfer-schema";

const sentAt = new Date("2026-10-13T01:00:00Z");
const createdAt = new Date("2026-10-13T02:00:00Z");
const code = "KL0123456789ABCDEF";
const config = { environment: "TEST", bankName: "MBBank", accountNumber: "TEST123456", holderName: "TEST COMPANY", apiKey: "secret-omitted" };
const request = { id: "qr1", code, invoiceId: "i", customerId: "c", invoiceAmount: 10_000_000n, invoiceSentAt: sentAt, status: "OPEN", bankName: "MBBank", accountNumber: "TEST123456", createdAt };
const event: SePayTransfer = { id: "101", gateway: "MBBank", accountNumber: "TEST123456", transactionDate: new Date("2026-10-14T03:00:00Z"), transferType: "in", transferAmount: 6_000_000n, code, content: `Thanh toan ${code}`, referenceCode: "BANK-101" };
const baseInvoice = { id: "i", customerId: "c", number: "INV-2026-000001", amount: 10_000_000n, paidAmount: 0n, paidDate: null, sentAt, status: "POSTED", isOpening: false, currency: "VND", deletedAt: null, customer: { id: "c", name: "Khách hàng test", deletedAt: null } };

let invoice: typeof baseInvoice;
let saved: Array<Record<string, unknown>>;

beforeEach(() => {
  vi.resetAllMocks();
  invoice = { ...baseInvoice };
  saved = [];
  mocks.config.mockReturnValue(config);
  mocks.qr.mockImplementation((_config, input) => `https://vietqr.app/img?des=${input.code}&amount=${input.amount}`);
  mocks.invoiceFind.mockImplementation(async () => invoice);
  mocks.invoiceUpdate.mockImplementation(async ({ data }) => { Object.assign(invoice, data); return invoice; });
  mocks.customerFind.mockResolvedValue({ id: "c", customerType: "DOANH_NGHIEP", deletedAt: null });
  mocks.requestFindUnique.mockResolvedValue(request);
  mocks.requestFind.mockResolvedValue(request);
  mocks.requestCreate.mockImplementation(async ({ data }) => ({ id: "new-qr", ...data, createdAt }));
  mocks.ledgerFind.mockResolvedValue(null);
  mocks.ledgerCreate.mockImplementation(async ({ data }) => ({ id: `ledger-${mocks.ledgerCreate.mock.calls.length}`, ...data }));
  mocks.transferFind.mockImplementation(async ({ where }) => saved.find((value) => where.id
    ? value.id === where.id : value.externalId === where.provider_environment_externalId.externalId) ?? null);
  mocks.transferCreate.mockImplementation(async ({ data }) => {
    const transfer = { id: `transfer-${saved.length + 1}`, paymentLedgerId: null, createdAt, ...data };
    saved.push(transfer);
    return transfer;
  });
  mocks.transferUpdate.mockImplementation(async ({ where, data }) => {
    const transfer = saved.find((value) => value.id === where.id);
    Object.assign(transfer!, data);
    return transfer;
  });
});

describe("SePay TEST allocation and idempotency", () => {
  it.each([
    [6_000_000n, "PARTIAL", 6_000_000n, 0n],
    [10_000_000n, "PAID", 10_000_000n, 0n],
    [12_000_000n, "PAID", 10_000_000n, 2_000_000n],
  ])("allocates actual receipt %s to %s, keeps only excess prepaid", async (amount, status, allocated, excess) => {
    const result = await handleSePayTransfer({ ...event, transferAmount: amount });
    expect(result.status).toBe("RECORDED");
    expect(invoice.status).toBe("POSTED");
    expect(invoicePaymentStatus(invoice)).toBe(status);
    expect(invoice.paidAmount).toBe(allocated);
    expect(mocks.ledgerCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ amount, prepaidDelta: excess, invoiceId: "i", recordedById: null, paymentChannel: "BANK_TRANSFER" }) });
    if (excess) expect(mocks.customerUpdate).toHaveBeenCalledWith({ where: { id: "c" }, data: { prepaidBalance: { increment: excess } } });
    else expect(mocks.customerUpdate).not.toHaveBeenCalled();
    expect(mocks.transferUpdate).toHaveBeenCalledWith({ where: { id: result.id }, data: expect.objectContaining({ status: "RECORDED", paymentLedgerId: "ledger-1", paymentRequestId: "qr1" }) });
  });
  it("supports multiple partial transfers and credits only the final excess", async () => {
    await handleSePayTransfer(event);
    await handleSePayTransfer({ ...event, id: "102", referenceCode: "BANK-102", transferAmount: 5_000_000n });
    expect(invoice.paidAmount).toBe(10_000_000n);
    expect(invoice.status).toBe("POSTED");
    expect(mocks.customerUpdate).toHaveBeenCalledWith({ where: { id: "c" }, data: { prepaidBalance: { increment: 1_000_000n } } });
    expect(mocks.ledgerCreate).toHaveBeenCalledTimes(2);
  });
  it("a replay is a no-op even after the original receipt changes the invoice", async () => {
    await handleSePayTransfer({ ...event, transferAmount: 12_000_000n });
    const duplicate = await handleSePayTransfer({ ...event, transferAmount: 12_000_000n });
    expect(duplicate.duplicate).toBe(true);
    expect(mocks.emit).toHaveBeenCalledOnce();
    expect(mocks.emit).toHaveBeenCalledWith(expect.objectContaining({ type: "PAYMENT_RECORDED", recipientIds: ["finance", null] }));
    expect(mocks.ledgerCreate).toHaveBeenCalledOnce();
    expect(mocks.customerUpdate).toHaveBeenCalledOnce();
    expect(mocks.transferCreate).toHaveBeenCalledOnce();
  });
  it("rejects a replay using the same ID with a different amount", async () => {
    await handleSePayTransfer(event);
    await expect(handleSePayTransfer({ ...event, transferAmount: 7_000_000n })).rejects.toBeInstanceOf(BankTransferConflictError);
    expect(mocks.ledgerCreate).toHaveBeenCalledOnce();
  });
  it.each([
    { transferType: "out" as const }, { accountNumber: "WRONG-ACCOUNT" }, { gateway: "Vietcombank" },
  ])("ignores an ineligible incoming event %s without debt mutations", async (change) => {
    const result = await handleSePayTransfer({ ...event, ...change });
    expect(result.status).toBe("IGNORED");
    expect(mocks.ledgerCreate).not.toHaveBeenCalled();
    expect(mocks.invoiceUpdate).not.toHaveBeenCalled();
    expect(mocks.requestFindUnique).not.toHaveBeenCalled();
  });
  it.each([
    { code: null, content: "Thanh toan dich vu" },
    { code: null, content: `${code} KLFFFFFFFFFFFFFFFF` },
  ])("queues an unknown or ambiguous code for review, never chooses an oldest invoice", async (change) => {
    const result = await handleSePayTransfer({ ...event, ...change });
    expect(result.status).toBe("PENDING_MATCH");
    expect(mocks.emit).toHaveBeenCalledWith(expect.objectContaining({ type: "BANK_TRANSFER_UNMATCHED" }));
    expect(mocks.ledgerCreate).not.toHaveBeenCalled();
    expect(mocks.invoiceUpdate).not.toHaveBeenCalled();
  });
  it.each([null, { ...request, status: "CANCELLED" }, { ...request, accountNumber: "OLD-ACCOUNT" }])("queues missing, cancelled or old-account requests", async (value) => {
    mocks.requestFindUnique.mockResolvedValue(value);
    expect((await handleSePayTransfer(event)).status).toBe("PENDING_MATCH");
    expect(mocks.ledgerCreate).not.toHaveBeenCalled();
  });
  it.each([
    { status: "DRAFT" }, { deletedAt: new Date() }, { customerId: "other" },
    { amount: 11_000_000n }, { sentAt: new Date("2026-10-14") }, { currency: "USD" }, { isOpening: true },
  ])("queues stale or ineligible invoice snapshots %s", async (change) => {
    Object.assign(invoice, change);
    expect((await handleSePayTransfer(event)).status).toBe("PENDING_MATCH");
    expect(mocks.ledgerCreate).not.toHaveBeenCalled();
  });
  it("queues events if a post-QR manual receipt could be the same bank transfer", async () => {
    mocks.ledgerFind.mockResolvedValue({ id: "manual-payment" });
    const result = await handleSePayTransfer(event);
    expect(result.status).toBe("PENDING_MATCH");
    expect(result.reason).toContain("nhập tay");
    expect(mocks.ledgerFind).toHaveBeenCalledWith({ where: expect.objectContaining({ recordedById: { not: null }, bankTransfer: null, reversedById: null, createdAt: { gte: createdAt } }), select: { id: true } });
    expect(mocks.ledgerCreate).not.toHaveBeenCalled();
  });
  it("fails closed before DB access while integration is disabled", async () => {
    mocks.config.mockImplementation(() => { throw new Error("Test chưa bật"); });
    await expect(handleSePayTransfer(event)).rejects.toThrow("chưa bật");
    expect(mocks.lock).not.toHaveBeenCalled();
  });
});

describe("invoice QR requests and safe response metadata", () => {
  it("reuses the request but builds QR for live remaining amount", async () => {
    invoice.paidAmount = 6_000_000n;
    const data = await createInvoicePaymentRequest("i", "actor");
    expect(data).toEqual(expect.objectContaining({ code, amount: "4000000", environment: "TEST" }));
    expect(data).not.toHaveProperty("apiKey");
    expect(mocks.requestCreate).not.toHaveBeenCalled();
  });
  it("cancels obsolete requests then creates an unguessable correlation code", async () => {
    mocks.requestFind.mockResolvedValue(null);
    const data = await createInvoicePaymentRequest("i", "actor");
    expect(data.code).toMatch(/^KL[A-F0-9]{16}$/);
    expect(mocks.requestCancel).toHaveBeenCalledWith({ where: { invoiceId: "i", status: "OPEN" }, data: { status: "CANCELLED" } });
    expect(mocks.requestCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ customerId: "c", invoiceAmount: 10_000_000n, invoiceSentAt: sentAt }) });
    expect(mocks.audit).toHaveBeenCalledOnce();
  });
  it("cannot create another QR for a settled invoice", async () => {
    invoice.paidAmount = 10_000_000n;
    await expect(createInvoicePaymentRequest("i", "actor")).rejects.toThrow("đầy đủ");
    expect(mocks.requestCreate).not.toHaveBeenCalled();
  });
  it("returns money as exact strings and the latest accepted transfer timestamp", async () => {
    invoice.paidAmount = 6_000_000n;
    mocks.transferLatest.mockResolvedValue({ transactionDate: event.transactionDate });
    const result = await getInvoiceTransferStatus("i");
    expect(result).toEqual(expect.objectContaining({ amount: "10000000", paidAmount: "6000000", remaining: "4000000", latestPaymentAt: event.transactionDate.toISOString() }));
    mocks.transferList.mockResolvedValue([{ ...event, id: "transfer-1", externalId: event.id, amount: event.transferAmount, bankName: event.gateway, status: "RECORDED", matchReason: null, paymentLedger: { invoiceId: "i", invoice: { number: invoice.number } } }]);
    expect((await listBankTransfers())[0]).toEqual(expect.objectContaining({ amount: "6000000", transactionDate: event.transactionDate.toISOString(), invoiceId: "i" }));
  });
});

describe("explicit pending-transfer reconciliation", () => {
  async function queue() { return handleSePayTransfer({ ...event, code: null, content: "Khong co ma" }); }
  it("records a pending event only once against the reviewer's selected invoice", async () => {
    const pending = await queue();
    const input = { transferId: pending.id, invoiceId: "i", note: "Đã xác minh chứng từ và khách hàng" };
    expect(await reconcileBankTransfer(input, "reviewer")).toEqual({ id: pending.id, status: "RECORDED", invoiceId: "i" });
    expect(mocks.ledgerCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ amount: 6_000_000n, invoiceId: "i", recordedById: "reviewer" }) });
    await expect(reconcileBankTransfer(input, "reviewer")).rejects.toThrow("không còn chờ");
    expect(mocks.ledgerCreate).toHaveBeenCalledOnce();
  });
  it("rejects a pending event after the configured receiver has changed", async () => {
    const pending = await queue();
    mocks.config.mockReturnValue({ ...config, accountNumber: "DIFFERENT-ACCOUNT" });
    await expect(reconcileBankTransfer({ transferId: pending.id, invoiceId: "i", note: "Kiểm tra giao dịch" }, "reviewer")).rejects.toThrow("sai tài khoản");
    expect(mocks.ledgerCreate).not.toHaveBeenCalled();
  });
  it("cannot turn an ignored outgoing transfer into a receipt", async () => {
    const ignored = await handleSePayTransfer({ ...event, transferType: "out" });
    await expect(reconcileBankTransfer({ transferId: ignored.id, invoiceId: "i", note: "Kiểm tra giao dịch" }, "reviewer")).rejects.toThrow("không còn chờ");
    expect(mocks.ledgerCreate).not.toHaveBeenCalled();
  });
});
