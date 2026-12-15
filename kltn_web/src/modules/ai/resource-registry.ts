import { AiMutationResource } from "@prisma/client";
import type { PolicyAction, PolicyResource } from "@/lib/access-policy";
import type { AiAccessContext } from "./permissions";
import {
  ContractReadQueryPlanSchema,
  readContracts,
} from "./query-readers/contract";
import {
  CustomerReadQueryPlanSchema,
  readCustomers,
} from "./query-readers/customer";
import {
  EmployeeReadQueryPlanSchema,
  readEmployees,
} from "./query-readers/employee";
import {
  InvoiceReadQueryPlanSchema,
  PaymentReadQueryPlanSchema,
  readInvoices,
  readPayments,
} from "./query-readers/finance";
import {
  AttendanceReadQueryPlanSchema,
  LeaveRequestReadQueryPlanSchema,
  RemoteWorkRequestReadQueryPlanSchema,
  readAttendance,
  readLeaveRequests,
  readRemoteWorkRequests,
} from "./query-readers/hr";
import {
  ContactReadQueryPlanSchema,
  CustomerOnboardingReadQueryPlanSchema,
  LeadReadQueryPlanSchema,
  readContacts,
  readCustomerOnboarding,
  readLeads,
} from "./query-readers/crm";
import type { QueryPlanResult } from "./query-readers/shared";
import {
  ContractServiceItemReadQueryPlanSchema,
  CustomerServiceReadQueryPlanSchema,
  ServiceCatalogReadQueryPlanSchema,
  readContractServiceItems,
  readCustomerServices,
  readServiceCatalog,
} from "./query-readers/service";
import {
  TaskChecklistReadQueryPlanSchema,
  TaskRevertReadQueryPlanSchema,
  TaskTemplateReadQueryPlanSchema,
  readTaskChecklist,
  readTaskReverts,
  readTaskTemplates,
} from "./query-readers/operations";
import { TaskReadQueryPlanSchema, readTasks } from "./query-readers/task";
import type { AiDomain } from "./schema";

type DataDomain = Exclude<AiDomain, "system" | "knowledge" | "out_of_scope">;

function defineReadResource<TPlan>(definition: {
  domain: DataDomain;
  policyResource: PolicyResource;
  resultFields: readonly string[];
  schema: { parse(input: unknown): TPlan };
  reader(plan: TPlan, access: AiAccessContext): Promise<QueryPlanResult>;
}) {
  return {
    domain: definition.domain,
    policyResource: definition.policyResource,
    resultFields: definition.resultFields,
    schema: definition.schema,
    execute(rawPlan: unknown, access: AiAccessContext) {
      return definition.reader(definition.schema.parse(rawPlan), access);
    },
  };
}

