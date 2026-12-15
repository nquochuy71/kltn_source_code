const DEFAULT_OLLAMA_ENDPOINT = "http://127.0.0.1:11434";

function normalizeOrigin(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function getAllowedOllamaEndpoints(): Set<string> {
  const configured = process.env.AI_OLLAMA_ALLOWED_ENDPOINTS
    ?.split(",")
    .map(normalizeOrigin)
    .filter((value): value is string => Boolean(value)) ?? [];
  return new Set([
    DEFAULT_OLLAMA_ENDPOINT,
    "http://localhost:11434",
    "http://[::1]:11434",
    ...configured,
  ]);
}

export function normalizeOllamaEndpoint(value?: string | null): string {
  const normalized = normalizeOrigin(value || DEFAULT_OLLAMA_ENDPOINT);
  if (!normalized || !getAllowedOllamaEndpoints().has(normalized)) {
    throw new Error(
      "Ollama endpoint khong duoc phep. Hay them origin vao AI_OLLAMA_ALLOWED_ENDPOINTS neu Ollama chay tren may chu rieng.",
    );
  }
  return normalized;
}
