import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  getMyWorkData: vi.fn(),
  getAiProviderSettings: vi.fn(),
  getAiProviderSecret: vi.fn(),
}));
vi.mock("@/lib/actor", () => ({ getActor: async () => ({ userId: "work-priority-user" }) }));
vi.mock("@/modules/ops/service", () => ({ getMyWorkData: mocks.getMyWorkData }));
vi.mock("../permissions", () => ({
  buildAiAccessContext: async () => ({}),
  assertAiDomainAccess: vi.fn(),
}));
vi.mock("../settings", () => ({
  getAiProviderSettings: mocks.getAiProviderSettings,
  getAiProviderSecret: mocks.getAiProviderSecret,
}));

import { POST } from "@/app/api/ai/work-priorities/route";
import type { AiProvider } from "../provider";
import {
  generateWorkPriorityAnalysis,
  rankWorkPriorityTasks,
  type WorkPriorityTaskInput,
} from "../work-priority-analysis";

const NOW = new Date("2026-10-06T05:00:00.000Z");

function task(overrides: Partial<WorkPriorityTaskInput>): WorkPriorityTaskInput {
  return {
    id: "task-default",
    title: "Công việc mặc định",
    templateCode: "AC-01",
    status: "TODO",
    phase: 1,
    dueAt: "2026-11-20T00:00:00.000Z",
    benchmarkHours: 1,
    actualHours: null,
    startedAt: null,
    completedAt: null,
    customerName: "Công ty mẫu",
    reverts: [],
    ...overrides,
  };
}

function provider(input: {
  name: AiProvider["name"];
  model: string;
  text?: string;
  fail?: boolean;
}): Pick<AiProvider, "name" | "model" | "generate"> {
  return {
    name: input.name,
    model: input.model,
    async generate() {
      if (input.fail) throw new Error("provider failed");
      return {
        text: input.text ?? null,
        functionCalls: [],
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
        continuationState: { provider: input.name, messages: [] },
      };
    },
  };
}

describe("work priority analysis", () => {
  it("ưu tiên một timer chính và đề nghị tạm dừng timer chạy song song", () => {
    const ranked = rankWorkPriorityTasks([
      task({
        id: "ks-30",
        title: "KS-30 - Nhắc khách ký hồ sơ",
        templateCode: "KS-30",
        status: "IN_PROGRESS",
        dueAt: "2026-11-15T00:00:00.000Z",
        benchmarkHours: 0.25,
        startedAt: "2026-10-06T03:00:00.000Z",
      }),
      task({
        id: "ta-21",
        title: "TA-21 - Kê khai thuế TNCN",
        templateCode: "TA-21",
        status: "IN_PROGRESS",
        dueAt: "2026-11-18T00:00:00.000Z",
        benchmarkHours: 1,
        startedAt: "2026-10-06T03:01:00.000Z",
      }),
      task({
        id: "rs-18",
        title: "RS-18 - Reviewer kiểm tra số liệu",
        templateCode: "RS-18",
        status: "REVIEW",
        completedAt: "2026-10-03T03:00:00.000Z",
        reviewerName: "Reviewer",
      }),
    ], NOW);

    expect(ranked.map((item) => item.taskId)).toEqual(["ks-30", "ta-21", "rs-18"]);
    expect(ranked[0]).toMatchObject({ rank: 1, action: "WORK_NEXT", activeTimerCount: 2 });
    expect(ranked[1]).toMatchObject({ rank: 2, action: "PAUSE_AND_RETURN_LATER" });
    expect(ranked[2]).toMatchObject({ rank: 3, action: "WAIT_REVIEW", waitingDays: 3 });
  });

  it("giữ thứ tự backend và chuyển rõ sang Ollama khi OpenRouter lỗi", async () => {
    const candidates = rankWorkPriorityTasks([
      task({ id: "task-1", title: "Việc thứ nhất" }),
      task({ id: "task-2", title: "Việc thứ hai", dueAt: "2026-11-21T00:00:00.000Z" }),
    ], NOW);
    const events: string[] = [];
    const fallbackText = JSON.stringify({
      analyses: candidates.map((candidate) => ({
        taskId: candidate.taskId,
        reason: "Nên xử lý theo thứ tự do backend xác định để bảo đảm tiến độ.",
      })),
    });

    const result = await generateWorkPriorityAnalysis({
      candidates,
      now: NOW,
      provider: provider({ name: "openrouter", model: "inkling", fail: true }),
      fallbackProvider: provider({ name: "ollama", model: "qwen", text: fallbackText }),
      onProviderStart: ({ model }) => {
        events.push(model);
      },
    });

    expect(events).toEqual(["inkling", "qwen"]);
    expect(result.model).toBe("qwen");
    expect(result.fallbackFromModel).toBe("inkling");
    expect(result.rows.map((row) => row.taskId)).toEqual(candidates.map((candidate) => candidate.taskId));
  });

  it("không đề nghị làm task khi task tiên quyết chưa hoàn tất", () => {
    const ranked = rankWorkPriorityTasks([
      task({
        id: "prerequisite",
        templateId: "template-prerequisite",
        title: "Thu thập chứng từ",
        status: "IN_PROGRESS",
      }),
      task({
        id: "dependent",
        templateId: "template-dependent",
        title: "Lập tờ khai",
        dueAt: "2026-10-07T00:00:00.000Z",
        prerequisiteTemplateId: "template-prerequisite",
      }),
    ], NOW);

    expect(ranked.find((item) => item.taskId === "dependent")).toMatchObject({
      action: "WAIT_UNLOCK",
      isLocked: true,
      prerequisiteTitle: "Thu thập chứng từ",
    });
  });
});

