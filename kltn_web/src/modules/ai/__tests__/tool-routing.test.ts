import { describe, expect, it } from "vitest";
import {
  applyAiToolRouteDefaults,
  getStaticToolNamesForProvider,
  routeAiTools,
} from "../tool-routing";
import type { AiDomain } from "../schema";

const allowed = new Set<AiDomain>([
  "system",
  "knowledge",
  "sales",
  "crm",
  "contracts",
  "tasks",
  "finance",
  "hr",
]);

describe("AI soft tool routing", () => {
  it("không lấy bộ lọc của /analytics trước đó làm điều kiện cho /ask mới", () => {
    const route = routeAiTools("Liệt kê hóa đơn", [{ content: "/analytics Hóa đơn quá hạn" }], allowed, "ask");
    expect(applyAiToolRouteDefaults(route, "query_records", { resource: "invoice", invoiceStatus: "OVERDUE" })).toEqual({ resource: "invoice", action: "read" });
  });
  it("khóa /ask vào các tool chỉ đọc", () => {
    const route = routeAiTools(
      "Cập nhật khách hàng và tạo dashboard công nợ",
      [],
      allowed,
      "ask",
    );

    expect([...route.staticToolNames]).toEqual(["query_records", "search_knowledge"]);
    expect(route.staticToolNames.has("prepare_record_mutation")).toBe(false);
    expect(route.staticToolNames.has("manage_dynamic_dashboard")).toBe(false);
  });

  it("khóa /analytics vào truy vấn dữ liệu chỉ đọc", () => {
    const route = routeAiTools(
      "So sánh công nợ quá hạn theo loại khách hàng",
      [],
      allowed,
      "analytics",
    );

    expect([...route.staticToolNames]).toEqual(["query_records"]);
    expect([...route.compactStaticToolNames]).toEqual(["query_records"]);
    expect(route.requiredToolName).toBe("query_records");
  });

  it("khóa /dashboard và /export vào đúng một tool", () => {
    const dashboard = routeAiTools("Tạo bảng điều hành công nợ", [], allowed, "dashboard");
    const exported = routeAiTools("", [], allowed, "export");

    expect([...dashboard.staticToolNames]).toEqual(["manage_dynamic_dashboard"]);
    expect(dashboard.requiredToolName).toBe("manage_dynamic_dashboard");
    expect([...exported.staticToolNames]).toEqual(["export_report"]);
    expect(exported.requiredToolName).toBe("export_report");
  });

  it("giữ tool đọc nền tảng nhưng không nạp mutation/dashboard cho câu hỏi đếm nhân viên", () => {
    const route = routeAiTools("Đếm số lượng nhân viên trong hệ thống", [], allowed);
    expect([...route.staticToolNames]).toEqual(expect.arrayContaining([
      "query_records",
      "search_knowledge",
    ]));
    expect(route.staticToolNames.has("save_dynamic_tool")).toBe(false);
    expect(route.staticToolNames.has("prepare_record_mutation")).toBe(false);
    expect(route.staticToolNames.has("manage_dynamic_dashboard")).toBe(false);
    expect([...route.queryDomains]).toEqual(["hr"]);
    expect(route.aggregateOperation).toBe("count");
    expect(route.requiredToolName).toBe("query_records");
    expect([...getStaticToolNamesForProvider(route, "ollama")]).toEqual(["query_records"]);
    expect([...getStaticToolNamesForProvider(route, "gemini")]).toEqual(expect.arrayContaining([
      "query_records",
      "search_knowledge",
    ]));
    expect(applyAiToolRouteDefaults(route, "query_records", {
      resource: "employee",
      action: "read",
      limit: 100,
    })).toEqual({
      resource: "employee",
      action: "read",
      limit: 100,
      aggregate: { operation: "count" },
    });
  });

  it("hiểu câu hỏi cách làm là kiến thức, không phải yêu cầu thay đổi dữ liệu", () => {
    const route = routeAiTools("Cách tạo một nhân viên trong hệ thống", [], allowed);
    expect(route.staticToolNames.has("query_records")).toBe(true);
    expect(route.staticToolNames.has("search_knowledge")).toBe(true);
    expect(route.staticToolNames.has("prepare_record_mutation")).toBe(false);
    expect(route.staticToolNames.has("save_dynamic_tool")).toBe(false);
    expect([...route.compactStaticToolNames]).toEqual(["search_knowledge"]);
  });

  it.each([["PDF", "pdf"], ["Word", "docx"], ["Excel", "xlsx"]])("keeps requested %s instead of forcing Excel", (label, format) => {
    const route = routeAiTools(`Xuất bảng này ra ${label}`, [], allowed);
    expect(applyAiToolRouteDefaults(route, "export_report", { format: "xlsx" }).format).toBe(format);
  });

  it("định tuyến yêu cầu xuất bảng gần nhất sang Excel mà không truy vấn lại dữ liệu", () => {
    const route = routeAiTools(
      "Xuất bảng này ra file Excel",
      [{ content: "Kết quả chấm công hôm nay" }],
      allowed,
    );

    expect(route.requiredToolName).toBe("export_report");
    expect([...route.compactStaticToolNames]).toEqual(["export_report"]);
    expect(route.staticToolNames.has("export_report")).toBe(true);
    expect(applyAiToolRouteDefaults(route, "export_report", {})).toEqual({ format: "xlsx" });
  });

  it("không nạp mutation đã gỡ và vẫn giữ các domain tra cứu", () => {
    const route = routeAiTools(
      "Cập nhật khách hàng và kiểm tra công nợ, công việc liên quan",
      [],
      allowed,
    );
    expect(route.staticToolNames.has("prepare_record_mutation")).toBe(false);
    expect([...route.compactStaticToolNames]).toEqual(["query_records"]);
    expect(route.queryDomains).toEqual(new Set<AiDomain>(["crm", "tasks", "finance"]));
  });

  it("dùng ngữ cảnh gần nhất để giữ dashboard tool cho câu hỏi nối tiếp", () => {
    const route = routeAiTools(
      "Sửa lại cái đó và thêm bộ lọc từ trước đến nay",
      [{ content: "Tạo dashboard công nợ theo trạng thái hóa đơn" }],
      allowed,
    );
    expect(route.staticToolNames.has("manage_dynamic_dashboard")).toBe(true);
    expect([...route.compactStaticToolNames]).toEqual(["manage_dynamic_dashboard"]);
    expect(route.queryDomains.has("finance")).toBe(true);
    expect(route.dashboardUpdateFields).toEqual(new Set(["filters"]));
    const widgets = [{ id: "aging_table", queryPlan: { period: "{{period}}" } }];
    expect(applyAiToolRouteDefaults(route, "manage_dynamic_dashboard", {
      action: "update",
      targetDashboard: "tong-quan-cong-no",
      title: "Model tự đổi tiêu đề",
      widgets,
      filters: [{ key: "period", type: "period", default: "all_time" }],
    })).toEqual({
      action: "update",
      targetDashboard: "tong-quan-cong-no",
      widgets,
      filters: [{ key: "period", type: "period", default: "all_time" }],
    });
  });

  it("không cho model tự thêm trạng thái hóa đơn ngoài yêu cầu", () => {
    const totalRoute = routeAiTools("Tổng giá trị hóa đơn hiện tại là bao nhiêu?", [], allowed);
    expect(applyAiToolRouteDefaults(totalRoute, "query_records", {
      resource: "invoice",
      aggregate: { operation: "sum", field: "amount" },
      invoiceStatus: "PAID",
    })).toEqual({
      resource: "invoice",
      action: "read",
      aggregate: { operation: "sum", field: "amount" },
    });

    const overdueRoute = routeAiTools("Liệt kê hóa đơn quá hạn", [], allowed);
    expect(applyAiToolRouteDefaults(overdueRoute, "query_records", {
      resource: "invoice",
    })).toMatchObject({
      resource: "invoice",
      action: "read",
      invoiceStatus: "OVERDUE",
    });
  });

  it("chuẩn hóa trạng thái hợp đồng và loại bỏ active sai resource", () => {
    const route = routeAiTools("Liệt kê hợp đồng đang hoạt động", [], allowed);
    expect(applyAiToolRouteDefaults(route, "query_records", {
      resource: "contract",
      active: true,
    })).toEqual({
      resource: "contract",
      action: "read",
      contractStatus: "ACTIVE",
    });
  });

  it("gắn ngày Việt Nam cho truy vấn nhân sự hỏi hôm nay", () => {
    const route = routeAiTools("Có bao nhiêu nhân viên chưa chấm công hôm nay?", [], allowed);
    const normalized = applyAiToolRouteDefaults(route, "query_records", {
      resource: "employee",
    });

    expect(normalized).toMatchObject({
      resource: "attendance",
      action: "read",
      attendanceStatus: "NOT_CHECKED_IN",
      date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      aggregate: { operation: "count" },
    });
  });

  it("requires a fresh attendance query even when recent history already contains an answer", () => {
    const route = routeAiTools(
      "Tôi cần xem trạng thái chấm công của hai nhân viên này trong hôm nay",
      [{ content: "Nguyễn Văn An và Cấp dưới đều ON_TIME." }],
      allowed,
    );

    expect(route.requiredToolName).toBe("query_records");
    expect(route.queryArgumentOverrides).toMatchObject({
      resource: "attendance",
      date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
  });

  it("ghi đè ngày model đoán bằng biểu thức thời gian của người dùng", () => {
    const route = routeAiTools("Hiện tại có bao nhiêu người đã chấm công?", [], allowed);
    const normalized = applyAiToolRouteDefaults(route, "query_records", {
      resource: "attendance",
      date: "2023-10-16",
    });

    expect(normalized.date).toEqual(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    expect(normalized.date).not.toBe("2023-10-16");
  });

  it("giữ ngày cụ thể do người dùng nhập thay vì ngày model suy đoán", () => {
    const route = routeAiTools("Liệt kê chấm công ngày 15/10/2023", [], allowed);
    const normalized = applyAiToolRouteDefaults(route, "query_records", {
      resource: "attendance",
      date: "2024-01-01",
    });

    expect(normalized.date).toBe("2023-10-15");
  });

  it("định tuyến khách hàng tiềm năng mới sang lead", () => {
    const route = routeAiTools("Có bao nhiêu khách hàng tiềm năng mới?", [], allowed);
    expect(applyAiToolRouteDefaults(route, "query_records", {
      resource: "customer",
    })).toMatchObject({
      resource: "lead",
      action: "read",
      leadStatus: "NEW",
      aggregate: { operation: "count" },
    });
    expect(route.queryDomains).toEqual(new Set<AiDomain>(["sales", "crm"]));
  });

  it("định tuyến người liên hệ chính sang contact", () => {
    const route = routeAiTools("Liệt kê người liên hệ chính của khách hàng", [], allowed);
    expect(applyAiToolRouteDefaults(route, "query_records", {})).toMatchObject({
      resource: "contact",
      action: "read",
      isPrimary: true,
    });
  });

  it("định tuyến hồ sơ tiếp nhận còn thiếu sang customer_onboarding", () => {
    const route = routeAiTools("Khách hàng nào còn thiếu hồ sơ tiếp nhận?", [], allowed);
    expect(applyAiToolRouteDefaults(route, "query_records", {})).toMatchObject({
      resource: "customer_onboarding",
      action: "read",
      documentStatus: "MISSING",
    });
  });

  it("chuẩn hóa thống kê trạng thái tiếp nhận thành groupBy xác định", () => {
    const route = routeAiTools("Thống kê khách hàng theo trạng thái tiếp nhận.", [], allowed);
    expect(applyAiToolRouteDefaults(route, "query_records", {
      resource: "customer",
    })).toEqual({
      resource: "customer_onboarding",
      action: "read",
      aggregate: { operation: "groupBy", field: "onboardingStatus" },
    });
  });

  it("bỏ aggregate và lấy bản ghi gọn khi thống kê tiếp nhận cần tên", () => {
    const route = routeAiTools(
      "Thống kê khách hàng theo trạng thái tiếp nhận bao gồm cả tên khách hàng",
      [],
      allowed,
    );
    expect(applyAiToolRouteDefaults(route, "query_records", {
      resource: "customer_onboarding",
      aggregate: { operation: "groupBy", field: "onboardingStatus" },
      limit: 25,
    })).toEqual({
      resource: "customer_onboarding",
      action: "read",
      summaryOnly: true,
      limit: 100,
    });
  });

  it("định tuyến danh mục dịch vụ đang cung cấp", () => {
    const route = routeAiTools("Liệt kê danh mục dịch vụ đang cung cấp", [], allowed);
    expect(applyAiToolRouteDefaults(route, "query_records", {})).toMatchObject({
      resource: "service_catalog",
      action: "read",
      active: true,
    });
  });

  it("định tuyến dịch vụ khách hàng đang sử dụng", () => {
    const route = routeAiTools("Khách hàng Demo đang sử dụng dịch vụ nào?", [], allowed);
    expect(applyAiToolRouteDefaults(route, "query_records", {})).toMatchObject({
      resource: "customer_service",
      action: "read",
      customerServiceStatus: "ACTIVE",
    });
  });

  it("định tuyến hạng mục dịch vụ trong hợp đồng", () => {
    const route = routeAiTools("Hợp đồng này gồm những dịch vụ nào?", [], allowed);
    expect(applyAiToolRouteDefaults(route, "query_records", {})).toMatchObject({
      resource: "contract_service_item",
      action: "read",
    });
  });

  it("định tuyến checklist chưa hoàn thành sang dữ liệu task", () => {
    const route = routeAiTools("Task này còn thiếu bước nào chưa hoàn thành?", [], allowed);
    expect(applyAiToolRouteDefaults(route, "query_records", {})).toMatchObject({
      resource: "task_checklist",
      action: "read",
      done: false,
    });
    expect([...route.compactStaticToolNames]).toEqual(["query_records"]);
  });

  it("định tuyến quy trình chuẩn đang áp dụng sang task_template thay vì RAG", () => {
    const route = routeAiTools("Liệt kê quy trình chuẩn đang áp dụng trong hệ thống", [], allowed);
    expect(applyAiToolRouteDefaults(route, "query_records", {})).toMatchObject({
      resource: "task_template",
      action: "read",
      active: true,
    });
    expect([...route.compactStaticToolNames]).toEqual(["query_records"]);
  });

  it("chuẩn hóa thống kê đầu việc chuẩn theo nhóm thực hiện", () => {
    const route = routeAiTools("Thống kê đầu việc chuẩn theo nhóm thực hiện", [], allowed);
    expect(applyAiToolRouteDefaults(route, "query_records", {})).toMatchObject({
      resource: "task_template",
      action: "read",
      aggregate: { operation: "groupBy", field: "groupCode" },
    });
  });

  it("định tuyến lý do task bị trả lại sang task_revert", () => {
    const route = routeAiTools("Vì sao task này bị trả lại?", [], allowed);
    expect(applyAiToolRouteDefaults(route, "query_records", {})).toMatchObject({
      resource: "task_revert",
      action: "read",
    });
  });
});
