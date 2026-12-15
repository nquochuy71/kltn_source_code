import { describe, expect, it } from "vitest";
import { normalizeCanonicalToolCall } from "../tools/tool-contract";

describe("canonical AI tool contract", () => {
  it("chuẩn hóa query_records trước khi Zod và Policy Engine xử lý", () => {
    expect(normalizeCanonicalToolCall({
      name: "query_records",
      args: {
        resource: "employees",
        aggregate: "count",
        limit: "25",
        active: "true",
      },
    })).toEqual({
      name: "query_records",
      args: {
        resource: "employee",
        action: "read",
        aggregate: { operation: "count" },
        limit: 25,
        active: true,
      },
    });
  });

  it("chỉ bổ sung aggregate từ router khi model chưa truyền", () => {
    expect(normalizeCanonicalToolCall({
      name: "query_records",
      args: { resource: "invoice" },
    }, { aggregateOperation: "count" }).args).toMatchObject({
      action: "read",
      resource: "invoice",
      aggregate: { operation: "count" },
    });

    expect(normalizeCanonicalToolCall({
      name: "query_records",
      args: { resource: "invoice", aggregate: { operation: "sum", field: "amount" } },
    }, { aggregateOperation: "count" }).args.aggregate).toEqual({
      operation: "sum",
      field: "amount",
    });
  });

  it("chuẩn hóa alias resource nhân sự mở rộng", () => {
    expect(normalizeCanonicalToolCall({
      name: "query_records",
      args: { resource: "timekeeping_logs" },
    }).args).toMatchObject({ resource: "attendance", action: "read" });
    expect(normalizeCanonicalToolCall({
      name: "query_records",
      args: { resource: "wfh_requests" },
    }).args).toMatchObject({ resource: "remote_work_request", action: "read" });
  });

  it("normalizes legacy multi-employee attendance filters", () => {
    expect(normalizeCanonicalToolCall({
      name: "query_records",
      args: {
        resource: "attendance",
        assigneeId: ["Nguyễn Văn An", "Cấp dưới"],
      },
    }).args).toEqual({
      resource: "attendance",
      action: "read",
      employeeReferences: ["Nguyễn Văn An", "Cấp dưới"],
    });

    expect(normalizeCanonicalToolCall({
      name: "query_records",
      args: {
        resource: "attendance",
        search: "Nguyễn Văn An, Cấp dưới",
      },
    }).args.employeeReferences).toEqual(["Nguyễn Văn An", "Cấp dưới"]);
  });

  it("chuẩn hóa alias resource CRM mở rộng", () => {
    expect(normalizeCanonicalToolCall({
      name: "query_records",
      args: { resource: "opportunities" },
    }).args).toMatchObject({ resource: "lead", action: "read" });
    expect(normalizeCanonicalToolCall({
      name: "query_records",
      args: { resource: "contacts" },
    }).args).toMatchObject({ resource: "contact", action: "read" });
    expect(normalizeCanonicalToolCall({
      name: "query_records",
      args: { resource: "onboarding" },
    }).args).toMatchObject({ resource: "customer_onboarding", action: "read" });
  });

  it("chuẩn hóa alias resource dịch vụ và hạng mục hợp đồng", () => {
    expect(normalizeCanonicalToolCall({
      name: "query_records",
      args: { resource: "services" },
    }).args).toMatchObject({ resource: "service_catalog", action: "read" });
    expect(normalizeCanonicalToolCall({
      name: "query_records",
      args: { resource: "customer_services" },
    }).args).toMatchObject({ resource: "customer_service", action: "read" });
    expect(normalizeCanonicalToolCall({
      name: "query_records",
      args: { resource: "contract_items" },
    }).args).toMatchObject({ resource: "contract_service_item", action: "read" });
  });

  it("chuẩn hóa alias resource vận hành và SOP", () => {
    expect(normalizeCanonicalToolCall({
      name: "query_records",
      args: { resource: "checklist_items" },
    }).args).toMatchObject({ resource: "task_checklist", action: "read" });
    expect(normalizeCanonicalToolCall({
      name: "query_records",
      args: { resource: "sop_templates" },
    }).args).toMatchObject({ resource: "task_template", action: "read" });
    expect(normalizeCanonicalToolCall({
      name: "query_records",
      args: { resource: "task_returns" },
    }).args).toMatchObject({ resource: "task_revert", action: "read" });
  });

  it("đọc mảng dashboard từ JSON string nhưng giữ nguyên chuỗi không hợp lệ", () => {
    expect(normalizeCanonicalToolCall({
      name: "manage_dynamic_dashboard",
      args: { widgets: "[{\"type\":\"metric\"}]", filters: "not-json" },
    }).args).toEqual({
      widgets: [{ type: "metric" }],
      filters: "not-json",
    });
  });

  it("chuẩn hóa alias hiển thị và công nợ trong dashboard", () => {
    const normalized = normalizeCanonicalToolCall({
      name: "manage_dynamic_dashboard",
      args: {
        widgets: [{
          type: "metric",
          displayConfig: { format: "money" },
          queryPlan: {
            resource: "invoice",
            aggregate: { operation: "sum", field: "amount_due" },
          },
        }],
      },
    });

    expect(normalized.args.widgets).toEqual([{
      type: "metric",
      displayConfig: { format: "currency" },
      queryPlan: {
        resource: "invoice",
        aggregate: { operation: "sum", field: "remainingAmount" },
      },
    }]);
  });

  it("preserves explicit feature removals and omits provider nulls instead of enabling features", () => {
    const normalized = normalizeCanonicalToolCall({ name: "manage_dynamic_dashboard", args: { widgets: [{ type: "table", displayConfig: { exportExcel: false, pagination: false, sorting: null, filters: [] } }] } });
    expect(normalized.args.widgets).toEqual([{ type: "table", displayConfig: { exportExcel: false, pagination: false, filters: [] } }]);
  });

  it("normalizes new analytical options without discarding explicit removals", () => {
    const normalized = normalizeCanonicalToolCall({ name: "manage_dynamic_dashboard", args: { widgets: [
      { type: "metric", displayConfig: { comparison: false, trend: null, drillDown: false } },
      { type: "table", displayConfig: { exportPdf: false, columnPicker: null, columns: [{ key: "name", header: "Name", hidden: null }] } },
      { type: "line_chart", displayConfig: { series: [{ key: "amount", name: "Revenue", queryPlan: null, valueField: null, parametersSchema: null }] } },
    ] } });
    expect(normalized.args.widgets).toEqual([
      { type: "metric", displayConfig: { comparison: false, drillDown: false } },
      { type: "table", displayConfig: { exportPdf: false, columns: [{ key: "name", header: "Name" }] } },
      { type: "line_chart", displayConfig: { series: [{ key: "amount", name: "Revenue" }] } },
    ]);
  });
});
