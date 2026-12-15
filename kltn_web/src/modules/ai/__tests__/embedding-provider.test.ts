import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getEmbeddingProviderForChatProvider,
  requestOllamaEmbedding,
  RAG_EMBEDDING_DIMENSIONS,
} from "../embedding";

describe("embedding provider profiles", () => {
  it("cancels Ollama embedding without trying the legacy endpoint", async () => {
    const controller = new AbortController();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("Stopped")), { once: true });
    }));
    const pending = requestOllamaEmbedding("Tài liệu giả", "http://127.0.0.1:11434", "test-model", controller.signal);
    const rejected = expect(pending).rejects.toMatchObject({ code: "AI_CANCELLED" });
    controller.abort();
    await rejected;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  const originalCloudProvider = process.env.AI_CLOUD_EMBEDDING_PROVIDER;
  const originalLegacyProvider = process.env.AI_RAG_EMBEDDING_PROVIDER;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalCloudProvider === undefined) delete process.env.AI_CLOUD_EMBEDDING_PROVIDER;
    else process.env.AI_CLOUD_EMBEDDING_PROVIDER = originalCloudProvider;
    if (originalLegacyProvider === undefined) delete process.env.AI_RAG_EMBEDDING_PROVIDER;
    else process.env.AI_RAG_EMBEDDING_PROVIDER = originalLegacyProvider;
  });

  it("maps each chat mode to its compatible embedding profile", () => {
    process.env.AI_CLOUD_EMBEDDING_PROVIDER = "GEMINI";
    expect(getEmbeddingProviderForChatProvider("OLLAMA")).toBe("OLLAMA");
    expect(getEmbeddingProviderForChatProvider("OPENAI")).toBe("OPENAI");
    expect(getEmbeddingProviderForChatProvider("GEMINI")).toBe("GEMINI");
    expect(getEmbeddingProviderForChatProvider("GROQ")).toBe("GEMINI");
  });

  it("requests a 768-dimensional Qwen embedding from Ollama", async () => {
    const rawEmbedding = new Array<number>(RAG_EMBEDDING_DIMENSIONS).fill(1);
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      embeddings: [rawEmbedding],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));

    const embedding = await requestOllamaEmbedding(
      "quy trinh ke toan thue",
      "http://127.0.0.1:11434/",
      "qwen3-embedding:0.6b",
    );

    expect(embedding).toHaveLength(RAG_EMBEDDING_DIMENSIONS);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:11434/api/embed",
      expect.objectContaining({
        body: JSON.stringify({
          model: "qwen3-embedding:0.6b",
          input: "quy trinh ke toan thue",
          dimensions: RAG_EMBEDDING_DIMENSIONS,
        }),
      }),
    );
  });
});
