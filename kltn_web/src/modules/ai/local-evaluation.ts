import { buildAiSystemPrompt } from "./prompts";
import type { AiProvider, AiProviderInput } from "./provider";
import type { AiDomain } from "./schema";
import {
  DashboardFiltersSchema,
  DashboardWidgetsSchema,
} from "@/modules/dashboard/widget-schema";
import {
  applyAiToolRouteDefaults,
  getStaticToolNamesForProvider,
  routeAiTools,
} from "./tool-routing";
import { AI_FUNCTION_DECLARATIONS } from "./tools/tool-declarations";

export type LocalToolEvaluationCase = {
  name: string;
  prompt: string;
  expectedTool: string;
  expectedArgs: Record<string, unknown>;
  forbiddenArgKeys?: readonly string[];
  history?: Array<{ role: "user" | "assistant"; content: string }>;
};

export type LocalToolEvaluationResult = {
  name: string;
  passed: boolean;
  expectedTool: string;
  actualTool: string | null;
  actualArgs: Record<string, unknown> | null;
  latencyMs: number;
  detail: string;
};

export const LOCAL_TOOL_EVALUATION_CASES: readonly LocalToolEvaluationCase[] = [
  {
    name: "employee-count",
    prompt: "Có bao nhiêu nhân viên trong hệ thống?",
    expectedTool: "query_records",
    expectedArgs: { resource: "employee", action: "read", aggregate: { operation: "count" } },
  },
  {
    name: "employee-list",
    prompt: "Liệt kê danh sách nhân viên trong hệ thống.",
    expectedTool: "query_records",
    expectedArgs: { resource: "employee", action: "read" },
  },
  {
    name: "active-employee-list",
    prompt: "Cho tôi danh sách nhân viên đang hoạt động.",
    expectedTool: "query_records",
    expectedArgs: { resource: "employee", action: "read", active: true },
  },
  {
    name: "customer-count",
    prompt: "Hiện tại có bao nhiêu khách hàng?",
    expectedTool: "query_records",
    expectedArgs: { resource: "customer", action: "read", aggregate: { operation: "count" } },
  },
  {
    name: "active-customer-list",
    prompt: "Liệt kê các khách hàng đang sử dụng dịch vụ.",
    expectedTool: "query_records",
    expectedArgs: { resource: "customer", action: "read", serviceStatus: "ACTIVE" },
  },
  {
    name: "new-lead-count",
    prompt: "Có bao nhiêu khách hàng tiềm năng mới?",
    expectedTool: "query_records",
    expectedArgs: {
      resource: "lead",
      action: "read",
      leadStatus: "NEW",
      aggregate: { operation: "count" },
    },
  },
  {
    name: "primary-contact-list",
    prompt: "Liệt kê người liên hệ chính của khách hàng.",
    expectedTool: "query_records",
    expectedArgs: { resource: "contact", action: "read", isPrimary: true },
  },
  {
    name: "missing-onboarding-documents",
    prompt: "Khách hàng nào còn thiếu hồ sơ tiếp nhận?",
    expectedTool: "query_records",
    expectedArgs: {
      resource: "customer_onboarding",
      action: "read",
      documentStatus: "MISSING",
    },
  },
  {
    name: "active-service-catalog",
    prompt: "Liệt kê danh mục dịch vụ đang cung cấp.",
    expectedTool: "query_records",
    expectedArgs: { resource: "service_catalog", action: "read", active: true },
  },
  {
    name: "customer-active-services",
    prompt: "Khách hàng Demo đang sử dụng dịch vụ nào?",
    expectedTool: "query_records",
    expectedArgs: {
      resource: "customer_service",
      action: "read",
      customerServiceStatus: "ACTIVE",
    },
  },
  {
    name: "contract-service-items",
    prompt: "Hợp đồng này gồm những dịch vụ nào?",
    expectedTool: "query_records",
    expectedArgs: { resource: "contract_service_item", action: "read" },
  },
  {
    name: "incomplete-task-checklist",
    prompt: "Task này còn thiếu bước nào chưa hoàn thành?",
    expectedTool: "query_records",
    expectedArgs: { resource: "task_checklist", action: "read", done: false },
  },
  {
    name: "active-task-templates",
    prompt: "Liệt kê quy trình chuẩn đang áp dụng trong hệ thống.",
    expectedTool: "query_records",
    expectedArgs: { resource: "task_template", action: "read", active: true },
  },
  {
    name: "task-revert-reasons",
    prompt: "Vì sao task này bị trả lại?",
    expectedTool: "query_records",
    expectedArgs: { resource: "task_revert", action: "read" },
  },
  {
    name: "overdue-invoice-count",
    prompt: "Có bao nhiêu hóa đơn đang quá hạn?",
    expectedTool: "query_records",
    expectedArgs: {
      resource: "invoice",
      action: "read",
      invoiceStatus: "OVERDUE",
      aggregate: { operation: "count" },
    },
  },
  {
    name: "overdue-invoice-list",
    prompt: "Liệt kê các hóa đơn quá hạn thanh toán.",
    expectedTool: "query_records",
    expectedArgs: { resource: "invoice", action: "read", invoiceStatus: "OVERDUE" },
  },
  {
    name: "invoice-total",
    prompt: "Tổng giá trị hóa đơn hiện tại là bao nhiêu?",
    expectedTool: "query_records",
    expectedArgs: {
      resource: "invoice",
      action: "read",
      aggregate: { operation: "sum", field: "amount" },
    },
    forbiddenArgKeys: ["invoiceStatus"],
  },
  {
    name: "active-contract-list",
    prompt: "Cho tôi danh sách hợp đồng đang hoạt động.",
    expectedTool: "query_records",
    expectedArgs: { resource: "contract", action: "read", contractStatus: "ACTIVE" },
  },
  {
    name: "pending-task-list",
    prompt: "Liệt kê các công việc đang chờ xử lý.",
    expectedTool: "query_records",
    expectedArgs: { resource: "task", action: "read" },
  },
  {
    name: "payment-list",
    prompt: "Cho tôi danh sách các khoản thanh toán gần đây.",
    expectedTool: "query_records",
    expectedArgs: { resource: "payment", action: "read" },
  },
  {
    name: "employee-creation-guide",
    prompt: "Cách tạo một nhân viên trong hệ thống?",
    expectedTool: "search_knowledge",
    expectedArgs: {},
  },
  {
    name: "attendance-guide",
    prompt: "Hướng dẫn quy trình chấm công cho nhân viên.",
    expectedTool: "search_knowledge",
    expectedArgs: {},
  },
  {
    name: "missing-checkin-count",
    prompt: "Có bao nhiêu nhân viên chưa chấm công hôm nay?",
    expectedTool: "query_records",
    expectedArgs: {
      resource: "attendance",
      action: "read",
      attendanceStatus: "NOT_CHECKED_IN",
      aggregate: { operation: "count" },
    },
  },
  {
    name: "pending-leave-list",
    prompt: "Liệt kê các đơn nghỉ phép đang chờ duyệt.",
    expectedTool: "query_records",
    expectedArgs: {
      resource: "leave_request",
      action: "read",
      leaveStatus: "PENDING",
    },
  },
  {
    name: "approved-remote-work-list",
    prompt: "Liệt kê các đơn làm việc từ xa đã được duyệt.",
    expectedTool: "query_records",
    expectedArgs: {
      resource: "remote_work_request",
      action: "read",
      leaveStatus: "APPROVED",
    },
  },
  {
    name: "finance-dashboard-create",
    prompt: "Tạo dashboard theo dõi công nợ và hóa đơn quá hạn.",
    expectedTool: "manage_dynamic_dashboard",
    expectedArgs: { action: "create", domain: "finance" },
  },
  {
    name: "finance-dashboard-update",
    prompt: "Sửa dashboard đó và thêm bộ lọc từ trước đến nay.",
    history: [{
      role: "user",
      content: "Dashboard Tổng quan công nợ có slug tong-quan-cong-no.",
    }],
    expectedTool: "manage_dynamic_dashboard",
    expectedArgs: {
      action: "update",
      targetDashboard: "tong-quan-cong-no",
      filters: [{ key: "period", type: "period", default: "all_time" }],
    },
    forbiddenArgKeys: ["widgets", "title", "description", "domain"],
  },
];

