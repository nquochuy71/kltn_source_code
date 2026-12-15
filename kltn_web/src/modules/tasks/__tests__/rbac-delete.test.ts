import { beforeEach, expect, it, vi } from "vitest";
import { deleteTask, deleteTasks } from "../actions";
import { requirePermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/actor", () => ({ getActor: vi.fn(async () => ({ userId: "u", role: "ACCOUNTANT", roles: ["TEAM_LEAD"] })) }));
vi.mock("@/lib/rbac", () => ({ requirePermission: vi.fn(), hasEffectivePermission: vi.fn(async () => false), getSubordinateUserIds: vi.fn(async () => []) }));
vi.mock("@/lib/db", () => {
  const task = { findMany: vi.fn(), updateMany: vi.fn(async () => ({ count: 1 })) };
  return { prisma: { task, $transaction: vi.fn((run: (tx: { task: typeof task }) => unknown) => run({ task })) } };
});
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requirePermission).mockResolvedValue(undefined);
});

it("denies both delete entry points before querying tasks when permission is revoked", async () => {
  vi.mocked(requirePermission).mockRejectedValue(new Error("Denied tasks.delete"));
  expect((await deleteTask("task")).ok).toBe(false);
  expect((await deleteTasks(["task"])).ok).toBe(false);
  expect(prisma.task.findMany).not.toHaveBeenCalled();
  expect(prisma.task.updateMany).not.toHaveBeenCalled();
});

it("allows an accountant with a custom role to delete an assigned task", async () => {
  vi.mocked(prisma.task.findMany).mockResolvedValue([{ id: "task", assigneeId: "u" }] as never);
  expect((await deleteTask("task")).ok).toBe(true);
  expect(requirePermission).toHaveBeenCalledWith("u", "ACCOUNTANT", "tasks.delete");
  expect(prisma.task.updateMany).toHaveBeenCalledWith({
    where: { id: { in: ["task"] }, deletedAt: null }, data: { deletedAt: expect.any(Date) },
  });
});

it("rejects an entire batch if any record is outside scope", async () => {
  vi.mocked(prisma.task.findMany).mockResolvedValue([{ id: "a", assigneeId: "u" }, { id: "b", assigneeId: "other" }] as never);
  expect((await deleteTasks(["a", "b"])).ok).toBe(false);
  expect(prisma.task.updateMany).not.toHaveBeenCalled();
});
