import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import type { Actor } from "@/lib/actor";
import { ConflictError, ForbiddenError } from "@/lib/errors";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/push", () => ({ notify: vi.fn() }));
import { contractNoteSchema, contractSchema } from "../schema";
import { saveContract, updateContractNote } from "../service";

describe("direct notes on active contracts", () => {
  const key = randomUUID();
  const actor: Actor = { userId: `contract-notes-${key}`, role: "ACCOUNTANT", roles: ["ACCOUNTANT"] };
  const customerIds: string[] = [];

  beforeAll(async () => {
    await prisma.user.create({ data: {
      id: actor.userId, email: `contract-notes-${key}@example.com`, name: "Contract notes QA",
      passwordHash: "test", role: "ACCOUNTANT", active: true,
    } });
    await prisma.userPermissionOverride.createMany({ data: [
      { userId: actor.userId, permission: "contracts.edit", effect: "ALLOW" },
      { userId: actor.userId, permission: "crm.view_all", effect: "DENY" },
    ] });
    for (const assigned of [true, false]) {
      const customer = await prisma.customer.create({ data: {
        name: "Contract notes fixture", fileCode: `NOTES-${assigned}-${key}`,
        assigneeId: assigned ? actor.userId : null,
      } });
      customerIds.push(customer.id);
    }
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { userId: actor.userId } });
    await prisma.contract.deleteMany({ where: { customerId: { in: customerIds } } });
    await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
    await prisma.user.deleteMany({ where: { id: actor.userId } });
  });

  function createContract(status = "ACTIVE", customerId = customerIds[0]) {
    return prisma.contract.create({ data: {
      customerId, status, docType: "HOP_DONG", contractType: "DINH_KY", templateKind: "company",
      note: "Ghi chú cũ", netFee: 2_000_000n, grossFee: 2_160_000n, vatPercent: 8,
      effectiveAt: new Date("2026-01-01"), expireAt: new Date("2026-12-31"),
      paymentTerms: "Thanh toán đầu tháng", billingCycle: "THANG", recurringNetFee: 2_000_000n,
      items: { create: { order: 0, name: "Kế toán", unitPrice: 2_000_000n, amount: 2_000_000n } },
    }, include: { items: true } });
  }

  it("saves notes without unlocking, preserves financial data and audits before/after", async () => {
    const original = await createContract();
    expect(original.unlockEditable).toBe(false);
    const updated = await updateContractNote(actor, contractNoteSchema.parse({
      id: original.id, note: "  Ghi chú mới  ", expectedNote: original.note,
    }));
    expect(updated.note).toBe("Ghi chú mới");
    const stored = await prisma.contract.findUniqueOrThrow({ where: { id: original.id }, include: { items: true } });
    expect(stored).toEqual({ ...original, note: "Ghi chú mới", updatedAt: stored.updatedAt });
    const log = await prisma.auditLog.findFirstOrThrow({ where: { entityId: original.id, action: "contract.update" } });
    expect(log.userId).toBe(actor.userId);
    expect(JSON.parse(log.detail!)).toEqual({ before: { note: "Ghi chú cũ" }, after: { note: "Ghi chú mới" } });
    await updateContractNote(actor, { id: original.id, note: "Ghi chú mới", expectedNote: "Ghi chú mới" });
    expect(await prisma.auditLog.count({ where: { entityId: original.id } })).toBe(1);
  });

  it("allows clearing a note and then editing an originally null note", async () => {
    const c = await createContract();
    await updateContractNote(actor, contractNoteSchema.parse({ id: c.id, note: "  ", expectedNote: c.note }));
    expect((await prisma.contract.findUniqueOrThrow({ where: { id: c.id } })).note).toBeNull();
    await updateContractNote(actor, { id: c.id, note: "Đã bổ sung", expectedNote: null });
    expect((await prisma.contract.findUniqueOrThrow({ where: { id: c.id } })).note).toBe("Đã bổ sung");
  });

  it("rejects financial injection and full-form edits even on previously unlocked contracts", async () => {
    const c = await createContract();
    await prisma.contract.update({ where: { id: c.id }, data: { unlockEditable: true } });
    expect(contractNoteSchema.safeParse({ id: c.id, note: "Edited", expectedNote: c.note, vatPercent: 0 }).success).toBe(false);
    await expect(saveContract(actor, contractSchema.parse({
      id: c.id, customerId: c.customerId, vatPercent: 0, note: "Edited",
      customerRep: "Representative", signedAt: "2026-01-01", effectiveAt: "2026-01-01", serviceStartAt: "2026-01-01",
      expireAt: "2026-12-31", serviceEndAt: "2026-12-31",
      items: [{ name: "Changed", unitPrice: "1" }],
    }))).rejects.toThrow(ForbiddenError);
    expect((await prisma.contract.findUniqueOrThrow({ where: { id: c.id } })).netFee).toBe(c.netFee);
    expect(await prisma.auditLog.count({ where: { entityId: c.id } })).toBe(0);
  });

  it("checks current edit permission after it is revoked", async () => {
    const c = await createContract();
    const where = { userId_permission: { userId: actor.userId, permission: "contracts.edit" } };
    await prisma.userPermissionOverride.update({ where, data: { effect: "DENY" } });
    try {
      await expect(updateContractNote(actor, { id: c.id, note: "Denied", expectedNote: c.note })).rejects.toThrow(ForbiddenError);
      expect((await prisma.contract.findUniqueOrThrow({ where: { id: c.id } })).note).toBe(c.note);
    } finally {
      await prisma.userPermissionOverride.update({ where, data: { effect: "ALLOW" } });
    }
  });

  it("rejects notes on customers outside the user's scope", async () => {
    const c = await createContract("ACTIVE", customerIds[1]);
    await expect(updateContractNote(actor, { id: c.id, note: "Denied", expectedNote: c.note })).rejects.toThrow(ForbiddenError);
    expect((await prisma.contract.findUniqueOrThrow({ where: { id: c.id } })).note).toBe(c.note);
  });

  it.each(["DRAFT", "EXPIRED", "TERMINATED", "RENEWED"])("does not use the active-note endpoint for %s contracts", async (status) => {
    const c = await createContract(status);
    await expect(updateContractNote(actor, { id: c.id, note: "Denied", expectedNote: c.note })).rejects.toThrow("Trạng thái hợp đồng đã thay đổi");
    expect((await prisma.contract.findUniqueOrThrow({ where: { id: c.id } })).note).toBe(c.note);
  });

  it("prevents concurrent editors from overwriting a newer note", async () => {
    const c = await createContract();
    const results = await Promise.allSettled(["Nội dung A", "Nội dung B"].map((note) =>
      updateContractNote(actor, { id: c.id, note, expectedNote: c.note })));
    const successes = results.filter((result) => result.status === "fulfilled");
    expect(successes).toHaveLength(1);
    const failure = results.find((result) => result.status === "rejected");
    expect(failure?.reason).toBeInstanceOf(ConflictError);
    const stored = await prisma.contract.findUniqueOrThrow({ where: { id: c.id } });
    expect(stored.note).toBe(successes[0].value.note);
    expect(await prisma.auditLog.count({ where: { entityId: c.id } })).toBe(1);
  });
});
