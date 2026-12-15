import type { QueryPlanAggregateResult, QueryPlanResult } from "./query-readers/shared";

export const RESOURCE_LABELS: Readonly<Record<string, string>> = {
  customer: "khách hàng",
  task: "công việc",
  contract: "hợp đồng",
  invoice: "hóa đơn",
  payment: "thanh toán",
  employee: "nhân viên",
  attendance: "bản ghi chấm công",
  leave_request: "đơn nghỉ phép",
  remote_work_request: "đơn làm việc từ xa",
  lead: "khách hàng tiềm năng",
  contact: "người liên hệ",
  customer_onboarding: "hồ sơ tiếp nhận khách hàng",
  service_catalog: "dịch vụ trong danh mục",
  customer_service: "dịch vụ khách hàng",
  contract_service_item: "hạng mục dịch vụ hợp đồng",
  task_checklist: "bước checklist công việc",
  task_template: "đầu việc chuẩn",
  task_revert: "lần trả lại công việc",
};

const CURRENCY_FIELDS = new Set([
  "amount",
  "paidAmount",
  "netFee",
  "vatFee",
  "grossFee",
  "value",
  "basePrice",
  "negotiatedPrice",
  "unitPrice",
]);

type GroundedAggregate = Pick<QueryPlanResult, "resource" | "aggregate">;
type GroundedBreakdown = Pick<
  QueryPlanResult,
  "resource" | "total" | "rowCount" | "results" | "breakdown"
>;
type GroundedRecords = Pick<QueryPlanResult, "resource" | "total" | "rowCount" | "results">;

export function extractGroundedAggregate(data: unknown): GroundedAggregate | null {
  if (!data || typeof data !== "object") return null;
  const value = data as Partial<QueryPlanResult>;
  if (!value.aggregate && "executionResult" in value) {
    return extractGroundedAggregate((value as { executionResult?: unknown }).executionResult);
  }
  if (typeof value.resource !== "string" || !value.aggregate) return null;
  return { resource: value.resource, aggregate: value.aggregate };
}

export function extractGroundedBreakdown(data: unknown): GroundedBreakdown | null {
  if (!data || typeof data !== "object") return null;
  const value = data as Partial<QueryPlanResult>;
  if (!value.breakdown && "executionResult" in value) {
    return extractGroundedBreakdown((value as { executionResult?: unknown }).executionResult);
  }
  if (
    typeof value.resource !== "string"
    || typeof value.total !== "number"
    || typeof value.rowCount !== "number"
    || !Array.isArray(value.results)
    || !value.breakdown
  ) {
    return null;
  }
  return {
    resource: value.resource,
    total: value.total,
    rowCount: value.rowCount,
    results: value.results,
    breakdown: value.breakdown,
  };
}

/** Extracts a plain read result so factual rows can be rendered without model rewriting. */
export function extractGroundedRecords(data: unknown): GroundedRecords | null {
  if (!data || typeof data !== "object") return null;
  const value = data as Partial<QueryPlanResult>;
  if (!("results" in value) && "executionResult" in value) {
    return extractGroundedRecords((value as { executionResult?: unknown }).executionResult);
  }
  if (
    typeof value.resource !== "string"
    || typeof value.total !== "number"
    || typeof value.rowCount !== "number"
    || !Array.isArray(value.results)
    || value.aggregate
    || value.breakdown
  ) {
    return null;
  }
  return {
    resource: value.resource,
    total: value.total,
    rowCount: value.rowCount,
    results: value.results,
  };
}

function formatNumber(value: number, field?: string): string {
  return new Intl.NumberFormat("vi-VN", {
    ...(field && CURRENCY_FIELDS.has(field)
      ? { style: "currency", currency: "VND", maximumFractionDigits: 0 }
      : { maximumFractionDigits: 2 }),
  }).format(value);
}