/** Nguồn khai báo duy nhất cho resource đọc: schema, domain, policy và reader. */
export const AI_READ_RESOURCE_REGISTRY = {
  customer: defineReadResource({
    domain: "crm",
    policyResource: "customer",
    resultFields: [
      "id", "referenceCode", "name", "taxCode", "customerType", "serviceStatus",
      "legalRepName", "createdAt", "assigneeId", "assigneeName", "managerId", "managerName",
    ],
    schema: CustomerReadQueryPlanSchema,
    reader: readCustomers,
  }),
  task: defineReadResource({
    domain: "tasks",
    policyResource: "task",
    resultFields: [
      "id", "title", "type", "period", "status", "dueAt", "completedAt", "createdAt",
      "customerId", "customerName", "customerReferenceCode", "categoryId",
      "categoryName", "categoryCode", "managerId", "managerName", "assigneeId",
      "assigneeName", "executorId", "executorName", "workerId", "workerName",
    ],
    schema: TaskReadQueryPlanSchema,
    reader: readTasks,
  }),
  contract: defineReadResource({
    domain: "contracts",
    policyResource: "contract",
    resultFields: [
      "id", "contractCode", "contractType", "docType", "serviceType", "status",
      "effectiveAt", "expireAt", "netFee", "vatFee", "grossFee", "currency", "createdAt",
      "customerId", "customerName", "customerReferenceCode",
    ],
    schema: ContractReadQueryPlanSchema,
    reader: readContracts,
  }),
  invoice: defineReadResource({
    domain: "finance",
    policyResource: "invoice",
    resultFields: [
      "id", "number", "referenceCode", "amount", "paidAmount", "remainingAmount", "status",
      "period", "issueDate", "dueDate", "paidDate", "currency", "customerId", "customerName",
      "customerReferenceCode", "contractId", "contractCode",
    ],
    schema: InvoiceReadQueryPlanSchema,
    reader: readInvoices,
  }),
  payment: defineReadResource({
    domain: "finance",
    policyResource: "payment",
    resultFields: [
      "id", "amount", "kind", "period", "paidDate", "note", "createdAt",
      "customerId", "customerName", "customerReferenceCode", "invoiceId", "invoiceNumber",
      "recordedById", "recordedByName",
    ],
    schema: PaymentReadQueryPlanSchema,
    reader: readPayments,
  }),
  employee: defineReadResource({
    domain: "hr",
    policyResource: "employee",
    resultFields: [
      "id", "name", "email", "role", "active", "createdAt", "supervisorId", "supervisorName",
      "departmentId", "departmentName", "departmentCode", "positionId", "positionName",
      "employeeCode", "contractType", "employmentType", "hireDate",
    ],
    schema: EmployeeReadQueryPlanSchema,
    reader: readEmployees,
  }),
  attendance: defineReadResource({
    domain: "hr",
    policyResource: "attendance",
    resultFields: [
      "userId", "employeeCode", "employeeName", "departmentId", "departmentName",
      "date", "status", "statusDetail", "checkInTime", "checkOutTime", "workMode",
      "source", "isLate", "isEarlyLeave", "workHours",
    ],
    schema: AttendanceReadQueryPlanSchema,
    reader: readAttendance,
  }),
  leave_request: defineReadResource({
    domain: "hr",
    policyResource: "leave_request",
    resultFields: [
      "id", "userId", "employeeCode", "employeeName", "departmentId", "departmentName",
      "leaveType", "leaveTypeLabel", "startDate", "endDate", "daysCount", "reason",
      "status", "approverId", "approverName", "approvedAt", "rejectReason", "createdAt",
    ],
    schema: LeaveRequestReadQueryPlanSchema,
    reader: readLeaveRequests,
  }),
  remote_work_request: defineReadResource({
    domain: "hr",
    policyResource: "remote_work_request",
    resultFields: [
      "id", "userId", "employeeCode", "employeeName", "departmentId", "departmentName",
      "workDate", "reason", "status", "approverId", "approverName", "approvedAt",
      "rejectReason", "createdAt",
    ],
    schema: RemoteWorkRequestReadQueryPlanSchema,
    reader: readRemoteWorkRequests,
  }),
  lead: defineReadResource({
    domain: "sales",
    policyResource: "lead",
    resultFields: [
      "id", "title", "companyName", "taxCode", "contactName", "contactPhone",
      "contactEmail", "value", "status", "source", "expectedCloseDate", "probability",
      "lostReason", "customerType", "createdAt", "assigneeId", "assigneeName",
      "linkedCustomerId", "linkedCustomerReferenceCode", "linkedCustomerName", "serviceCount", "items",
    ],
    schema: LeadReadQueryPlanSchema,
    reader: readLeads,
  }),
  contact: defineReadResource({
    domain: "crm",
    policyResource: "contact",
    resultFields: [
      "id", "name", "title", "department", "phone", "email", "isPrimary", "note",
      "createdAt", "customerId", "customerReferenceCode", "customerName", "customerTaxCode",
    ],
    schema: ContactReadQueryPlanSchema,
    reader: readContacts,
  }),
  customer_onboarding: defineReadResource({
    domain: "crm",
    policyResource: "customer_onboarding",
    resultFields: [
      "id", "referenceCode", "name", "taxCode", "customerType", "onboardingStatus",
      "totalDocuments", "requiredDocuments", "missingRequiredDocuments", "pendingVerificationDocuments", "verifiedDocuments",
      "documents", "latestTransition", "createdAt",
    ],
    schema: CustomerOnboardingReadQueryPlanSchema,
    reader: readCustomerOnboarding,
  }),
  service_catalog: defineReadResource({
    domain: "sales",
    policyResource: "service_catalog",
    resultFields: [
      "id", "code", "name", "category", "description", "basePrice", "unit", "active",
      "serviceType", "taxPeriodType", "billingCycles", "vatPercent", "currency", "tags",
      "taskCategoryId", "taskCategoryCode", "taskCategoryName", "createdAt",
    ],
    schema: ServiceCatalogReadQueryPlanSchema,
    reader: readServiceCatalog,
  }),
  customer_service: defineReadResource({
    domain: "crm",
    policyResource: "customer_service",
    resultFields: [
      "id", "billingCycle", "workFrequency", "active", "status", "statusReason",
      "statusEffectiveAt", "startDate", "endDate", "negotiatedPrice", "customerId",
      "customerReferenceCode", "customerName", "customerTaxCode", "serviceCatalogId",
      "serviceCode", "serviceName", "serviceUnit", "serviceType", "managerId", "managerName",
      "assigneeId", "assigneeName", "reviewerName", "executorId", "executorName",
      "contracts", "createdAt",
    ],
    schema: CustomerServiceReadQueryPlanSchema,
    reader: readCustomerServices,
  }),
  contract_service_item: defineReadResource({
    domain: "contracts",
    policyResource: "contract_service_item",
    resultFields: [
      "id", "order", "name", "unit", "period", "unitPrice", "amount", "scopeIncluded",
      "scopeExcluded", "applicablePeriod", "documentVolume", "contractId", "contractCode",
      "contractStatus", "customerId", "customerReferenceCode", "customerName", "serviceCatalogId",
      "serviceCode", "serviceName", "createdAt",
    ],
    schema: ContractServiceItemReadQueryPlanSchema,
    reader: readContractServiceItems,
  }),
  task_checklist: defineReadResource({
    domain: "tasks",
    policyResource: "task_checklist",
    resultFields: [
      "id", "title", "isRequired", "done", "order", "dueAt", "catalogItemId",
      "taskId", "taskTitle", "taskStatus", "taskPeriod", "taskDueAt", "customerId",
      "customerReferenceCode", "customerName",
    ],
    schema: TaskChecklistReadQueryPlanSchema,
    reader: readTaskChecklist,
  }),
  task_template: defineReadResource({
    domain: "tasks",
    policyResource: "task_template",
    resultFields: [
      "id", "code", "name", "groupCode", "isRequiredDefault", "isGate", "benchmarkHours",
      "prerequisiteId", "appliesWhen", "sortOrder", "active", "deadlineOffset", "deadlineBase",
      "performerRole", "requiresReview", "frequencyOverride", "yearlyMonth", "categoryId",
      "categoryCode", "categoryName", "stageId", "stageName", "stageOrder", "stageFrequency",
      "stageEnforcePrevGate", "checklist", "createdAt",
    ],
    schema: TaskTemplateReadQueryPlanSchema,
    reader: readTaskTemplates,
  }),
  task_revert: defineReadResource({
    domain: "tasks",
    policyResource: "task_revert",
    resultFields: [
      "id", "revertedAt", "revertReason", "revertedById", "revertedByName", "taskId",
      "taskTitle", "taskStatus", "taskPeriod", "customerId", "customerReferenceCode", "customerName",
    ],
    schema: TaskRevertReadQueryPlanSchema,
    reader: readTaskReverts,
  }),
} as const;

