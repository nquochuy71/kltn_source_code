import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createGeminiProvider,
  createOpenAiCompatibleProvider,
  type AiProviderInput,
} from "../provider";

const queryTool = {
  name: "query_records",
  description: "Query records safely.",
  parameters: {
    type: "object" as const,
    properties: {
      resource: { type: "string" as const, description: "Resource name." },
      action: { type: "string" as const, description: "Read action." },
    },
    required: ["resource", "action"],
  },
};

const providerInput: AiProviderInput = {
  systemPrompt: "Only answer from tool data.",
  message: "Có hóa đơn nào quá hạn?",
  domain: "finance",
  intent: "DATA_QUERY",
  allowedDomainLabels: ["Tài chính & Công nợ"],
  tools: [queryTool],
  requiredToolName: "query_records",
};

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function sseResponse(payloads: unknown[]): Response {
  return new Response(
    payloads.map((payload) => `data: ${JSON.stringify(payload)}\n\n`).join("") + "data: [DONE]\n\n",
    { status: 200, headers: { "Content-Type": "text/event-stream" } },
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("provider tool continuation state", () => {
  it.each(["ollama", "gemini"] as const)("applies the server document output bound for %s", async (name) => {
    const payload = name === "gemini"
      ? { candidates: [{ content: { role: "model", parts: [{ text: "Bản tóm tắt" }] } }] }
      : { choices: [{ message: { role: "assistant", content: "Bản tóm tắt" } }] };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(payload));
    vi.stubGlobal("fetch", fetchMock);
    const provider = name === "gemini" ? createGeminiProvider("gemini-test", "test-key")
      : createOpenAiCompatibleProvider("test-model", "test-key", "http://localhost:11434/v1/chat/completions", "Ollama Local", "ollama");
    await provider.generate({ systemPrompt: "Đọc tài liệu", message: "Tài liệu giả", domain: "knowledge",
      intent: "DOCUMENT_SUMMARY", allowedDomainLabels: [], maxOutputTokens: 450 });
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(name === "gemini" ? body.generation_config.max_output_tokens : body.max_tokens).toBe(450);
    expect(body.tools).toBeUndefined();
  });
  it("streams OpenAI-compatible text deltas without exposing tool internals", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(sseResponse([
      { choices: [{ delta: { role: "assistant", content: "Xin " } }] },
      { choices: [{ delta: { content: "chào" } }] },
      { choices: [], usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 } },
    ]));
    vi.stubGlobal("fetch", fetchMock);
    const deltas: string[] = [];
    const provider = createOpenAiCompatibleProvider(
      "openai-test",
      "test-key",
      "https://example.test/chat/completions",
      "OpenAI",
      "openai",
    );

    const result = await provider.generate({
      ...providerInput,
      tools: undefined,
      onTextDelta: (delta) => deltas.push(delta),
    });
    const request = JSON.parse(
      String((fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.body),
    ) as { stream?: boolean; stream_options?: unknown };

    expect(request.stream).toBe(true);
    expect(request.stream_options).toEqual({ include_usage: true });
    expect(deltas).toEqual(["Xin ", "chào"]);
    expect(result.text).toBe("Xin chào");
    expect(result.usage.totalTokens).toBe(6);
  });

  it("streams Gemini text deltas through the provider callback", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(sseResponse([
      { candidates: [{ content: { role: "model", parts: [{ text: "Có " }] } }] },
      {
        candidates: [{ content: { role: "model", parts: [{ text: "2 hóa đơn." }] } }],
        usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 4, totalTokenCount: 11 },
      },
    ]));
    vi.stubGlobal("fetch", fetchMock);
    const deltas: string[] = [];
    const provider = createGeminiProvider("gemini-test", "test-key");

    const result = await provider.generate({
      ...providerInput,
      tools: undefined,
      onTextDelta: (delta) => deltas.push(delta),
    });

    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(":streamGenerateContent?alt=sse");
    expect(deltas).toEqual(["Có ", "2 hóa đơn."]);
    expect(result.text).toBe("Có 2 hóa đơn.");
    expect(result.usage.totalTokens).toBe(11);
  });

  it("replays Gemini thoughtSignature exactly on the function response turn", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({
        candidates: [{
          content: {
            role: "model",
            parts: [{
              functionCall: {
                name: "query_records",
                args: { resource: "invoice", action: "read", invoiceStatus: "OVERDUE" },
              },
              thoughtSignature: "signature-123",
            }],
          },
        }],
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 5,
          totalTokenCount: 15,
        },
      }))
      .mockResolvedValueOnce(jsonResponse({
        candidates: [{
          content: {
            role: "model",
            parts: [{ text: "Có 2 hóa đơn quá hạn." }],
          },
        }],
      }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = createGeminiProvider("gemini-test", "test-key");
    const first = await provider.generate(providerInput);
    const second = await provider.continueWithFunctionResults(
      providerInput,
      first.continuationState,
      [{ name: "query_records", response: { total: 2 } }],
    );

    const secondRequest = JSON.parse(
      String((fetchMock.mock.calls[1]?.[1] as RequestInit | undefined)?.body),
    ) as { contents: Array<{ role: string; parts: Array<Record<string, unknown>> }> };
    const modelTurn = secondRequest.contents.find((content) => content.role === "model");

    expect(modelTurn?.parts[0]).toEqual({
      functionCall: {
        name: "query_records",
        args: { resource: "invoice", action: "read", invoiceStatus: "OVERDUE" },
      },
      thoughtSignature: "signature-123",
    });
    expect(secondRequest.contents.at(-1)).toEqual({
      role: "user",
      parts: [{
        functionResponse: {
          name: "query_records",
          response: { total: 2 },
        },
      }],
    });
    expect(second.text).toBe("Có 2 hóa đơn quá hạn.");
  });

  it("keeps OpenAI tool_call_id without leaking Gemini metadata", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({
        choices: [{
          message: {
            role: "assistant",
            content: null,
            tool_calls: [{
              id: "call-real-123",
              type: "function",
              function: {
                name: "query_records",
                arguments: JSON.stringify({
                  resource: "invoice",
                  action: "read",
                  invoiceStatus: "OVERDUE",
                }),
              },
            }],
          },
        }],
      }))
      .mockResolvedValueOnce(jsonResponse({
        choices: [{ message: { role: "assistant", content: "Có 2 hóa đơn quá hạn." } }],
      }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = createOpenAiCompatibleProvider(
      "openai-test",
      "test-key",
      "https://example.test/chat/completions",
      "OpenAI",
      "openai",
    );
    const first = await provider.generate(providerInput);
    const firstRequest = JSON.parse(
      String((fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.body),
    ) as {
      messages: Array<{ role: string; content?: string }>;
      tool_choice?: { function?: { name?: string } };
    };
    expect(firstRequest.messages[0]?.content).toContain("Yêu cầu bắt buộc cho lượt này");
    expect(firstRequest.tool_choice?.function?.name).toBe("query_records");
    await provider.continueWithFunctionResults(
      providerInput,
      first.continuationState,
      [{ name: "query_records", response: { total: 2 } }],
    );

    const secondRequest = JSON.parse(
      String((fetchMock.mock.calls[1]?.[1] as RequestInit | undefined)?.body),
    ) as { messages: Array<Record<string, unknown>> };
    const toolMessage = secondRequest.messages.find((message) => message.role === "tool");

    expect(toolMessage?.tool_call_id).toBe("call-real-123");
    expect(JSON.stringify(secondRequest)).not.toContain("thoughtSignature");
  });

  it("handles Ollama tool calls and continuation with tool_call_id correctly", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({
        choices: [{
          message: {
            role: "assistant",
            content: "",
            tool_calls: [{
              id: "call_u9swbw6n",
              type: "function",
              function: {
                name: "query_records",
                arguments: JSON.stringify({
                  resource: "invoice",
                  action: "read",
                }),
              },
            }],
          },
        }],
      }))
      .mockResolvedValueOnce(jsonResponse({
        choices: [{ message: { role: "assistant", content: "Tìm thấy 2 hóa đơn quá hạn." } }],
      }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = createOpenAiCompatibleProvider(
      "kltn-ai",
      "ollama",
      "http://127.0.0.1:11434/v1/chat/completions",
      "Ollama Local",
      "ollama",
    );
    expect(provider.name).toBe("ollama");
    expect(provider.supportsFunctionCalling).toBe(true);

    const first = await provider.generate(providerInput);
    const firstRequest = JSON.parse(
      String((fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.body),
    ) as { messages: Array<{ role: string; content?: string }>; temperature?: number };
    expect(first.functionCalls).toHaveLength(1);
    expect(first.functionCalls[0]?.name).toBe("query_records");
    expect(first.continuationState.provider).toBe("ollama");
    expect(firstRequest.messages[0]?.content).toContain("gọi tool query_records");
    expect(firstRequest.temperature).toBe(0);

    const second = await provider.continueWithFunctionResults(
      providerInput,
      first.continuationState,
      [{ name: "query_records", response: { total: 2 } }],
    );

    const secondRequest = JSON.parse(
      String((fetchMock.mock.calls[1]?.[1] as RequestInit | undefined)?.body),
    ) as { messages: Array<Record<string, unknown>>; temperature?: number };
    const toolMessage = secondRequest.messages.find((message) => message.role === "tool");

    expect(toolMessage?.tool_call_id).toBe("call_u9swbw6n");
    expect(secondRequest.temperature).toBe(0);
    expect(second.text).toBe("Tìm thấy 2 hóa đơn quá hạn.");
  });

  it("repairs an Ollama continuation that explains instead of calling the tool", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({
        choices: [{
          message: {
            role: "assistant",
            content: null,
            tool_calls: [{
              id: "call-invalid-dashboard",
              type: "function",
              function: {
                name: "query_records",
                arguments: JSON.stringify({ resource: "employee" }),
              },
            }],
          },
        }],
      }))
      .mockResolvedValueOnce(jsonResponse({
        choices: [{ message: { role: "assistant", content: "Tôi đã hiểu lỗi." } }],
        usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
      }))
      .mockResolvedValueOnce(jsonResponse({
        choices: [{
          message: {
            role: "assistant",
            content: JSON.stringify({
              name: "query_records",
              arguments: { resource: "employee", action: "read" },
            }),
          },
        }],
        usage: { prompt_tokens: 12, completion_tokens: 6, total_tokens: 18 },
      }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = createOpenAiCompatibleProvider(
      "kltn-ai",
      "ollama",
      "http://127.0.0.1:11434/v1/chat/completions",
      "Ollama Local",
      "ollama",
    );
    const first = await provider.generate(providerInput);
    const second = await provider.continueWithFunctionResults(
      providerInput,
      first.continuationState,
      [{ name: "query_records", response: { success: false, error: "Invalid payload" } }],
    );
    const repairRequest = JSON.parse(
      String((fetchMock.mock.calls[2]?.[1] as RequestInit | undefined)?.body),
    ) as { response_format?: unknown; tools?: unknown; temperature?: number };

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(repairRequest.response_format).toEqual({ type: "json_object" });
    expect(repairRequest.tools).toBeUndefined();
    expect(repairRequest.temperature).toBe(0);
    expect(second.functionCalls).toEqual([{
      name: "query_records",
      args: { resource: "employee", action: "read" },
    }]);
    expect(second.usage).toEqual({ inputTokens: 22, outputTokens: 10, totalTokens: 32 });
  });

  it("repairs one missing Ollama tool call through JSON mode", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({
        choices: [{ message: { role: "assistant", content: "Tôi sẽ kiểm tra dữ liệu." } }],
        usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
      }))
      .mockResolvedValueOnce(jsonResponse({
        choices: [{
          message: {
            role: "assistant",
            content: JSON.stringify({
              name: "query_records",
              arguments: { resource: "employee" },
            }),
          },
        }],
        usage: { prompt_tokens: 12, completion_tokens: 6, total_tokens: 18 },
      }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = createOpenAiCompatibleProvider(
      "kltn-ai",
      "ollama",
      "http://127.0.0.1:11434/v1/chat/completions",
      "Ollama Local",
      "ollama",
    );
    const result = await provider.generate({
      ...providerInput,
      tools: [
        queryTool,
        {
          name: "search_knowledge",
          description: "Search internal knowledge.",
          parameters: { type: "object", properties: {} },
        },
      ],
    });
    const initialRequest = JSON.parse(
      String((fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.body),
    ) as { messages?: Array<{ content?: string }>; tool_choice?: unknown; tools?: unknown[] };
    const repairRequest = JSON.parse(
      String((fetchMock.mock.calls[1]?.[1] as RequestInit | undefined)?.body),
    ) as { response_format?: unknown; tools?: unknown; temperature?: number };

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(initialRequest.tools).toHaveLength(2);
    expect(initialRequest.tool_choice).toBeUndefined();
    expect(initialRequest.messages?.[0]?.content).toContain("gọi tool query_records");
    expect(repairRequest.response_format).toEqual({ type: "json_object" });
    expect(repairRequest.tools).toBeUndefined();
    expect(repairRequest.temperature).toBe(0);
    expect(result.functionCalls).toEqual([{
      name: "query_records",
      args: { resource: "employee" },
    }]);
    expect(result.usage).toEqual({ inputTokens: 22, outputTokens: 10, totalTokens: 32 });
    expect(JSON.stringify(result.continuationState.messages)).toContain("call_tool_repair_");
  });

  it("accepts namespaced Ollama repair envelopes with string arguments", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({
        choices: [{ message: { role: "assistant", content: "Tôi sẽ tạo dashboard." } }],
      }))
      .mockResolvedValueOnce(jsonResponse({
        choices: [{
          message: {
            role: "assistant",
            content: JSON.stringify({
              function: {
                name: "default_api:query_records",
                arguments: JSON.stringify({ resource: "invoice" }),
              },
            }),
          },
        }],
      }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = createOpenAiCompatibleProvider(
      "kltn-ai",
      "ollama",
      "http://127.0.0.1:11434/v1/chat/completions",
      "Ollama Local",
      "ollama",
    );
    const result = await provider.generate(providerInput);

    expect(result.functionCalls).toEqual([{
      name: "query_records",
      args: { resource: "invoice" },
    }]);
  });

  it("supports openrouter provider with extra headers and OpenAI-compatible wire schema", async () => {
    let capturedHeaders: Record<string, string> | undefined;
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      capturedHeaders = init?.headers as Record<string, string>;
      return jsonResponse({
        choices: [{
          message: {
            role: "assistant",
            content: "Xin chào từ OpenRouter!",
          },
        }],
        usage: { prompt_tokens: 15, completion_tokens: 8, total_tokens: 23 },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const provider = createOpenAiCompatibleProvider(
      "thinkingmachines/inkling-small:free",
      "sk-or-v1-test",
      "https://openrouter.ai/api/v1/chat/completions",
      "OpenRouter",
      "openrouter",
      {
        "HTTP-Referer": "http://localhost:3000",
        "X-Title": "KLTN Project",
      },
    );
    const result = await provider.generate({
      systemPrompt: "System",
      message: "Xin chào",
      domain: "system",
      intent: "GREETING",
      allowedDomainLabels: [],
    });

    expect(result.text).toBe("Xin chào từ OpenRouter!");
    expect(result.usage.totalTokens).toBe(23);
    expect(result.continuationState.provider).toBe("openrouter");
    expect(capturedHeaders?.["HTTP-Referer"]).toBe("http://localhost:3000");
    expect(capturedHeaders?.["X-Title"]).toBe("KLTN Project");
    expect(capturedHeaders?.Authorization).toBe("Bearer sk-or-v1-test");
  });

  it("uses native OpenRouter tool_choice and repairs a model that still answers in prose", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({
        choices: [{ message: { role: "assistant", content: "Tôi sẽ kiểm tra dữ liệu." } }],
        usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 },
      }))
      .mockResolvedValueOnce(jsonResponse({
        choices: [{
          message: {
            role: "assistant",
            content: JSON.stringify({
              name: "query_records",
              arguments: { resource: "attendance", action: "read" },
            }),
          },
        }],
        usage: { prompt_tokens: 9, completion_tokens: 5, total_tokens: 14 },
      }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = createOpenAiCompatibleProvider(
      "dots-studio/dots-3-note-preview:free",
      "sk-or-v1-test",
      "https://openrouter.ai/api/v1/chat/completions",
      "OpenRouter",
      "openrouter",
      undefined,
      new Set(["tools", "tool_choice", "response_format", "temperature", "max_tokens"]),
    );
    const result = await provider.generate(providerInput);
    const initialRequest = JSON.parse(
      String((fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.body),
    ) as { tool_choice?: unknown; tools?: unknown[]; messages?: Array<{ content?: string }> };
    const repairRequest = JSON.parse(
      String((fetchMock.mock.calls[1]?.[1] as RequestInit | undefined)?.body),
    ) as { response_format?: unknown; tools?: unknown };

    expect(initialRequest.tool_choice).toEqual({ type: "function", function: { name: "query_records" } });
    expect(initialRequest.tools).toHaveLength(1);
    expect(initialRequest.messages?.[0]?.content).toContain("gọi tool query_records");
    expect(repairRequest.response_format).toEqual({ type: "json_object" });
    expect(repairRequest.tools).toBeUndefined();
    expect(result.functionCalls).toEqual([{
      name: "query_records",
      args: { resource: "attendance", action: "read" },
    }]);
    expect(result.usage.totalTokens).toBe(26);
  });
});
