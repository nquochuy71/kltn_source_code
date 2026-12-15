import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("../history", () => ({
  resolveAiConversation: vi.fn(), getRecentAiHistory: vi.fn(), appendAiMessage: vi.fn(),
}));
vi.mock("../permissions", async (original) => ({
  ...await original<typeof import("../permissions")>(), buildAiAccessContext: vi.fn(),
}));
vi.mock("../tools/executor", () => ({ executeFunctionCall: vi.fn() }));
vi.mock("../provider", async (original) => ({
  ...await original<typeof import("../provider")>(), getConfiguredAiProvider: vi.fn(),
}));
vi.mock("../settings", () => ({ getAiProviderSettings: vi.fn(), getAiProviderSecret: vi.fn() }));
vi.mock("../export-service", () => ({ createAiExport: vi.fn() }));
// This suite isolates explicit command execution/fallback. Semantic parsing
// is exercised separately with actual provider wire payloads.
vi.mock("../request-analysis", () => ({ analyzeAiRequest: vi.fn(async (_provider, message: string, _history, _usage, mode) => ({
  scope: "in_scope", intent: mode === "dashboard" || message.includes("dashboard") ? "dashboard"
    : message.includes("Hướng dẫn") ? "knowledge" : "read",
  domains: ["tasks"], resource: null, resolvedQuery: message,
  referenceMessageId: null, guideId: null, clarification: null,
})) }));

import { AppError, ValidationError } from "@/lib/errors";
import { audit } from "@/lib/audit";
import { handleAiChat } from "../chat-controller";
import { appendAiMessage, getRecentAiHistory, resolveAiConversation } from "../history";
import { buildAiAccessContext, type AiAccessContext } from "../permissions";
import { createGeminiProvider, getConfiguredAiProvider, type AiProvider, type AiProviderResult } from "../provider";
import { validateDynamicDashboardInput } from "@/modules/dashboard/dashboard-service";
import { DashboardFiltersSchema, DashboardWidgetsSchema } from "@/modules/dashboard/widget-schema";
import { AiProviderRequestError } from "../provider-error";
import { executeFunctionCall } from "../tools/executor";
import { createAiExport } from "../export-service";

function requestDetails(action: string): Record<string, unknown>[] {
  return vi.mocked(audit).mock.calls
    .filter(([entry]) => entry.action === action)
    .map(([entry]) => JSON.parse(entry.detail ?? "{}") as Record<string, unknown>);
}

const actor = { userId: "demo-ceo", role: "CEO" as const, roles: ["CEO"] };
const access: AiAccessContext = {
  userId: actor.userId, role: actor.role, permissions: new Set(),
  allowedDomains: new Set(["system", "knowledge", "crm", "tasks", "hr", "finance"]),
};
const queryResult = {
  toolName: "query_records", domain: "tasks" as const,
  data: { resource: "task", action: "read", total: 3, rowCount: 0, results: [],
    aggregate: { operation: "count", value: 3 } },
};
const confirmation = {
  id: "draft-1", resource: "dashboard", action: "create", summary: "Tạo dashboard demo.",
  status: "pending", expiresAt: "2026-12-01T00:00:00.000Z",
};

function result(name?: string, text: string | null = null): AiProviderResult {
  return {
    text, functionCalls: name ? [{ name, args: { resource: "task", action: "read" } }] : [],
    usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
    continuationState: { provider: "gemini", messages: [] },
  };
}

