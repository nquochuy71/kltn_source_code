import { z } from "zod";
import { ForbiddenError, ValidationError } from "@/lib/errors";
import { ReadQueryPlanSchema } from "@/modules/ai/query-plan";
import { getAiReadResultFields } from "@/modules/ai/resource-registry";
import { chartSources } from "./analytical-service";
import { CATEGORY_FILTERS } from "./detail-links";
import { dashboardFilterValuesSchema, materializeDashboardQueryPlan } from "./table-service";
import type { TableWidgetConfig, WidgetConfig } from "./types";

export const detailSelectionSchema = z.object({
  category: z.union([z.string().min(1).max(200), z.boolean()]).optional(),
  seriesKey: z.string().trim().min(1).max(100).optional(),
  tableFilters: dashboardFilterValuesSchema.optional(),
}).strict();

const HEADERS: Record<string, string> = {
  name: "Tên", title: "Tên", referenceCode: "Mã", number: "Số hóa đơn", contractCode: "Mã hợp đồng", customerName: "Khách hàng",
  employeeName: "Nhân viên", employeeCode: "Mã nhân viên", departmentName: "Phòng ban", positionName: "Vị trí", email: "Email", taxCode: "Mã số thuế",
  status: "Trạng thái", serviceStatus: "Trạng thái dịch vụ", customerType: "Loại khách hàng", amount: "Số tiền", paidAmount: "Đã thanh toán", remainingAmount: "Còn lại", grossFee: "Tổng phí",
  date: "Ngày", issueDate: "Ngày lập", dueDate: "Hạn thanh toán", dueAt: "Hạn công việc", paidDate: "Ngày thu", effectiveAt: "Hiệu lực từ", expireAt: "Hết hạn",
  period: "Kỳ", checkInTime: "Giờ vào", checkOutTime: "Giờ ra", workHours: "Giờ làm", workMode: "Hình thức", leaveTypeLabel: "Loại ngày nghỉ",
  startDate: "Từ ngày", endDate: "Đến ngày", daysCount: "Số ngày", reason: "Lý do", kind: "Loại khoản thu", workDate: "Ngày làm việc", companyName: "Công ty",
  phone: "Điện thoại", contactName: "Người liên hệ", serviceName: "Dịch vụ", code: "Mã", active: "Đang hoạt động", done: "Hoàn thành", isRequired: "Bắt buộc", groupCode: "Nhóm", createdAt: "Ngày tạo",
};
const COLUMNS: Record<string, string[]> = {
  customer: ["referenceCode", "name", "taxCode", "serviceStatus"], task: ["title", "customerName", "period", "status", "dueAt"],
  invoice: ["number", "customerName", "issueDate", "dueDate", "amount", "paidAmount", "status"], payment: ["customerName", "period", "amount", "kind", "paidDate"],
  contract: ["contractCode", "customerName", "status", "grossFee", "effectiveAt", "expireAt"], employee: ["name", "employeeCode", "departmentName", "positionName", "email"],
  attendance: ["employeeName", "departmentName", "date", "status", "checkInTime", "checkOutTime", "workHours"],
  leave_request: ["employeeName", "leaveTypeLabel", "startDate", "endDate", "daysCount", "status"], remote_work_request: ["employeeName", "workDate", "reason", "status"],
};

export function buildDrillDownTable(widget: WidgetConfig, filters: Record<string, unknown>, rawSelection: unknown = {}) {
  if (widget.type !== "table" && !widget.displayConfig.drillDown) throw new ForbiddenError("Widget này đã tắt xem chi tiết.");
  const selection = detailSelectionSchema.parse(rawSelection);
  const sources = widget.type === "metric" || widget.type === "table" ? [] : chartSources(widget);
  const source = selection.seriesKey ? sources.find((item) => item.key === selection.seriesKey) : sources[0];
  if (selection.seriesKey && !source) throw new ValidationError("Chuỗi biểu đồ không thuộc widget.");
  const plan = materializeDashboardQueryPlan(source ?? widget, filters);
  const input: Record<string, unknown> = { ...plan };
  let categoryFilter: string | undefined;
  if (selection.category !== undefined) {
    const groupField = plan.aggregate?.operation === "groupBy" ? plan.aggregate.field : widget.type !== "metric" && widget.type !== "table" ? widget.displayConfig.categoryField : undefined;
    const field = groupField && CATEGORY_FILTERS[plan.resource]?.[groupField];
    if (!field) throw new ValidationError("Nguồn dữ liệu chưa hỗ trợ xem chi tiết theo nhóm này.");
    const value = ["active", "isPrimary", "done", "isRequired", "isGate", "requiresReview"].includes(field)
      ? selection.category === true || selection.category === "true" ? true : selection.category === false || selection.category === "false" ? false : selection.category
      : selection.category;
    if (input[field] !== undefined && input[field] !== value) throw new ValidationError("Nhóm chi tiết không khớp điều kiện của widget.");
    input[field] = value;
    categoryFilter = field;
  }
  delete input.aggregate; delete input.groupSort; delete input.offset;
  const queryPlan = ReadQueryPlanSchema.parse(input);
  if (categoryFilter && (queryPlan as Record<string, unknown>)[categoryFilter] !== input[categoryFilter]) {
    throw new ValidationError("Nguồn dữ liệu chưa hỗ trợ điều kiện chi tiết này.");
  }
  const allowed = getAiReadResultFields(plan.resource);
  const fields = (COLUMNS[plan.resource] ?? allowed.filter((field) => HEADERS[field]).slice(0, 7)).filter((field) => allowed.includes(field));
  const table: TableWidgetConfig = { id: widget.id, type: "table", title: `${widget.title}${source ? ` · ${source.name}` : ""}${selection.category !== undefined ? ` · ${selection.category}` : ""}`,
    gridSpan: { cols: 12, rows: 1 }, resultMode: "rows", queryPlan,
    displayConfig: { columns: fields.map((key) => ({ key, header: HEADERS[key], format: ["amount", "paidAmount", "remainingAmount", "grossFee"].includes(key) ? "currency" : /Date$|At$|^date$/.test(key) ? "date" : "text" })), pagination: true, pageSize: 25, sorting: true, filters: [], drillDown: true },
  };
  return { widget: table, series: sources.map((item) => ({ key: item.key, name: item.name })), selection };
}
