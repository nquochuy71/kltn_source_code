import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ user: vi.fn(), permission: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: { user: { findFirst: mocks.user } } }));
vi.mock("@/lib/rbac", () => ({ hasEffectivePermission: mocks.permission }));
import { requireKnowledgeManager } from "../knowledge-management-access";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.mockResolvedValue({ id: "u1", role: "ACCOUNTANT" });
  mocks.permission.mockResolvedValue(true);
});
describe("knowledge curator live DB permission guard", () => {
  it("requires an active undeleted account and checks ai.configure for its current database role", async () => {
    expect(await requireKnowledgeManager("u1")).toEqual({ id: "u1", role: "ACCOUNTANT" });
    expect(mocks.user).toHaveBeenCalledWith({ where: { id: "u1", active: true, deletedAt: null }, select: { id: true, role: true } });
    expect(mocks.permission).toHaveBeenCalledWith("u1", "ai.configure", "ACCOUNTANT");
  });
  it("refuses blocked/deleted/missing users and missing or revoked curator permissions", async () => {
    mocks.user.mockResolvedValueOnce(null);
    await expect(requireKnowledgeManager("u1")).rejects.toMatchObject({ httpStatus: 403 });
    expect(mocks.permission).not.toHaveBeenCalled();
    mocks.permission.mockResolvedValueOnce(false);
    await expect(requireKnowledgeManager("u1")).rejects.toMatchObject({ httpStatus: 403 });
    expect(await requireKnowledgeManager("u1")).toEqual({ id: "u1", role: "ACCOUNTANT" });
    mocks.permission.mockResolvedValueOnce(false);
    await expect(requireKnowledgeManager("u1")).rejects.toMatchObject({ httpStatus: 403 });
  });
  it("preserves CEO implicit curator access without trusting a cached session role", async () => {
    mocks.user.mockResolvedValueOnce({ id: "u1", role: "CEO" });
    expect((await requireKnowledgeManager("u1")).role).toBe("CEO");
    expect(mocks.permission).not.toHaveBeenCalled();
  });
});
