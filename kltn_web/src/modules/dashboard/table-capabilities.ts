import { CustomerType, ServiceStatus, TaskStatus, LeaveStatus, LeadStatus, OnboardingStatus, PaymentLedgerKind, CustomerServiceStatus } from "@prisma/client";
import { ValidationError } from "@/lib/errors";
import type { TableWidgetConfig } from "./types";

export const TABLE_FILTER_KEYS = [
  "search", "date", "dateFrom", "dateTo", "departmentId", "attendanceStatus", "active",
  "leaveStatus", "period", "taskStatus", "customerType", "serviceStatus", "contractStatus",
  "invoiceStatus", "paymentKind", "leadStatus", "department", "isPrimary", "onboardingStatus",
  "customerServiceStatus", "done", "isRequired", "requiresReview", "isGate",
] as const;
export type TableFilterKey = typeof TABLE_FILTER_KEYS[number];
export type DashboardFilterValue = string | number | boolean;
export type DashboardFilterValues = Record<string, DashboardFilterValue>;
export type FilterControl = {
  key: string;
  label: string;
  type: "text" | "date" | "select" | "period" | "department" | "employee";
  options?: Array<{ label: string; value: string }>;
  default?: string;
  valueType?: "boolean";
};

const labels: Record<string, string> = {
  TODO: "Chưa bắt đầu", IN_PROGRESS: "Đang làm", WAITING_DOCS: "Chờ tài liệu", REVIEW: "Chờ duyệt", STUCK: "Vướng mắc",
  DONE: "Hoàn thành", SUBMITTED: "Đã nộp", DELIVERED: "Đã bàn giao",
  ON_TIME: "Đúng giờ", LATE: "Đi muộn", NEEDS_REVIEW: "Cần kiểm tra", REJECTED: "Từ chối",
  WFH_APPROVED: "WFH đã duyệt", PAID_LEAVE: "Nghỉ hưởng công", OTHER_LEAVE: "Nghỉ khác", DAY_OFF: "Ngày nghỉ",
  ABSENT: "Vắng", NOT_CHECKED_IN: "Chưa check-in", NOT_DUE: "Chưa đến ngày",
  PENDING: "Chờ xử lý", APPROVED: "Đã duyệt", WITHDRAWN: "Đã rút", CANCEL_REQUESTED: "Chờ hủy", CANCELLED: "Đã hủy",
  DRAFT: "Nháp", POSTED: "Đã vào sổ", UNPAID: "Chưa thanh toán", PARTIAL: "Thanh toán một phần", PAID: "Đã thanh toán", OVERDUE: "Quá hạn",
  DOANH_NGHIEP: "Doanh nghiệp", HO_KINH_DOANH: "Hộ kinh doanh", LEAD: "Tiềm năng", REVIEWING: "Đang xem xét",
  ACTIVE: "Đang hoạt động", PAUSED: "Tạm dừng", CHURNED: "Ngừng dịch vụ", DISSOLVED: "Giải thể",
  NEW: "Mới", QUALIFYING: "Đang đánh giá", QUOTED: "Đã báo giá", WAITING_SIGN: "Chờ ký", WON: "Thành công", LOST: "Không thành công",
  COLLECTING: "Đang thu thập", CHECKING: "Đang kiểm tra", READY: "Sẵn sàng", ENDED: "Đã kết thúc",
  PAYMENT: "Thu theo hóa đơn", PREPAID: "Trả trước", REVERSAL: "Đảo thu",
};
function select(key: TableFilterKey, label: string, values: Record<string, string> | string[]): FilterControl {
  return { key, label, type: "select", options: Object.values(values).map((value) => ({ value, label: labels[value] ?? value })) };
}
const booleanFilter = (key: TableFilterKey, label: string, yes = "Có", no = "Không"): FilterControl => ({
  key, label, type: "select", valueType: "boolean", options: [{ value: "true", label: yes }, { value: "false", label: no }],
});
const definitions: Record<TableFilterKey, FilterControl> = {
  search: { key: "search", label: "Tìm kiếm", type: "text" },
  date: { key: "date", label: "Ngày", type: "date" },
  dateFrom: { key: "dateFrom", label: "Từ ngày", type: "date" },
  dateTo: { key: "dateTo", label: "Đến ngày", type: "date" },
  departmentId: { key: "departmentId", label: "Phòng ban", type: "department" },
  attendanceStatus: select("attendanceStatus", "Trạng thái", ["ON_TIME", "LATE", "NEEDS_REVIEW", "REJECTED", "WFH_APPROVED", "PAID_LEAVE", "OTHER_LEAVE", "DAY_OFF", "ABSENT", "NOT_CHECKED_IN", "NOT_DUE"]),
  active: booleanFilter("active", "Hoạt động", "Đang hoạt động", "Ngừng hoạt động"),
  leaveStatus: select("leaveStatus", "Trạng thái đơn", LeaveStatus),
  period: { key: "period", label: "Kỳ", type: "period" },
  taskStatus: select("taskStatus", "Trạng thái công việc", TaskStatus),
  customerType: select("customerType", "Loại khách hàng", CustomerType),
  serviceStatus: select("serviceStatus", "Trạng thái dịch vụ", ServiceStatus),
  contractStatus: { key: "contractStatus", label: "Trạng thái hợp đồng", type: "text" },
  invoiceStatus: select("invoiceStatus", "Tình trạng hóa đơn", ["DRAFT", "POSTED", "UNPAID", "PARTIAL", "PAID", "OVERDUE"]),
  paymentKind: select("paymentKind", "Loại khoản thu", PaymentLedgerKind),
  leadStatus: select("leadStatus", "Trạng thái cơ hội", LeadStatus),
  department: { key: "department", label: "Bộ phận liên hệ", type: "text" },
  isPrimary: booleanFilter("isPrimary", "Liên hệ chính"),
  onboardingStatus: select("onboardingStatus", "Trạng thái tiếp nhận", OnboardingStatus),
  customerServiceStatus: select("customerServiceStatus", "Trạng thái dịch vụ", CustomerServiceStatus),
  done: booleanFilter("done", "Hoàn thành"), isRequired: booleanFilter("isRequired", "Bắt buộc"),
  requiresReview: booleanFilter("requiresReview", "Cần duyệt"), isGate: booleanFilter("isGate", "Bước chặn"),
};

