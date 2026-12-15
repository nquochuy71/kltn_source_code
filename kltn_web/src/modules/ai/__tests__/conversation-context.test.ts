import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("../query-plan", () => ({ executeReadQueryPlan: vi.fn() }));
import { accessibleAiHistory, buildAiChart, refreshReferencedData } from "../conversation-context";
import { executeReadQueryPlan } from "../query-plan";
import type { AiAccessContext } from "../permissions";

const access: AiAccessContext = { userId: "demo", role: "FINANCE", permissions: new Set(["finance.view"]),
  allowedDomains: new Set(["system", "knowledge", "finance"]) };
const plan = { resource: "payment", action: "read", aggregate: { operation: "groupBy", field: "period" } };
const snapshot = { resource: "payment", queryPlan: plan, aggregate: { operation: "groupBy", groups: [{ key: "2026-09", value: 99 }] } };
const history = [{ id: "m1", role: "assistant" as const, domain: "finance", content: "99 triệu", groundedData: snapshot }];
beforeEach(() => vi.clearAllMocks());
describe("owned conversational data references", () => {
  it("keeps user attachment requests as context without treating metadata as ERP data", async () => {
    const message = { id: "file-user", role: "user" as const, content: "Chỉ tóm tắt phần 1", groundedData: {
      kind: "document_attachment", document: { name: "a.pdf", format: "pdf", size: 100, warnings: [] },
    } };
    expect(accessibleAiHistory([message], access)).toEqual([message]);
    await expect(refreshReferencedData(message.id, [message], access)).rejects.toThrow("Không tìm thấy");
    expect(executeReadQueryPlan).not.toHaveBeenCalled();
  });
  it("redacts historical values and excludes inaccessible/rejected domains", () => {
    const filtered = accessibleAiHistory([...history,
      { id: "m2", role: "assistant", domain: "hr", content: "Lương" },
      { id: "m3", role: "assistant", domain: "system", status: "rejected", content: "Lỗi" },
    ], access);
    expect(filtered).toHaveLength(1);
    expect(filtered[0].content).not.toContain("99");
  });
  it("replays the stored plan with current rights, not the old snapshot or model numbers", async () => {
    vi.mocked(executeReadQueryPlan).mockResolvedValue({
      resource: "payment", action: "read", scopeApplied: true, total: 2, rowCount: 0, results: [],
      aggregate: { operation: "groupBy", field: "period", groups: [{ key: "2026-09", value: 12 }] },
    });
    const refreshed = await refreshReferencedData("m1", history, access);
    expect(executeReadQueryPlan).toHaveBeenCalledWith(plan, access);
    expect(buildAiChart(refreshed.data, "m1").points).toEqual([{ label: "2026-09", value: 12 }]);
  });
  it("rejects a foreign reference, missing query or revoked access before replay", async () => {
    await expect(refreshReferencedData("foreign", history, access)).rejects.toThrow("Không tìm thấy");
    await expect(refreshReferencedData("m1", history, { ...access, permissions: new Set() })).rejects.toThrow("không còn quyền");
    await expect(refreshReferencedData("m1", [{ ...history[0], groundedData: { resource: "payment" } }], access)).rejects.toThrow("chưa lưu truy vấn");
    expect(executeReadQueryPlan).not.toHaveBeenCalled();
  });
  it("asks to select/group a metric rather than guessing amounts from detailed rows", () => {
    expect(() => buildAiChart({ resource: "invoice", results: [{ amount: 10, paidAmount: 3 }] }, "m1")).toThrow("chưa có chỉ tiêu");
    expect(() => buildAiChart({ resource: "payment", aggregate: { operation: "groupBy", groups: [] } }, "m1")).toThrow("chưa có chỉ tiêu");
  });
  it("refreshes every source of an overview for explanations, but does not silently chart only its last metric", async () => {
    vi.mocked(executeReadQueryPlan).mockResolvedValue({ resource: "payment", action: "read", scopeApplied: true, total: 2, rowCount: 0, results: [], aggregate: { operation: "count", value: 2 } });
    const multi = [{ ...history[0], groundedData: { ...snapshot, querySources: [
      { resource: "payment", queryPlan: { ...plan, aggregate: { operation: "count" } } },
      { resource: "payment", queryPlan: plan },
    ] } }];
    const fresh = await refreshReferencedData("m1", multi, access);
    expect(executeReadQueryPlan).toHaveBeenCalledTimes(2);
    expect(fresh.data.sourceResults).toHaveLength(2);
    expect(() => buildAiChart(fresh.data, "m1")).toThrow("tổng hợp nhiều truy vấn");
  });
});