describe("work priority model selection", () => {
  const request = (providerName: string) => new Request("http://localhost/api/ai/work-priorities", {
    method: "POST",
    body: JSON.stringify({ provider: providerName, period: "2026-10", categoryId: "category-1" }),
  });

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getMyWorkData.mockResolvedValue({ tasks: [task({ id: "task-1" })] });
    mocks.getAiProviderSettings.mockResolvedValue({ activeProvider: "OPENROUTER", enabledProviders: ["OPENROUTER", "OLLAMA", "GROQ"] });
    mocks.getAiProviderSecret.mockResolvedValue({ provider: "GROQ", model: "groq-test-model", apiKey: "synthetic-key" });
  });

  afterEach(() => vi.unstubAllGlobals());

  it("calls the configured model for the selected provider and keeps the work filters", async () => {
    const fetchModel = vi.fn().mockResolvedValue(Response.json({
      choices: [{ message: { content: JSON.stringify({
        analyses: [{ taskId: "task-1", reason: "Nên xử lý trước để bảo đảm tiến độ." }],
      }) } }],
    }));
    vi.stubGlobal("fetch", fetchModel);

    const response = await POST(request("GROQ"));
    const events = (await response.text()).trim().split("\n").map((line) => JSON.parse(line));

    expect(mocks.getMyWorkData).toHaveBeenCalledWith({ userId: "work-priority-user" }, "2026-10", "category-1");
    expect(mocks.getAiProviderSecret).toHaveBeenCalledExactlyOnceWith("GROQ");
    expect(fetchModel).toHaveBeenCalledExactlyOnceWith("https://api.groq.com/openai/v1/chat/completions", expect.objectContaining({
      body: expect.stringContaining('"model":"groq-test-model"'),
    }));
    expect(events[0]).toMatchObject({ type: "model", provider: "groq", model: "groq-test-model" });
    expect(events[1]).toMatchObject({ type: "result", data: { provider: "groq", model: "groq-test-model" } });
  });

  it("rejects a provider outside the supported list", async () => {
    const response = await POST(request("unknown-provider"));

    expect(response.status).toBe(422);
    expect(mocks.getMyWorkData).not.toHaveBeenCalled();
    expect(mocks.getAiProviderSecret).not.toHaveBeenCalled();
  });

  it.each([
    ["gemini-3.5-flash", { thinking_level: "MINIMAL" }],
    ["gemini-2.5-flash", { thinking_budget: 0 }],
  ])("gives %s enough room to explain the backend-ranked work", async (model, thinkingConfig) => {
    mocks.getAiProviderSettings.mockResolvedValue({ activeProvider: "GEMINI", enabledProviders: ["GEMINI"] });
    mocks.getAiProviderSecret.mockResolvedValue({ provider: "GEMINI", model, apiKey: "synthetic-key" });
    const reason = "Nên xử lý trước để bảo đảm tiến độ.";
    const fetchModel = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      candidates: [{
        content: { parts: [{ text: JSON.stringify({ analyses: [{ taskId: "task-1", reason }] }) }] },
        finishReason: "STOP",
      }],
    }));
    vi.stubGlobal("fetch", fetchModel);

    const response = await POST(request("GEMINI"));
    const events = (await response.text()).trim().split("\n").map((line) => JSON.parse(line));

    expect(fetchModel).toHaveBeenCalledOnce();
    expect(JSON.parse(String(fetchModel.mock.calls[0][1]?.body)).generation_config).toMatchObject({
      max_output_tokens: 4096,
      thinking_config: thinkingConfig,
    });
    expect(events[1]).toMatchObject({ type: "result", data: { model, rows: [{ taskId: "task-1", aiReason: reason }] } });
  });

  it("reports a disabled selection without calling another provider", async () => {
    const response = await POST(request("GEMINI"));
    const event = JSON.parse(await response.text());

    expect(event).toMatchObject({ type: "error", message: "Nhà cung cấp AI này chưa được Admin bật để sử dụng." });
    expect(mocks.getAiProviderSecret).not.toHaveBeenCalled();
  });
});