function provider(name: AiProvider["name"] = "gemini"): AiProvider {
  return {
    name, model: `demo-${name}`, supportsFunctionCalling: true,
    generate: vi.fn(async () => result("query_records")),
    continueWithFunctionResults: vi.fn(async () => result(undefined, "Phân tích từ dữ liệu demo.")),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(buildAiAccessContext).mockResolvedValue(access);
  vi.mocked(resolveAiConversation).mockResolvedValue({ id: "conversation-1", title: "Demo" });
  vi.mocked(getRecentAiHistory).mockResolvedValue([]);
  vi.mocked(executeFunctionCall).mockResolvedValue(queryResult);
  vi.mocked(createAiExport).mockResolvedValue({
    domain: "tasks", resource: "task",
    artifact: { id: "export-1", name: "demo.xlsx", format: "xlsx", size: 100, downloadUrl: "/api/ai/exports/export-1" },
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("slash commands through the chat controller", () => {
  it("/help works without initializing any provider", async () => {
    const response = await handleAiChat(actor, { message: "/help" });
    expect(response.answer).toContain("/analytics");
    expect(getConfiguredAiProvider).not.toHaveBeenCalled();
    expect(executeFunctionCall).not.toHaveBeenCalled();
    expect(appendAiMessage).toHaveBeenCalledTimes(2);
  });

  it("/export creates a downloadable artifact without any provider", async () => {
    const response = await handleAiChat(actor, { message: "/export", conversationId: "conversation-1" });
    expect(response.artifacts[0].id).toBe("export-1");
    expect(createAiExport).toHaveBeenCalledWith({ format: "xlsx", source: "conversation" }, access, "conversation-1", expect.any(String), { signal: expect.any(AbortSignal) });
    expect(getConfiguredAiProvider).not.toHaveBeenCalled();
    expect(requestDetails("ai.request.completed")).toContainEqual(expect.objectContaining({ provider: "system", model: "export_report" }));
  });

  it("/export without a previous table reports a business error", async () => {
    await expect(handleAiChat(actor, { message: "/export" })).rejects.toThrow("Chưa có nội dung");
    expect(createAiExport).not.toHaveBeenCalled();
    expect(getConfiguredAiProvider).not.toHaveBeenCalled();
  });

  it("/export preserves ownership/scope errors from the export service", async () => {
    vi.mocked(createAiExport).mockRejectedValueOnce(new ValidationError("Bảng dữ liệu gần nhất không có dòng nào"));
    await expect(handleAiChat(actor, { message: "/export", conversationId: "conversation-1" })).rejects.toThrow("không có dòng nào");
    expect(requestDetails("ai.request.completed")).toHaveLength(0);
    expect(requestDetails("ai.request.failed").length).toBeGreaterThan(0);
  });

  it("/ask renders a verified count without an unnecessary provider continuation", async () => {
    const ai = provider();
    const response = await handleAiChat(actor, { message: "/ask Đếm số công việc" }, { provider: ai });
    expect(response.answer).toContain("3");
    expect(ai.continueWithFunctionResults).not.toHaveBeenCalled();
    expect(executeFunctionCall).toHaveBeenCalledOnce();
  });

  it("/ask retrieves internal knowledge and includes its sources", async () => {
    const ai = provider();
    vi.mocked(ai.generate).mockResolvedValueOnce(result("search_knowledge"));
    vi.mocked(executeFunctionCall).mockResolvedValueOnce({
      toolName: "search_knowledge", domain: "knowledge", data: { results: [{ title: "Quy trình demo", reference: "demo-sop" }] },
    });
    const response = await handleAiChat(actor, { message: "/ask Hướng dẫn chính sách kế toán nội bộ" }, { provider: ai });
    expect(response.sources).toContainEqual({ title: "Quy trình demo", kind: "knowledge", reference: "demo-sop" });
    expect(ai.continueWithFunctionResults).toHaveBeenCalledOnce();
  });

  it("/ask rejects a model trying to invoke a mutation outside its tool list", async () => {
    const ai = provider();
    vi.mocked(ai.generate).mockResolvedValueOnce({ ...result("query_records"), functionCalls: [
      { name: "query_records", args: { resource: "task" } },
      { name: "prepare_record_mutation", args: { resource: "task", action: "delete" } },
    ] });
    await expect(handleAiChat(actor, { message: "/ask Đếm số công việc" }, { provider: ai })).rejects.toThrow("ngoài phạm vi");
    expect(executeFunctionCall).not.toHaveBeenCalled();
  });

  it("/analytics queries ERP and releases the forced tool on synthesis", async () => {
    const ai = provider();
    await handleAiChat(actor, { message: "/analytics Đếm số công việc" }, { provider: ai });
    expect(ai.generate).toHaveBeenCalledWith(expect.objectContaining({ requiredToolName: "query_records" }));
    expect(ai.continueWithFunctionResults).toHaveBeenCalledWith(expect.objectContaining({ requiredToolName: undefined }), expect.anything(), expect.anything());
  });

  it("does not lose verified analytics data when synthesis fails", async () => {
    const ai = provider();
    vi.mocked(ai.continueWithFunctionResults).mockRejectedValueOnce(new AppError("AI_EMPTY_RESPONSE", "Empty"));
    const response = await handleAiChat(actor, { message: "/analytics Đếm số công việc" }, { provider: ai });
    expect(response.answer).toContain("3");
    expect(executeFunctionCall).toHaveBeenCalledOnce();
  });

  it("does not mark a tool-free, invented factual answer as success", async () => {
    const ai = provider();
    vi.mocked(ai.generate).mockResolvedValueOnce(result(undefined, "Có 999 công việc."));
    await expect(handleAiChat(actor, { message: "/analytics Đếm số công việc" }, { provider: ai })).rejects.toThrow("AI_TOOL_REQUIRED");
    expect(executeFunctionCall).not.toHaveBeenCalled();
    expect(requestDetails("ai.request.completed")).toHaveLength(0);
  });

  it("/dashboard returns a single confirmation and stops before another model decision", async () => {
    const ai = provider();
    vi.mocked(ai.generate).mockResolvedValueOnce(result("manage_dynamic_dashboard"));
    vi.mocked(executeFunctionCall).mockResolvedValueOnce({ toolName: "manage_dynamic_dashboard", domain: "tasks", data: { confirmation } });
    const response = await handleAiChat(actor, { message: "/dashboard Tạo dashboard công việc" }, { provider: ai });
    expect(response.confirmations).toEqual([confirmation]);
    expect(response.answer).toContain("xác nhận");
    expect(ai.continueWithFunctionResults).not.toHaveBeenCalled();
    expect(executeFunctionCall).toHaveBeenCalledOnce();
  });

  it("/dashboard checks permissions before contacting the model", async () => {
    const ai = provider();
    vi.mocked(buildAiAccessContext).mockResolvedValueOnce({ ...access, role: "ACCOUNTANT", permissions: new Set(["tasks.view"]) });
    await expect(handleAiChat(actor, { message: "/dashboard Tạo dashboard công việc" }, { provider: ai })).rejects.toThrow("Chỉ Ban giám đốc");
    expect(ai.generate).not.toHaveBeenCalled();
  });

  it("Gemini repairs the reported unbound period filter and returns only a validated draft", async () => {
    const queryPlan = {
      resource: "task", action: "read", aggregate: { operation: "groupBy", field: "workerId" }, limit: 10,
    };
    const table = {
      id: "top_table", type: "table", title: "Top 10 nhân viên", gridSpan: { cols: 6, rows: 1 },
      queryPlan, resultMode: "rows",
      displayConfig: { columns: [{ key: "label", header: "Nhân viên" }, { key: "value", header: "Số việc" }] },
    };
    const chart = {
      ...table, id: "top_chart", type: "bar_chart",
      displayConfig: { categoryField: "label", series: [{ key: "value", name: "Số việc" }] },
    };
    const bindPeriod = <T extends typeof table | typeof chart>(widget: T) => ({
      ...widget, queryPlan: { ...widget.queryPlan, period: "{{period}}" },
      parametersSchema: { type: "object", properties: { period: { type: "string" } }, required: [] },
    });
    const filters = [{ key: "period", type: "period", label: "Kỳ", default: "all_time" }];
    const modelResponse = (widgets: unknown[]) => new Response(JSON.stringify({
      candidates: [{ content: { role: "model", parts: [{ functionCall: {
        name: "manage_dynamic_dashboard", args: {
          action: "create", title: "Top 10 nhân viên", domain: "tasks",
          widgets: JSON.stringify(widgets), filters: JSON.stringify(filters),
        },
      } }] } }],
    }), { headers: { "content-type": "application/json" } });
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(modelResponse([table, chart]))
      .mockResolvedValueOnce(modelResponse([bindPeriod(table), bindPeriod(chart)]));
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(executeFunctionCall).mockImplementation(async (toolName, args) => {
      try {
        await validateDynamicDashboardInput(args as Parameters<typeof validateDynamicDashboardInput>[0]);
        return { toolName, domain: "tasks", data: { confirmation } };
      } catch (error) {
        return { toolName, domain: "tasks", data: { error: error instanceof Error ? error.message : String(error) } };
      }
    });
    const response = await handleAiChat(actor, {
      message: "/dashboard thống kê top 10 số lượng công việc theo từng nhân viên, có bảng tên nhân viên, số lượng công việc và biểu đồ",
    }, { provider: createGeminiProvider("gemini-demo", "test-key") });
    expect(response.confirmations).toEqual([confirmation]);
    expect(response.answer).toContain("xác nhận");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(executeFunctionCall).toHaveBeenCalledTimes(2);
    const correctionRequest = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(correctionRequest.toolConfig.functionCallingConfig).toEqual({
      mode: "ANY", allowedFunctionNames: ["manage_dynamic_dashboard"],
    });
    expect(correctionRequest.contents.at(-1).parts[0].functionResponse.response.error).toContain("placeholder {{period}}");
  });

  it("lets Gemini repair a worker filter on the dashboard it read and keeps the update pending", async () => {
    const toolName = "manage_dynamic_dashboard";
    const slug = "synthetic-task-report";
    const saved = {
      id: "saved-dashboard", slug, title: "Synthetic task report", domain: "tasks", filters: [],
      widgets: [{ id: "total", type: "metric", title: "Tổng việc", gridSpan: { cols: 4 }, resultMode: "total",
        queryPlan: { resource: "task", action: "read", aggregate: { operation: "count" } },
        displayConfig: { valueField: "value" } }],
    };
    const original = saved.widgets[0];
    const filters = [{ key: "workerId", type: "employee", label: "Nhân viên" }];
    const update = (widgets: unknown[]) => ({ action: "update", targetDashboard: slug, widgets: JSON.stringify(widgets), filters: JSON.stringify(filters) });
    const bound = { ...original, queryPlan: { ...original.queryPlan, workerId: "{{workerId}}" } };
    const modelResponse = (...calls: Record<string, unknown>[]) => new Response(JSON.stringify({
      candidates: [{ content: { role: "model", parts: calls.map((args) => ({ functionCall: { name: toolName, args } })) } }],
    }), { headers: { "content-type": "application/json" } });
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(modelResponse(update([original]))) // controller returns read-first feedback
      .mockResolvedValueOnce(modelResponse({ action: "read", targetDashboard: slug }, update([original])))
      .mockResolvedValueOnce(modelResponse(update([original])))
      .mockResolvedValueOnce(modelResponse(update([bound])))
      .mockResolvedValueOnce(modelResponse(update([{
        ...bound, parametersSchema: { type: "object", properties: { workerId: { type: "string" } }, required: [] },
      }])));
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(executeFunctionCall).mockImplementation(async (_, args) => {
      if (args.action === "read") return { toolName, domain: "tasks", data: saved };
      expect(args.targetDashboard).toBe(saved.id);
      try {
        await validateDynamicDashboardInput({
          ...saved, widgets: DashboardWidgetsSchema.parse(args.widgets), filters: DashboardFiltersSchema.parse(args.filters),
        });
        return { toolName, domain: "tasks", data: { confirmation } };
      } catch (error) {
        return { toolName, domain: "tasks", repairable: true, data: { error: error instanceof AppError ? error.userMessage : String(error) } };
      }
    });
    const chat = await handleAiChat(actor, { message: "/dashboard Sửa Synthetic task report, thêm bộ lọc nhân viên" }, {
      provider: createGeminiProvider("gemini-synthetic-dashboard-update", "test-key"),
    });
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(executeFunctionCall).toHaveBeenCalledTimes(4);
    expect(vi.mocked(executeFunctionCall).mock.calls[0]?.[1]).toMatchObject({ action: "read", targetDashboard: slug });
    expect(vi.mocked(executeFunctionCall).mock.lastCall?.[1]).toMatchObject({ action: "update", targetDashboard: saved.id, filters, widgets: [bound] });
    const parallelResponse = JSON.parse(String(fetchMock.mock.calls[2][1]?.body));
    expect(parallelResponse.contents.at(-1).parts[1].functionResponse.response.error).toContain("action=read");
    const repairRequest = JSON.parse(String(fetchMock.mock.calls[4][1]?.body));
    expect(repairRequest.contents.at(-1).parts[0].functionResponse.response.error).toContain("{{workerId}}");
    expect(chat.confirmations).toEqual([confirmation]);
    expect(chat.answer).toContain("xác nhận");
  });

  it("switches OpenRouter → Ollama only before any tool execution and records the switch", async () => {
    const primary = provider("openrouter");
    const fallback = provider("ollama");
    vi.mocked(primary.generate).mockRejectedValueOnce(new AiProviderRequestError("OpenRouter", 503, 503));
    const progress = vi.fn();
    await handleAiChat(actor, { message: "/ask Đếm số công việc" }, { provider: primary, fallbackProvider: fallback, onProgress: progress });
    expect(fallback.generate).toHaveBeenCalledOnce();
    expect(executeFunctionCall).toHaveBeenCalledOnce();
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "ai.provider.fallback" }));
    expect(progress).toHaveBeenCalledWith({ type: "status", message: "AI demo-ollama đang xử lí…" });
    expect(requestDetails("ai.request.completed")).toContainEqual(expect.objectContaining({ provider: "ollama", model: "demo-ollama" }));
  });

  it.each([400, 401, 403])("does not hide a configuration/auth error (HTTP %i) behind fallback", async (status) => {
    const primary = provider("openrouter");
    const fallback = provider("ollama");
    vi.mocked(primary.generate).mockRejectedValueOnce(new AiProviderRequestError("OpenRouter", status, status));
    await expect(handleAiChat(actor, { message: "/ask Đếm số công việc" }, { provider: primary, fallbackProvider: fallback })).rejects.toThrow("AI_PROVIDER_ERROR");
    expect(fallback.generate).not.toHaveBeenCalled();
    expect(executeFunctionCall).not.toHaveBeenCalled();
  });

  it("does not invoke fallback after preparing a dashboard confirmation", async () => {
    const primary = provider("openrouter");
    const fallback = provider("ollama");
    vi.mocked(primary.generate).mockResolvedValueOnce(result("manage_dynamic_dashboard"));
    vi.mocked(executeFunctionCall).mockResolvedValueOnce({ toolName: "manage_dynamic_dashboard", domain: "tasks", data: { confirmation } });
    await handleAiChat(actor, { message: "/dashboard Tạo dashboard công việc" }, { provider: primary, fallbackProvider: fallback });
    expect(fallback.generate).not.toHaveBeenCalled();
  });

  it("does not mix responses when the primary model has already streamed text", async () => {
    const primary = provider("openrouter");
    const fallback = provider("ollama");
    vi.mocked(primary.generate).mockImplementationOnce(async (input) => {
      input.onTextDelta?.("Đang phân tích");
      throw new AiProviderRequestError("OpenRouter", 503, 503);
    });
    await expect(handleAiChat(actor, { message: "/ask Đếm số công việc" }, { provider: primary, fallbackProvider: fallback })).rejects.toThrow("AI_PROVIDER_ERROR");
    expect(fallback.generate).not.toHaveBeenCalled();
  });

  it("keeps all verified analytics datasets when synthesis fails after several queries", async () => {
    const primary = provider("openrouter");
    const fallback = provider("ollama");
    vi.mocked(primary.continueWithFunctionResults)
      .mockResolvedValueOnce(result("query_records"))
      .mockRejectedValueOnce(new AppError("AI_EMPTY_RESPONSE", "Empty"));
    vi.mocked(executeFunctionCall)
      .mockResolvedValueOnce(queryResult)
      .mockResolvedValueOnce({ toolName: "query_records", domain: "finance", data: {
        resource: "invoice", aggregate: { operation: "sum", field: "amount", value: 1_000_000 },
      } });
    const response = await handleAiChat(actor, { message: "/analytics Phân tích công việc và công nợ" }, { provider: primary, fallbackProvider: fallback });
    expect(response.answer).toContain("3");
    expect(response.answer).toContain("1.000.000");
    expect(response.answer).toContain("AI chưa hoàn tất");
    expect(fallback.generate).not.toHaveBeenCalled();
    expect(executeFunctionCall).toHaveBeenCalledTimes(2);
  });

  it("reports tool validation errors instead of a fabricated success", async () => {
    const ai = provider();
    vi.mocked(executeFunctionCall).mockResolvedValue({ toolName: "query_records", domain: "tasks", data: { error: "Bộ lọc không hợp lệ." } });
    await expect(handleAiChat(actor, { message: "/ask Đếm số công việc" }, { provider: ai })).rejects.toThrow("Bộ lọc không hợp lệ");
    expect(requestDetails("ai.request.completed")).toHaveLength(0);
  });

  it("preserves the actual validation error when the model repeats an invalid call", async () => {
    const ai = provider();
    vi.mocked(ai.continueWithFunctionResults).mockResolvedValue(result("query_records"));
    vi.mocked(executeFunctionCall).mockResolvedValue({ toolName: "query_records", domain: "tasks", data: { error: "Bộ lọc không hợp lệ." } });
    await expect(handleAiChat(actor, { message: "/analytics Đếm số công việc" }, { provider: ai })).rejects.toThrow("Bộ lọc không hợp lệ");
    expect(requestDetails("ai.request.completed")).toHaveLength(0);
  });
});