function formatAggregate(aggregate: QueryPlanAggregateResult, resource: string): string {
  const resourceLabel = RESOURCE_LABELS[resource] ?? resource;
  if (aggregate.operation === "count") {
    return `Trong phạm vi dữ liệu bạn được phép xem, hệ thống hiện có **${formatNumber(aggregate.value)} ${resourceLabel}**.`;
  }
  if (aggregate.operation === "sum" || aggregate.operation === "average") {
    const operationLabel = aggregate.operation === "sum" ? "Tổng" : "Trung bình";
    const value = aggregate.value === null ? "không có dữ liệu" : formatNumber(aggregate.value, aggregate.field);
    return `${operationLabel} **${aggregate.field}** của ${resourceLabel} trong phạm vi được phép là **${value}**.`;
  }

  if (aggregate.operation !== "groupBy") {
    return "Không thể định dạng kết quả tổng hợp.";
  }
  if (aggregate.groups.length === 0) {
    return `Không có dữ liệu ${resourceLabel} phù hợp để phân nhóm theo **${aggregate.field}**.`;
  }
  const rows = aggregate.groups
    .map((group) => `| ${escapeTableCell(group.label ?? group.key)} | ${formatNumber(group.value)} |`)
    .join("\n");
  return `Phân bố ${resourceLabel} theo **${aggregate.field}**:\n\n| Giá trị | Số lượng |\n|---|---:|\n${rows}`;
}

/** Aggregate đơn được render xác định để model không thể thay đổi số liệu tool. */
export function formatGroundedAggregateAnswer(results: GroundedAggregate[]): string | null {
  if (results.length !== 1 || !results[0]?.aggregate) return null;
  return formatAggregate(results[0].aggregate, results[0].resource);
}

function escapeTableCell(value: unknown): string {
  return String(value ?? "Chưa xác định")
    .replace(/\|/g, "\\|")
    .replace(/[\r\n]+/g, " ");
}

/** Render breakdown kèm tên trực tiếp từ dữ liệu tool, không để model tự đếm hoặc suy đoán quyền. */
export function formatGroundedBreakdownAnswer(results: GroundedBreakdown[]): string | null {
  if (results.length !== 1) return null;
  const result = results[0];
  if (!result?.breakdown) return null;
  const breakdown = result.breakdown;
  const resourceLabel = RESOURCE_LABELS[result.resource] ?? result.resource;
  const rows = breakdown.groups.map((group) => {
    const names = result.results
      .filter((item) => {
        if (!item || typeof item !== "object") return false;
        return (item as Record<string, unknown>)[breakdown.field] === group.key;
      })
      .map((item) => escapeTableCell((item as Record<string, unknown>).name))
      .join(", ");
    return `| ${escapeTableCell(group.key)} | ${formatNumber(group.value)} | ${names || "—"} |`;
  }).join("\n");
  const limitedNote = result.rowCount < result.total
    ? `\n\nĐang hiển thị tên của ${formatNumber(result.rowCount)}/${formatNumber(result.total)} bản ghi trong phạm vi được phép.`
    : "";
  return `Phân bố ${resourceLabel} theo **${breakdown.field}**:\n\n| Trạng thái | Số lượng | Khách hàng |\n|---|---:|---|\n${rows}${limitedNote}`;
}

const RESOURCE_COLUMNS: Record<string, readonly string[]> = {
  attendance: [
    "employeeName",
    "employeeCode",
    "departmentName",
    "date",
    "status",
    "checkInTime",
    "checkOutTime",
    "workHours",
    "isLate",
    "isEarlyLeave",
    "workMode",
  ],
  employee: ["name", "employeeCode", "email", "departmentName", "role", "active"],
  customer: ["name", "taxCode", "customerType", "serviceStatus"],
  task: ["title", "status", "type", "period", "dueDate"],
  contract: ["code", "customerName", "status", "startDate", "endDate", "grossFee"],
  invoice: ["code", "customerName", "period", "status", "amount", "paidAmount", "remainingAmount"],
  payment: ["customerName", "kind", "period", "amount", "paidAt"],
  leave_request: ["employeeName", "leaveType", "startDate", "endDate", "daysCount", "status"],
  remote_work_request: ["employeeName", "startDate", "endDate", "status"],
};

