import type { AiDomain } from "./schema";
import type { AiSlashCommandName } from "./slash-commands";
import { normalizeAiText } from "./scope-policy";
import { resolveAiBusinessDate } from "./temporal-context";
import { normalizeCanonicalToolCall } from "./tools/tool-contract";
import type { RequestAnalysis } from "./request-analysis";
import { requestedExportFormats, type AiExportFormat } from "./export-format";
import { ATTENDANCE_EXPORT_ROW_LIMIT, attendanceDepartmentReference, attendanceRequestDates } from "./attendance-request-filters";

export type AiToolRoute = {
  staticToolNames: ReadonlySet<string>;
  compactStaticToolNames: ReadonlySet<string>;
  queryDomains: ReadonlySet<AiDomain>;
  aggregateOperation?: "count" | "sum" | "average" | "groupBy";
  queryArgumentOverrides: Readonly<Record<string, unknown>>;
  queryArgumentRemovals: ReadonlySet<string>;
  dashboardUpdateFields: ReadonlySet<"title" | "description" | "widgets" | "filters">;
  /** Tool that must run before answering a grounded business-data request. */
  requiredToolName?: string;
  exportFormat?: AiExportFormat;
  exportSource?: "data" | "conversation" | "draft";
  exportSourceMessageId?: string;
};

export function applyAiToolRouteDefaults(
  route: AiToolRoute,
  toolName: string,
  args: Record<string, unknown>,
): Record<string, unknown> {
  const normalized = normalizeCanonicalToolCall(
    { name: toolName, args },
    { aggregateOperation: route.aggregateOperation },
  ).args;

  if (toolName === "query_records") {
    for (const key of route.queryArgumentRemovals) delete normalized[key];
    Object.assign(normalized, route.queryArgumentOverrides);
  }

  if (toolName === "export_report") {
    normalized.format = route.exportFormat ?? "xlsx";
    if (route.exportSource) normalized.source = route.exportSource;
    if (route.exportSourceMessageId) normalized.sourceMessageId = route.exportSourceMessageId;
    else delete normalized.sourceMessageId;
    if (normalized.source !== "draft") delete normalized.content;
  }

  if (
    toolName === "manage_dynamic_dashboard"
    && normalized.action === "update"
    && route.dashboardUpdateFields.size > 0
  ) {
    const allowed = new Set<string>([
      "action",
      "targetDashboard",
      ...route.dashboardUpdateFields,
    ]);
    // Global controls and their QueryPlan bindings form one update. A filter
    // edit may add or remove bindings in the widgets and the reverse is true.
    if (allowed.has("filters") || allowed.has("widgets")) {
      allowed.add("filters");
      allowed.add("widgets");
    }
    for (const key of Object.keys(normalized)) {
      if (!allowed.has(key)) delete normalized[key];
    }
  }
  return normalized;
}

/**
 * Cloud models keep the broad, backward-compatible tool set. Ollama receives
 * the compact set so a smaller local model has fewer competing choices.
 */
export function getStaticToolNamesForProvider(
  route: AiToolRoute,
  providerName: string,
): ReadonlySet<string> {
  return providerName === "ollama" ? route.compactStaticToolNames : route.staticToolNames;
}

/** Semantic decisions own intent/domain selection; regex only normalizes
 * legacy date/status/aggregate arguments inside an already selected read. */
