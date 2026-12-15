import { describe, expect, it } from "vitest";
import { clarifyAmbiguousChartReference } from "../reference-resolution";
import type { RequestAnalysis } from "../request-analysis";
import type { AiHistoryMessage } from "../history";

const decision: RequestAnalysis = { scope: "in_scope", intent: "visualize", domains: ["finance"],
  resource: "invoice", resolvedQuery: "Vẽ biểu đồ", referenceMessageId: "invoice-result", guideId: null, clarification: null };
const sources: AiHistoryMessage[] = [
  { id: "payment-result", role: "assistant", content: "Bảng thu tiền", groundedData: { resource: "payment", queryPlan: { resource: "payment" } } },
  { id: "invoice-result", role: "assistant", content: "Bảng hóa đơn", groundedData: { resource: "invoice", queryPlan: { resource: "invoice" } } },
];
describe("chart reference grounding", () => {
  it("asks instead of trusting an arbitrary model choice among multiple tables", () => {
    expect(clarifyAmbiguousChartReference("vẽ biểu đó dựa trên dữ liệu đó", sources, decision))
      .toMatchObject({ scope: "unclear", referenceMessageId: null, clarification: expect.stringContaining("bảng 1") });
  });
  it.each(["Vẽ biểu đồ hóa đơn", "vẽ bảng 2", "vẽ bảng số 2", "vẽ bảng2"])("accepts an explicit original-text choice: %s", (message) => {
    expect(clarifyAmbiguousChartReference(message, sources, decision)).toEqual(decision);
  });
  it("does not use a model-rewritten subject as evidence or accept a mismatching ID", () => {
    expect(clarifyAmbiguousChartReference("vẽ bảng thu tiền", sources, decision).scope).toBe("unclear");
  });
  it("keeps a single table usable and does not count its rendered chart as another table", () => {
    const table = sources[1];
    expect(clarifyAmbiguousChartReference("vẽ dữ liệu đó", [table], decision)).toEqual(decision);
    expect(clarifyAmbiguousChartReference("vẽ dữ liệu đó", [table, { ...table, id: "chart", groundedData: { resource: "invoice", visualization: { sourceMessageId: table.id } } }], decision)).toEqual(decision);
  });
  it("asks when a resource name alone cannot choose between two different periods", () => {
    const history = [sources[1], { ...sources[1], id: "other-invoice", groundedData: { resource: "invoice", queryPlan: { resource: "invoice", period: "2026-09" } } }];
    expect(clarifyAmbiguousChartReference("vẽ hóa đơn", history, decision).scope).toBe("unclear");
    expect(clarifyAmbiguousChartReference("vẽ hóa đơn 2026-09", history, { ...decision, referenceMessageId: "other-invoice" }).scope).toBe("in_scope");
  });
});
