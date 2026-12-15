import { describe, it, expect } from "vitest";
import { compareSopTasks } from "../sort-util";
import type { WorkTask } from "../components/WorkBoard";

describe("SOP Task Sequence and Stage Ordering (compareSopTasks)", () => {
  it("orders tasks by template sortOrder first", () => {
    const tasks: Partial<WorkTask>[] = [
      { id: "4", templateCode: "AC-4", sortOrder: 4, title: "Hạch toán mua vào" },
      { id: "1", templateCode: "AC-1", sortOrder: 1, title: "Nhận chứng từ" },
      { id: "14", templateCode: "AC-14", sortOrder: 14, title: "Chốt sổ kế toán" },
      { id: "2", templateCode: "AC-2", sortOrder: 2, title: "Kiểm tra chứng từ" },
    ];

    const sorted = [...tasks].sort(compareSopTasks);
    expect(sorted.map((t) => t.id)).toEqual(["1", "2", "4", "14"]);
  });

  it("orders tasks by alphanumeric templateCode naturally when sortOrder is identical or missing", () => {
    const tasks: Partial<WorkTask>[] = [
      { id: "10", templateCode: "AC-10", sortOrder: null },
      { id: "1", templateCode: "AC-1", sortOrder: null },
      { id: "2", templateCode: "AC-2", sortOrder: null },
      { id: "20", templateCode: "AC-20", sortOrder: null },
      { id: "3", templateCode: "AC-3", sortOrder: null },
    ];

    const sorted = [...tasks].sort(compareSopTasks);
    // Chuẩn alphanumeric: AC-1 -> AC-2 -> AC-3 -> AC-10 -> AC-20
    expect(sorted.map((t) => t.id)).toEqual(["1", "2", "3", "10", "20"]);
  });

  it("prioritizes sortOrder over templateCode string mismatch", () => {
    // Trường hợp mã là KS-3 nhưng sortOrder cấu hình là 3, nằm giữa AC-2 (sortOrder 2) và AC-4 (sortOrder 4)
    const tasks: Partial<WorkTask>[] = [
      { id: "4", templateCode: "AC-4", sortOrder: 4 },
      { id: "3", templateCode: "KS-3", sortOrder: 3 },
      { id: "1", templateCode: "AC-1", sortOrder: 1 },
      { id: "2", templateCode: "AC-2", sortOrder: 2 },
    ];

    const sorted = [...tasks].sort(compareSopTasks);
    expect(sorted.map((t) => t.id)).toEqual(["1", "2", "3", "4"]);
  });

  it("fallbacks to dueAt then createdAt when sortOrder and templateCode are missing or equal", () => {
    const tasks: Partial<WorkTask>[] = [
      { id: "b", dueAt: "2026-03-25T00:00:00.000Z", createdAt: "2026-03-01T00:00:00.000Z" },
      { id: "a", dueAt: "2026-03-20T00:00:00.000Z", createdAt: "2026-03-02T00:00:00.000Z" },
      { id: "c", dueAt: "2026-03-25T00:00:00.000Z", createdAt: "2026-02-28T00:00:00.000Z" },
    ];

    const sorted = [...tasks].sort(compareSopTasks);
    // a due ngày 20 -> trước.
    // Giữa b và c cùng due 25 -> c createdAt 28/02 trước b createdAt 01/03.
    expect(sorted.map((t) => t.id)).toEqual(["a", "c", "b"]);
  });
});