export function routeAnalyzedAiRequest(
  analysis: RequestAnalysis,
  allowedDomains: ReadonlySet<AiDomain>,
  slashCommand: AiSlashCommandName | null,
  originalMessage = analysis.resolvedQuery,
): AiToolRoute {
  const route = routeAiTools(analysis.resolvedQuery, [], allowedDomains, slashCommand);
  const isExport = analysis.intent === "export";
  const canBeAttendance = analysis.resource === "attendance"
    || (!analysis.resource && ATTENDANCE_DATA_PATTERN.test(normalizeAiText(originalMessage)));
  const department = canBeAttendance && attendanceDepartmentReference(originalMessage);
  const attendanceDates = canBeAttendance ? attendanceRequestDates(originalMessage) : {};
  const hasAttendanceFilters = Boolean(department) || Object.keys(attendanceDates).length > 0;
  const resource = !analysis.resource && canBeAttendance && hasAttendanceFilters ? "attendance" : analysis.resource;
  const dataExport = isExport && resource && analysis.exportSource !== "draft" && (
    analysis.exportSource === "data" || !analysis.referenceMessageId || (resource === "attendance" && hasAttendanceFilters)
  );
  let names: string[];
  switch (analysis.intent) {
    case "guide": case "knowledge": names = ["search_knowledge"]; break;
    // Knowledge explanations can require NEW evidence, not just paraphrasing
    // the previous answer. ERP explanations still use refreshed record queries.
    case "explain": names = analysis.domains.includes("knowledge") ? ["search_knowledge"] : []; break;
    case "document": names = []; break;
    case "read": case "analytics": names = ["query_records"]; break;
    case "dashboard": names = ["manage_dynamic_dashboard"]; break;
    case "mutation": names = []; break;
    case "export": names = dataExport ? ["query_records"] : ["export_report"]; break;
    case "visualize": names = []; break;
  }
  // Explicit slash modes remain a ceiling, never an authorization bypass.
  const commandNames = slashCommand === "ask" ? ["query_records", "search_knowledge"]
    : slashCommand === "analytics" ? ["query_records"]
      : slashCommand === "dashboard" ? ["manage_dynamic_dashboard"] : null;
  if (commandNames) names = names.filter((name) => commandNames.includes(name));
  const queryArgumentOverrides: Record<string, unknown> = analysis.intent === "read" || analysis.intent === "analytics" || dataExport
    ? { ...route.queryArgumentOverrides, ...(["read", "export"].includes(analysis.intent) && resource ? { resource } : {}) }
    : {};
  const queryArgumentRemovals = new Set(route.queryArgumentRemovals);
  // An overview can legitimately query invoices AND payments. A keyword-based
  // resource default must not silently redirect every query to one resource.
  if (analysis.intent === "analytics") delete queryArgumentOverrides.resource;
  if (resource === "attendance" && (analysis.intent === "read" || dataExport)) {
    if (Object.keys(attendanceDates).length) {
      for (const key of ["date", "period", "dateFrom", "dateTo"]) {
        delete queryArgumentOverrides[key];
        queryArgumentRemovals.add(key);
      }
      Object.assign(queryArgumentOverrides, attendanceDates);
    }
    if (department) {
      queryArgumentOverrides.department = department;
      queryArgumentRemovals.add("departmentId");
    }
    if (dataExport && !/\b(?:top\s+\d+|\d+\s+(?:dong|ban ghi|ket qua)\b)/u.test(normalizeAiText(originalMessage))) {
      queryArgumentOverrides.limit = ATTENDANCE_EXPORT_ROW_LIMIT;
      queryArgumentRemovals.add("offset");
    }
  }
  const selected = new Set(names);
  const domains = dataExport && resource === "attendance" ? ["hr" as const] : analysis.domains;
  return {
    ...route,
    staticToolNames: selected,
    compactStaticToolNames: selected,
    queryDomains: new Set(domains.filter((domain) => allowedDomains.has(domain))),
    queryArgumentOverrides,
    queryArgumentRemovals,
    requiredToolName: names[0],
    exportFormat: requestedExportFormats(analysis.resolvedQuery)[0] ?? analysis.exportFormat ?? "xlsx",
    exportSource: dataExport ? "data" : analysis.exportSource ?? (analysis.referenceMessageId ? "conversation" : resource ? "data" : "conversation"),
    exportSourceMessageId: dataExport ? undefined : analysis.referenceMessageId ?? undefined,
  };
}

const DOMAIN_PATTERNS: ReadonlyArray<{ domain: AiDomain; pattern: RegExp }> = [
  { domain: "sales", pattern: /\b(?:khach hang tiem nang|co hoi ban hang|lead|pipeline|bao gia|danh muc dich vu|bang gia dich vu)\b/ },
  { domain: "crm", pattern: /\b(?:khach hang|doanh nghiep|ho kinh doanh|crm|nguoi lien he|tiep nhan khach hang|dich vu khach hang)\b/ },
  { domain: "contracts", pattern: /\b(?:hop dong|phu luc|goi dich vu|hang muc hop dong|dich vu trong hop dong)\b/ },
  { domain: "tasks", pattern: /\b(?:task|cong viec|nhiem vu|phan cong|tien do|checklist|dau viec chuan|quy trinh chuan|tra lai)\b/ },
  { domain: "finance", pattern: /\b(?:hoa don|thanh toan|cong no|doanh thu|tai chinh|phai thu|phai tra)\b/ },
  { domain: "hr", pattern: /\b(?:nhan vien|nhan su|phong ban|chuc vu|cham cong|nghi phep|lam viec tu xa)\b/ },
];

