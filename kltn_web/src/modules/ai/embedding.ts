import {
  getAiProviderSecret,
  getAiProviderSettings,
  type AiProviderName,
} from "./settings";
import { normalizeAiText } from "./scope-policy";
import { normalizeOllamaEndpoint } from "./ollama-endpoint";
import { throwIfAiCancelled, waitForAiOperation } from "./cancellation";

export const RAG_EMBEDDING_DIMENSIONS = 768;
export const LOCAL_EMBEDDING_DIMENSIONS = RAG_EMBEDDING_DIMENSIONS;

export type EmbeddingProvider = "OPENAI" | "GEMINI" | "LOCAL" | "OLLAMA";
export type EmbeddingPurpose = "document" | "query";

/**
 * Thuật toán băm chuỗi FNV-1a 32-bit ánh xạ từ vào kích thước vector cố định.
 */
function hashWord(word: string): number {
  let hash = 2166136261;
  for (let i = 0; i < word.length; i++) {
    hash ^= word.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

/**
 * Chuẩn hóa embedding Matryoshka về 768 chiều. Vector ngắn hơn bị từ chối
 * thay vì zero-padding vì padding không tạo ra một embedding tương thích.
 */
export function normalizeEmbeddingTo768(raw: number[]): number[] {
  if (raw.length === 0) {
    throw new Error("Vector embedding rỗng.");
  }
  let baseVector: number[];
  if (raw.length === RAG_EMBEDDING_DIMENSIONS) {
    baseVector = [...raw];
  } else if (raw.length > RAG_EMBEDDING_DIMENSIONS) {
    // Matryoshka slicing: cắt 768 chiều đầu tiên
    baseVector = raw.slice(0, RAG_EMBEDDING_DIMENSIONS);
  } else {
    throw new Error(`Vector embedding phải có ít nhất ${RAG_EMBEDDING_DIMENSIONS} phần tử.`);
  }

  if (baseVector.some((value) => !Number.isFinite(value))) {
    throw new Error("Vector embedding chứa phần tử không hữu hạn.");
  }

  let norm = 0;
  for (let i = 0; i < RAG_EMBEDDING_DIMENSIONS; i++) {
    const val = baseVector[i] ?? 0;
    norm += val * val;
  }
  if (norm > 0) {
    const sqrtNorm = Math.sqrt(norm);
    for (let i = 0; i < RAG_EMBEDDING_DIMENSIONS; i++) {
      baseVector[i] = (baseVector[i] ?? 0) / sqrtNorm;
    }
  }
  return baseVector;
}

/**
 * Bộ tạo vector đặc trưng từ vựng n-gram & TF-IDF cục bộ (Deterministic Local Embedding).
 * Dùng làm fallback khi chưa có API key hoặc chạy offline/test.
 */
export function generateLocalEmbedding(text: string, dimensions = LOCAL_EMBEDDING_DIMENSIONS): number[] {
  const normalized = normalizeAiText(text);
  const words = normalized.split(/[^a-z0-9_]+/).filter((w) => w.length > 1);
  const vector = new Array<number>(dimensions).fill(0);

  if (words.length === 0) return vector;

  // Unigrams & Bigrams
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (!word) continue;
    const index1 = hashWord(word) % dimensions;
    vector[index1] += 1.0;

    if (i + 1 < words.length) {
      const bigram = `${word}_${words[i + 1]}`;
      const index2 = hashWord(bigram) % dimensions;
      vector[index2] += 1.5; // Bigrams có trọng số cao hơn
    }
  }

  // Chuẩn hóa vector đơn vị L2-norm
  let norm = 0;
  for (let i = 0; i < dimensions; i++) {
    const val = vector[i] ?? 0;
    norm += val * val;
  }

  if (norm > 0) {
    const sqrtNorm = Math.sqrt(norm);
    for (let i = 0; i < dimensions; i++) {
      vector[i] = (vector[i] ?? 0) / sqrtNorm;
    }
  }

  return vector;
}

async function requestOpenAiEmbedding(text: string, apiKey: string, signal?: AbortSignal): Promise<number[]> {
  throwIfAiCancelled(signal);
  const response = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "text-embedding-3-small",
      input: text.slice(0, 8000),
      dimensions: RAG_EMBEDDING_DIMENSIONS,
    }),
    signal: AbortSignal.any([AbortSignal.timeout(15_000), ...(signal ? [signal] : [])]),
  });

  if (!response.ok) {
    throw new Error(`OpenAI embedding failed: HTTP ${response.status}`);
  }

  const data = (await waitForAiOperation(response.json(), signal)) as { data?: Array<{ embedding?: number[] }> };
  const embedding = data.data?.[0]?.embedding;
  if (!embedding || !Array.isArray(embedding)) {
    throw new Error("Invalid OpenAI embedding format");
  }

  return embedding;
}

