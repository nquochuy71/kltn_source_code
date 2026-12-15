import type { DashboardFilterValues } from "./table-capabilities";
import type { DashboardTableRequest } from "./table-service";

const RECORD_ROUTES: Record<string, { field: string; path: string }> = {
  customer: { field: "id", path: "/customers/" }, contract: { field: "id", path: "/contracts/" },
  invoice: { field: "id", path: "/finance/invoices/" }, task: { field: "id", path: "/tasks/" },
  employee: { field: "id", path: "/profile/" }, lead: { field: "id", path: "/sales/" },
  leave_request: { field: "id", path: "/hr/nghi-phep/" },
};

export function recordDetailHref(resource: string, row: Record<string, unknown>): string | null {
  const route = Object.hasOwn(RECORD_ROUTES, resource) ? RECORD_ROUTES[resource] : undefined;
  const id = route && row[route.field];
  return typeof id === "string" && id && id !== "." && id !== ".." ? `${route.path}${encodeURIComponent(id)}` : null;
}

export const CATEGORY_FILTERS: Record<string, Record<string, string>> = {
  customer: { customerType: "customerType", serviceStatus: "serviceStatus" },
  task: { status: "taskStatus", period: "period", workerId: "workerId", assigneeId: "assigneeId", executorId: "executorId" },
  contract: { status: "contractStatus", contractType: "contractType" },
  invoice: { status: "invoiceStatus", period: "period" }, payment: { kind: "paymentKind", period: "period" },
  employee: { active: "active", departmentId: "departmentId" },
  attendance: { status: "attendanceStatus", departmentId: "departmentId", workMode: "workMode" },
  leave_request: { status: "leaveStatus", leaveType: "leaveType" }, remote_work_request: { status: "leaveStatus" },
  lead: { status: "leadStatus", source: "leadSource", assigneeId: "assigneeId" },
  contact: { isPrimary: "isPrimary", department: "department" }, customer_onboarding: { onboardingStatus: "onboardingStatus" },
  service_catalog: { active: "active", category: "category", serviceType: "serviceType", taxPeriodType: "taxPeriodType" },
  customer_service: { status: "customerServiceStatus", billingCycle: "billingCycle", workFrequency: "workFrequency", active: "active", serviceCatalogId: "serviceCatalogId" },
  contract_service_item: { period: "period", serviceCatalogId: "serviceCatalogId" },
  task_checklist: { done: "done", isRequired: "isRequired" }, task_template: { groupCode: "groupCode", active: "active", isGate: "isGate", requiresReview: "requiresReview", categoryId: "categoryId", stageId: "stageId" },
};

export type DetailSelection = { category?: string | boolean; seriesKey?: string; tableFilters?: DashboardFilterValues };
export type DashboardRowTarget = { key: string; category?: string | boolean };
export type DashboardRowSelection = { key: string; table: DashboardTableRequest; fromDetails: boolean };

export function dashboardDetailHref(slug: string, widgetId: string, filters: DashboardFilterValues, selection: DetailSelection = {}, row?: DashboardRowSelection): string {
  const params = new URLSearchParams();
  if (Object.keys(filters).length) params.set("filters", JSON.stringify(filters));
  if (selection.category !== undefined) params.set("category", JSON.stringify(selection.category));
  if (selection.seriesKey) params.set("series", selection.seriesKey);
  if (selection.tableFilters && Object.keys(selection.tableFilters).length) params.set("tableFilters", JSON.stringify(selection.tableFilters));
  if (row) params.set("row", JSON.stringify(row));
  return `/dashboards/${encodeURIComponent(slug)}/details/${encodeURIComponent(widgetId)}${params.size ? `?${params}` : ""}`;
}