const ALL_DATA_DOMAINS = new Set<AiDomain>([
  "system",
  "knowledge",
  "sales",
  "crm",
  "contracts",
  "tasks",
  "finance",
  "hr",
]);

function matchesSubset(actual: unknown, expected: unknown): boolean {
  if (expected === null || typeof expected !== "object") return Object.is(actual, expected);
  if (Array.isArray(expected)) {
    return Array.isArray(actual)
      && expected.length === actual.length
      && expected.every((item, index) => matchesSubset(actual[index], item));
  }
  if (!actual || typeof actual !== "object" || Array.isArray(actual)) return false;
  return Object.entries(expected as Record<string, unknown>).every(([key, value]) =>
    matchesSubset((actual as Record<string, unknown>)[key], value)
  );
}

function getDashboardPayloadError(args: Record<string, unknown> | null): string | null {
  if (!args) return "Dashboard arguments rỗng.";
  if (args.action === "create" || args.widgets !== undefined) {
    const widgets = DashboardWidgetsSchema.safeParse(args.widgets);
    if (!widgets.success) {
      const issue = widgets.error.issues[0];
      return `Widget không hợp lệ tại ${issue?.path.join(".") || "widgets"}: ${issue?.message}`;
    }
  }
  if (args.filters !== undefined) {
    const filters = DashboardFiltersSchema.safeParse(args.filters);
    if (!filters.success) {
      const issue = filters.error.issues[0];
      return `Bộ lọc không hợp lệ tại ${issue?.path.join(".") || "filters"}: ${issue?.message}`;
    }
  }
  return null;
}