const FIELD_LABELS: Record<string, string> = {
  active: "Đang hoạt động",
  amount: "Số tiền",
  checkInTime: "Check-in",
  checkOutTime: "Check-out",
  code: "Mã",
  customerName: "Khách hàng",
  customerType: "Loại khách hàng",
  date: "Ngày",
  daysCount: "Số ngày",
  departmentName: "Phòng ban",
  dueDate: "Hạn xử lý",
  email: "Email",
  employeeCode: "Mã nhân viên",
  employeeName: "Nhân viên",
  workerId: "Người thực hiện",
  assigneeId: "Người phụ trách",
  executorId: "Người thực hiện được chỉ định",
  endDate: "Đến ngày",
  grossFee: "Tổng phí",
  isEarlyLeave: "Về sớm",
  isLate: "Đi trễ",
  kind: "Loại",
  leaveType: "Loại nghỉ",
  name: "Tên",
  paidAmount: "Đã thanh toán",
  paidAt: "Ngày thanh toán",
  period: "Kỳ",
  remainingAmount: "Còn lại",
  role: "Vai trò",
  serviceStatus: "Trạng thái dịch vụ",
  startDate: "Từ ngày",
  status: "Trạng thái",
  taxCode: "Mã số thuế",
  title: "Tiêu đề",
  type: "Loại",
  workHours: "Số giờ",
  workMode: "Hình thức",
};

const VALUE_LABELS: Record<string, string> = {
  ABSENT: "Vắng mặt",
  DAY_OFF: "Ngày nghỉ",
  LATE: "Đi trễ",
  LEAVE: "Nghỉ phép",
  NEEDS_REVIEW: "Cần xem xét",
  NONE: "Không có",
  NOT_CHECKED_IN: "Chưa check-in",
  NOT_DUE: "Chưa đến ngày",
  OFFICE: "Tại văn phòng",
  ON_TIME: "Đúng giờ",
  OTHER_LEAVE: "Nghỉ khác",
  OUTSIDE_GEOFENCE: "Ngoài phạm vi",
  PAID_LEAVE: "Nghỉ có hưởng công",
  REJECTED: "Đã từ chối",
  WFH: "Làm việc từ xa",
  WFH_APPROVED: "WFH đã duyệt",
};

const INTERNAL_FIELD_PATTERN = /(?:^id$|Id$|^userId$|^departmentId$|^scopeApplied$|^source$)/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const ISO_INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

function formatDate(value: string): string {
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

function formatInstant(value: string): string {
  const parts = new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(value));
  const part = (type: Intl.DateTimeFormatPartTypes) => (
    parts.find((item) => item.type === type)?.value ?? ""
  );
  return `${part("day")}/${part("month")}/${part("year")} ${part("hour")}:${part("minute")}:${part("second")}`;
}

function formatRecordValue(value: unknown, field: string): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Có" : "Không";
  if (typeof value === "number") return formatNumber(value, field);
  if (typeof value !== "string") return escapeTableCell(value);
  if (ISO_INSTANT_PATTERN.test(value)) return formatInstant(value);
  if (ISO_DATE_PATTERN.test(value)) return formatDate(value);
  return VALUE_LABELS[value] ?? value;
}

function formatExportValue(value: unknown): string | number {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? "Có" : "Không";
  if (typeof value !== "string") return JSON.stringify(value);
  if (ISO_INSTANT_PATTERN.test(value)) return formatInstant(value);
  if (ISO_DATE_PATTERN.test(value)) return formatDate(value);
  return VALUE_LABELS[value] ?? value;
}

function getRecordColumns(resource: string, rows: Record<string, unknown>[]): string[] {
  const preferred = RESOURCE_COLUMNS[resource];
  if (preferred) {
    return preferred.filter((field) => rows.some((row) => field in row));
  }
  const fields = new Set<string>();
  for (const row of rows) {
    for (const [field, value] of Object.entries(row)) {
      if (INTERNAL_FIELD_PATTERN.test(field)) continue;
      if (["string", "number", "boolean"].includes(typeof value) || value === null) fields.add(field);
    }
  }
  return [...fields].slice(0, 8);
}

export type GroundedExportTable = {
  resource: string;
  title: string;
  headers: string[];
  rows: Array<Array<string | number>>;
};

