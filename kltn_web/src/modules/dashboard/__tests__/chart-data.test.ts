import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { buildAggregatedChartData, buildMultiSeriesChartData, chartBounds } from "../components/widgets/chart-data";
import { CartesianChartWidget } from "../components/widgets/CartesianChartWidget";
import { MetricCardWidget } from "../components/widgets/MetricCardWidget";
import type { CartesianChartWidgetConfig } from "../types";
import { DataTableWidget } from "../components/widgets/DataTableWidget";
import { NumberedPagination } from "@/components/ui/numbered-pagination";
import { EmployeePerformanceDashboard } from "../components/EmployeePerformanceDashboard";
import { EMPTY_PERFORMANCE_COUNTS } from "../employee-performance";

vi.mock("../dashboard-actions", () => ({ getDashboardTableAction: vi.fn(), getDashboardDetailsAction: vi.fn() }));

it("renders the performance dashboard with employee controls, sortable totals and zero-work employees", () => {
  const html = renderToStaticMarkup(createElement(EmployeePerformanceDashboard, {
    result: { success: true, rows: [
      { employeeId: "e1", name: "Demo One", code: "E01", total: 4, completed: 3, early: 1, onTime: 1, late: 1, overdue: 1, unfinished: 1 },
      { employeeId: "e2", name: "Demo Two", code: "E02", ...EMPTY_PERFORMANCE_COUNTS },
    ] },
    loading: false, periodFilter: { key: "period", label: "Kỳ", type: "period" }, filters: { period: "2026-11" },
    onPeriodChange: vi.fn(), onApply: vi.fn(), onReset: vi.fn(),
  }));
  expect(html).toContain('value="e2"');
  expect(html).toContain("Tất cả nhân viên");
  expect(html).toContain("Demo One (E01) · Trễ hạn: 1");
  expect(html).toContain('aria-sort="descending"');
  expect(html).toContain("75%");
  expect(html).toContain("0%");
});