/**
 * Live Ollama evaluation for tool selection and argument construction only.
 * Backend/RBAC/DB correctness remains covered by deterministic integration tests.
 */
export async function runLocalToolEvaluation(
  provider: AiProvider,
  cases: readonly LocalToolEvaluationCase[] = LOCAL_TOOL_EVALUATION_CASES,
): Promise<LocalToolEvaluationResult[]> {
  const results: LocalToolEvaluationResult[] = [];

  for (const testCase of cases) {
    const startedAt = Date.now();
    try {
      const route = routeAiTools(testCase.prompt, testCase.history ?? [], ALL_DATA_DOMAINS);
      const toolNames = getStaticToolNamesForProvider(route, "ollama");
      const tools = AI_FUNCTION_DECLARATIONS.filter((tool) => toolNames.has(tool.name));
      const providerInput: AiProviderInput = {
        systemPrompt: buildAiSystemPrompt(),
        message: testCase.prompt,
        domain: "system",
        intent: "DATA_QUERY",
        allowedDomainLabels: [
          "Khách hàng",
          "Hợp đồng",
          "Công việc",
          "Tài chính & Công nợ",
          "Nhân sự & Chấm công",
        ],
        history: testCase.history,
        tools,
      };
      let response = await provider.generate(providerInput);
      let rawCall = response.functionCalls.find((call) => call.name === testCase.expectedTool)
        ?? response.functionCalls[0]
        ?? null;
      let actualArgs = rawCall
        ? applyAiToolRouteDefaults(route, rawCall.name, rawCall.args)
        : null;
      let repaired = false;

      if (rawCall?.name === "manage_dynamic_dashboard") {
        const validationError = getDashboardPayloadError(actualArgs);
        if (validationError) {
          response = await provider.continueWithFunctionResults(
            providerInput,
            response.continuationState,
            [{ name: rawCall.name, response: { success: false, error: validationError } }],
          );
          rawCall = response.functionCalls.find((call) => call.name === testCase.expectedTool)
            ?? response.functionCalls[0]
            ?? null;
          actualArgs = rawCall
            ? applyAiToolRouteDefaults(route, rawCall.name, rawCall.args)
            : null;
          repaired = true;
        }
      }
      const dashboardError = rawCall?.name === "manage_dynamic_dashboard"
        ? getDashboardPayloadError(actualArgs)
        : null;
      const passed = Boolean(
        rawCall
        && rawCall.name === testCase.expectedTool
        && matchesSubset(actualArgs, testCase.expectedArgs)
        && !testCase.forbiddenArgKeys?.some((key) => actualArgs && key in actualArgs)
        && dashboardError === null,
      );

      results.push({
        name: testCase.name,
        passed,
        expectedTool: testCase.expectedTool,
        actualTool: rawCall?.name ?? null,
        actualArgs,
        latencyMs: Date.now() - startedAt,
        detail: rawCall
          ? `expected=${testCase.expectedTool}, actual=${rawCall.name}${repaired ? ", repaired=true" : ""}${dashboardError ? `, error=${dashboardError}` : ""}`
          : `expected=${testCase.expectedTool}, model returned text without a tool call`,
      });
    } catch (error) {
      results.push({
        name: testCase.name,
        passed: false,
        expectedTool: testCase.expectedTool,
        actualTool: null,
        actualArgs: null,
        latencyMs: Date.now() - startedAt,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return results;
}