const KNOWLEDGE_PATTERN = /\b(?:cach|quy trinh|huong dan|quy dinh|chinh sach|sop|lam sao)\b/;
const DASHBOARD_PATTERN = /\b(?:dashboard|bang dieu khien|bieu do|widget)\b/;
const EXPORT_REPORT_PATTERN = /(?:\b(?:xuat|tai)\b.*\b(?:excel|xlsx|pdf|word|docx|file|tep)\b|\b(?:excel|xlsx|pdf|word|docx)\b.*\b(?:xuat|tai)\b)/;
const COUNT_PATTERN = /\b(?:bao nhieu|so luong|dem)\b/;
const AVERAGE_PATTERN = /\b(?:trung binh|binh quan)\b/;
const SUM_PATTERN = /\b(?:tong cong|tong so tien|tong doanh thu|tong gia tri)\b/;
const GROUP_BY_PATTERN = /\b(?:phan bo|nhom theo|thong ke theo)\b/;
const ATTENDANCE_DATA_PATTERN = /\b(?:cham cong|check in|checkin|check out|checkout|bang cong|di tre|ve som)\b/;
const LEAVE_REQUEST_DATA_PATTERN = /\b(?:nghi phep|phep nam|don nghi)\b/;
const REMOTE_WORK_DATA_PATTERN = /\b(?:lam viec tu xa|wfh|don remote)\b/;
const CUSTOMER_ONBOARDING_DATA_PATTERN = /\b(?:onboarding|tiep nhan khach hang|trang thai tiep nhan|ho so tiep nhan|ho so con thieu)\b/;
const CONTACT_DATA_PATTERN = /\b(?:nguoi lien he|lien he chinh|danh ba khach hang)\b/;
const LEAD_DATA_PATTERN = /\b(?:khach hang tiem nang|co hoi ban hang|lead|pipeline|bao gia)\b/;
const SERVICE_CATALOG_DATA_PATTERN = /\b(?:danh muc dich vu|bang gia dich vu|service catalog|cac dich vu cung cap)\b/;
const CUSTOMER_SERVICE_DATA_PATTERN = /\b(?:dich vu cua khach hang|dich vu khach hang.*(?:dang su dung|dang dung)|dich vu dang su dung cua khach hang|khach hang.*(?:dang su dung|dang dung) dich vu)\b/;
const CONTRACT_SERVICE_ITEM_DATA_PATTERN = /\b(?:dich vu trong hop dong|hang muc hop dong|chi tiet dich vu hop dong|hop dong (?:nay )?(?:gom|bao gom))\b/;
const TASK_CHECKLIST_DATA_PATTERN = /\b(?:checklist|buoc (?:con thieu|chua xong|chua hoan thanh)|dau viec (?:con thieu|chua xong)|hang muc (?:con thieu|chua xong)|task.*(?:con thieu buoc|chua hoan thanh buoc))\b/;
const TASK_TEMPLATE_DATA_PATTERN = /\b(?:task template|sop|quy trinh chuan|dau viec chuan|mau cong viec)\b/;
const TASK_REVERT_DATA_PATTERN = /\b(?:task revert|lich su tra lai|ly do tra (?:lai )?(?:task|cong viec)|(?:task|cong viec).*(?:bi tra lai|duoc tra lai))\b/;
const DETAIL_NAMES_PATTERN = /\b(?:bao gom (?:ca )?ten|kem (?:ca )?ten|co ten khach hang|danh sach ten|ten khach hang)\b/;
const LEAD_STATUS_PATTERNS: ReadonlyArray<[RegExp, string]> = [
  [/\b(?:moi|lead moi)\b/, "NEW"],
  [/\b(?:dang danh gia|dang xac minh|dang sang loc)\b/, "QUALIFYING"],
  [/\b(?:da bao gia)\b/, "QUOTED"],
  [/\b(?:cho ky|dang cho ky)\b/, "WAITING_SIGN"],
  [/\b(?:thanh cong|chot thanh cong|da chot)\b/, "WON"],
  [/\b(?:that bai|bi mat|da mat)\b/, "LOST"],
];
const INVOICE_STATUS_PATTERNS: ReadonlyArray<[RegExp, string]> = [
  [/\b(?:qua han|tre han)\b/, "OVERDUE"],
  [/\b(?:da thanh toan|thanh toan xong)\b/, "PAID"],
  [/\b(?:thanh toan mot phan)\b/, "PARTIAL"],
  [/\b(?:hoa don nhap|du thao hoa don)\b/, "DRAFT"],
  [/\b(?:hoa don da gui|da phat hanh)\b/, "SENT"],
];
const CONTRACT_STATUS_PATTERNS: ReadonlyArray<[RegExp, string]> = [
  [/\b(?:dang hoat dong|con hieu luc)\b/, "ACTIVE"],
  [/\b(?:het han|het hieu luc)\b/, "EXPIRED"],
  [/\b(?:da cham dut|bi cham dut)\b/, "TERMINATED"],
  [/\b(?:ban nhap|du thao)\b/, "DRAFT"],
];
const DASHBOARD_FILTER_FIELD_PATTERN = /\b(?:bo loc|loc theo|filter|tu truoc den nay|ky bao cao)\b/;
const DASHBOARD_WIDGET_FIELD_PATTERN = /\b(?:widget|bieu do|chi so|metric|bang chi tiet)\b/;
const DASHBOARD_TITLE_FIELD_PATTERN = /\b(?:doi ten|tieu de)\b/;
const DASHBOARD_DESCRIPTION_FIELD_PATTERN = /\b(?:mo ta)\b/;

