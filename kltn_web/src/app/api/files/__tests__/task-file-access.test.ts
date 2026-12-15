import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/actor", () => ({ getActor: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { attachment: { findFirst: vi.fn() } } }));
vi.mock("@/lib/storage", () => ({ loadFile: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/rbac", () => ({ getSubordinateUserIds: vi.fn(async () => []), getCustomerScopeWhere: vi.fn() }));

import { getActor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { loadFile } from "@/lib/storage";
import { GET } from "../[id]/route";

describe("Task file access follows task read scope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getActor).mockResolvedValue({ userId: "worker", role: "ACCOUNTANT", roles: ["ACCOUNTANT"] });
    vi.mocked(loadFile).mockResolvedValue(Buffer.from("test file"));
  });
  const request = () => GET(new Request("http://localhost/api/files/file"), { params: Promise.resolve({ id: "file" }) });
  const attachment = (children: { executorId: string }[], executorId: string | null = null) => ({
    id: "file", storageKey: "test/file", originalName: "result.txt", contentType: "text/plain",
    task: { id: "parent", deletedAt: null, managerId: "manager", assigneeId: "senior", executorId, children },
  });
  it("allows reading parent file when assigned to a child", async () => {
    vi.mocked(prisma.attachment.findFirst).mockResolvedValue(attachment([{ executorId: "worker" }]) as never);
    expect((await request()).status).toBe(200);
    expect(loadFile).toHaveBeenCalledWith("test/file");
  });
  it("denies parent file after child assignment is removed", async () => {
    vi.mocked(prisma.attachment.findFirst).mockResolvedValue(attachment([{ executorId: "other" }]) as never);
    expect((await request()).status).toBe(403);
    expect(loadFile).not.toHaveBeenCalled();
  });
  it("does not grant access to another worker's individual task", async () => {
    vi.mocked(prisma.attachment.findFirst).mockResolvedValue(attachment([], "other") as never);
    expect((await request()).status).toBe(403);
    expect(loadFile).not.toHaveBeenCalled();
  });
});