/**
 * Converts the same grounded payload used by the deterministic chat answer
 * into a tabular structure. File exporters never receive model-authored rows.
 */
export function buildGroundedExportTable(data: unknown): GroundedExportTable | null {
  const aggregateResult = extractGroundedAggregate(data);
  if (aggregateResult?.aggregate) {
    const { aggregate, resource } = aggregateResult;
    const title = RESOURCE_LABELS[resource] ?? resource;
    if (aggregate.operation === "groupBy") {
      return {
        resource,
        title,
        headers: [FIELD_LABELS[aggregate.field] ?? aggregate.field, "Số lượng"],
        rows: aggregate.groups.map((group) => [
          formatExportValue(group.label ?? group.key),
          group.value,
        ]),
      };
    }
    return {
      resource,
      title,
      headers: ["Chỉ số", "Trường dữ liệu", "Giá trị"],
      rows: [[
        aggregate.operation === "count"
          ? "Số lượng"
          : aggregate.operation === "sum"
            ? "Tổng"
            : "Trung bình",
        "field" in aggregate ? (FIELD_LABELS[aggregate.field] ?? aggregate.field) : "—",
        aggregate.value ?? "—",
      ]],
    };
  }

  const breakdownResult = extractGroundedBreakdown(data);
  if (breakdownResult?.breakdown) {
    const { breakdown, resource } = breakdownResult;
    const title = RESOURCE_LABELS[resource] ?? resource;
    const rows = breakdown.groups.map((group) => {
      const names = breakdownResult.results
        .filter((item) => Boolean(item) && typeof item === "object"
          && (item as Record<string, unknown>)[breakdown.field] === group.key)
        .map((item) => {
          const row = item as Record<string, unknown>;
          return row.name ?? row.employeeName ?? row.customerName ?? row.title ?? row.code;
        })
        .filter((value): value is string | number => typeof value === "string" || typeof value === "number")
        .map(String)
        .join(", ");
      return [formatExportValue(group.key), group.value, names || "—"];
    });
    return {
      resource,
      title,
      headers: [FIELD_LABELS[breakdown.field] ?? breakdown.field, "Số lượng", "Danh sách"],
      rows,
    };
  }

  const recordResult = extractGroundedRecords(data);
  if (!recordResult) return null;
  const records = recordResult.results.filter(
    (item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item),
  );
  if (records.length === 0) return null;
  const columns = getRecordColumns(recordResult.resource, records);
  if (columns.length === 0) return null;
  return {
    resource: recordResult.resource,
    title: RESOURCE_LABELS[recordResult.resource] ?? recordResult.resource,
    headers: columns.map((field) => FIELD_LABELS[field] ?? field),
    rows: records.map((row) => columns.map((field) => formatExportValue(row[field]))),
  };
}

/**
 * Renders factual rows directly from backend output. The model still resolves
 * language and tool arguments, but cannot rewrite names, dates, amounts, or statuses.
 */
export function formatGroundedRecordAnswer(results: GroundedRecords[]): string | null {
  if (results.length !== 1) return null;
  const result = results[0];
  const resourceLabel = RESOURCE_LABELS[result.resource] ?? result.resource;
  if (result.total === 0) {
    return `Không tìm thấy ${resourceLabel} phù hợp trong phạm vi dữ liệu bạn được phép xem.`;
  }
  const rows = result.results.filter(
    (item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item),
  );
  if (rows.length === 0) return null;
  const columns = getRecordColumns(result.resource, rows);
  if (columns.length === 0) return null;

  const header = `| ${columns.map((field) => FIELD_LABELS[field] ?? field).join(" | ")} |`;
  const separator = `|${columns.map(() => "---").join("|")}|`;
  const body = rows.map((row) => (
    `| ${columns.map((field) => escapeTableCell(formatRecordValue(row[field], field))).join(" | ")} |`
  )).join("\n");
  const limitedNote = result.rowCount < result.total
    ? `\n\nĐang hiển thị ${formatNumber(result.rowCount)}/${formatNumber(result.total)} ${resourceLabel}.`
    : "";
  return `Kết quả ${resourceLabel}:\n\n${header}\n${separator}\n${body}${limitedNote}`;
}
