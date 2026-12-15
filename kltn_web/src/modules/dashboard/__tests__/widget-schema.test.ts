import { describe, expect, it } from "vitest";
import {
  DashboardFiltersSchema,
  DashboardWidgetsSchema,
  getDashboardWidgetsJsonSchema,
} from "../widget-schema";

const metricWidget = {
  id: "overdue_count",
  type: "metric",
  title: "Số hóa đơn quá hạn",
  gridSpan: { cols: 6, rows: 1 },
  queryPlan: { resource: "invoice", action: "read", invoiceStatus: "OVERDUE" },
  resultMode: "total",
  displayConfig: {
    valueField: "value",
    format: "number",
    colorScheme: "rose",
  },
};

describe("DashboardWidgetsSchema", () => {
  it("chấp nhận widget đúng hợp đồng chung", () => {
    expect(DashboardWidgetsSchema.parse([metricWidget])).toHaveLength(1);
  });

  it("từ chối kiểu model tự đặt trong displayConfig thay vì type chuẩn", () => {
    const invalid = {
      ...metricWidget,
      resultMode: "rows",
      displayConfig: { type: "pie", key: "status", value: "amount" },
    };

    expect(DashboardWidgetsSchema.safeParse([invalid]).success).toBe(false);
  });

  it("vẫn từ chối grid span ngoài tập giá trị dù schema provider được rút gọn", () => {
    const invalid = {
      ...metricWidget,
      gridSpan: { cols: 5, rows: 1 },
    };

    expect(DashboardWidgetsSchema.safeParse([invalid]).success).toBe(false);
  });

  it("sinh JSON Schema portable từ chính Zod contract", () => {
    const schema = getDashboardWidgetsJsonSchema();
    const serialized = JSON.stringify(schema);

    expect(schema.type).toBe("array");
    expect(serialized).toContain("donut_chart");
    expect(serialized).toContain("bar_chart");
    expect(serialized).not.toContain("oneOf");
    expect(serialized).not.toContain('"const"');
    expect(serialized).not.toContain("$schema");
  });

  it("chấp nhận bộ lọc period có mặc định từ trước đến nay", () => {
    expect(DashboardFiltersSchema.parse([{
      key: "period",
      label: "Thời gian",
      type: "period",
      default: "all_time",
    }])).toHaveLength(1);
  });

  it("exposes table page size and supported filter keys in the schema used by AI", () => {
    const serialized = JSON.stringify(getDashboardWidgetsJsonSchema());
    expect(serialized).toContain("pageSize");
    for (const key of ["pagination", "sorting", "exportExcel"]) expect(serialized).toContain(key);
    expect(serialized).toContain("attendanceStatus");
    const table = { ...metricWidget, type: "table", resultMode: "rows", displayConfig: { columns: [{ key: "number", header: "Invoice" }], pageSize: 25, filters: ["search", "invoiceStatus"] } };
    expect(DashboardWidgetsSchema.safeParse([table]).success).toBe(true);
    expect(DashboardWidgetsSchema.safeParse([{ ...table, displayConfig: { ...table.displayConfig, pageSize: 101 } }]).success).toBe(false);
    expect(DashboardWidgetsSchema.safeParse([{ ...table, displayConfig: { ...table.displayConfig, filters: ["rawSql"] } }]).success).toBe(false);
  });

  it("requires actual options for select filters and valid default dates", () => {
    expect(DashboardFiltersSchema.safeParse([{ key: "status", type: "select", label: "Status" }]).success).toBe(false);
    expect(DashboardFiltersSchema.safeParse([{ key: "date", type: "date", label: "Date", default: "2026-02-30" }]).success).toBe(false);
    expect(DashboardFiltersSchema.safeParse([{ key: "departmentId", type: "department", label: "Department" }]).success).toBe(true);
  });

  it("exposes optional analytical capabilities to AI and validates series and trend boundaries", () => {
    const schema = JSON.stringify(getDashboardWidgetsJsonSchema());
    for (const key of ["line_chart", "area_chart", "stacked_bar", "comparison", "trend", "columnPicker", "exportPdf", "drillDown", "hidden"]) expect(schema).toContain(key);
    const chart = { ...metricWidget, type: "stacked_bar", resultMode: "rows", displayConfig: { categoryField: "status", series: [{ key: "a", name: "A" }, { key: "b", name: "B" }] } };
    expect(DashboardWidgetsSchema.safeParse([chart]).success).toBe(true);
    for (const series of [[{ key: "a", name: "A" }], [{ key: "a", name: "A" }, { key: "a", name: "B" }], [{ key: "__proto__", name: "A" }, { key: "b", name: "B" }]]) expect(DashboardWidgetsSchema.safeParse([{ ...chart, displayConfig: { ...chart.displayConfig, series } }]).success).toBe(false);
    expect(DashboardWidgetsSchema.safeParse([{ ...chart, type: "donut_chart" }]).success).toBe(false);
    for (const points of [1, 13]) expect(DashboardWidgetsSchema.safeParse([{ ...metricWidget, displayConfig: { trend: { points } } }]).success).toBe(false);
    expect(DashboardWidgetsSchema.safeParse([{ ...metricWidget, displayConfig: { comparison: false, trend: false, drillDown: false } }]).success).toBe(true);
  });
});