export const TABLE_RESOURCE_FILTERS: Record<string, readonly TableFilterKey[]> = {
  attendance: ["search", "date", "departmentId", "attendanceStatus"],
  employee: ["search", "departmentId", "active"],
  leave_request: ["search", "dateFrom", "dateTo", "departmentId", "leaveStatus"],
  remote_work_request: ["search", "dateFrom", "dateTo", "departmentId", "leaveStatus"],
  customer: ["search", "customerType", "serviceStatus"], task: ["search", "period", "taskStatus"],
  contract: ["search", "contractStatus"], invoice: ["search", "period", "invoiceStatus"], payment: ["search", "period", "paymentKind"],
  lead: ["search", "leadStatus", "customerType"], contact: ["search", "department", "isPrimary"],
  customer_onboarding: ["search", "onboardingStatus"], service_catalog: ["search", "active"],
  customer_service: ["search", "customerServiceStatus", "active"], contract_service_item: ["search", "period"],
  task_checklist: ["search", "done", "isRequired"], task_template: ["search", "active", "requiresReview", "isGate"], task_revert: ["search"],
};

export function describeDashboardTableFilters(): string {
  return Object.entries(TABLE_RESOURCE_FILTERS).map(([resource, keys]) => `${resource}: ${keys.join(", ")}`).join("; ");
}

export function tableFilterDefinitions(widget: {
  queryPlan: { resource: string } & Record<string, unknown>;
  displayConfig: { filters?: TableFilterKey[] };
}): FilterControl[] {
  const supported = TABLE_RESOURCE_FILTERS[widget.queryPlan.resource] ?? [];
  const requested = widget.displayConfig.filters;
  if (requested?.some((key) => !supported.includes(key))) throw new Error("Bảng yêu cầu bộ lọc không được nguồn dữ liệu hỗ trợ.");
  return (requested ?? supported).filter((key) => {
    const bound = widget.queryPlan[key];
    // A global binding or a fixed base predicate must not be silently overridden.
    if (typeof bound === "string" && bound.startsWith("{{")) return false;
    return requested !== undefined || bound === undefined;
  }).map((key) => ({ ...definitions[key] }));
}

export function selectedTableColumns(widget: TableWidgetConfig, requested?: string[]) {
  if (!requested) return widget.displayConfig.columns.filter((column) => !column.hidden);
  if (!widget.displayConfig.columnPicker) throw new ValidationError("Bảng này đã tắt tùy chỉnh cột.");
  if (!requested.length || new Set(requested).size !== requested.length) throw new ValidationError("Cần chọn ít nhất một cột, không được trùng cột.");
  return requested.map((key) => {
    const column = widget.displayConfig.columns.find((item) => item.key === key);
    if (!column) throw new ValidationError("Cột không thuộc cấu hình bảng được phép xem.");
    return column;
  });
}
