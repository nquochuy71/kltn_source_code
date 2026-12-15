import { afterAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { prisma } from "@/lib/db";
import { getAiProviderSecret } from "../settings";
import { AiProviderRequestError, assertProviderPayload } from "../provider-error";

// Separate explicit consent is required for EACH opt-in run. Exactly one fetch:
// no app prompts, tools, real records, conversation writes or automatic retry.
const enabled = process.env.KLTN_GEMINI_MINIMAL_LIVE === "1";
afterAll(async () => { if (enabled) await prisma.$disconnect(); });

describe.skipIf(!enabled)("opt-in single minimal Gemini request", () => {
  it("checks the actual saved Gemini configuration without the chat pipeline", async () => {
    const config = await getAiProviderSecret("GEMINI");
    if (!config || !/^gemini-[a-z0-9._-]+$/i.test(config.model)) throw new Error("Missing or invalid saved Gemini configuration.");
    let httpCalls = 0;
    let response: Response;
    try {
      httpCalls++;
      response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${config.model}:generateContent`, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(30_000),
        headers: { "content-type": "application/json", "x-goog-api-key": config.apiKey },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "Reply with exactly OK." }] }],
          generationConfig: { maxOutputTokens: 128 } }),
      });
    } catch {
      // Never let fetch diagnostics print an endpoint/credential-bearing request.
      process.stdout.write(JSON.stringify({ minimalGeminiCheck: "NETWORK_FAILED", httpCalls, model: config.model }) + "\n");
      throw new Error("Minimal Gemini check failed before receiving a response; no retry sent.");
    }
    const payload: unknown = await response.json().catch(() => null);
    let failure: AiProviderRequestError | undefined;
    try { assertProviderPayload(payload, "Gemini", response.status, response.headers); }
    catch (error) { if (error instanceof AiProviderRequestError) failure = error; else throw new Error("Unexpected provider error type."); }
    const data = payload as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> }; finishReason?: string }> } | null;
    const text = data?.candidates?.flatMap((item) => item.content?.parts ?? [])
      .filter((item) => !item.thought).map((item) => item.text ?? "").join("").trim();
    process.stdout.write(JSON.stringify({
      minimalGeminiCheck: failure ? "UPSTREAM_REJECTED" : "UPSTREAM_ACCEPTED", checkedAt: new Date().toISOString(),
      model: config.model, httpCalls, httpStatus: response.status, returnedOK: text === "OK",
      ...(failure ? { errorOrigin: failure.errorOrigin, upstreamStatus: failure.upstreamStatus, upstreamCode: failure.upstreamCode,
        rateLimitKind: failure.rateLimitKind, quotaUnavailable: failure.quotaUnavailable,
        retryAfterMs: failure.retryAfterMs, quotaLimits: failure.quotaLimits } : {}),
    }) + "\n");
    expect(httpCalls).toBe(1);
    // Provider acceptance, not unit-test success, is the diagnostic result.
    expect(response.ok, "Google rejected the minimal request; see sanitized diagnostics. No retry sent.").toBe(true);
  }, 35_000);
});
