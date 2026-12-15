import { describe, it, expect, vi } from "vitest";

const findTasks = vi.hoisted(() => vi.fn());

// Mock server-only if needed in test environment
vi.mock("server-only", () => ({}));
vi.mock("@/modules/ops/gate-config", () => ({ getGateTemplateIds: async () => new Set<string>() }));
vi.mock("@/lib/db", () => ({
  prisma: {
    task: { findMany: findTasks, count: vi.fn() },
    systemSetting: { findMany: vi.fn() },
    taskTemplate: { findMany: vi.fn() },
  },
}));

import type { Role } from "@prisma/client";
import { dueFilter, buildTaskWhere, buildTaskOrderBy, mapToBoardTasks, type BoardTaskRow } from "../query-util";

describe("Task Query Util & Filter Builder (Task 2.3)", () => {
  const fixedNow = new Date("2026-09-18T10:00:00.000Z"); // VN: 17:00:00 ngày 18/09/2026

  it("mở đổi trạng thái việc giao tay độc lập và khóa việc tổng dựa trên bước con hiện có", async () => {
    const standalone: BoardTaskRow = {
      id: "standalone",
      title: "Việc giao tay",
      type: "ADHOC_JOB",
      parentTaskId: null,
      period: "2026-09",
      status: "TODO",
      requiresReview: false,
      dueAt: null,
      completedAt: null,
      phase: null,
      templateCode: null,
      customer: null,
      assignee: null,
      parentTask: null,
      children: [],
    };
    findTasks.mockResolvedValueOnce([{
      parentTaskId: "group",
      phase: 1,
      status: "DONE",
      requiresReview: false,
      isGate: false,
      templateCode: null,
      templateId: null,
      startedAt: null,
    }]);

    const rows = await mapToBoardTasks([
      standalone,
      { ...standalone, id: "group" },
      { ...standalone, id: "sop", type: "CATEGORY_JOB" },
    ]);

    expect(findTasks).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { parentTaskId: { in: ["standalone", "group", "sop"] }, deletedAt: null },
    }));
    expect(rows.map(row => [row.id, row.statusIsAutomatic])).toEqual([
      ["standalone", false], ["group", true], ["sop", true],
    ]);
  });

  describe("dueFilter", () => {
    it("trả về dueAt rỗng khi không có filter due hay range", () => {
      const res = dueFilter({}, fixedNow);
      expect(res).toEqual({});
    });

    it("xử lý due=today theo múi giờ VN (GMT+7)", () => {
      const res = dueFilter({ due: "today" }, fixedNow);
      expect(res.dueAt).toBeDefined();
      const filter = res.dueAt as { gte: Date; lt: Date };
      expect(filter.gte instanceof Date).toBe(true);
      expect(filter.lt instanceof Date).toBe(true);
      expect(filter.lt.getTime() - filter.gte.getTime()).toBe(86_400_000);
    });

    it("xử lý due=overdue loại trừ DONE và SUBMITTED", () => {
      const res = dueFilter({ due: "overdue" }, fixedNow);
      expect(res.dueAt).toEqual({ lt: fixedNow });
      expect(res.status).toEqual({ notIn: ["DONE", "SUBMITTED", "DELIVERED"] });
    });

    it("xử lý from / to khoảng ngày cụ thể", () => {
      const res = dueFilter({ from: "2026-09-01", to: "2026-09-10" }, fixedNow);
      const filter = res.dueAt as { gte: Date; lt: Date };
      expect(filter.gte).toEqual(new Date("2026-09-01T00:00:00+07:00"));
      expect(filter.lt).toEqual(new Date(new Date("2026-09-10T00:00:00+07:00").getTime() + 86_400_000));
    });
  });

  describe("buildTaskWhere (Task 1.1)", () => {
    const mockUser: { id: string; role: Role } = { id: "u-123", role: "ACCOUNTANT" };

    it("luôn lọc parentTaskId là null (chỉ hiển thị Parent Jobs)", () => {
      const where = buildTaskWhere({}, mockUser, ["u-123"], fixedNow);
      expect(where.deletedAt).toBeNull();
      expect(where.parentTaskId).toBeNull();
    });

    it("áp dụng period filter", () => {
      const where = buildTaskWhere({ period: "2026-09" }, mockUser, null, fixedNow);
      expect(where.period).toBe("2026-09");
    });

    it("áp dụng category filter", () => {
      const where = buildTaskWhere({ category: "ACC" }, mockUser, null, fixedNow);
      expect(where.AND).toEqual(
        expect.arrayContaining([
          {
            OR: [{ categoryId: "ACC" }, { category: { is: { code: "ACC" } } }],
          },
        ]),
      );
    });

    it("áp dụng đa lựa chọn assignee và customer", () => {
      const where = buildTaskWhere(
        { assignee: "u-1,u-2", customer: "c-1,c-2" },
        mockUser,
        null,
        fixedNow,
      );
      expect(where.assigneeId).toEqual({ in: ["u-1", "u-2"] });
      expect(where.customerId).toEqual({ in: ["c-1", "c-2"] });
    });

    it("xây dựng OR search bao gồm cả tìm kiếm theo bước con (children.some)", () => {
      const where = buildTaskWhere({ q: "Kê khai" }, mockUser, null, fixedNow);
      expect(where.OR).toEqual([
        { title: { contains: "Kê khai", mode: "insensitive" } },
        { customer: { is: { name: { contains: "Kê khai", mode: "insensitive" } } } },
        { customer: { is: { fileCode: { contains: "Kê khai", mode: "insensitive" } } } },
        {
          children: {
            some: {
              deletedAt: null,
              OR: [
                { templateCode: { contains: "Kê khai", mode: "insensitive" } },
                { title: { contains: "Kê khai", mode: "insensitive" } },
              ],
            },
          },
        },
      ]);
    });
  });

  describe("buildTaskOrderBy (Task 3.3)", () => {
    it("mặc định sắp xếp theo dueAt asc và createdAt desc", () => {
      expect(buildTaskOrderBy({})).toEqual([{ dueAt: "asc" }, { createdAt: "desc" }]);
    });

    it("sắp xếp theo dueAt desc", () => {
      expect(buildTaskOrderBy({ sort: "dueAt", dir: "desc" })).toEqual([
        { dueAt: "desc" },
        { createdAt: "desc" },
      ]);
    });

    it("sắp xếp theo customer name", () => {
      expect(buildTaskOrderBy({ sort: "customer", dir: "asc" })).toEqual([
        { customer: { name: "asc" } },
        { dueAt: "asc" },
      ]);
    });

    it("sắp xếp theo period", () => {
      expect(buildTaskOrderBy({ sort: "period", dir: "desc" })).toEqual([
        { period: "desc" },
        { dueAt: "asc" },
      ]);
    });
  });
});
