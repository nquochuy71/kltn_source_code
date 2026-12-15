import { afterEach, describe, expect, it } from "vitest";
import { normalizeOllamaEndpoint } from "../ollama-endpoint";

describe("Ollama endpoint policy", () => {
  const originalAllowed = process.env.AI_OLLAMA_ALLOWED_ENDPOINTS;

  afterEach(() => {
    if (originalAllowed === undefined) delete process.env.AI_OLLAMA_ALLOWED_ENDPOINTS;
    else process.env.AI_OLLAMA_ALLOWED_ENDPOINTS = originalAllowed;
  });

  it("accepts the local Ollama origins", () => {
    expect(normalizeOllamaEndpoint("http://127.0.0.1:11434/"))
      .toBe("http://127.0.0.1:11434");
    expect(normalizeOllamaEndpoint("http://localhost:11434"))
      .toBe("http://localhost:11434");
  });

  it("rejects arbitrary URLs and non-root paths", () => {
    expect(() => normalizeOllamaEndpoint("http://169.254.169.254/latest/meta-data"))
      .toThrow(/khong duoc phep/);
    expect(() => normalizeOllamaEndpoint("https://example.com"))
      .toThrow(/khong duoc phep/);
  });

  it("allows an explicitly configured private Ollama origin", () => {
    process.env.AI_OLLAMA_ALLOWED_ENDPOINTS = "http://192.168.1.20:11434";
    expect(normalizeOllamaEndpoint("http://192.168.1.20:11434"))
      .toBe("http://192.168.1.20:11434");
  });
});
