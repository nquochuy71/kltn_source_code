import { beforeEach, describe, expect, it, vi } from "vitest";
import { ForbiddenError } from "@/lib/errors";

const mocks = vi.hoisted(() => ({
  getActor: vi.fn(),
  requirePermission: vi.fn(),
  getMyWorkData: vi.fn(),
  getAdHocCreateOptions: vi.fn(),
}));
vi.mock("@/lib/actor", () => ({ getActor: mocks.getActor }));
vi.mock("@/lib/rbac", () => ({ requirePermission: mocks.requirePermission }));
vi.mock("@/modules/tasks/adhoc-service", () => ({ getAdHocCreateOptions: mocks.getAdHocCreateOptions }));
vi.mock("../service", () => ({ getMyWorkData: mocks.getMyWorkData }));

import { getMyWorkWorkspaceAction } from "../my-work-actions";

const actor = { userId: "staff-1", role: "ACCOUNTANT", roles: ["ACCOUNTANT"] };

describe("my work workspace action", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getActor.mockResolvedValue(actor);
  });

  it("rejects invalid filter payloads before reading data", async () => {
    expect(await getMyWorkWorkspaceAction({ period: 202612 })).toMatchObject({ success: false });
    expect(mocks.getMyWorkData).not.toHaveBeenCalled();
  });

  it("requires current permission before reading work or create options", async () => {
    mocks.requirePermission.mockRejectedValue(new ForbiddenError());
    expect(await getMyWorkWorkspaceAction({})).toMatchObject({ success: false });
    expect(mocks.requirePermission).toHaveBeenCalledWith(actor.userId, actor.role, "tasks.view");
    expect(mocks.getMyWorkData).not.toHaveBeenCalled();
    expect(mocks.getAdHocCreateOptions).not.toHaveBeenCalled();
  });

  it("only exposes workspace fields and the actor's scoped create options", async () => {
    const tasks = [{ id: "task-1", status: "DONE" }];
    const categories = [{ id: "category-1" }];
    const stats = { total: 1, done: 1 };
    const createOptions = { canCreate: true, staff: [], customers: [{ id: "customer-in-scope" }] };
    mocks.getMyWorkData.mockResolvedValue({
      tasks, categories, stats, customers: [{ id: "customer-out-of-scope" }], users: [{ id: "other-staff" }],
    });
    mocks.getAdHocCreateOptions.mockResolvedValue(createOptions);

    expect(await getMyWorkWorkspaceAction({ period: "2026-12", category: "category-1" })).toEqual({
      success: true,
      data: { tasks, categories, stats, createOptions, userId: actor.userId },
    });
    expect(mocks.getMyWorkData).toHaveBeenCalledWith(actor, "2026-12", "category-1", { includeCompleted: true });
  });
});