/**
 * Router có độ bao phủ cao: hai tool đọc nền tảng luôn được giữ lại. Chỉ các
 * tool thay đổi dữ liệu hoặc schema lớn mới cần tín hiệu rõ ràng từ câu hỏi
 * hiện tại hay ngữ cảnh gần nhất.
 */
export function routeAiTools(
  message: string,
  history: ReadonlyArray<{ content: string }> = [],
  allowedDomains: ReadonlySet<AiDomain> = new Set<AiDomain>(),
  slashCommand: AiSlashCommandName | null = null,
): AiToolRoute {
  const current = normalizeAiText(message);
  // Explicit modes must not inherit unrelated filters/tools from the previous mode.
  const recentContext = slashCommand
    ? ""
    : history.slice(-4).map((item) => normalizeAiText(item.content)).join(" ");
  const context = `${current} ${recentContext}`.trim();
  const staticToolNames = new Set(["query_records", "search_knowledge"]);
  const aggregateOperation = COUNT_PATTERN.test(current)
    ? "count"
    : AVERAGE_PATTERN.test(current)
      ? "average"
      : SUM_PATTERN.test(current)
        ? "sum"
        : GROUP_BY_PATTERN.test(current)
          ? "groupBy"
          : undefined;

  const asksForOperationalData = TASK_CHECKLIST_DATA_PATTERN.test(current)
    || TASK_TEMPLATE_DATA_PATTERN.test(current)
    || TASK_REVERT_DATA_PATTERN.test(current);
  const asksForKnowledge = KNOWLEDGE_PATTERN.test(current) && !asksForOperationalData;
  const asksForDashboard = DASHBOARD_PATTERN.test(context);
  const asksForExport = EXPORT_REPORT_PATTERN.test(current);
  if (asksForDashboard) {
    staticToolNames.add("manage_dynamic_dashboard");
  }
  if (asksForExport) {
    staticToolNames.add("export_report");
  }

  const inferredDomains = new Set<AiDomain>();
  for (const { domain, pattern } of DOMAIN_PATTERNS) {
    if (pattern.test(context) && allowedDomains.has(domain)) inferredDomains.add(domain);
  }
  const queryDomains = inferredDomains.size > 0
    ? inferredDomains
    : new Set([...allowedDomains].filter((domain) =>
      !["system", "knowledge", "out_of_scope"].includes(domain)
    ));

  const queryArgumentOverrides: Record<string, unknown> = {};
  const queryArgumentRemovals = new Set<string>();
  if (TASK_REVERT_DATA_PATTERN.test(current)) {
    queryArgumentOverrides.resource = "task_revert";
  } else if (TASK_CHECKLIST_DATA_PATTERN.test(current)) {
    queryArgumentOverrides.resource = "task_checklist";
  } else if (TASK_TEMPLATE_DATA_PATTERN.test(current)) {
    queryArgumentOverrides.resource = "task_template";
  } else if (CONTRACT_SERVICE_ITEM_DATA_PATTERN.test(current)) {
    queryArgumentOverrides.resource = "contract_service_item";
  } else if (CUSTOMER_SERVICE_DATA_PATTERN.test(current)) {
    queryArgumentOverrides.resource = "customer_service";
  } else if (SERVICE_CATALOG_DATA_PATTERN.test(current)) {
    queryArgumentOverrides.resource = "service_catalog";
  } else if (CUSTOMER_ONBOARDING_DATA_PATTERN.test(current)) {
    queryArgumentOverrides.resource = "customer_onboarding";
  } else if (CONTACT_DATA_PATTERN.test(current)) {
    queryArgumentOverrides.resource = "contact";
  } else if (LEAD_DATA_PATTERN.test(current)) {
    queryArgumentOverrides.resource = "lead";
  } else if (REMOTE_WORK_DATA_PATTERN.test(current)) {
    queryArgumentOverrides.resource = "remote_work_request";
  } else if (LEAVE_REQUEST_DATA_PATTERN.test(current)) {
    queryArgumentOverrides.resource = "leave_request";
  } else if (ATTENDANCE_DATA_PATTERN.test(current)) {
    queryArgumentOverrides.resource = "attendance";
  }
  if (/\b(?:chua cham cong|chua check in|chua checkin)\b/.test(current)) {
    queryArgumentOverrides.attendanceStatus = "NOT_CHECKED_IN";
  } else if (/\b(?:di tre|cham cong tre)\b/.test(current)) {
    queryArgumentOverrides.attendanceStatus = "LATE";
  }
  if (
    LEAVE_REQUEST_DATA_PATTERN.test(current)
    || REMOTE_WORK_DATA_PATTERN.test(current)
  ) {
    if (/\b(?:cho duyet|dang cho)\b/.test(current)) queryArgumentOverrides.leaveStatus = "PENDING";
    else if (/\b(?:da duyet|duoc duyet)\b/.test(current)) queryArgumentOverrides.leaveStatus = "APPROVED";
    else if (/\b(?:tu choi|bi tu choi)\b/.test(current)) queryArgumentOverrides.leaveStatus = "REJECTED";
  }
  if (ATTENDANCE_DATA_PATTERN.test(current)) {
    const resolvedDate = resolveAiBusinessDate(message);
    if (resolvedDate) queryArgumentOverrides.date = resolvedDate;
  }
  if (LEAD_DATA_PATTERN.test(current)) {
    const matchedLeadStatus = LEAD_STATUS_PATTERNS.find(([pattern]) => pattern.test(current));
    if (matchedLeadStatus) queryArgumentOverrides.leadStatus = matchedLeadStatus[1];
    else queryArgumentRemovals.add("leadStatus");
  }
  if (CONTACT_DATA_PATTERN.test(current) && /\b(?:lien he chinh|dau moi chinh)\b/.test(current)) {
    queryArgumentOverrides.isPrimary = true;
  }
  if (CUSTOMER_ONBOARDING_DATA_PATTERN.test(current)) {
    if (/\b(?:con thieu|chua nop|thieu)\b/.test(current)) {
      queryArgumentOverrides.documentStatus = "MISSING";
    } else if (/\b(?:da nop)\b/.test(current)) {
      queryArgumentOverrides.documentStatus = "SUBMITTED";
    } else if (/\b(?:da xac minh|da kiem tra)\b/.test(current)) {
      queryArgumentOverrides.documentStatus = "VERIFIED";
    }
    if (DETAIL_NAMES_PATTERN.test(current)) {
      queryArgumentRemovals.add("aggregate");
      queryArgumentOverrides.summaryOnly = true;
      queryArgumentOverrides.limit = 100;
    } else if (/\b(?:thong ke|phan bo|nhom theo)\b/.test(current)) {
      queryArgumentOverrides.aggregate = {
        operation: "groupBy",
        field: "onboardingStatus",
      };
    }
  }
  if (
    CUSTOMER_SERVICE_DATA_PATTERN.test(current)
    && /\b(?:dang su dung|dang dung|dang hoat dong)\b/.test(current)
  ) {
    queryArgumentOverrides.customerServiceStatus = "ACTIVE";
  }
  if (
    SERVICE_CATALOG_DATA_PATTERN.test(current)
    && /\b(?:dang cung cap|dang hoat dong|con su dung)\b/.test(current)
  ) {
    queryArgumentOverrides.active = true;
  }
  if (
    TASK_CHECKLIST_DATA_PATTERN.test(current)
    && /\b(?:con thieu|chua xong|chua hoan thanh)\b/.test(current)
  ) {
    queryArgumentOverrides.done = false;
  }
  if (TASK_CHECKLIST_DATA_PATTERN.test(current) && /\b(?:bat buoc)\b/.test(current)) {
    queryArgumentOverrides.isRequired = true;
  }
  if (
    TASK_TEMPLATE_DATA_PATTERN.test(current)
    && /\b(?:dang ap dung|dang hoat dong|con hieu luc)\b/.test(current)
  ) {
    queryArgumentOverrides.active = true;
  }
  if (
    TASK_TEMPLATE_DATA_PATTERN.test(current)
    && /\b(?:theo nhom|nhom thuc hien)\b/.test(current)
  ) {
    queryArgumentOverrides.aggregate = {
      operation: "groupBy",
      field: "groupCode",
    };
  }
  if (/\bhoa don\b/.test(context)) {
    const matchedInvoiceStatus = INVOICE_STATUS_PATTERNS.find(([pattern]) => pattern.test(context));
    if (matchedInvoiceStatus) queryArgumentOverrides.invoiceStatus = matchedInvoiceStatus[1];
    else queryArgumentRemovals.add("invoiceStatus");
  }
  if (/\bhop dong\b/.test(context)) {
    const matchedContractStatus = CONTRACT_STATUS_PATTERNS.find(([pattern]) => pattern.test(context));
    if (matchedContractStatus) queryArgumentOverrides.contractStatus = matchedContractStatus[1];
    else queryArgumentRemovals.add("contractStatus");
    // `active` belongs to employee accounts; contract state uses contractStatus.
    queryArgumentRemovals.add("active");
  }

  const dashboardUpdateFields = new Set<"title" | "description" | "widgets" | "filters">();
  if (DASHBOARD_FILTER_FIELD_PATTERN.test(current)) dashboardUpdateFields.add("filters");
  if (DASHBOARD_WIDGET_FIELD_PATTERN.test(current)) dashboardUpdateFields.add("widgets");
  if (DASHBOARD_TITLE_FIELD_PATTERN.test(current)) dashboardUpdateFields.add("title");
  if (DASHBOARD_DESCRIPTION_FIELD_PATTERN.test(current)) dashboardUpdateFields.add("description");

  let compactStaticToolNames: Set<string>;
  let requiredToolName: string | undefined;
  if (asksForExport) {
    compactStaticToolNames = new Set(["export_report"]);
    requiredToolName = "export_report";
  } else if (asksForKnowledge) {
    compactStaticToolNames = new Set(["search_knowledge"]);
    requiredToolName = "search_knowledge";
  } else if (asksForDashboard) {
    compactStaticToolNames = new Set(["manage_dynamic_dashboard"]);
    requiredToolName = "manage_dynamic_dashboard";
  } else if (aggregateOperation || inferredDomains.size > 0) {
    compactStaticToolNames = new Set(["query_records"]);
    requiredToolName = "query_records";
  } else {
    compactStaticToolNames = new Set(staticToolNames);
  }

  // Slash commands are hard routing constraints. The model receives only the
  // tool required for that mode, while every tool still applies RBAC and data
  // scope again in the executor.
  if (slashCommand === "ask") {
    staticToolNames.clear();
    staticToolNames.add("query_records");
    staticToolNames.add("search_knowledge");
    compactStaticToolNames = asksForKnowledge
      ? new Set(["search_knowledge"])
      : new Set(["query_records"]);
    requiredToolName = [...compactStaticToolNames][0];
  } else if (slashCommand === "analytics") {
    staticToolNames.clear();
    staticToolNames.add("query_records");
    compactStaticToolNames = new Set(["query_records"]);
    requiredToolName = "query_records";
  } else if (slashCommand === "dashboard") {
    staticToolNames.clear();
    staticToolNames.add("manage_dynamic_dashboard");
    compactStaticToolNames = new Set(["manage_dynamic_dashboard"]);
    requiredToolName = "manage_dynamic_dashboard";
  } else if (slashCommand === "export") {
    staticToolNames.clear();
    staticToolNames.add("export_report");
    compactStaticToolNames = new Set(["export_report"]);
    requiredToolName = "export_report";
  }

  return {
    staticToolNames,
    compactStaticToolNames,
    queryDomains,
    aggregateOperation,
    queryArgumentOverrides,
    queryArgumentRemovals,
    dashboardUpdateFields,
    requiredToolName,
    exportFormat: requestedExportFormats(message)[0] ?? "xlsx",
  };
}