describe("buildAggregatedChartData", () => {
  it("gom các dòng cùng nhóm và cộng trường giá trị", () => {
    const result = buildAggregatedChartData({
      widgetId: "invoice_status",
      success: true,
      data: [
        { status: "PAID", amount: 5_000_000 },
        { status: "PAID", amount: 3_000_000 },
        { status: "OVERDUE", amount: 7_000_000 },
      ],
    }, {
      categoryField: "status",
      series: [{ key: "amount", name: "Giá trị hóa đơn" }],
    });

    expect(result).toEqual([
      { category: "PAID", value: 8_000_000 },
      { category: "OVERDUE", value: 7_000_000 },
    ]);
  });

  it("bỏ qua trường lồng nhau để không hiển thị [object Object]", () => {
    const result = buildAggregatedChartData({
      widgetId: "invoice_customer",
      success: true,
      data: [{ customer: { name: "Công ty A" }, amount: 1_000_000 }],
    }, {
      categoryField: "customer",
      series: [{ key: "amount", name: "Giá trị hóa đơn" }],
    });

    expect(result).toEqual([]);
  });

  it("renders the initial table filters, current rows, total and numbered pagination together", () => {
    const html = renderToStaticMarkup(createElement(DataTableWidget, {
      slug: "attendance", widget: { id: "table", type: "table", title: "Attendance", resultMode: "rows", gridSpan: { cols: 12, rows: 1 }, queryPlan: { resource: "attendance", action: "read", limit: 10 }, displayConfig: { columns: [{ key: "employeeName", header: "Nhân viên" }] } },
      result: { widgetId: "table", success: true, data: [{ employeeName: "Employee A" }], pagination: { page: 1, pageSize: 10, total: 29, totalPages: 3 }, filters: [{ key: "search", type: "text", label: "Tìm kiếm" }, { key: "departmentId", type: "department", label: "Phòng ban", options: [{ label: "Kế toán", value: "dep-a" }] }], filterValues: {} },
    }));
    for (const text of ["Employee A", "Tổng cộng 29 bản ghi", "Tìm kiếm", "Phòng ban", "Kế toán", "Áp dụng", 'aria-label="Trang 3"', 'aria-current="page"']) expect(html).toContain(text);
    expect(html).not.toContain("Đang tải");
  });

  it("keeps pagination compact for large totals and disables navigation at boundaries", () => {
    const html = renderToStaticMarkup(createElement(NumberedPagination, { page: 1, totalPages: 100, onChange: () => undefined }));
    expect(html).toContain("…");
    expect(html).toContain('aria-label="Trang 100"');
    expect(html).not.toContain('aria-label="Trang 50"');
    expect(html).toMatch(/aria-label="Trang trước"[^>]*disabled/);
  });

  it("a table and Excel renders no filters, paging or sorting controls; removing Excel removes its button", () => {
    const props = {
      slug: "crm", widget: { id: "table", type: "table" as const, title: "Table", resultMode: "rows" as const, gridSpan: { cols: 12 as const, rows: 1 }, queryPlan: { resource: "customer" as const, action: "read" as const }, displayConfig: { columns: [{ key: "name", header: "Name" }], exportExcel: true, pagination: false, sorting: false, filters: [] } },
      result: { widgetId: "table", success: true, data: [{ name: "Employee" }], filters: [] },
    };
    const html = renderToStaticMarkup(createElement(DataTableWidget, props));
    expect(html).toContain(">Excel</button>");
    expect(html).not.toContain("Bộ lọc dữ liệu");
    expect(html).not.toContain("Phân trang bảng dữ liệu");
    expect(html).not.toContain("aria-sort");
    const withoutExcel = renderToStaticMarkup(createElement(DataTableWidget, { ...props, widget: { ...props.widget, displayConfig: { ...props.widget.displayConfig, exportExcel: false } } }));
    expect(withoutExcel).not.toContain(">Excel</button>");
    expect(withoutExcel).toContain("Employee");
  });

  it("handles multiple series, missing values, ordering and signed stacked bounds", () => {
    const points = buildMultiSeriesChartData({ widgetId: "c", success: true, data: [{ period: "2026-02", a: 4, b: -2 }, { period: "2026-01", a: 0 }, { period: "2026-02", a: 3, b: -1 }] }, { categoryField: "period", categoryOrder: "asc", series: [{ key: "a", name: "A" }, { key: "b", name: "B" }] });
    expect(points).toEqual([{ category: "2026-01", values: [0, null] }, { category: "2026-02", values: [7, -3] }]);
    expect(chartBounds(points, true)).toEqual({ min: -3, max: 7 });
    expect(chartBounds([{ category: "x", values: [0, 0] }], true)).toEqual({ min: 0, max: 1 });
    expect(chartBounds([{ category: "x", values: [5, 7] }], true).max).toBe(12);
  });

  it.each(["bar_chart", "line_chart", "area_chart", "stacked_bar"] as const)("renders %s with finite geometry, actual series and optional drill links", (type) => {
    const widget: CartesianChartWidgetConfig = { id: "c", type, title: "Chart", gridSpan: { cols: 6, rows: 1 }, resultMode: "rows", queryPlan: { resource: "payment", action: "read" }, displayConfig: { categoryField: "period", series: [{ key: "a", name: "A" }, { key: "b", name: "B" }] } };
    const html = renderToStaticMarkup(createElement(CartesianChartWidget, { widget, result: { widgetId: "c", success: true, data: [{ period: "2026-01", a: 0, b: 3 }, { period: "2026-02", a: -1, b: 5 }] }, detailHref: "/details", pointHref: () => "/details/group" }));
    expect(html).not.toMatch(/NaN|Infinity|undefined/);
    expect(html).toContain('href="/details/group"'); expect(html).toContain("2026-02 · B: 5");
    if (type === "area_chart") expect(html).toContain('fill-opacity="0.15"');
  });

  it("shows absolute change against zero and renders no misleading percentage or sample trend", () => {
    const html = renderToStaticMarkup(createElement(MetricCardWidget, { widget: { id: "m", type: "metric", title: "Revenue", queryPlan: { resource: "payment", action: "read" }, gridSpan: { cols: 3, rows: 1 }, resultMode: "total", displayConfig: { valueField: "value", format: "number", colorScheme: "brand" } }, result: { widgetId: "m", success: true, data: [{ value: 20 }], comparison: { previous: 0, difference: 20, percent: null, label: "2026-01", favorable: "increase" }, trend: [{ label: "2026-01", value: 0 }, { label: "2026-02", value: 20 }] } }));
    expect(html).toContain("+20 so với 2026-01 (kỳ trước: 0)");
    expect(html).toContain('aria-label="Xu hướng 2 kỳ"'); expect(html).not.toMatch(/NaN|Infinity/);
  });

  it("renders the column picker, independent PDF button, visible columns and native record link", () => {
    const html = renderToStaticMarkup(createElement(DataTableWidget, { slug: "crm", widget: { id: "t", type: "table", title: "Table", resultMode: "rows", gridSpan: { cols: 12, rows: 1 }, queryPlan: { resource: "customer", action: "read" }, displayConfig: { columnPicker: true, exportPdf: true, exportExcel: false, columns: [{ key: "name", header: "Name" }, { key: "id", header: "Secret hidden column", hidden: true }] } }, result: { widgetId: "t", success: true, data: [{ name: "Demo", id: "a" }], rowLinks: ["/customers/a"] } }));
    expect(html).toContain("Cột"); expect(html).toContain(">PDF</button>"); expect(html).not.toContain(">Excel</button>");
    expect(html).toContain('href="/customers/a"'); expect(html).not.toMatch(/<th[^>]*>Secret hidden column/);
  });
});
