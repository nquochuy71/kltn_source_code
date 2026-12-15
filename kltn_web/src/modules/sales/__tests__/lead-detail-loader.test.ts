import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ access: vi.fn(), scope: vi.fn(), find: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: { lead: { findFirst: mocks.find } } }));
vi.mock("../access", () => ({ requireLeadAccess: mocks.access, leadScope: mocks.scope }));

import { getSalesLeadDetail } from "../lead-detail";

const actor = { id: "viewer-qa", role: "SALES" as const };
const scope = { deletedAt: null, assigneeId: { in: [actor.id, "subordinate-qa"] } };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.access.mockResolvedValue(undefined);
  mocks.scope.mockResolvedValue(scope);
  mocks.find.mockResolvedValue({ id: "lead-qa", value: 110n, createdAt: new Date("2026-11-22"),
    items: [{ id: "item-qa", unitPrice: 100n, amount: 100n }], linkedCustomer: null });
});

describe("loading one opportunity for its detail page", () => {
  it("loads the requested record within the viewer scope and serializes money", async () => {
    const result = await getSalesLeadDetail("lead-qa", actor);
    expect(mocks.access).toHaveBeenCalledWith(actor.id, actor.role, "sales.view");
    expect(mocks.scope).toHaveBeenCalledWith(actor.id, actor.role);
    expect(mocks.find.mock.calls[0][0].where).toEqual({ AND: [{ id: "lead-qa" }, scope] });
    expect(result).toMatchObject({ id: "lead-qa", value: 110, items: [{ unitPrice: 100, amount: 100 }] });
    expect(result?.createdAt).toBeInstanceOf(Date);
  });

  it("does not return a record missing from the authorized scope", async () => {
    mocks.find.mockResolvedValueOnce(null);
    expect(await getSalesLeadDetail("other-lead", actor)).toBeNull();
  });

  it("does not query records when view permission is denied", async () => {
    mocks.access.mockRejectedValueOnce(new Error("Forbidden"));
    await expect(getSalesLeadDetail("lead-qa", actor)).rejects.toThrow("Forbidden");
    expect(mocks.find).not.toHaveBeenCalled();
  });

  it.each(["", "   ", "a".repeat(192)])("rejects an invalid route identifier", async (id) => {
    expect(await getSalesLeadDetail(id, actor)).toBeNull();
    expect(mocks.find).not.toHaveBeenCalled();
  });
});
