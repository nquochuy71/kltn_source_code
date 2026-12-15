import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import {
  AI_FUNCTION_DECLARATIONS,
  filterToolsForAccess,
  toGeminiFunctionDeclarations,
  toOpenAiFunctionDeclarations,
  compileToolDeclarationsForProvider,
} from "../tools/tool-declarations";
import { executeFunctionCall } from "../tools/executor";
import type { AiAccessContext } from "../permissions";

function access(
  permissions: string[],
  domains: AiAccessContext["allowedDomains"],
  role: AiAccessContext["role"] = "ACCOUNTANT",
): AiAccessContext {
  return {
    userId: "test-user",
    role,
    permissions: new Set(permissions),
    allowedDomains: domains,
  };
}

describe("AI Function Calling Tools & Declarations", () => {
  it.each(["prepare_record_mutation", "save_dynamic_tool", "get_latest_customers", "constructor", "__proto__"])("rejects removed or unregistered tool %s", async name => {
    const subject = access(["ai.chat", "ai.configure", "crm.view"], new Set(["system", "crm"]), "CEO");
    expect(filterToolsForAccess(subject).map(tool => tool.name)).not.toContain(name);
    const result = await executeFunctionCall(name, {}, subject, "conversation-1");
    expect(result.data).toEqual({ error: expect.stringContaining("không tồn tại") });
  });

  it("định nghĩa tool QueryPlan cùng các tool nền tảng", () => {
    const toolNames = AI_FUNCTION_DECLARATIONS.map((tool) => tool.name);
    expect(toolNames).toEqual(expect.arrayContaining([
      "query_records",
      "export_report",
      "manage_dynamic_dashboard",
      "search_knowledge",
    ]));
    expect(toolNames).toHaveLength(4);
    const dashboardTool = AI_FUNCTION_DECLARATIONS.find((tool) => tool.name === "manage_dynamic_dashboard");
    expect(dashboardTool?.parameters.properties.action.enum).toEqual(["read", "create", "update"]);
    expect(dashboardTool?.parameters.properties).toHaveProperty("targetDashboard");
    expect(dashboardTool?.parameters.properties).toHaveProperty("filters");
  });

  it("chuyển đổi đúng format Gemini và OpenAI", () => {
    const geminiTools = toGeminiFunctionDeclarations(AI_FUNCTION_DECLARATIONS);
    const openAiTools = toOpenAiFunctionDeclarations(AI_FUNCTION_DECLARATIONS);
    expect(geminiTools[0].function_declarations).toHaveLength(4);
    expect(openAiTools).toHaveLength(4);
    expect(openAiTools[0].type).toBe("function");
  });

  it("giữ contract backend nghiêm ngặt nhưng bỏ hằng action khỏi required trên wire", () => {
    const canonical = AI_FUNCTION_DECLARATIONS.find((tool) => tool.name === "query_records")!;
    const gemini = compileToolDeclarationsForProvider("gemini", [canonical]);
    const groq = compileToolDeclarationsForProvider("groq", [canonical]);

    expect(canonical.parameters.required).toContain("action");
    expect(gemini[0].function_declarations[0].parameters.required).not.toContain("action");
    expect(groq[0].function.parameters.required).not.toContain("action");
  });

  it("chỉ rút gọn Dashboard wire schema cho Ollama", () => {
    const declaration = AI_FUNCTION_DECLARATIONS.find((tool) => tool.name === "manage_dynamic_dashboard")!;
    const ollama = compileToolDeclarationsForProvider("ollama", [declaration]);
    const groq = compileToolDeclarationsForProvider("groq", [declaration]);
    const ollamaWidgets = ollama[0].function.parameters.properties.widgets as Record<string, unknown>;
    const groqWidgets = groq[0].function.parameters.properties.widgets as Record<string, unknown>;

    expect(ollamaWidgets.type).toEqual(["array", "null"]);
    expect(ollamaWidgets.description).toContain("Mảng widget");
    expect(groqWidgets.type).toEqual(["array", "null"]);
    expect(JSON.stringify(ollama).length).toBeLessThan(JSON.stringify(groq).length);
    expect(declaration.parameters.properties.widgets.type).toBe("array");
  });

  it("dùng cùng contract widgets và chuyển sang dialect hợp lệ của từng provider", () => {
    const declaration = AI_FUNCTION_DECLARATIONS.find((tool) => tool.name === "manage_dynamic_dashboard");
    const gemini = toGeminiFunctionDeclarations([declaration!]);
    const openAi = toOpenAiFunctionDeclarations([declaration!]);
    const rawContract = JSON.stringify(declaration?.parameters);
    const geminiContract = JSON.stringify(gemini);

    expect(declaration?.parameters.properties.widgets.type).toBe("array");
    expect(declaration?.parameters.properties).not.toHaveProperty("widgetsJson");
    expect(rawContract).toContain("donut_chart");
    expect(geminiContract).toContain("donut_chart");
    expect(JSON.stringify(openAi)).toContain("donut_chart");
    expect(geminiContract).not.toContain("additionalProperties");
    expect(geminiContract).not.toContain("propertyNames");
    expect(geminiContract).not.toContain('"enum":[3]');
    expect(gemini[0].function_declarations[0].parameters.properties?.widgets).toMatchObject({ type: "string" });
    expect(geminiContract).toContain("chuỗi JSON hợp lệ");
    expect(geminiContract.length).toBeLessThan(rawContract.length);
    expect(openAi[0].function.parameters.properties.widgets).toMatchObject({
      type: ["array", "null"],
      minItems: 1,
      maxItems: 12,
    });
  });

  it("không gửi JSON Schema keyword Gemini không hỗ trợ ở bất kỳ cấp lồng nhau nào", () => {
    const geminiContract = JSON.stringify(toGeminiFunctionDeclarations(AI_FUNCTION_DECLARATIONS));
    expect(geminiContract).not.toMatch(/"(?:\$schema|additionalProperties|propertyNames)"/);
  });

  it.each(["gemini", "openrouter", "ollama"] as const)("%s nhận đủ quy tắc gắn bộ lọc và thống kê top nhân viên", (provider) => {
    const tool = AI_FUNCTION_DECLARATIONS.find((item) => item.name === "manage_dynamic_dashboard")!;
    const schema = provider === "gemini"
      ? compileToolDeclarationsForProvider(provider, [tool])
      : compileToolDeclarationsForProvider(provider, [tool]);
    const wire = JSON.stringify(schema);
    expect(wire).toContain("parametersSchema");
    expect(wire).toContain("{{period}}");
    expect(wire).toContain("workerId");
    expect(wire).toContain("label");
  });

  it("chỉ cấp tool theo cả domain lẫn action permission", () => {
    const filtered = filterToolsForAccess(access(
      ["tasks.view", "crm.view"],
      new Set(["system", "knowledge", "tasks", "crm"]),
    ));
    const names = filtered.map((tool) => tool.name);

    expect(names).toContain("query_records");
    expect(names).toContain("export_report");
    expect(names).toContain("search_knowledge");
    expect(names).not.toContain("prepare_record_mutation");
    expect(names).not.toContain("save_dynamic_tool");
  });

  it("cấp query_records cho tài khoản chỉ có một phân hệ đọc hợp lệ", () => {
    const taskOnlyTools = filterToolsForAccess(access(
      ["tasks.view"],
      new Set(["system", "knowledge", "tasks"]),
    ));
    const queryTool = taskOnlyTools.find((tool) => tool.name === "query_records");
    expect(queryTool?.parameters.properties.resource.enum).toEqual([
      "task",
      "task_checklist",
      "task_template",
      "task_revert",
    ]);
  });

  it("không cấp generic mutation dù tài khoản có quyền ghi", () => {
    const tools = filterToolsForAccess(access(
      ["crm.create"],
      new Set(["system", "knowledge", "crm"]),
    ));
    const mutationTool = tools.find((tool) => tool.name === "prepare_record_mutation");

    expect(mutationTool).toBeUndefined();
  });

  it("chỉ CEO được nhận tool dashboard động", () => {
    const finance = filterToolsForAccess(access(
      ["ai.configure"],
      new Set(["system", "knowledge", "finance"]),
      "FINANCE",
    )).map((tool) => tool.name);
    expect(finance).not.toContain("manage_dynamic_dashboard");

    const ceo = filterToolsForAccess(access(
      ["ai.configure"],
      new Set(["system", "knowledge", "crm"]),
      "CEO",
    )).map((tool) => tool.name);
    expect(ceo).toContain("manage_dynamic_dashboard");
  });

  it("runtime chặn generic mutation đã gỡ", async () => {
    const result = await executeFunctionCall(
      "prepare_record_mutation",
      { resource: "customer", action: "create", name: "Test Corp" },
      access(["crm.view"], new Set(["crm"])),
    );

    expect(result.data).toMatchObject({
      error: expect.stringContaining("không tồn tại"),
    });
  });

  it("runtime không thực thi generic mutation dù có quyền ghi", async () => {
    const result = await executeFunctionCall(
      "prepare_record_mutation",
      { resource: "customer", action: "delete", targetId: "customer-1" },
      access(["crm.create"], new Set(["system", "crm"])),
      "conversation-1",
    );

    expect(result.data).toMatchObject({ error: expect.stringContaining("không tồn tại") });
  });

  it("runtime chặn đọc Contract khi tài khoản chỉ được AI CRM", async () => {
    const result = await executeFunctionCall(
      "query_records",
      { resource: "contract", action: "read" },
      access(["crm.view", "contracts.view"], new Set(["system", "crm"])),
    );

    expect(result.domain).toBe("contracts");
    expect(result.data).toMatchObject({
      error: "Bạn không có quyền hỏi AI về phân hệ này.",
    });
  });

  it("không thực thi tên Dynamic Tool không tồn tại", async () => {
    const result = await executeFunctionCall(
      "legacy_customer_sql_tool",
      {},
      access(["crm.view"], new Set(["crm"])),
    );

    expect(result.data).toMatchObject({
      error: "Tool \"legacy_customer_sql_tool\" không tồn tại trong hệ thống.",
    });
  });
});
