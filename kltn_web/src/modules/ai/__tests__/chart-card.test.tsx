import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AiChartCard } from "../components/AiChartCard";

describe("inline chart card", () => {
  it("renders labels, exact values, source context and bounded bars", () => {
    const html = renderToStaticMarkup(createElement(AiChartCard, { chart: { type: "bar", title: "Biểu đồ thu tiền", resource: "payment", sourceMessageId: "m1",
      points: [{ label: "Tháng 9", value: 2000 }, { label: "Tháng 10", value: 0 }] } }));
    expect(html).toContain("Biểu đồ thu tiền");
    expect(html).toContain("Tháng 9");
    expect(html).toContain("2.000");
    expect(html).toContain("width:100%");
    expect(html).toContain("width:0%");
    expect(html).toContain("Không lưu dashboard");
    expect(html).toContain("aria-label");
  });
  it("positions negative values left of zero instead of displaying them as positive bars", () => {
    const html = renderToStaticMarkup(createElement(AiChartCard, { chart: { type: "bar", title: "Giá trị", resource: "payment", sourceMessageId: "m1",
      points: [{ label: "Âm", value: -10 }, { label: "Dương", value: 5 }] } }));
    expect(html).toContain("right:50%");
    expect(html).toContain("-10");
    expect(html).toContain("Mốc 0 ở giữa");
  });
});
