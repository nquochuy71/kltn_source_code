import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ customer: vi.fn(), create: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { $transaction: async (run: (tx: unknown) => unknown) => run({ customer: { findUnique: mocks.customer }, invoice: { create: mocks.create } }) } }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/push", () => ({ notify: vi.fn() }));
import { createInvoice } from "../service";

describe("manual invoice VAT defaults", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.customer.mockResolvedValue({ customerType: "DOANH_NGHIEP" });
    mocks.create.mockImplementation(async ({ data }) => ({ id: "i", paidAmount: 0n, ...data }));
  });
  it("preserves explicit zero VAT", async () => {
    const result = await createInvoice({ customerId: "c", amount: 1_000_000, issueDate: new Date(), vatPercent: 0 });
    expect(result.vatPercent).toBe(0);
    expect(mocks.create.mock.calls[0][0].data.vatPercent).toBe(0);
    expect(result.status).toBe("DRAFT");
    expect(result.number).toMatch(/^DRAFT-/);
  });
  it("applies the existing default only when VAT is absent", async () => {
    const result = await createInvoice({ customerId: "c", amount: 1_000_000, issueDate: new Date() });
    expect(result.vatPercent).toBe(8);
  });
});
