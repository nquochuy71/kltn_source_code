import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { updateTask } from "../actions";
import { updateTaskDetailAction } from "@/modules/ops/actions";
import { taskCreateSchema } from "../validations";

const mocks = vi.hoisted(() => ({
  task: {
    findUnique: vi.fn(),
    findUniqueOrThrow: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  transaction: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/actor", () => ({
  getActor: vi.fn(async () => ({ userId: "ceo", role: "CEO", roles: ["CEO"] })),
}));
vi.mock("@/lib/db", () => ({ prisma: { task: mocks.task, $transaction: mocks.transaction } }));
vi.mock("@/lib/rbac", () => ({
  hasEffectivePermission: vi.fn(async () => false),
  getSubordinateUserIds: vi.fn(async () => []),
  requirePermission: vi.fn(),
}));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/lib/push", () => ({ notify: vi.fn() }));

function storedTask(type: string | null = "CATEGORY_JOB", customerId: string | null = "customer-a") {
  return {
    id: "task",
    title: "Kê khai thuế",
    type,
    customerId,
    period: "2026-11",
    categoryId: null,
    managerId: "ceo",
    assigneeId: null,
    executorId: null,
    note: null,
    dueAt: null,
    parentTask: null,
  };
}

function loadTask(type?: string | null, customerId?: string | null) {
  const task = storedTask(type, customerId);
  mocks.task.findUnique.mockResolvedValue(task);
  mocks.task.findUniqueOrThrow.mockResolvedValue(task);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  loadTask();
  mocks.task.update.mockResolvedValue({});
  mocks.task.updateMany.mockResolvedValue({ count: 0 });
  mocks.transaction.mockImplementation((run) => run({ task: mocks.task }));
});

afterEach(() => vi.restoreAllMocks());

const entryPoints = [
  {
    name: "TaskPanel FormData action",
    update: async (customerId?: string | null) => {
      const form = new FormData();
      form.set("title", "Kê khai thuế");
      form.set("period", "2026-11");
      form.set("managerId", "ceo");
      form.set("note", "Ghi chú mới");
      if (customerId !== undefined) form.set("customerId", customerId ?? "");
      const result = await updateTask("task", form);
      return { success: result.ok, error: result.error };
    },
  },
  {
    name: "TaskDetailDrawer action",
    update: async (customerId?: string | null) => updateTaskDetailAction("task", {
      note: "Ghi chú mới",
      ...(customerId !== undefined ? { customerId } : {}),
    }),
  },
];

describe.each(entryPoints)("Task customer lock: $name", ({ update }) => {
  it.each(["CATEGORY_JOB", "MONTHLY_JOB", "ADHOC_JOB", "ADHOC_STEP", null])(
    "rejects moving a %s task, even for the CEO, before updating the task or its children",
    async (type) => {
      loadTask(type);
      const result = await update("customer-b");
      expect(result.success).toBe(false);
      expect(result.error).toBe("Không thể thay đổi khách hàng của công việc đã tạo.");
      expect(mocks.task.update).not.toHaveBeenCalled();
      expect(mocks.task.updateMany).not.toHaveBeenCalled();
      expect(mocks.audit).not.toHaveBeenCalled();
    },
  );

  it("rejects clearing an existing customer", async () => {
    expect((await update(null)).success).toBe(false);
    expect(mocks.task.update).not.toHaveBeenCalled();
    expect(mocks.task.updateMany).not.toHaveBeenCalled();
  });

  it("rejects attaching an internal task to a customer after creation", async () => {
    loadTask("ADHOC_JOB", null);
    expect((await update("customer-b")).success).toBe(false);
    expect(mocks.task.update).not.toHaveBeenCalled();
  });

  it.each([undefined, "customer-a"])(
    "saves other fields with customerId %s without rewriting any customer relationship",
    async (customerId) => {
      const result = await update(customerId);
      expect(result.success, result.error).toBe(true);
      expect(mocks.task.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ note: "Ghi chú mới" }),
      }));
      for (const [{ data }] of [...mocks.task.update.mock.calls, ...mocks.task.updateMany.mock.calls]) {
        expect(data).not.toHaveProperty("customerId");
        expect(data).not.toHaveProperty("customer");
      }
      expect(mocks.audit).toHaveBeenCalled();
    },
  );
});

it("still allows selecting a customer when creating a new task", () => {
  const parsed = taskCreateSchema.parse({ title: "Kê khai thuế", customerId: "customer-a" });
  expect(parsed.customerId).toBe("customer-a");
});