async function requestGeminiEmbedding(
  text: string,
  apiKey: string,
  model: string,
  purpose: EmbeddingPurpose,
  signal?: AbortSignal,
): Promise<number[]> {
  throwIfAiCancelled(signal);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent?key=${apiKey}`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: `models/${model}`,
      content: {
        parts: [{ text: text.slice(0, 8000) }],
      },
      taskType: purpose === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT",
      outputDimensionality: RAG_EMBEDDING_DIMENSIONS,
    }),
    signal: AbortSignal.any([AbortSignal.timeout(15_000), ...(signal ? [signal] : [])]),
  });

  if (!response.ok) {
    throw new Error(`Gemini embedding failed: HTTP ${response.status}`);
  }

  const data = (await waitForAiOperation(response.json(), signal)) as { embedding?: { values?: number[] } };
  const values = data.embedding?.values;
  if (!values || !Array.isArray(values)) {
    throw new Error("Invalid Gemini embedding format");
  }

  return values;
}

export async function requestOllamaEmbedding(
  text: string,
  endpoint = "http://127.0.0.1:11434",
  model = "qwen3-embedding:0.6b",
  signal?: AbortSignal,
): Promise<number[]> {
  throwIfAiCancelled(signal);
  const base = endpoint.replace(/\/+$/, "");
  const url = `${base}/api/embed`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      input: text.slice(0, 8000),
      dimensions: RAG_EMBEDDING_DIMENSIONS,
    }),
    signal: AbortSignal.any([AbortSignal.timeout(30_000), ...(signal ? [signal] : [])]),
  }).catch(() => { throwIfAiCancelled(signal); return null; });
  throwIfAiCancelled(signal);

  if (response?.ok) {
    const data = (await waitForAiOperation(response.json(), signal)) as { embeddings?: number[][] };
    const embedding = data.embeddings?.[0];
    if (embedding && Array.isArray(embedding)) {
      return normalizeEmbeddingTo768(embedding);
    }
  }

  // OpenAI-compatible endpoint dùng làm fallback cho các bản Ollama cũ hơn.
  const fallbackUrl = `${base}/v1/embeddings`;
  const fallbackRes = await fetch(fallbackUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      input: text.slice(0, 8000),
      dimensions: RAG_EMBEDDING_DIMENSIONS,
    }),
    signal: AbortSignal.any([AbortSignal.timeout(30_000), ...(signal ? [signal] : [])]),
  });

  if (!fallbackRes.ok) {
    throw new Error(`Ollama embedding failed: HTTP ${fallbackRes.status}`);
  }

  const fallbackData = (await waitForAiOperation(fallbackRes.json(), signal)) as { data?: Array<{ embedding?: number[] }> };
  const fallbackEmbedding = fallbackData.data?.[0]?.embedding;
  if (!fallbackEmbedding || !Array.isArray(fallbackEmbedding)) {
    throw new Error("Invalid Ollama embedding format from v1/embeddings");
  }

  return normalizeEmbeddingTo768(fallbackEmbedding);
}

export type EmbeddingResult = {
  embedding: number[];
  provider: EmbeddingProvider;
  model: string;
};

function assertEmbeddingDimensions(embedding: number[]): number[] {
  if (
    embedding.length !== RAG_EMBEDDING_DIMENSIONS
    || embedding.some((value) => !Number.isFinite(value))
  ) {
    throw new Error(`Embedding phải có đúng ${RAG_EMBEDDING_DIMENSIONS} phần tử hữu hạn.`);
  }
  return embedding;
}

export function getRagEmbeddingProvider(): EmbeddingProvider {
  const configured = process.env.AI_RAG_EMBEDDING_PROVIDER?.trim().toUpperCase();
  if (
    configured === "OPENAI"
    || configured === "GEMINI"
    || configured === "LOCAL"
    || configured === "OLLAMA"
  ) {
    return configured;
  }
  return "LOCAL";
}

/** Chọn embedding profile tương ứng với chat provider đang hoạt động. */
export function getEmbeddingProviderForChatProvider(
  chatProvider: AiProviderName | null | undefined,
): EmbeddingProvider {
  if (chatProvider === "OLLAMA") return "OLLAMA";
  if (chatProvider === "OPENAI") return "OPENAI";
  if (chatProvider === "GEMINI") return "GEMINI";

  // Groq không cung cấp embedding trong module hiện tại. Cho phép cấu hình
  // cloud embedding riêng, đồng thời giữ tương thích biến môi trường cũ.
  const cloudProvider = process.env.AI_CLOUD_EMBEDDING_PROVIDER?.trim().toUpperCase();
  if (cloudProvider === "OPENAI" || cloudProvider === "GEMINI" || cloudProvider === "LOCAL") {
    return cloudProvider;
  }
  const legacyProvider = getRagEmbeddingProvider();
  return legacyProvider === "OLLAMA" ? "LOCAL" : legacyProvider;
}

export async function resolveActiveEmbeddingProvider(): Promise<EmbeddingProvider> {
  const settings = await getAiProviderSettings().catch(() => null);
  return getEmbeddingProviderForChatProvider(settings?.activeProvider);
}

/**
 * RAG dùng profile embedding tương ứng với provider chat đang hoạt động, trừ khi
 * seed/backfill chỉ định profile cụ thể. Các không gian vector không bị trộn lẫn.
 */
export async function generateRagEmbedding(
  text: string,
  options?: { provider?: EmbeddingProvider; purpose?: EmbeddingPurpose; signal?: AbortSignal },
): Promise<EmbeddingResult> {
  throwIfAiCancelled(options?.signal);
  const provider = options?.provider ?? await resolveActiveEmbeddingProvider();
  throwIfAiCancelled(options?.signal);
  const purpose = options?.purpose ?? "query";
  if (provider === "LOCAL") {
    return {
      embedding: generateLocalEmbedding(text),
      provider,
      model: `local-hybrid-v2-${RAG_EMBEDDING_DIMENSIONS}`,
    };
  }

  if (provider === "OLLAMA") {
    const config = await getAiProviderSecret("OLLAMA").catch(() => null);
    throwIfAiCancelled(options?.signal);
    const endpoint = normalizeOllamaEndpoint(
      config?.endpoint
        || process.env.AI_OLLAMA_ENDPOINT
        || "http://127.0.0.1:11434",
    );
    const model = process.env.AI_OLLAMA_EMBEDDING_MODEL
      || "qwen3-embedding:0.6b";
    const embeddingText = purpose === "query"
      ? `Instruct: Retrieve relevant internal ERP and accounting knowledge passages.\nQuery: ${text}`
      : text;

    return {
      embedding: assertEmbeddingDimensions(
        await requestOllamaEmbedding(embeddingText, endpoint, model, options?.signal),
      ),
      provider,
      model: `ollama-${model}-${RAG_EMBEDDING_DIMENSIONS}`,
    };
  }

  const config = await getAiProviderSecret(provider);
  throwIfAiCancelled(options?.signal);
  if (!config?.apiKey) {
    throw new Error(`Chưa cấu hình API key cho RAG embedding provider ${provider}.`);
  }

  if (provider === "OPENAI") {
    return {
      embedding: assertEmbeddingDimensions(
        await requestOpenAiEmbedding(text, config.apiKey, options?.signal),
      ),
      provider,
      model: `text-embedding-3-small-${RAG_EMBEDDING_DIMENSIONS}`,
    };
  }

  const geminiModel = process.env.AI_GEMINI_EMBEDDING_MODEL || "gemini-embedding-001";
  return {
    embedding: assertEmbeddingDimensions(
      normalizeEmbeddingTo768(
        await requestGeminiEmbedding(text, config.apiKey, geminiModel, purpose, options?.signal),
      ),
    ),
    provider,
    model: `${geminiModel}-${RAG_EMBEDDING_DIMENSIONS}`,
  };
}