export const AI_READ_RESOURCE_NAMES = Object.keys(
  AI_READ_RESOURCE_REGISTRY,
) as Array<keyof typeof AI_READ_RESOURCE_REGISTRY>;

export const AI_READ_QUERY_SCHEMAS = [
  CustomerReadQueryPlanSchema,
  TaskReadQueryPlanSchema,
  ContractReadQueryPlanSchema,
  InvoiceReadQueryPlanSchema,
  PaymentReadQueryPlanSchema,
  EmployeeReadQueryPlanSchema,
  AttendanceReadQueryPlanSchema,
  LeaveRequestReadQueryPlanSchema,
  RemoteWorkRequestReadQueryPlanSchema,
  LeadReadQueryPlanSchema,
  ContactReadQueryPlanSchema,
  CustomerOnboardingReadQueryPlanSchema,
  ServiceCatalogReadQueryPlanSchema,
  CustomerServiceReadQueryPlanSchema,
  ContractServiceItemReadQueryPlanSchema,
  TaskChecklistReadQueryPlanSchema,
  TaskTemplateReadQueryPlanSchema,
  TaskRevertReadQueryPlanSchema,
] as const;

export type AiReadResourceName = keyof typeof AI_READ_RESOURCE_REGISTRY;

export function getAiReadResourceDefinition(resource: unknown) {
  if (typeof resource !== "string" || !(resource in AI_READ_RESOURCE_REGISTRY)) {
    return null;
  }
  return AI_READ_RESOURCE_REGISTRY[resource as AiReadResourceName];
}

export function getAiReadResultFields(resource: unknown): readonly string[] {
  return getAiReadResourceDefinition(resource)?.resultFields ?? [];
}

export function describeAiReadResultFields(): string {
  return AI_READ_RESOURCE_NAMES
    .map((name) => `${name}: ${AI_READ_RESOURCE_REGISTRY[name].resultFields.join(", ")}`)
    .join("; ");
}

export function getAiReadRequirements() {
  return AI_READ_RESOURCE_NAMES.map((name) => {
    const definition = AI_READ_RESOURCE_REGISTRY[name];
    return {
      domain: definition.domain,
      resource: definition.policyResource,
      action: "read" as const,
    };
  });
}

export const AI_MUTATION_RESOURCE_REGISTRY = {
  dashboard: {
    domain: "system",
    policyResource: "dashboard",
    persistenceResource: AiMutationResource.DASHBOARD,
    entityType: "AiDynamicDashboard",
    actions: ["create", "update"],
  },
} as const satisfies Record<string, {
  domain: AiDomain;
  policyResource: PolicyResource;
  persistenceResource: AiMutationResource;
  entityType: string;
  actions: readonly PolicyAction[];
}>;

export const AI_MUTATION_RESOURCE_NAMES = Object.keys(
  AI_MUTATION_RESOURCE_REGISTRY,
) as Array<keyof typeof AI_MUTATION_RESOURCE_REGISTRY>;

export type AiMutationResourceName = keyof typeof AI_MUTATION_RESOURCE_REGISTRY;

export function getAiMutationResourceDefinition(resource: AiMutationResourceName) {
  return AI_MUTATION_RESOURCE_REGISTRY[resource];
}
