import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import type { Actor } from "@/lib/actor";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/push", () => ({ notify: vi.fn().mockResolvedValue(undefined) }));
import { effectiveGrossFee, recurringContractValue, renewContract, setContractStatus } from "../service";

describe("contract renewal database lifecycle", () => {
  const key = randomUUID();
  const actor: Actor = { userId: `contract-005-${key}`, role: "CEO", roles: ["CEO"] };
  let customerId: string;
  beforeAll(async () => {
    await prisma.user.create({ data: { id: actor.userId, email: `contract-005-${key}@example.com`, name: "Contract QA", passwordHash: "test", role: "CEO" } });
    customerId = (await prisma.customer.create({ data: { name: "Contract 005 fixture", fileCode: `QC005-${key}`, serviceStatus: "ACTIVE" } })).id;
  });
  afterAll(async () => {
    if (customerId) {
      const ids = (await prisma.contract.findMany({ where: { customerId }, select: { id: true } })).map((c) => c.id);
      await prisma.auditLog.deleteMany({ where: { OR: [{ userId: actor.userId }, { entityId: { in: ids } }] } });
      await prisma.contract.deleteMany({ where: { customerId } });
      await prisma.customer.delete({ where: { id: customerId } });
    }
    await prisma.user.deleteMany({ where: { id: actor.userId } });
  });
  async function main(end = "2025-12-31") {
    return prisma.contract.create({ data: {
      customerId, docType: "HOP_DONG", status: "ACTIVE", templateKind: "hkd", contractType: "DINH_KY",
      effectiveAt: new Date("2025-01-01"), serviceStartAt: new Date("2025-01-01"), expireAt: new Date(end),
      billingCycle: "THANG", recurringNetFee: 2_000_000n, vatPercent: 8, grossFee: 2_160_000n, currency: "VND", paymentTerms: "Thanh toán đầu tháng",
      items: { create: { order: 0, name: "Base", unit: "Tháng", period: "1", unitPrice: 2_000_000n, scopeIncluded: "Bookkeeping" } },
    } });
  }
  it("serializes duplicate clicks and carries the replacement plus supplemental fee into a draft", async () => {
    const old = await main();
    for (const extra of [false, true]) await prisma.contract.create({ data: {
      customerId, parentContractId: old.id, docType: "PHU_LUC", status: "ACTIVE", effectiveAt: new Date("2025-06-01"),
      accumulateToParent: extra, vatPercent: 8, recurringNetFee: extra ? 500_000n : 3_000_000n, grossFee: extra ? 540_000n : 3_240_000n,
      billingCycle: "THANG", currency: "VND", items: { create: { order: 0, name: extra ? "BHXH" : "Updated base", unit: "Tháng", period: "1", unitPrice: extra ? 500_000n : 3_000_000n } },
    } });
    const results = await Promise.all([renewContract(actor, old.id), renewContract(actor, old.id)]);
    expect(results[0].id).toBe(results[1].id);
    const renewed = await prisma.contract.findUniqueOrThrow({ where: { id: results[0].id }, include: { items: true } });
    expect(renewed).toMatchObject({ status: "DRAFT", templateKind: "company", parentContractId: old.id, billingCycle: "THANG", recurringNetFee: 3_500_000n, grossFee: 45_360_000n, paymentTerms: "Thanh toán đầu tháng" });
    expect(renewed.items.every((item) => item.period === "12")).toBe(true);
    expect(renewed.items.map((it) => it.name)).toEqual(["Updated base", "BHXH"]);
    expect(renewed.serviceStartAt?.toISOString()).toContain("2026-01-01");
    expect(renewed.expireAt?.toISOString()).toContain("2026-12-31");
    expect((await prisma.contract.findUniqueOrThrow({ where: { id: old.id } })).status).toBe("ACTIVE");
    await setContractStatus(actor, renewed.id, "ACTIVE");
    expect((await prisma.contract.findUniqueOrThrow({ where: { id: old.id } })).status).toBe("RENEWED");
  });
  it("keeps the running term active when activation of a future successor is attempted", async () => {
    const old = await main("2099-12-31");
    const next = await renewContract(actor, old.id);
    await expect(setContractStatus(actor, next.id, "ACTIVE")).rejects.toThrow("Chưa đến ngày");
    expect((await prisma.contract.findUniqueOrThrow({ where: { id: old.id } })).status).toBe("ACTIVE");
    expect((await prisma.contract.findUniqueOrThrow({ where: { id: next.id } })).status).toBe("DRAFT");
  });
  it("adds the old and new rates over their respective billing cycles", async () => {
    const original = await main();
    const contract = await prisma.contract.update({ where: { id: original.id }, data: {
      recurringNetFee: 4_000_000n, grossFee: 48_000_000n, vatPercent: 0,
    } });
    await prisma.contract.create({ data: {
      customerId, parentContractId: contract.id, docType: "PHU_LUC", contractType: "DINH_KY",
      status: "ACTIVE", effectiveAt: new Date("2025-07-01"), recurringNetFee: 5_000_000n, vatPercent: 0,
    } });
    expect(await recurringContractValue(contract, new Date("2025-08-01"))).toEqual({
      currentNet: 5_000_000n, committedGross: 54_000_000n,
    });
  });

  it("ignores draft/future appendix prices in the current commercial value", async () => {
    const old = await main("2099-12-31");
    await prisma.contract.create({ data: { customerId, parentContractId: old.id, docType: "PHU_LUC", status: "DRAFT", effectiveAt: new Date("2025-01-01"), grossFee: 999n } });
    await prisma.contract.create({ data: { customerId, parentContractId: old.id, docType: "PHU_LUC", status: "ACTIVE", effectiveAt: new Date("2099-01-01"), grossFee: 999n } });
    expect(await effectiveGrossFee(old)).toBe(2_160_000n);
  });
});
