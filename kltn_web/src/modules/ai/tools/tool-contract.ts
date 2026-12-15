/**
 * Provider-neutral tool call used by the chat controller and tool executor.
 * Provider adapters may use different wire formats, but they must normalize
 * their output to this contract before application code handles it.
 */
export type CanonicalToolCall = {
  name: string;
  args: Record<string, unknown>;
};

export type CanonicalToolDefaults = {
  aggregateOperation?: "count" | "sum" | "average" | "groupBy";
};

const READ_RESOURCE_ALIASES: Readonly<Record<string, string>> = {
  customers: "customer",
  clients: "customer",
  tasks: "task",
  contracts: "contract",
  invoices: "invoice",
  payments: "payment",
  employees: "employee",
  users: "employee",
  staff: "employee",
  attendances: "attendance",
  timekeeping: "attendance",
  timekeeping_logs: "attendance",
  leave_requests: "leave_request",
  leaves: "leave_request",
  remote_work_requests: "remote_work_request",
  wfh_requests: "remote_work_request",
  leads: "lead",
  opportunities: "lead",
  contacts: "contact",
  customer_onboardings: "customer_onboarding",
  onboarding: "customer_onboarding",
  services: "service_catalog",
  service_catalogs: "service_catalog",
  customer_services: "customer_service",
  contract_items: "contract_service_item",
  contract_service_items: "contract_service_item",
  task_checklists: "task_checklist",
  checklist_items: "task_checklist",
  task_templates: "task_template",
  sop_templates: "task_template",
  task_reverts: "task_revert",
  task_returns: "task_revert",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseJsonArray(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : value;
  } catch {
    return value;
  }
}

const CURRENCY_FORMAT_ALIASES = new Set(["money", "monetary", "vnd"]);
const REMAINING_AMOUNT_ALIASES = new Set([
  "amount_due",
  "amountDue",
  "remaining_amount",
  "outstandingAmount",
]);

function normalizeDashboardQueryPlan(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const queryPlan = { ...value };
  if (queryPlan.resource === "task" && typeof queryPlan.isLate === "boolean") {
    queryPlan.taskCompletion ??= queryPlan.isLate ? "LATE" : "ON_TIME";
    delete queryPlan.isLate;
  }
  if (queryPlan.resource === "invoice" && isRecord(queryPlan.aggregate)) {
    const aggregate = queryPlan.aggregate;
    if (typeof aggregate.field === "string" && REMAINING_AMOUNT_ALIASES.has(aggregate.field)) {
      queryPlan.aggregate = { ...aggregate, field: "remainingAmount" };
    }
  }
  return queryPlan;
}

function normalizeDashboardWidgets(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((item) => {
    if (!isRecord(item)) return item;
    const widget = { ...item };
    if (isRecord(widget.displayConfig)) {
      const displayConfig = { ...widget.displayConfig };
      for (const key of ["pagination", "sorting", "exportExcel", "exportPdf", "columnPicker", "drillDown", "comparison", "trend", "filters", "pageSize", "categoryOrder"]) {
        if (displayConfig[key] === null) delete displayConfig[key];
      }
      if (Array.isArray(displayConfig.series)) displayConfig.series = displayConfig.series.map((series) => {
        if (!isRecord(series)) return series;
        const clean = { ...series };
        for (const key of ["queryPlan", "parametersSchema", "valueField"]) if (clean[key] === null) delete clean[key];
        if (isRecord(clean.queryPlan)) clean.queryPlan = normalizeDashboardQueryPlan(clean.queryPlan);
        return clean;
      });
      if (Array.isArray(displayConfig.columns)) displayConfig.columns = displayConfig.columns.map((column) => {
        if (!isRecord(column)) return column;
        const clean = { ...column }; if (clean.hidden === null) delete clean.hidden; return clean;
      });
      if (
        typeof displayConfig.format === "string"
        && CURRENCY_FORMAT_ALIASES.has(displayConfig.format)
      ) {
        displayConfig.format = "currency";
      }
      widget.displayConfig = displayConfig;
    }
    if (isRecord(widget.queryPlan)) widget.queryPlan = normalizeDashboardQueryPlan(widget.queryPlan);
    return widget;
  });
}

/**
 * Repairs only representation differences that are deterministic and safe.
 * Business values are never invented here; Zod and the Policy Engine remain
 * responsible for validating the normalized call before execution.
 */
export function normalizeCanonicalToolCall(
  call: CanonicalToolCall,
  defaults: CanonicalToolDefaults = {},
): CanonicalToolCall {
  const args = isRecord(call.args) ? { ...call.args } : {};

  if (call.name === "query_records") {
    // query_records has exactly one legal action, so omitting it on the wire is
    // safe. This also avoids strict provider validation failures from small LLMs.
    if (args.action === undefined || args.action === null || args.action === "") {
      args.action = "read";
    }

    if (typeof args.resource === "string") {
      const normalizedResource = args.resource.trim().toLowerCase();
      args.resource = READ_RESOURCE_ALIASES[normalizedResource] ?? normalizedResource;
    }

    if (typeof args.aggregate === "string") {
      args.aggregate = { operation: args.aggregate };
    }
    if (!args.aggregate && defaults.aggregateOperation) {
      args.aggregate = { operation: defaults.aggregateOperation };
    }

    if (typeof args.limit === "string" && /^\d+$/.test(args.limit.trim())) {
      args.limit = Number(args.limit);
    }
    if (args.resource === "attendance") {
      if (!args.employeeReferences && Array.isArray(args.assigneeId)) {
        args.employeeReferences = args.assigneeId;
        delete args.assigneeId;
      }
      if (
        !args.employeeReferences
        && typeof args.search === "string"
        && /[,;\n]/.test(args.search)
      ) {
        const references = args.search
          .split(/[,;\n]/)
          .map((reference) => reference.trim())
          .filter(Boolean);
        if (references.length > 1) {
          args.employeeReferences = references;
          delete args.search;
        }
      }
    }
    if (args.active === "true") args.active = true;
    if (args.active === "false") args.active = false;
  }

  if (call.name === "manage_dynamic_dashboard") {
    args.widgets = normalizeDashboardWidgets(parseJsonArray(args.widgets));
    args.filters = parseJsonArray(args.filters);
  }

  return { name: call.name, args };
}
